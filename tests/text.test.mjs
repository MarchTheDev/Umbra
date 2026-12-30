import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeText, writeText } from "../src/text.ts";

const bytes = (...values) => new Uint8Array(values);

test("line ends and the starting mark survive an edit", () => {
  const before = bytes(0xef, 0xbb, 0xbf, 0x61, 13, 10, 0x62);
  const file = decodeText(before);
  assert.equal(file.text, "a\nb");
  assert.deepEqual(writeText(file), before);
  assert.deepEqual(writeText(decodeText(bytes(0x61, 10))), bytes(0x61, 10));
});

test("old Windows text is read", () => {
  assert.equal(decodeText(bytes(0x63, 0x61, 0x66, 0xe9)).text, "café");
});
