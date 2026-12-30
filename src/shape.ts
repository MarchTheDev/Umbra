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

/** The numbers that bring the unit square onto a quadrilateral (Heckbert's square to quad). */
function squareToQuad([a, b, c, d]: Corners) {
  const [dx1, dx2, dx3] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x];
  const [dy1, dy2, dy3] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
  const whole = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / whole;
  const h = (dx1 * dy3 - dx3 * dy1) / whole;
  const [ax, bx] = [b.x - a.x + g * b.x, d.x - a.x + h * d.x];
  const [ay, by] = [b.y - a.y + g * b.y, d.y - a.y + h * d.y];
  return { ax, bx, ay, by, g, h };
}

/** Gives for each place in the unit square the place in the quadrilateral. */
export function projection(corners: Corners): (u: number, v: number) => Point {
  const { ax, bx, ay, by, g, h } = squareToQuad(corners);
  const [a] = corners;
  return (u, v) => {
    const far = g * u + h * v + 1;
    return { x: (ax * u + bx * v + a.x) / far, y: (ay * u + by * v + a.y) / far };
  };
}

/** The same for the style sheet, for something `width` wide and `height` high that turns about its top left. */
export function matrix3d(corners: Corners, width: number, height: number): string {
  const { ax, bx, ay, by, g, h } = squareToQuad(corners);
  const [a] = corners;
  return `matrix3d(${[ax, (ay * height) / width, 0, g / width, (bx * width) / height, by, 0, h / height, 0, 0, 1, 0, a.x * width, a.y * height, 0, 1].map((value) => value.toFixed(9)).join(",")})`;
}

/** How a picture lies askew in its frame. */
export interface Tilt {
  /** Degrees clockwise. */
  angle: number;
  /** Which side is nearer, from -100 for the left to 100 for the right. */
  side: number;
  /** The same from the top to the bottom. */
  front: number;
}

export const LEVEL: Tilt = { angle: 0, side: 0, front: 0 };
export const isLevel = ({ angle, side, front }: Tilt) => !angle && !side && !front;

/** A quarter turn clockwise takes the near side along. */
export const turnedTilt = ({ angle, side, front }: Tilt): Tilt => ({ angle, side: front ? -front : 0, front: side });

/** Tilts a picture of this size so that all of it stays in its frame, which keeps its size. */
export function tilting({ angle, side, front }: Tilt, width: number, height: number) {
  const long = Math.max(width, height);
  const [wide, tall] = [width / long, height / long];
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const [across, down] = [side * 0.005, front * 0.005];
  const seen = ({ x, y }: Point): Point => {
    const [px, py] = [(x - 0.5) * wide, (y - 0.5) * tall];
    const [rx, ry] = [px * cos - py * sin, px * sin + py * cos];
    const far = 1 - across * rx - down * ry;
    return { x: rx / far, y: ry / far };
  };
  const box = around(WHOLE.map(seen) as Corners);
  const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
  const scale = Math.min(wide / (box.right - box.left), tall / (box.bottom - box.top));
  return {
    /** How much smaller the picture became to fit. */
    scale,
    /** Where a place of the picture is in the frame. */
    to: (point: Point): Point => {
      const { x, y } = seen(point);
      return { x: ((x - middle.x) * scale) / wide + 0.5, y: ((y - middle.y) * scale) / tall + 0.5 };
    },
    /** Which place of the picture is there in the frame. It can lie outside the picture. */
    from: ({ x, y }: Point): Point => {
      const [sx, sy] = [((x - 0.5) * wide) / scale + middle.x, ((y - 0.5) * tall) / scale + middle.y];
      const far = 1 / (1 + across * sx + down * sy);
      const [rx, ry] = [sx * far, sy * far];
      return { x: (rx * cos + ry * sin) / wide + 0.5, y: (ry * cos - rx * sin) / tall + 0.5 };
    },
  };
}

/** Takes the part that is kept along with what it shows, when the tilt changes. */
export function followed(corners: Corners, before: Tilt, after: Tilt, width: number, height: number): Corners {
  if (isWhole(corners)) return corners;
  const [was, will] = [tilting(before, width, height), tilting(after, width, height)];
  const middle = { x: corners.reduce((sum, { x }) => sum + x / 4, 0), y: corners.reduce((sum, { y }) => sum + y / 4, 0) };
  const shown = was.from(middle);
  const next = will.to(shown);
  // How large a small piece of the picture is there.
  const size = (to: (point: Point) => Point) => {
    const [a, b, c] = [shown, { x: shown.x + 0.001, y: shown.y }, { x: shown.x, y: shown.y + 0.001 }].map(to);
    return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  };
  const scale = Math.sqrt(size(will.to) / size(was.to));
  return corners.map(({ x, y }) => ({ x: next.x + (x - middle.x) * scale, y: next.y + (y - middle.y) * scale })) as Corners;
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Fills a picture of the given size with what lies between the corners, made straight. Around the picture it is white. */
export function straightened(from: Pixels, corners: Corners, into: Pixels) {
  const place = projection(corners);
  const [source, target] = [from.data, into.data];
  for (let y = 0; y < into.height; y += 1) {
    for (let x = 0; x < into.width; x += 1) {
      const at = place((x + 0.5) / into.width, (y + 0.5) / into.height);
      const to = (y * into.width + x) * 4;
      if (at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1) {
        target.fill(255, to, to + 4);
        continue;
      }
      const [sx, sy] = [between(at.x * from.width - 0.5, 0, from.width - 1), between(at.y * from.height - 0.5, 0, from.height - 1)];
      const [left, top] = [Math.floor(sx), Math.floor(sy)];
      const [across, down] = [sx - left, sy - top];
      const one = (top * from.width + left) * 4;
      const right = left + 1 < from.width ? 4 : 0;
      const below = top + 1 < from.height ? from.width * 4 : 0;
      for (let part = 0; part < 4; part += 1) {
        const upper = source[one + part] * (1 - across) + source[one + right + part] * across;
        const lower = source[one + below + part] * (1 - across) + source[one + below + right + part] * across;
        target[to + part] = upper * (1 - down) + lower * down;
      }
    }
  }
}
