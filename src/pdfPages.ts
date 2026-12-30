import { degrees, PDFDocument } from "@cantoo/pdf-lib";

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
}

/** Makes a PDF with a picture on each page, in the size it has on paper. */
export async function fromPictures(pictures: PagePicture[]): Promise<Uint8Array> {
  const made = await PDFDocument.create();
  for (const { bytes, type, dpi } of pictures) {
    const picture = await (type === "image/png" ? made.embedPng(bytes) : made.embedJpg(bytes));
    const width = (picture.width / dpi) * 72;
    const height = (picture.height / dpi) * 72;
    made.addPage([width, height]).drawImage(picture, { x: 0, y: 0, width, height });
  }
  return made.save();
}
