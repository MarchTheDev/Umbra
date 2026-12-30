import { Combine, FileArchive, FileImage, FileOutput, Hash, Images, ImageDown, LayoutGrid, RefreshCcw, Scissors, Stamp, type LucideIcon } from "lucide-react";
import { fileUrl, type Entry } from "./api";
import { endingOf, nameOf } from "./library";
import { drawPage, openPdf } from "./pdf";
import type { PagePicture } from "./pdfPages";
import { draw, encode, loadPicture, UNCHANGED } from "./pictures";
import { writeText } from "./text";

export interface NewFile {
  name: string;
  bytes: Uint8Array;
}

/** What a tool made. Several files that belong together get a folder. */
export interface Made {
  files: NewFile[];
  folder?: string;
}

/** A file a tool works on. */
interface Source {
  /** Its name without the ending. */
  name: string;
  ending: string;
  url: string;
  read: () => Promise<Uint8Array>;
}

export type Option =
  | { id: string; label: string; kind: "choice"; usual: string; choices: Record<string, string>; shown?: (options: Options) => boolean }
  | { id: string; label: string; kind: "text" | "number"; usual: string; hint?: string; shown?: (options: Options) => boolean };
type Options = Record<string, string>;

/** What a tool writes on a page, to show beforehand. */
export interface Stamped {
  text: string;
  place: "middle" | "right" | "top" | "across";
  strength?: number;
}

export interface Tool {
  id: string;
  title: string;
  text: string;
  icon: LucideIcon;
  takes: "pdf" | "image";
  /** The fewest files it needs, when it takes more than one. */
  many?: number;
  options: Option[];
  button: string;
  stamp?: (options: Options, index: number) => Stamped;
  /** Missing for the tool that has a screen of its own. */
  run?: (sources: Source[], options: Options) => Promise<Made>;
}

const PICTURES = ["png", "jpg", "jpeg", "webp", "bmp", "gif", "avif"];
export const canTake = (tool: Pick<Tool, "takes">, entry: Entry) => !entry.folder && (tool.takes === "pdf" ? endingOf(entry.path) === "pdf" : PICTURES.includes(endingOf(entry.path)));

export function sourceOf(root: string, entry: Entry): Source {
  const url = fileUrl(root, entry);
  const ending = endingOf(entry.path);
  return { name: nameOf(entry.path).slice(0, -ending.length - 1), ending, url, read: () => fetch(url).then(async (answer) => new Uint8Array(await answer.arrayBuffer())) };
}

const pdfPages = () => import("./pdfPages");
const one = (name: string, bytes: Uint8Array): Made => ({ files: [{ name, bytes }] });

/** Reads a picture and draws it again, no larger than `largest`. */
async function drawn(url: string, largest?: number): Promise<HTMLCanvasElement> {
  const { picture } = await loadPicture(url);
  try {
    return draw(picture, UNCHANGED, largest);
  } finally {
    picture.close();
  }
}

/** Opens a PDF for as long as something is done with it. */
async function withPdf<T>(url: string, act: (pdf: Awaited<ReturnType<typeof openPdf>["document"]>) => Promise<T>): Promise<T> {
  const { document, close } = openPdf(url);
  try {
    return await act(await document);
  } finally {
    close();
  }
}

const STRENGTHS: Record<string, { largest: number; quality: number }> = {
  light: { largest: 2400, quality: 0.8 },
  middle: { largest: 1700, quality: 0.65 },
  strong: { largest: 1100, quality: 0.5 },
};

/** An A4 page in points. */
const A4 = [595.28, 841.89];

export const TOOLS: Tool[] = [
  {
    id: "merge",
    title: "Merge PDFs",
    text: "Put several PDFs behind each other in one.",
    icon: Combine,
    takes: "pdf",
    many: 2,
    options: [],
    button: "Merge",
    run: async (sources) => one(`${sources[0].name} merged.pdf`, await (await pdfPages()).merged(await Promise.all(sources.map((source) => source.read())))),
  },
  { id: "pages", title: "Order pages", text: "Move, turn and take out the pages of a PDF.", icon: LayoutGrid, takes: "pdf", options: [], button: "Save" },
  {
    id: "split",
    title: "Split a PDF",
    text: "Make a file of some pages, or of every page.",
    icon: Scissors,
    takes: "pdf",
    options: [
      { id: "how", label: "Split into", kind: "choice", usual: "ranges", choices: { ranges: "The pages I choose", every: "One file for every page" } },
      { id: "ranges", label: "Pages", kind: "text", usual: "", hint: "Click pages, or type them, such as 1-3, 5. Each part becomes a file.", shown: ({ how }) => how === "ranges" },
    ],
    button: "Split",
    run: async ([source], { how, ranges }) => {
      const parts = await (await pdfPages()).split(await source.read(), how === "ranges" ? ranges : undefined);
      return { files: parts.map(({ pages, bytes }) => ({ name: `${source.name}, ${pages}.pdf`, bytes })), folder: parts.length > 1 ? source.name : undefined };
    },
  },
  {
    id: "compress",
    title: "Make a PDF smaller",
    text: "Shrink the photos and scans in it. Text stays sharp.",
    icon: FileArchive,
    takes: "pdf",
    options: [{ id: "strength", label: "How much", kind: "choice", usual: "middle", choices: { light: "A little, best look", middle: "Good for sending", strong: "As small as possible" } }],
    button: "Make smaller",
    run: async ([source], { strength }) => {
      const { largest, quality } = STRENGTHS[strength];
      const bytes = await (await pdfPages()).shrunk(await source.read(), async (jpeg) => {
        const picture = await createImageBitmap(new Blob([jpeg as BlobPart], { type: "image/jpeg" }), { imageOrientation: "none", colorSpaceConversion: "none" });
        const canvas = draw(picture, UNCHANGED, largest);
        picture.close();
        return { bytes: await encode(canvas, "image/jpeg", quality), width: canvas.width, height: canvas.height };
      });
      return one(`${source.name} small.pdf`, bytes);
    },
  },
  {
    id: "numbers",
    title: "Number the pages",
    text: "Write a page number on every page of a PDF.",
    icon: Hash,
    takes: "pdf",
    options: [
      { id: "place", label: "Place", kind: "choice", usual: "middle", choices: { middle: "Bottom, in the middle", right: "Bottom right", top: "Top right" } },
      { id: "start", label: "First number", kind: "number", usual: "1" },
    ],
    button: "Add numbers",
    stamp: ({ place, start }, index) => ({ text: String((Number(start) || 0) + index), place: place as Stamped["place"] }),
    run: async ([source], { place, start }) => one(`${source.name} numbered.pdf`, await (await pdfPages()).numbered(await source.read(), place as "middle" | "right" | "top", Number(start) || 0)),
  },
  {
    id: "watermark",
    title: "Add a watermark",
    text: "Write a text across every page, such as Copy.",
    icon: Stamp,
    takes: "pdf",
    options: [
      { id: "text", label: "Text", kind: "text", usual: "Copy" },
      { id: "strength", label: "Strength", kind: "choice", usual: "0.2", choices: { "0.1": "Faint", "0.2": "Normal", "0.4": "Strong" } },
    ],
    button: "Add watermark",
    stamp: ({ text, strength }) => ({ text, place: "across", strength: Number(strength) }),
    run: async ([source], { text, strength }) => one(`${source.name} watermark.pdf`, await (await pdfPages()).watermarked(await source.read(), text, Number(strength))),
  },
  {
    id: "to-pictures",
    title: "PDF to pictures",
    text: "Save every page as a picture.",
    icon: Images,
    takes: "pdf",
    options: [
      { id: "type", label: "Kind", kind: "choice", usual: "jpg", choices: { jpg: "JPEG, smaller", png: "PNG, sharper" } },
      { id: "dpi", label: "Sharpness", kind: "choice", usual: "150", choices: { "100": "For the screen (100 dpi)", "150": "Good (150 dpi)", "300": "For printing (300 dpi)" } },
    ],
    button: "Make pictures",
    run: ([source], { type, dpi }) =>
      withPdf(source.url, async (pdf) => {
        const files: NewFile[] = [];
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const canvas = document.createElement("canvas");
          const { width } = (await pdf.getPage(number)).getViewport({ scale: 1 });
          await drawPage(pdf, number, canvas, ((width / 72) * Number(dpi)) / (window.devicePixelRatio || 1)).done;
          const page = pdf.numPages > 1 ? `, page ${String(number).padStart(String(pdf.numPages).length, "0")}` : "";
          files.push({ name: `${source.name}${page}.${type}`, bytes: await encode(canvas, type === "png" ? "image/png" : "image/jpeg") });
        }
        return { files, folder: files.length > 1 ? `${source.name} pictures` : undefined };
      }),
  },
  {
    id: "to-text",
    title: "PDF to text",
    text: "Take the text out of a PDF.",
    icon: FileOutput,
    takes: "pdf",
    options: [],
    button: "Take out the text",
    run: ([source]) =>
      withPdf(source.url, async (pdf) => {
        const pages: string[] = [];
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const { items } = await (await pdf.getPage(number)).getTextContent();
          pages.push(items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("").trim());
        }
        const text = pages.join("\n\n").trim();
        if (!text) throw new Error("There is no text in this PDF. Its pages are pictures, as scans are.");
        return one(`${source.name}.txt`, writeText({ text: `${text}\n`, marked: false, windowsLines: false }));
      }),
  },
  {
    id: "to-pdf",
    title: "Pictures to PDF",
    text: "Put pictures in one PDF, each on a page.",
    icon: FileImage,
    takes: "image",
    many: 1,
    options: [{ id: "size", label: "Page size", kind: "choice", usual: "a4", choices: { a4: "A4", picture: "As large as the picture" } }],
    button: "Make PDF",
    run: async (sources, { size }) => {
      const pages: PagePicture[] = [];
      for (const { url } of sources) {
        const canvas = await drawn(url, 3508);
        const [short, long] = A4;
        const [wide, tall] = canvas.width > canvas.height ? [long, short] : [short, long];
        // As sharp as it takes to fill the page.
        const dpi = size === "a4" ? Math.max(canvas.width / wide, canvas.height / tall) * 72 : 150;
        pages.push({ bytes: await encode(canvas, "image/jpeg"), type: "image/jpeg", dpi, page: size === "a4" ? [wide, tall] : undefined });
      }
      return one(`${sources[0].name}.pdf`, await (await pdfPages()).fromPictures(pages));
    },
  },
  {
    id: "convert",
    title: "Convert pictures",
    text: "Make JPEG or PNG files of other pictures.",
    icon: RefreshCcw,
    takes: "image",
    many: 1,
    options: [{ id: "type", label: "Into", kind: "choice", usual: "jpg", choices: { jpg: "JPEG", png: "PNG" } }],
    button: "Convert",
    run: async (sources, { type }) => {
      const files: NewFile[] = [];
      for (const { name, url } of sources) files.push({ name: `${name}.${type}`, bytes: await encode(await drawn(url), type === "png" ? "image/png" : "image/jpeg") });
      return { files };
    },
  },
  {
    id: "shrink",
    title: "Make pictures smaller",
    text: "Fewer pixels and smaller files, for sending.",
    icon: ImageDown,
    takes: "image",
    many: 1,
    options: [
      { id: "largest", label: "Longest side", kind: "choice", usual: "1600", choices: { "800": "800 pixels", "1600": "1600 pixels", "2400": "2400 pixels", "0": "As it is" } },
      { id: "quality", label: "Quality", kind: "choice", usual: "0.8", choices: { "0.9": "High", "0.8": "Good", "0.6": "Low" } },
    ],
    button: "Make smaller",
    run: async (sources, { largest, quality }) => {
      const files: NewFile[] = [];
      for (const { name, url } of sources) files.push({ name: `${name} small.jpg`, bytes: await encode(await drawn(url, Number(largest) || undefined), "image/jpeg", Number(quality)) });
      return { files };
    },
  },
];
