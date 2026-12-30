/** The part of a picture that is kept, as shares of its width and height after turning. */
export interface Cut {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PictureEdit {
  /** Degrees clockwise: 0, 90, 180 or 270. */
  turn: number;
  cut: Cut;
}

export type Drawable = ImageBitmap | HTMLCanvasElement;

export const WHOLE: Cut = { left: 0, top: 0, right: 1, bottom: 1 };
export const UNCHANGED: PictureEdit = { turn: 0, cut: WHOLE };
export const isWhole = ({ left, top, right, bottom }: Cut) => !left && !top && right === 1 && bottom === 1;

/** A quarter turn clockwise. The cut stays on the same part of the picture. */
export function turned({ turn, cut }: PictureEdit): PictureEdit {
  return { turn: (turn + 90) % 360, cut: { left: 1 - cut.bottom, top: cut.left, right: 1 - cut.top, bottom: cut.right } };
}

/**
 * Finds a sheet of paper that is smaller than the scan. Many scanners show what is around the paper as dark, so the
 * sheet is where most of a line is bright. Nothing when the paper fills the scan or its edges can't be told.
 */
export function findPaper(pixels: Uint8ClampedArray, width: number, height: number): Cut | null {
  const light = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return pixels[at] * 0.3 + pixels[at + 1] * 0.59 + pixels[at + 2] * 0.11;
  };
  const count = (length: number, isBright: (at: number) => boolean) => {
    let found = 0;
    for (let at = 0; at < length; at += 1) found += Number(isBright(at));
    return found;
  };
  // Three lines in a row, so a bright streak from dust does not count.
  const span = (counts: number[], least: number) => {
    const good = (at: number) => at >= 0 && at + 2 < counts.length && counts[at] >= least && counts[at + 1] >= least && counts[at + 2] >= least;
    const starts = counts.flatMap((_, at) => (good(at) ? [at] : []));
    return starts.length ? { from: starts[0], to: starts[starts.length - 1] + 3 } : { from: 0, to: 0 };
  };
  const rows = Array.from({ length: height }, (_, y) => count(width, (x) => light(x, y) > 110));
  const most = Math.max(...rows);
  if (most < width * 0.05) return null;
  const down = span(rows, most * 0.4);
  const tall = down.to - down.from;
  // A torn edge or a flap is bright in only a few rows, and is left out.
  const across = span(Array.from({ length: width }, (_, x) => count(tall, (y) => light(x, down.from + y) > 110)), tall * 0.4);
  const wide = across.to - across.from;
  if (tall < height * 0.03 || wide < width * 0.05) return null;

  let outside = 0;
  let dark = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (y >= down.from && y < down.to && x >= across.from && x < across.to) continue;
      outside += 1;
      dark += Number(light(x, y) < 90);
    }
  }
  if (outside < width * height * 0.02 || dark < outside * 0.85) return null;
  return { left: across.from / width, top: down.from / height, right: across.to / width, bottom: down.to / height };
}

/** How many whole rows of a page that is still coming are there. A JPEG shows the rest as one even grey, and it comes from left to right. */
export function rowsHere(pixels: Uint8ClampedArray, width: number, height: number): number {
  let rows = height;
  while (rows > 0) {
    const end = pixels.subarray((rows * width - Math.ceil(width / 40)) * 4, rows * width * 4);
    if (!end.every((value, at) => at % 4 === 3 || Math.abs(value - 128) <= 1)) break;
    rows -= 1;
  }
  return rows;
}

/** Whether a sheet of paper has gone by and at least `after` rows of nothing but dark have come since. */
export function paperEnded(pixels: Uint8ClampedArray, width: number, rows: number, after: number): boolean {
  const bright = (y: number) => {
    let found = 0;
    for (let at = y * width * 4; at < (y + 1) * width * 4; at += 4) found += Number(pixels[at] * 0.3 + pixels[at + 1] * 0.59 + pixels[at + 2] * 0.11 > 110);
    return found;
  };
  const from = rows - after;
  if (from < after / 2) return false;
  for (let y = from; y < rows; y += 1) if (bright(y) > width * 0.04) return false;
  let paper = 0;
  for (let y = 0; y < from; y += 1) paper += Number(bright(y) > width * 0.1);
  return paper >= after / 2;
}

/** Draws a picture turned and cut, no larger than `largest` on its longer side. */
export function draw(picture: Drawable, { turn, cut }: PictureEdit, largest = Infinity): HTMLCanvasElement {
  const lying = turn % 180 !== 0;
  const wide = lying ? picture.height : picture.width;
  const tall = lying ? picture.width : picture.height;
  const width = Math.max(1, Math.round(wide * (cut.right - cut.left)));
  const height = Math.max(1, Math.round(tall * (cut.bottom - cut.top)));
  const scale = Math.min(1, largest / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext("2d")!;
  pen.scale(scale, scale);
  pen.translate(wide / 2 - Math.round(wide * cut.left), tall / 2 - Math.round(tall * cut.top));
  pen.rotate((turn * Math.PI) / 180);
  pen.drawImage(picture, -picture.width / 2, -picture.height / 2);
  return canvas;
}

export async function loadPicture(url: string): Promise<{ picture: ImageBitmap; file: Blob }> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("The picture could not be read.");
  const file = await answer.blob();
  return { picture: await createImageBitmap(file), file };
}

const pixelsOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;

/** The part of a scan to keep: the sheet of paper when `fit` is wanted, and never what did not come. */
export function paperIn(picture: Drawable, fit: boolean): Cut {
  const small = draw(picture, UNCHANGED, 600);
  const { width, height } = small;
  const pixels = pixelsOf(small);
  const rows = rowsHere(pixels, width, height) || height;
  const share = rows / height;
  const cut = (fit && findPaper(pixels.subarray(0, rows * width * 4), width, rows)) || WHOLE;
  return { ...cut, top: cut.top * share, bottom: cut.bottom * share };
}

/** A page as far as it has come. Nothing when there is too little of it to show. */
export async function comingPage(url: string, dpi: number): Promise<{ canvas: HTMLCanvasElement; share: number; ended: boolean } | null> {
  const answer = await fetch(url, { cache: "no-store" });
  // A JPEG without its end is refused, so it gets one.
  const file = new Blob([await answer.arrayBuffer(), new Uint8Array([0xff, 0xd9])], { type: "image/jpeg" });
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) return null;
  const canvas = draw(picture, UNCHANGED, 900);
  const perInch = (dpi * canvas.height) / picture.height;
  picture.close();
  const pixels = pixelsOf(canvas);
  const rows = rowsHere(pixels, canvas.width, canvas.height);
  if (!rows) return null;
  // Two centimetres of nothing after the paper.
  const ended = paperEnded(pixels, canvas.width, rows, Math.round(perInch * 0.8));
  const shown = document.createElement("canvas");
  shown.width = canvas.width;
  shown.height = canvas.height;
  shown.getContext("2d")!.drawImage(canvas, 0, 0, canvas.width, rows, 0, 0, canvas.width, rows);
  return { canvas: shown, share: rows / canvas.height, ended };
}

export async function encode(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png"): Promise<Uint8Array> {
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92));
  if (!file) throw new Error("The picture is too large to save.");
  return new Uint8Array(await file.arrayBuffer());
}
