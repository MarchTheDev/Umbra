import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFilters, NO_FILTERS } from "../src/filters.ts";
import { findCorners, findPaper, paperEnded, rowsHere, tilted, turned, UNCHANGED } from "../src/pictures.ts";
import { boxed, isLevel, isUpright, LEVEL, projection, pulled, straightened, tilting, WHOLE } from "../src/shape.ts";

/** A scan as it comes from a feeder: dark, with bright parts given as [left, top, right, bottom]. */
function scan(width, height, bright, around = 34, paper = 245) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const on = bright.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom);
      pixels.fill(on ? paper : around, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return pixels;
}
const found = (...args) => {
  const [width, height] = args;
  const cut = findPaper(scan(...args), width, height);
  return cut && [cut.left * width, cut.top * height, cut.right * width, cut.bottom * height].map(Math.round);
};

test("a small sheet is found in the dark around it", () => {
  assert.deepEqual(found(200, 300, [[110, 0, 200, 150]]), [110, 0, 200, 150]);
});

test("a flap and a thin bright streak are not part of the sheet", () => {
  assert.deepEqual(found(200, 300, [[110, 0, 200, 150], [90, 120, 110, 130], [40, 0, 41, 300]]), [110, 0, 200, 150]);
});

test("a full page is left as it is", () => {
  assert.equal(found(200, 300, [[0, 0, 200, 300]]), null);
});

test("paper on white, and an empty scan, are left as they are", () => {
  assert.equal(found(200, 300, [[50, 50, 100, 100]], 235), null);
  assert.equal(found(200, 300, []), null);
});

test("four turns bring the corners back", () => {
  const edit = { ...UNCHANGED, corners: boxed({ left: 0.5, top: 0, right: 1, bottom: 0.25 }) };
  assert.deepEqual(turned(edit), { ...edit, turn: 90, corners: boxed({ left: 0.75, top: 0.5, right: 1, bottom: 1 }) });
  assert.deepEqual(turned(turned(turned(turned(edit)))), edit);
  assert.deepEqual(turned(UNCHANGED).corners, WHOLE);
});

/** A sheet that leans, bright between its corners. */
function leaning(width, height, corners) {
  const inside = (x, y) => corners.every(([ax, ay], at) => {
    const [bx, by] = corners[(at + 1) % 4];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
  });
  const pixels = scan(width, height, []);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (inside(x + 0.5, y + 0.5)) pixels.fill(245, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return pixels;
}

test("a sheet that went through askew keeps its own corners", () => {
  const corners = [[60, 30], [300, 48], [285, 330], [45, 310]];
  const found = findCorners(leaning(400, 500, corners), 400, 500);
  found.forEach(({ x, y }, at) => assert.ok(Math.hypot(x * 400 - corners[at][0], y * 500 - corners[at][1]) < 3, `corner ${at}: ${x * 400}, ${y * 500}`));
});

test("a sheet that lies straight keeps upright sides", () => {
  assert.deepEqual(findCorners(scan(200, 300, [[110, 0, 200, 150]]), 200, 300), boxed({ left: 0.55, top: 0, right: 1, bottom: 0.5 }));
});

test("corners move alone, sides together, and none past another", () => {
  const box = boxed({ left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 });
  const near = (one, other) => one.forEach(({ x, y }, at) => assert.ok(Math.hypot(x - other[at].x, y - other[at].y) < 1e-9));
  near(pulled(box, [0], 0.1, -0.1), [{ x: 0.3, y: 0.1 }, ...box.slice(1)]);
  near(pulled(box, [0, 3], -0.5, 0), boxed({ left: 0, top: 0.2, right: 0.8, bottom: 0.8 }));
  assert.deepEqual(pulled(box, [0], 0.7, 0.7), box);
});

test("what lies between leaning corners is made straight", () => {
  const corners = [[60, 30], [300, 48], [285, 330], [45, 310]];
  const place = projection(corners.map(([x, y]) => ({ x, y })));
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], at) => assert.ok(Math.hypot(place(u, v).x - corners[at][0], place(u, v).y - corners[at][1]) < 1e-6));
  const made = { data: new Uint8ClampedArray(100 * 120 * 4), width: 100, height: 120 };
  straightened({ data: leaning(400, 500, corners), width: 400, height: 500 }, corners.map(([x, y]) => ({ x: x / 400, y: y / 500 })), made);
  const dark = made.data.filter((value, at) => at % 4 === 0 && value < 200).length;
  assert.ok(dark < 100 * 120 * 0.01, `${dark} dark pixels`);
});

test("filters whiten paper that lies in shadow and keep the ink", () => {
  const [width, height] = [200, 200];
  const pixels = scan(width, height, [], 0);
  // Paper that gets darker to the right, with a line of ink.
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixels.fill((y > 95 && y < 105 ? 0.3 : 1) * (230 - x * 0.5), (y * width + x) * 4, (y * width + x) * 4 + 3);
  const at = (data, x, y) => data[(y * width + x) * 4];
  for (const filter of ["document", "black"]) {
    const data = pixels.slice();
    applyFilters(data, width, height, { ...NO_FILTERS, filter });
    for (const x of [10, 100, 190]) assert.ok(at(data, x, 30) > 235 && at(data, x, 100) < 90, `${filter} at ${x}: ${at(data, x, 30)}, ${at(data, x, 100)}`);
  }
  const lighter = pixels.slice();
  applyFilters(lighter, width, height, { ...NO_FILTERS, brightness: 20 });
  assert.equal(at(lighter, 100, 30), at(pixels, 100, 30) + 20);
});

/** A page of which only some rows have come. */
function partial(width, height, bright, rows) {
  const pixels = scan(width, height, bright);
  for (let at = rows * width * 4; at < pixels.length; at += 1) if (at % 4 !== 3) pixels[at] = 128;
  return pixels;
}

test("the rows that have come are counted", () => {
  assert.equal(rowsHere(partial(200, 300, [[110, 0, 200, 150]], 180), 200, 300), 180);
  const begun = partial(200, 300, [], 181);
  begun.fill(128, 180 * 200 * 4 + 90 * 4, 181 * 200 * 4);
  assert.equal(rowsHere(begun, 200, 300), 180, "a row that has only begun does not count");
  assert.equal(rowsHere(partial(200, 300, [], 0), 200, 300), 0);
  assert.equal(rowsHere(scan(200, 300, [[110, 0, 200, 150]]), 200, 300), 300);
});

test("the paper ends only after enough dark has come behind it", () => {
  const ended = (bright, rows) => paperEnded(scan(200, 300, bright), 200, rows, 20);
  assert.equal(ended([[110, 0, 200, 150]], 165), false);
  assert.equal(ended([[110, 0, 200, 150]], 170), true);
  assert.equal(ended([[110, 0, 200, 150], [40, 0, 41, 300]], 170), true, "a thin streak is not paper");
  assert.equal(ended([], 200), false, "the paper has not come yet");
  assert.equal(ended([[0, 0, 200, 300]], 300), false);
});

const near = (one, other) => assert.ok(Math.hypot(one.x - other.x, one.y - other.y) < 1e-9, `${one.x}, ${one.y} is not ${other.x}, ${other.y}`);

test("a tilted picture stays in its frame, and every place leads back", () => {
  for (const tilt of [LEVEL, { angle: 12, side: 0, front: 0 }, { angle: -45, side: 100, front: -100 }, { angle: 45, side: -100, front: -100 }]) {
    const { to, from } = tilting(tilt, 1000, 1414);
    for (const point of [...WHOLE, { x: 0.3, y: 0.8 }]) {
      const there = to(point);
      assert.ok([there.x, there.y].every((value) => value > -1e-9 && value < 1 + 1e-9));
      near(from(there), point);
    }
    // The corners of the frame can lie beyond the picture, but never beyond where it vanishes.
    WHOLE.forEach((corner) => near(to(from(corner)), corner));
  }
  WHOLE.forEach((corner) => near(tilting(LEVEL, 1000, 1414).to(corner), corner));
});

test("the side that is nearer is larger", () => {
  const { to } = tilting({ angle: 0, side: 50, front: 0 }, 1000, 1000);
  const [a, b, c, d] = WHOLE.map(to);
  assert.ok(c.y - b.y > (d.y - a.y) * 1.25);
});

test("a tilted picture turns as one piece", () => {
  const edit = { ...UNCHANGED, tilt: { angle: 7, side: 30, front: -60 } };
  const next = turned(edit);
  const [before, after] = [tilting(edit.tilt, 1000, 1414), tilting(next.tilt, 1414, 1000)];
  for (const { x, y } of [...WHOLE, { x: 0.2, y: 0.7 }]) {
    const there = before.to({ x, y });
    near(after.to({ x: 1 - y, y: x }), { x: 1 - there.y, y: there.x });
  }
  assert.deepEqual(turned(turned(turned(turned(edit)))), edit);
  assert.ok(isLevel(turned(UNCHANGED).tilt));
});

test("around a tilted picture it is white", () => {
  const black = { data: new Uint8ClampedArray(20 * 20 * 4).fill(0), width: 20, height: 20 };
  const into = { data: new Uint8ClampedArray(20 * 20 * 4), width: 20, height: 20 };
  straightened(black, WHOLE.map(tilting({ angle: 45, side: 0, front: 0 }, 20, 20).from), into);
  assert.equal(into.data[0], 255);
  assert.equal(into.data[(10 * 20 + 10) * 4], 0);
});

test("the part that is kept follows the picture when it is tilted", () => {
  const edit = { ...UNCHANGED, turn: 90, corners: boxed({ left: 0.58, top: 0.01, right: 0.98, bottom: 0.46 }) };
  const size = { width: 1414, height: 1000 };
  const tilt = { angle: 11, side: 37, front: -20 };
  const next = tilted(edit, tilt, size);
  const middle = (corners) => ({ x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 });
  near(middle(next.corners), tilting(tilt, 1000, 1414).to(middle(edit.corners)));
  assert.ok(isUpright(next.corners));
  const back = tilted(next, LEVEL, size);
  back.corners.forEach((corner, at) => assert.ok(Math.hypot(corner.x - edit.corners[at].x, corner.y - edit.corners[at].y) < 1e-6));
  assert.deepEqual(tilted(UNCHANGED, tilt, size).corners, WHOLE);
});
