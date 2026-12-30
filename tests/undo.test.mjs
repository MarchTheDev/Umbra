import assert from "node:assert/strict";
import { test } from "node:test";
import { Past } from "../src/undo.ts";

test("states come back one by one, and a drag at once", () => {
  const past = new Past();
  past.keep(1, undefined, 0);
  past.keep(2, "cut", 1000);
  past.keep(3, "cut", 1200);
  past.keep(4, "cut", 1800);
  past.keep(5, "cut", 3000);
  assert.deepEqual([past.back(), past.back(), past.back(), past.back()], [5, 2, 1, undefined]);
});

test("a page scanned later stays when an older state comes back", () => {
  const past = new Past();
  past.keep(["one", "two"]);
  past.each((pages) => [...pages, "three"]);
  assert.deepEqual(past.back(), ["one", "two", "three"]);
});
