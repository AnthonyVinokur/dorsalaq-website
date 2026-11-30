import {
  mkdirSync,
  rmSync,
  copyFileSync,
  lstatSync,
  readdirSync
} from "node:fs";

import {
  dirname,
  join,
  resolve
} from "node:path";

import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = fileURLToPath(
  new URL("../", import.meta.url)
);

const DIST = resolve(ROOT, "dist");

export const PUBLIC_FILES = Object.freeze([
  "index.html",
  "assistant.html",
  "ai-lab.html",
  "assets/dorsal-aq-air-slot-closeup-v2.webp",
  "assets/dorsal-aq-fin-outside.webp",
  "assets/dorsal-aq-hero.webp",
  "assets/dorsal-aq-side.webp",
  "assets/dorsal-aq-slot-view.webp",
  "assets/dorsalaq-assistant.css",
  "assets/dorsalaq-assistant.mjs",
  "assets/jordan-diver-1080p.mp4",
  "assets/jordan-diver-poster.jpg",
  "assets/patent-fig10-submerged.png",
  "assets/patent-fig11-worn.png",
  "assets/patent-fig4-cutaway.png",
  "assets/patent-fig9-surface.png",
  "assets/question-contract.mjs",
  "assets/source-contract.mjs"
]);

function listFiles(directory, prefix = "") {
  const files = [];

  for (const entry of readdirSync(directory, {
    withFileTypes: true
  })) {
    const relative = prefix
      ? `${prefix}/${entry.name}`
      : entry.name;

    if (entry.isDirectory()) {
      files.push(
        ...listFiles(
          join(directory, entry.name),
          relative
        )
      );
    } else if (entry.isFile()) {
      files.push(relative);
    } else {
      throw new Error(
        `Unexpected deployment entry: ${relative}`
      );
    }
  }

  return files.sort();
}

export function buildPublic() {
  assert.equal(
    new Set(PUBLIC_FILES).size,
    PUBLIC_FILES.length,
    "Duplicate public file entries."
  );

  // Validate every source before removing
  // the previous generated build.
  for (const relative of PUBLIC_FILES) {
    const source = join(ROOT, relative);
    const stat = lstatSync(source);

    assert.ok(
      stat.isFile() && !stat.isSymbolicLink(),
      `Invalid public source: ${relative}`
    );
  }

  assert.ok(
    !lstatSync(join(ROOT, "assets")).isSymbolicLink(),
    "Assets directory must not be a symbolic link."
  );

  // Remove stale files from previous builds.
  rmSync(DIST, {
    recursive: true,
    force: true
  });

  mkdirSync(DIST, { recursive: true });

  for (const relative of PUBLIC_FILES) {
    const source = join(ROOT, relative);
    const destination = join(DIST, relative);

    mkdirSync(dirname(destination), {
      recursive: true
    });

    copyFileSync(source, destination);

    console.log(`Published: ${relative}`);
  }

  const actual = listFiles(DIST);
  const expected = [...PUBLIC_FILES].sort();

  assert.deepEqual(
    actual,
    expected,
    "Deployment allowlist mismatch."
  );

  console.log("");
  console.log("Approved files:", expected.length);
  console.log("Published files:", actual.length);
  console.log("Unexpected files: 0");
  console.log("PUBLIC-BUILD: PASS");

  return actual;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) ===
    fileURLToPath(import.meta.url)
) {
  buildPublic();
}
