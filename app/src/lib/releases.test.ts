import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseInline, parseReleases } from "./releases.ts";

const SAMPLE = `# Changelog

Newest first.

## 0.2.0, 2026-12-21

A sentence that says what the version is.

- **A toast.** The rest of the line, with \`code\` in it.
- A bullet with no bold lead.

## 0.1.0, 2026-12-01

First one.
`;

test("a changelog is cut into versions, newest first, each with its sentence and bullets", () => {
  const r = parseReleases(SAMPLE);
  assert.deepEqual(r.map((x) => x.version), ["0.2.0", "0.1.0"]);
  assert.equal(r[0].date, "2026-12-21");
  assert.equal(r[0].summary, "A sentence that says what the version is.");
  assert.deepEqual(r[0].bullets, [{ lead: "A toast.", text: "The rest of the line, with `code` in it." }, { lead: "", text: "A bullet with no bold lead." }]);
  assert.deepEqual(r[1].bullets, []);
  assert.deepEqual(parseReleases(SAMPLE.replace(/\n/g, "\r\n")).map((x) => x.version), ["0.2.0", "0.1.0"], "a file with Windows line ends reads the same");
});

test("a heading that is not a version is skipped and an empty file has no versions", () => {
  assert.deepEqual(parseReleases("## Not a version\n\ntext\n\n## 1.0.0, 2026-01-01\n\nx\n").map((x) => x.version), ["1.0.0"]);
  assert.deepEqual(parseReleases(""), []);
});

test("one line is read as plain words, bold and code, and nothing else is markup", () => {
  assert.deepEqual(parseInline("a **b** and `c` <b>d</b>"), [
    { kind: "text", text: "a " }, { kind: "bold", text: "b" }, { kind: "text", text: " and " }, { kind: "code", text: "c" }, { kind: "text", text: " <b>d</b>" },
  ]);
  assert.deepEqual(parseInline("plain"), [{ kind: "text", text: "plain" }]);
});

test("the real CHANGELOG.md gives every version once, newest first, each with a date and something to say", () => {
  const file = new URL("../../../CHANGELOG.md", import.meta.url);
  const text = fs.readFileSync(file, "utf8");
  const r = parseReleases(text);
  const headings = (text.match(/^## /gm) ?? []).length;
  assert.equal(r.length, headings, "every heading of the file is a version the page can show");
  assert.equal(new Set(r.map((x) => x.version)).size, r.length, "no version is there twice");
  assert.ok(r.every((x) => x.date && (x.summary || x.bullets.length)), "each version has a date and a sentence or a bullet");
  const v = fs.readFileSync(new URL("../../../VERSION", import.meta.url), "utf8").trim();
  assert.equal(r[0].version, v, "the newest entry is the version of the program");
});
