import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ROLE_LABEL } from "./role-labels.ts";

/** Staff first names. Screen text names the role (ADM-IMP-002), never the person. */
const STAFF_NAMES = /\b(Bilkesh|Ashish|Smit|Maulik|Kanak|Nischay)\b/;

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Code comments may record who decided what; only text that reaches the screen counts. */
function withoutComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("ROLE_LABEL (ADM-IMP-002)", () => {
  it("names the role, not a person", () => {
    assert.equal(ROLE_LABEL.lead, "Lead");
    assert.equal(ROLE_LABEL.design, "Design");
    assert.equal(ROLE_LABEL.art, "Art team");
    for (const label of Object.values(ROLE_LABEL)) assert.doesNotMatch(label, STAFF_NAMES);
  });
});

describe("no staff first names in screen text (ADM-IMP-002)", () => {
  it("finds the guard's own pattern in a sample, so it cannot pass by matching nothing", () => {
    assert.match(withoutComments('const t = "Bilkesh approves";'), STAFF_NAMES);
    assert.doesNotMatch(withoutComments("// Bilkesh decided this\n/* Ashish */ const t = 1;"), STAFF_NAMES);
  });

  it("keeps every .ts / .tsx file under src free of them outside comments", () => {
    const files = sourceFiles(SRC);
    assert.ok(files.length > 100, `expected the whole src tree, found ${files.length} files`);
    const hits: string[] = [];
    for (const file of files) {
      withoutComments(readFileSync(file, "utf8"))
        .split("\n")
        .forEach((line, i) => {
          if (STAFF_NAMES.test(line)) hits.push(`${file.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    assert.deepEqual(hits, []);
  });

  it("never leaves a ${ROLE_LABEL...} placeholder inside a plain quoted string (it would show on screen)", () => {
    const hits: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/(^|[^`$\w])["'][^"'`\n]*\$\{ROLE_LABEL/.test(line)) hits.push(`${file.slice(SRC.length + 1)}:${i + 1}`);
        });
    }
    assert.deepEqual(hits, []);
  });
});
