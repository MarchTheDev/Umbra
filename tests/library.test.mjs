import assert from "node:assert/strict";
import { test } from "node:test";
import { canMoveTo, datedFolder, daysUntil, endingOf, expiryText, isExpiring, kindOf, movedPlace, movesByDate, parentOf, rearranged, shownIn, sizeText, sorted } from "../src/library.ts";

const file = (path, size = 1, modified = 1) => ({ path, folder: false, size, modified });
const folder = (path) => ({ path, folder: true, size: 0, modified: 1 });
const today = new Date(2026, 11, 30, 23, 30);

const library = {
  entries: [folder("House"), folder("Inbox"), folder("House/Old"), file("House/Lease 10.pdf"), file("House/Lease 9.pdf"), file("Inbox/scan.pdf"), file("top.txt")],
  files: {
    "House/Lease 9.pdf": { tags: ["contract", "home"], important: true, expires: "2000-01-02" },
    "Inbox/scan.pdf": { tags: ["contract"], expires: "2000-01-01" },
  },
  order: {},
};
const names = (view, query = "", sort = "name") => shownIn(library, view, query, sort).map((entry) => entry.path);

test("places are split into folder, name and ending", () => {
  assert.equal(parentOf("a/b/c.txt"), "a/b");
  assert.equal(parentOf("c.txt"), "");
  assert.equal(endingOf("Taxes.2025/README"), "");
  assert.equal(kindOf(file("House/Photo.JPG")), "image");
});

test("folders come first and numbers count as numbers", () => {
  assert.deepEqual(names({ kind: "folder", path: "House" }), ["House/Old", "House/Lease 9.pdf", "House/Lease 10.pdf"]);
});

test("the Inbox is not listed among the folders", () => {
  assert.deepEqual(names({ kind: "folder", path: "" }), ["House", "top.txt"]);
});

test("an order made by hand wins, and new files come after it", () => {
  const entries = [file("a"), file("b"), file("c"), folder("d")];
  assert.deepEqual(sorted(entries, "mine", ["c", "a"]).map((entry) => entry.path), ["c", "a", "d", "b"]);
});

test("several tags show only the files that have them all", () => {
  assert.deepEqual(names({ kind: "tags", tags: ["contract"] }), ["House/Lease 9.pdf", "Inbox/scan.pdf"]);
  assert.deepEqual(names({ kind: "tags", tags: ["contract", "home"] }), ["House/Lease 9.pdf"]);
});

test("a search looks through names, folders and tags of the whole library", () => {
  assert.deepEqual(names({ kind: "trash" }, "HOME lease"), ["House/Lease 9.pdf"]);
  assert.deepEqual(names({ kind: "important" }, "scan"), ["Inbox/scan.pdf"]);
});

test("what expires first is listed first", () => {
  assert.deepEqual(names({ kind: "expiring" }), ["Inbox/scan.pdf", "House/Lease 9.pdf"]);
});

test("days are counted by the calendar, not by the hour", () => {
  assert.equal(daysUntil("2026-12-31", today), 1);
  assert.equal(daysUntil("2026-12-30", today), 0);
  assert.equal(daysUntil("2026-12-28", today), -2);
  assert.equal(expiryText(1), "Expires tomorrow");
  assert.equal(expiryText(-2), "Expired 2 days ago");
  assert.equal(isExpiring({ expires: "2027-02-28" }, today), true);
  assert.equal(isExpiring({ expires: "2027-03-01" }, today), false);
});

test("arranging keeps the moved files in their own order", () => {
  assert.deepEqual(rearranged(["a", "b", "c", "d"], ["d", "a"], "c", false), ["b", "a", "d", "c"]);
  assert.deepEqual(rearranged(["a", "b", "c"], ["a"], "c", true), ["b", "c", "a"]);
});

test("a folder can't be moved into itself, nor anything to where it is", () => {
  assert.equal(canMoveTo(["House"], "House/Old"), false);
  assert.equal(canMoveTo(["House/a.txt"], "House"), false);
  assert.equal(canMoveTo(["House/a.txt", "top.txt"], "House"), true);
  assert.equal(canMoveTo(["House"], "Household"), true);
  assert.equal(canMoveTo(["Inbox"], "House"), false);
});

test("a place follows the folder it is in", () => {
  assert.equal(movedPlace("House/Old/a.txt", ["Car", "House"], ["Auto", "Home"]), "Home/Old/a.txt");
  assert.equal(movedPlace("House", ["House"], ["Home"]), "Home");
  assert.equal(movedPlace("Household/a.txt", ["House"], ["Home"]), "Household/a.txt");
});

test("sizes are short", () => {
  assert.deepEqual([0, 1023, 1536, 5_242_880].map(sizeText), ["0 B", "1023 B", "1.5 KB", "5.0 MB"]);
});

test("files directly in a dated folder go to their year and month", () => {
  const time = new Date(2026, 11, 30, 23, 30).getTime();
  assert.equal(datedFolder(time, "year"), "2026");
  assert.equal(datedFolder(new Date(2025, 2, 1).getTime(), "month"), "2025/03 March");
  const snapshot = { entries: [folder("Bills/2025"), file("Bills/a.pdf", 1, time), file("Bills/2025/b.pdf", 1, time), file("c.pdf", 1, time)], dated: { Bills: "month" } };
  assert.deepEqual(movesByDate(snapshot, snapshot.entries.map((entry) => entry.path)), [["Bills/a.pdf", "2026/12 December"]]);
  assert.deepEqual(movesByDate(snapshot, ["c.pdf"]), []);
});
