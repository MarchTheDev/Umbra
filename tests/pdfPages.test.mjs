import { PDFDocument } from "@cantoo/pdf-lib";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPictures, merged, withEdits, withPages } from "../src/pdfPages.ts";
import { boxed, WHOLE } from "../src/shape.ts";

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));

/** A PDF whose pages can be told apart by their width. */
async function pdf(...widths) {
  const made = await PDFDocument.create();
  for (const width of widths) made.addPage([width, 100]);
  return made.save();
}
const pages = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((page) => [page.getWidth(), page.getRotation().angle]);

test("pages are put in order, turned and taken out", async () => {
  const bytes = await withPages(await pdf(10, 20, 30), [{ from: 2, turn: 90 }, { from: 0, turn: 0 }]);
  assert.deepEqual(await pages(bytes), [[30, 90], [10, 0]]);
});

test("turning adds to the turn a page already has", async () => {
  const once = await withPages(await pdf(10, 20), [{ from: 0, turn: 270 }, { from: 1, turn: 0 }]);
  assert.deepEqual(await pages(await withPages(once, [{ from: 0, turn: 180 }, { from: 1, turn: 90 }])), [[10, 90], [20, 90]]);
});

test("files are merged one after the other", async () => {
  assert.deepEqual(await pages(await merged([await pdf(10, 20), await pdf(30)])), [[10, 0], [20, 0], [30, 0]]);
});

test("a scan keeps the size it has on paper", async () => {
  const made = await PDFDocument.load(await fromPictures([{ bytes: PNG, type: "image/png", dpi: 2 }]));
  assert.deepEqual([made.getPage(0).getWidth(), made.getPage(0).getHeight()], [36, 36]);
});

test("a page is cut where it is seen, also when it is turned", async () => {
  const corners = boxed({ left: 0, top: 0, right: 0.5, bottom: 0.25 });
  const cut = async (turn) => {
    const { x, y, width, height } = (await PDFDocument.load(await withEdits(await pdf(200), [{ index: 0, turn, corners }]))).getPage(0).getCropBox();
    return [x, y, width, height];
  };
  assert.deepEqual(await cut(0), [0, 75, 100, 25]);
  // Turned clockwise, the top left of the screen is the bottom left of the paper.
  assert.deepEqual(await cut(90), [0, 0, 50, 50]);
  assert.deepEqual(await cut(180), [100, 0, 100, 25]);
  assert.deepEqual(await cut(270), [150, 50, 50, 50]);
});

test("a page becomes a picture and the others stay", async () => {
  const picture = { bytes: PNG, type: "image/png", dpi: 1 };
  assert.deepEqual(await pages(await withEdits(await pdf(10, 20, 30), [{ index: 1, picture }, { index: 2, turn: 90, corners: WHOLE }])), [[10, 0], [72, 0], [30, 90]]);
});

test("a damaged PDF gives a clear problem", async () => {
  await assert.rejects(withPages(new Uint8Array([1, 2, 3]), []), /damaged/);
});
