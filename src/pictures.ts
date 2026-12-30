import { applyFilters, isPlain, NO_FILTERS, type Filters } from "./filters.ts";
import { around, boxed, followed, isLevel, isSound, isUpright, isWhole, LEVEL, straightened, tilting, turnedCorners, turnedTilt, WHOLE, type Box, type Corners, type Tilt } from "./shape.ts";

export interface PictureEdit {
  /** Degrees clockwise: 0, 90, 180 or 270. */
  turn: number;
  /** How it is laid level after that. */
  tilt: Tilt;
  /** The part that is kept, as it lies after both. */
  corners: Corners;
  filters: Filters;
}

export type Drawable = ImageBitmap | HTMLCanvasElement;

export const UNCHANGED: PictureEdit = { turn: 0, tilt: LEVEL, corners: WHOLE, filters: NO_FILTERS };
export const isUnchanged = ({ turn, tilt, corners, filters }: PictureEdit) => !turn && isLevel(tilt) && isWhole(corners) && isPlain(filters);
/** Whether it is only turned by quarters and cut, which leaves what is on a PDF page as it is. */
export const isOnlyCut = ({ tilt, corners, filters }: PictureEdit) => isLevel(tilt) && isUpright(corners) && isPlain(filters);

/** A quarter turn clockwise. The same part of the picture is kept. */
export function turned(edit: PictureEdit): PictureEdit {
  return { ...edit, turn: (edit.turn + 90) % 360, tilt: turnedTilt(edit.tilt), corners: turnedCorners(edit.corners) };
}

/** Lays it level another way. The same part of the picture is kept. */
export function tilted(edit: PictureEdit, tilt: Tilt, { width, height }: { width: number; height: number }): PictureEdit {
  const [wide, tall] = edit.turn % 180 ? [height, width] : [width, height];
  return { ...edit, tilt, corners: followed(edit.corners, edit.tilt, tilt, wide, tall) };
}

/**
 * Finds a sheet of paper that is smaller than the scan. Many scanners show what is around the paper as dark, so the
 * sheet is where most of a line is bright. Nothing when the paper fills the scan or its edges can't be told.
 */
export function findPaper(pixels: Uint8ClampedArray, width: number, height: number): Box | null {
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

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** The line most of these points lie on, as `across = start + slope * along`. Nothing when they lie on none. */
function lineThrough(points: { along: number; across: number }[], loose: number): { start: number; slope: number } | null {
  if (points.length < 8) return null;
  const half = Math.floor(points.length / 2);
  const slope = middle(points.slice(0, half).map((point, at) => (points[at + half].across - point.across) / (points[at + half].along - point.along)));
  const start = middle(points.map(({ along, across }) => across - slope * along));
  const near = points.filter(({ along, across }) => Math.abs(start + slope * along - across) <= loose).length;
  return near >= points.length * 0.6 ? { start, slope } : null;
}

/** The corners of a sheet found by `findPaper`. A sheet that went through askew has sides that lean. */
export function findCorners(pixels: Uint8ClampedArray, width: number, height: number): Corners | null {
  const box = findPaper(pixels, width, height);
  if (!box) return null;
  const bright = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return pixels[at] * 0.3 + pixels[at + 1] * 0.59 + pixels[at + 2] * 0.11 > 110;
  };
  /** Follows one side: where the paper begins on every line through the middle of it. */
  const side = (upright: boolean, first: boolean) => {
    const [low, high] = upright ? [box.top * height, box.bottom * height] : [box.left * width, box.right * width];
    const [near, far] = upright ? [box.left * width, box.right * width] : [box.top * height, box.bottom * height];
    const end = upright ? width : height;
    const reach = (far - near) * 0.3;
    const points: { along: number; across: number }[] = [];
    for (let along = Math.ceil(low + (high - low) * 0.12); along < low + (high - low) * 0.88; along += 1) {
      const on = (across: number) => (upright ? bright(across, along) : bright(along, across));
      const step = first ? 1 : -1;
      const from = Math.round(first ? Math.max(0, near - reach) : Math.min(end - 1, far - 1 + reach));
      const to = Math.round(first ? near + reach : far - 1 - reach);
      for (let across = from; first ? across < to : across > to; across += step) {
        if (!on(across) || !on(across + step) || !on(across + 2 * step)) continue;
        points.push({ along, across: first ? across : across + 1 });
        break;
      }
    }
    return lineThrough(points, Math.max(1.5, end * 0.004));
  };
  const [left, right, top, bottom] = [side(true, true), side(true, false), side(false, true), side(false, false)];
  const straight = boxed(box);
  if (!left || !right || !top || !bottom) return straight;
  if ([left, right, top, bottom].every(({ slope }) => Math.abs(slope) < 0.004)) return straight;
  const meet = (upright: typeof left, level: typeof top) => {
    const x = (upright.start + upright.slope * level.start) / (1 - upright.slope * level.slope);
    const share = (value: number) => Math.max(0, Math.min(1, value));
    return { x: share(x / width), y: share((level.start + level.slope * x) / height) };
  };
  const corners: Corners = [meet(left, top), meet(right, top), meet(right, bottom), meet(left, bottom)];
  // A little inwards, so that no dark line stays at the edges.
  const [x, y] = [corners.reduce((sum, corner) => sum + corner.x / 4, 0), corners.reduce((sum, corner) => sum + corner.y / 4, 0)];
  return isSound(corners) ? (corners.map((corner) => ({ x: corner.x + (x - corner.x) * 0.006, y: corner.y + (y - corner.y) * 0.006 })) as Corners) : straight;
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

/** Draws a picture turned, laid level, cut, made straight and filtered, no larger than `largest` on its longer side. */
export function draw(picture: Drawable, edit: PictureEdit, largest = Infinity): HTMLCanvasElement {
  const canvas = isLevel(edit.tilt) ? cut(picture, edit, largest) : levelled(picture, edit, largest);
  if (!isPlain(edit.filters)) {
    const pen = canvas.getContext("2d")!;
    const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
    applyFilters(pixels.data, canvas.width, canvas.height, edit.filters);
    pen.putImageData(pixels, 0, 0);
  }
  return canvas;
}

function cut(picture: Drawable, { turn, corners }: PictureEdit, largest: number): HTMLCanvasElement {
  const lying = turn % 180 !== 0;
  const wide = lying ? picture.height : picture.width;
  const tall = lying ? picture.width : picture.height;
  const box = around(corners);
  const width = Math.max(1, Math.round(wide * (box.right - box.left)));
  const height = Math.max(1, Math.round(tall * (box.bottom - box.top)));
  const scale = Math.min(1, largest / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.scale(scale, scale);
  pen.translate(wide / 2 - Math.round(wide * box.left), tall / 2 - Math.round(tall * box.top));
  pen.rotate((turn * Math.PI) / 180);
  pen.drawImage(picture, -picture.width / 2, -picture.height / 2);
  if (isUpright(corners)) return canvas;
  const inside = corners.map(({ x, y }) => ({ x: (x - box.left) / (box.right - box.left), y: (y - box.top) / (box.bottom - box.top) })) as Corners;
  return straight(canvas, inside, sizeOf(inside, canvas.width, canvas.height));
}

/** The same for a picture that lies askew. The corners lead back to places of the picture itself, so it is drawn anew only once. */
function levelled(picture: Drawable, edit: PictureEdit, largest: number): HTMLCanvasElement {
  const [wide, tall] = edit.turn % 180 ? [picture.height, picture.width] : [picture.width, picture.height];
  const { from, scale } = tilting(edit.tilt, wide, tall);
  const [width, height] = sizeOf(edit.corners, wide / scale, tall / scale);
  const smaller = Math.min(1, largest / Math.max(width, height));
  const whole = cut(picture, { ...edit, corners: WHOLE }, Math.max(wide, tall) * smaller);
  return straight(whole, edit.corners.map(from) as Corners, [width * smaller, height * smaller]);
}

/** How large the part between the corners is once it is straight. */
function sizeOf(corners: Corners, width: number, height: number): [width: number, height: number] {
  const length = (from: number, to: number) => Math.hypot((corners[from].x - corners[to].x) * width, (corners[from].y - corners[to].y) * height);
  return [Math.max(length(0, 1), length(3, 2)), Math.max(length(0, 3), length(1, 2))];
}

/** Makes the part between leaning corners a rectangle. */
function straight(canvas: HTMLCanvasElement, corners: Corners, [width, height]: [number, number]): HTMLCanvasElement {
  const made = document.createElement("canvas");
  made.width = Math.max(1, Math.round(width));
  made.height = Math.max(1, Math.round(height));
  const pen = made.getContext("2d")!;
  const pixels = pen.createImageData(made.width, made.height);
  straightened(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height), corners, pixels);
  pen.putImageData(pixels, 0, 0);
  return made;
}

export async function loadPicture(url: string): Promise<{ picture: ImageBitmap; file: Blob }> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("The picture could not be read.");
  const file = await answer.blob();
  return { picture: await createImageBitmap(file), file };
}

const pixelsOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;

/** The part of a scan to keep: the sheet of paper when `fit` is wanted, and never what did not come. */
export function paperIn(picture: Drawable, fit: boolean): Corners {
  const small = draw(picture, UNCHANGED, 900);
  const { width, height } = small;
  const pixels = pixelsOf(small);
  const rows = rowsHere(pixels, width, height) || height;
  const share = rows / height;
  const corners = (fit && findCorners(pixels.subarray(0, rows * width * 4), width, rows)) || WHOLE;
  return corners.map(({ x, y }) => ({ x, y: y * share })) as Corners;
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

export async function encode(canvas: HTMLCanvasElement, type: "image/jpeg" | "image/png", quality = 0.92): Promise<Uint8Array> {
  if (type === "image/jpeg") {
    // A JPEG has no see-through parts: they would turn black.
    const pen = canvas.getContext("2d")!;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalCompositeOperation = "destination-over";
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  if (!file) throw new Error("The picture is too large to save.");
  return new Uint8Array(await file.arrayBuffer());
}
