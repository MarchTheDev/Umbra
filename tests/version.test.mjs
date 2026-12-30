import assert from "node:assert/strict";
import { test } from "node:test";
import { COPIES, readRepoFile, stamp, toSemver } from "../packaging/version.mjs";

test("a label of two numbers is padded for npm and Cargo", () => {
  assert.equal(toSemver("1.0"), "1.0.0");
  assert.equal(toSemver("1.0.1"), "1.0.1");
  assert.throws(() => toSemver("v1.0"));
});

test("every copy of the version matches VERSION", () => {
  const semver = toSemver(readRepoFile("VERSION").trim());
  for (const [file, patterns] of COPIES) {
    const text = readRepoFile(file);
    assert.equal(stamp(text, patterns, semver), text, `${file} is out of date: run node packaging/version.mjs`);
  }
});
