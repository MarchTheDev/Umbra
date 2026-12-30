import assert from "node:assert/strict";
import { test } from "node:test";
import { isWindows } from "../src/windowChrome.ts";

test("only Windows gets the app's own window buttons", () => {
  assert.equal(isWindows("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"), true);
  assert.equal(isWindows("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15"), false);
});
