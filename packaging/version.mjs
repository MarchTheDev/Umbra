#!/usr/bin/env node
// Writes the label in VERSION, padded to three numbers, into the files whose tools insist on that form.
// To change the version: edit VERSION, then run `node packaging/version.mjs`.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

/** Each file that repeats the version, with a pattern for every place it does. */
export const COPIES = [
  ["package.json", [/^(  "version": ")[^"]*(")/m]],
  ["package-lock.json", [/^(  "version": ")[^"]*(")/m, /^(      "name": "umbra",\n      "version": ")[^"]*(")/m]],
  ["src-tauri/Cargo.toml", [/^(version = ")[^"]*(")/m]],
  ["src-tauri/Cargo.lock", [/^(name = "umbra"\nversion = ")[^"]*(")/m]],
];

export function toSemver(label) {
  if (!/^\d+\.\d+(\.\d+)?$/.test(label)) throw new Error(`VERSION must look like 1.0 or 1.0.1, not "${label}"`);
  return label.split(".").length === 2 ? `${label}.0` : label;
}

export function stamp(text, patterns, semver) {
  return patterns.reduce((result, pattern) => {
    if (!pattern.test(result)) throw new Error(`No version found with ${pattern}`);
    return result.replace(pattern, `$1${semver}$2`);
  }, text);
}

export const readRepoFile = (file) => readFileSync(new URL(file, root), "utf8").replaceAll("\r\n", "\n");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const semver = toSemver(readRepoFile("VERSION").trim());
  for (const [file, patterns] of COPIES) {
    writeFileSync(new URL(file, root), stamp(readRepoFile(file), patterns, semver));
  }
}
