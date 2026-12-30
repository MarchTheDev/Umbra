export type Filter = "none" | "document" | "grey" | "black";

export interface Filters {
  filter: Filter;
  /** From -100 to 100. */
  brightness: number;
  contrast: number;
}

export const NO_FILTERS: Filters = { filter: "none", brightness: 0, contrast: 0 };
export const isPlain = ({ filter, brightness, contrast }: Filters) => filter === "none" && !brightness && !contrast;

/** Pieces the paper is measured in, on the longer side. */
const PIECES = 48;

/** How bright the paper is in every piece of the picture, for each colour. Shadows and yellowed paper show up here. */
function paperLight(data: Uint8ClampedArray, width: number, height: number) {
  const size = Math.max(4, Math.ceil(Math.max(width, height) / PIECES));
  const [across, down] = [Math.ceil(width / size), Math.ceil(height / size)];
  const step = Math.max(1, Math.floor(size / 12));
  let light = new Float32Array(across * down * 3);
  for (let row = 0; row < down; row += 1) {
    for (let column = 0; column < across; column += 1) {
      for (let part = 0; part < 3; part += 1) {
        const found: number[] = [];
        for (let y = row * size; y < Math.min(height, (row + 1) * size); y += step) {
          for (let x = column * size; x < Math.min(width, (column + 1) * size); x += step) found.push(data[(y * width + x) * 4 + part]);
        }
        found.sort((a, b) => a - b);
        light[(row * across + column) * 3 + part] = found[Math.floor(found.length * 0.85)];
      }
    }
  }
  // A piece full of ink takes the light of its neighbours; then all of it is smoothed.
  const spread = (pick: (near: number[]) => number) => {
    const next = new Float32Array(light.length);
    for (let row = 0; row < down; row += 1) {
      for (let column = 0; column < across; column += 1) {
        for (let part = 0; part < 3; part += 1) {
          const near: number[] = [];
          for (let y = Math.max(0, row - 1); y <= Math.min(down - 1, row + 1); y += 1) {
            for (let x = Math.max(0, column - 1); x <= Math.min(across - 1, column + 1); x += 1) near.push(light[(y * across + x) * 3 + part]);
          }
          next[(row * across + column) * 3 + part] = pick(near);
        }
      }
    }
    light = next;
  };
  spread((near) => Math.max(...near));
  spread((near) => near.reduce((sum, value) => sum + value, 0) / near.length);
  return (x: number, y: number, part: number) => {
    const [px, py] = [Math.max(0, Math.min(across - 1, (x + 0.5) / size - 0.5)), Math.max(0, Math.min(down - 1, (y + 0.5) / size - 0.5))];
    const [left, top] = [Math.floor(px), Math.floor(py)];
    const [right, below] = [Math.min(across - 1, left + 1), Math.min(down - 1, top + 1)];
    const [dx, dy] = [px - left, py - top];
    const at = (column: number, row: number) => light[(row * across + column) * 3 + part];
    return (at(left, top) * (1 - dx) + at(right, top) * dx) * (1 - dy) + (at(left, below) * (1 - dx) + at(right, below) * dx) * dy;
  };
}

/** Changes the pixels in place. */
export function applyFilters(data: Uint8ClampedArray, width: number, height: number, { filter, brightness, contrast }: Filters) {
  const strength = contrast >= 0 ? 1 + contrast / 50 : 1 + contrast / 125;
  const tone = Uint8ClampedArray.from({ length: 256 }, (_, value) => (value - 128) * strength + 128 + brightness);
  const paper = filter === "document" || filter === "black" ? paperLight(data, width, height) : null;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (paper) {
        for (let part = 0; part < 3; part += 1) {
          // Paper becomes white and ink darker. What is really dark stays so.
          const share = data[at + part] / Math.max(90, paper(x, y, part));
          data[at + part] = (share - 0.12) * 310;
        }
      }
      if (filter === "grey" || filter === "black") {
        const grey = data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
        data[at] = data[at + 1] = data[at + 2] = grey;
      }
      for (let part = 0; part < 3; part += 1) data[at + part] = tone[data[at + part]];
      if (filter === "black") data[at] = data[at + 1] = data[at + 2] = data[at] > 165 ? 255 : 0;
    }
  }
}
