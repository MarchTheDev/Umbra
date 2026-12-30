import { degrees, PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb, StandardFonts, type PDFFont, type PDFPage } from "@cantoo/pdf-lib";
import { around, turnedCorners, type Corners } from "./shape.ts";

/** A page of the PDF that is kept: which one it was, and how far it was turned since. */
export interface KeptPage {
  from: number;
  turn: number;
}

async function read(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    throw new Error(String(error).includes("encrypted") ? "This PDF is protected, so its pages can't be changed." : "This PDF is damaged, so its pages can't be changed.");
  }
}

/** Saves a PDF with only these pages, in this order. */
export async function withPages(bytes: Uint8Array, pages: KeptPage[]): Promise<Uint8Array> {
  const pdf = await read(bytes);
  if (pages.length === pdf.getPageCount() && pages.every((page, index) => page.from === index)) {
    // Only turned: everything else in the file, such as forms and bookmarks, stays.
    pages.forEach(({ from, turn }) => turnPage(pdf, from, turn));
    return pdf.save();
  }
  const made = await PDFDocument.create();
  const copies = await made.copyPages(pdf, pages.map((page) => page.from));
  copies.forEach((page, index) => {
    made.addPage(page);
    turnPage(made, index, pages[index].turn);
  });
  const title = pdf.getTitle();
  if (title) made.setTitle(title);
  return made.save();
}

function turnPage(pdf: PDFDocument, index: number, turn: number) {
  const page = pdf.getPage(index);
  if (turn) page.setRotation(degrees((page.getRotation().angle + turn) % 360));
}

/** Puts PDFs behind each other in one. */
export async function merged(files: Uint8Array[]): Promise<Uint8Array> {
  const made = await PDFDocument.create();
  for (const bytes of files) {
    const pdf = await read(bytes);
    for (const page of await made.copyPages(pdf, pdf.getPageIndices())) made.addPage(page);
  }
  return made.save();
}

export interface PagePicture {
  bytes: Uint8Array;
  type: "image/jpeg" | "image/png";
  dpi: number;
  /** The page it lies on in the middle, in points. Without one the page is as large as the picture. */
  page?: [width: number, height: number];
}

/** Makes a PDF with a picture on each page, in the size it has on paper. */
export async function fromPictures(pictures: PagePicture[]): Promise<Uint8Array> {
  const made = await PDFDocument.create();
  for (const picture of pictures) await picturePage(made, picture);
  return made.save();
}

async function picturePage(pdf: PDFDocument, { bytes, type, dpi, page }: PagePicture, at = pdf.getPageCount()) {
  const picture = await (type === "image/png" ? pdf.embedPng(bytes) : pdf.embedJpg(bytes));
  const width = (picture.width / dpi) * 72;
  const height = (picture.height / dpi) * 72;
  const [wide, tall] = page ?? [width, height];
  pdf.insertPage(at, [wide, tall]).drawImage(picture, { x: (wide - width) / 2, y: (tall - height) / 2, width, height });
}

/** A changed page: turned and cut, or a picture in its place. */
export type PageEdit = { index: number; turn: number; corners: Corners } | { index: number; picture: PagePicture };

/** Saves a PDF with some of its pages changed. The others stay as they are. */
export async function withEdits(bytes: Uint8Array, edits: PageEdit[]): Promise<Uint8Array> {
  const pdf = await read(bytes);
  for (const edit of edits) {
    if ("picture" in edit) {
      await picturePage(pdf, edit.picture, edit.index);
      pdf.removePage(edit.index + 1);
    } else {
      turnPage(pdf, edit.index, edit.turn);
      cutPage(pdf.getPage(edit.index), edit.corners);
    }
  }
  return pdf.save();
}

/** Keeps the part between the corners, which are shares of the page as it is seen. */
function cutPage(page: PDFPage, corners: Corners) {
  // On paper the page lies unturned, so the corners are turned back the rest of the way around.
  let there = corners;
  for (let turn = ((page.getRotation().angle % 360) + 360) % 360; turn > 0 && turn < 360; turn += 90) there = turnedCorners(there);
  const { left, top, right, bottom } = around(there);
  const { x, y, width, height } = page.getCropBox();
  page.setCropBox(x + left * width, y + (1 - bottom) * height, (right - left) * width, (bottom - top) * height);
}

/** Reads which pages are meant, such as `1-3, 5`. Each part becomes a file of its own. */
export function pageRanges(typed: string, count: number): [first: number, last: number][] {
  const parts = typed.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Type which pages you want, such as 1-3, 5.");
  return parts.map((part) => {
    const found = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    const first = Number(found?.[1]);
    const last = Number(found?.[2] ?? found?.[1]);
    if (!found || first < 1 || last < first) throw new Error(`"${part}" is not a page or a range such as 1-3.`);
    if (last > count) throw new Error(`This PDF has only ${count} ${count === 1 ? "page" : "pages"}.`);
    return [first, last];
  });
}

/** Cuts a PDF into several. Without ranges every page becomes a file. */
export async function split(bytes: Uint8Array, typed?: string): Promise<{ pages: string; bytes: Uint8Array }[]> {
  const pdf = await read(bytes);
  const count = pdf.getPageCount();
  const ranges = typed === undefined ? pdf.getPageIndices().map((index): [number, number] => [index + 1, index + 1]) : pageRanges(typed, count);
  const parts = [];
  for (const [first, last] of ranges) {
    const made = await PDFDocument.create();
    const wanted = Array.from({ length: last - first + 1 }, (_, index) => first - 1 + index);
    for (const page of await made.copyPages(pdf, wanted)) made.addPage(page);
    const number = (page: number) => String(page).padStart(String(count).length, "0");
    parts.push({ pages: first === last ? `page ${number(first)}` : `pages ${number(first)}-${number(last)}`, bytes: await made.save() });
  }
  return parts;
}

/** Where a page is seen, which can be turned. `at` takes a place on the screen, measured from its bottom left. */
function seen(page: PDFPage) {
  const { x, y, width, height } = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const at = (across: number, up: number) => {
    const [right, above] = turn === 90 ? [width - up, across] : turn === 180 ? [width - across, height - up] : turn === 270 ? [up, height - across] : [across, up];
    return { x: x + right, y: y + above };
  };
  return { width: turn % 180 ? height : width, height: turn % 180 ? width : height, turn, at };
}

/** Writes numbers on the pages. */
export async function numbered(bytes: Uint8Array, place: "middle" | "right" | "top", start: number): Promise<Uint8Array> {
  const pdf = await read(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.getPages().forEach((page, index) => {
    const text = String(start + index);
    const { width, height, turn, at } = seen(page);
    const size = 10;
    const wide = font.widthOfTextAtSize(text, size);
    page.drawText(text, { ...at(place === "middle" ? (width - wide) / 2 : width - 36 - wide, place === "top" ? height - 34 : 26), size, font, rotate: degrees(turn), color: rgb(0.25, 0.25, 0.25) });
  });
  return pdf.save();
}

/** Writes a text across every page, from corner to corner. */
export async function watermarked(bytes: Uint8Array, typed: string, opacity: number): Promise<Uint8Array> {
  const text = typed.trim();
  if (!text) throw new Error("Type the text of the watermark.");
  const pdf = await read(bytes);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  if (!canWrite(font, text)) throw new Error("The watermark can only have Latin letters, numbers and common signs.");
  for (const page of pdf.getPages()) {
    const { width, height, turn, at } = seen(page);
    const angle = Math.atan2(height, width);
    const size = Math.min(120, (Math.hypot(width, height) * 0.7) / font.widthOfTextAtSize(text, 1));
    const [long, tall] = [font.widthOfTextAtSize(text, size) / 2, size * 0.35];
    const start = at(width / 2 - Math.cos(angle) * long + Math.sin(angle) * tall, height / 2 - Math.sin(angle) * long - Math.cos(angle) * tall);
    page.drawText(text, { ...start, size, font, opacity, rotate: degrees(turn + (angle * 180) / Math.PI), color: rgb(0.45, 0.45, 0.5) });
  }
  return pdf.save();
}

function canWrite(font: PDFFont, text: string): boolean {
  const letters = new Set(font.getCharacterSet());
  return Array.from(text).every((letter) => letters.has(letter.codePointAt(0)!));
}

/** Makes a JPEG smaller. */
export type Shrink = (jpeg: Uint8Array) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>;

/** Makes the photos in a PDF smaller. Text and drawings stay as sharp as they are. */
export async function shrunk(bytes: Uint8Array, shrink: Shrink): Promise<Uint8Array> {
  const pdf = await read(bytes);
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || !isPlainPhoto(object, pdf)) continue;
    const smaller = await shrink(object.getContents()).catch(() => null);
    if (!smaller || smaller.bytes.length >= object.getContentsSize()) continue;
    const { dict } = object;
    object.updateContents(smaller.bytes);
    dict.set(PDFName.of("Width"), PDFNumber.of(smaller.width));
    dict.set(PDFName.of("Height"), PDFNumber.of(smaller.height));
    dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
    dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
  }
  const made = await pdf.save();
  if (made.length > bytes.length * 0.97) throw new Error("This PDF can't be made much smaller.");
  return made;
}

/** A JPEG in usual colours. Others, such as those for printing, would change their look. */
function isPlainPhoto({ dict }: PDFRawStream, pdf: PDFDocument): boolean {
  const get = (name: string) => dict.lookup(PDFName.of(name));
  let filter = get("Filter");
  if (filter instanceof PDFArray && filter.size() === 1) filter = filter.lookup(0);
  if (get("Subtype") !== PDFName.of("Image") || filter !== PDFName.of("DCTDecode") || get("Decode") || get("DecodeParms")) return false;
  const colours = get("ColorSpace");
  if (colours === PDFName.of("DeviceRGB") || colours === PDFName.of("DeviceGray")) return true;
  if (!(colours instanceof PDFArray) || colours.lookup(0) !== PDFName.of("ICCBased")) return false;
  const profile = pdf.context.lookup(colours.get(1));
  const parts = profile instanceof PDFRawStream ? profile.dict.lookup(PDFName.of("N")) : undefined;
  return parts instanceof PDFNumber && [1, 3].includes(parts.asNumber());
}
