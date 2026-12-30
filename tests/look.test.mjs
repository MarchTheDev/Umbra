import assert from "node:assert/strict";
import { test } from "node:test";
import { readLook } from "../src/look.ts";

test("a look that is missing or damaged is the usual one", () => {
  const usual = { theme: "system", size: 100 };
  for (const text of [null, "{", "{}", "[]", '{"theme":"pink","size":7}']) assert.deepEqual(readLook(text), usual);
  assert.deepEqual(readLook('{"theme":"dark","size":125}'), { theme: "dark", size: 125 });
});
