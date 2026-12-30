import assert from "node:assert/strict";
import { test } from "node:test";
import { findPaper, paperEnded, rowsHere, turned, UNCHANGED } from "../src/pictures.ts";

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

test("four turns bring the cut back", () => {
  const edit = { turn: 0, cut: { left: 0.5, top: 0, right: 1, bottom: 0.25 } };
  assert.deepEqual(turned(edit), { turn: 90, cut: { left: 0.75, top: 0.5, right: 1, bottom: 1 } });
  assert.deepEqual(turned(turned(turned(turned(edit)))), edit);
  assert.deepEqual(turned(UNCHANGED).cut, UNCHANGED.cut);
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
