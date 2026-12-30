/** A point of a picture, as shares of its width and height. */
export interface Point {
  x: number;
  y: number;
}

/** The corners of the part that is kept: top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point];

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const boxed = ({ left, top, right, bottom }: Box): Corners => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
export const WHOLE: Corners = boxed({ left: 0, top: 0, right: 1, bottom: 1 });

export function around(corners: Corners): Box {
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** Whether the sides are upright, so that no straightening is needed. */
export function isUpright([a, b, c, d]: Corners): boolean {
  const same = (one: number, other: number) => Math.abs(one - other) < 0.0005;
  return same(a.y, b.y) && same(b.x, c.x) && same(c.y, d.y) && same(d.x, a.x);
}

export const isWhole = (corners: Corners) => corners.every(({ x, y }, at) => x === WHOLE[at].x && y === WHOLE[at].y);

/** Where corners are after a quarter turn clockwise. */
export function turnedCorners([a, b, c, d]: Corners): Corners {
  const turn = ({ x, y }: Point) => ({ x: 1 - y, y: x });
  return [turn(d), turn(a), turn(b), turn(c)];
}

const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
/** How sharp a corner may get, and how small the part that is kept. */
const LEAST = 0.0004;

/** Whether the corners still go around in order, without a dent. */
export function isSound(corners: Corners): boolean {
  return corners.every((here, at) => {
    const next = corners[(at + 1) % 4];
    const after = corners[(at + 2) % 4];
    return (next.x - here.x) * (after.y - next.y) - (next.y - here.y) * (after.x - next.x) > LEAST;
  });
}

/** Moves some of the corners together, as far as they can go. */
export function pulled(corners: Corners, moving: number[], dx: number, dy: number): Corners {
  const x = between(dx, -Math.min(...moving.map((at) => corners[at].x)), 1 - Math.max(...moving.map((at) => corners[at].x)));
  const y = between(dy, -Math.min(...moving.map((at) => corners[at].y)), 1 - Math.max(...moving.map((at) => corners[at].y)));
  const next = corners.map((corner, at) => (moving.includes(at) ? { x: corner.x + x, y: corner.y + y } : corner)) as Corners;
  return isSound(next) ? next : corners;
}

/** Gives for each place in the unit square the place in the quadrilateral (Heckbert's square to quad). */
export function projection([a, b, c, d]: Corners): (u: number, v: number) => Point {
  const [dx1, dx2, dx3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x];
  const [dy1, dy2, dy3] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
  const whole = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / whole;
  const h = (dx1 * dy3 - dx3 * dy1) / whole;
  const [ax, bx] = [b.x - a.x + g * b.x, d.x - a.x + h * d.x];
  const [ay, by] = [b.y - a.y + g * b.y, d.y - a.y + h * d.y];
  return (u, v) => {
    const far = g * u + h * v + 1;
    return { x: (ax * u + bx * v + a.x) / far, y: (ay * u + by * v + a.y) / far };
  };
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Fills a picture of the given size with what lies between the corners, made straight. */
export function straightened(from: Pixels, corners: Corners, into: Pixels) {
  const place = projection(corners);
  const [source, target] = [from.data, into.data];
  for (let y = 0; y < into.height; y += 1) {
    for (let x = 0; x < into.width; x += 1) {
      const at = place((x + 0.5) / into.width, (y + 0.5) / into.height);
      const [sx, sy] = [between(at.x * from.width - 0.5, 0, from.width - 1), between(at.y * from.height - 0.5, 0, from.height - 1)];
      const [left, top] = [Math.floor(sx), Math.floor(sy)];
      const [across, down] = [sx - left, sy - top];
      const one = (top * from.width + left) * 4;
      const right = left + 1 < from.width ? 4 : 0;
      const below = top + 1 < from.height ? from.width * 4 : 0;
      const to = (y * into.width + x) * 4;
      for (let part = 0; part < 4; part += 1) {
        const upper = source[one + part] * (1 - across) + source[one + right + part] * across;
        const lower = source[one + below + part] * (1 - across) + source[one + below + right + part] * across;
        target[to + part] = upper * (1 - down) + lower * down;
      }
    }
  }
}
