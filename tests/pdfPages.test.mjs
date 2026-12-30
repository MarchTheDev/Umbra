import { PDFDocument } from "@cantoo/pdf-lib";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPictures, merged, withPages } from "../src/pdfPages.ts";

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
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
  const made = await PDFDocument.load(await fromPictures([{ bytes: png, type: "image/png", dpi: 2 }]));
  assert.deepEqual([made.getPage(0).getWidth(), made.getPage(0).getHeight()], [36, 36]);
});

test("a damaged PDF gives a clear problem", async () => {
  await assert.rejects(withPages(new Uint8Array([1, 2, 3]), []), /damaged/);
});
