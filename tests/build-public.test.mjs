import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
  rmSync
} from "node:fs";

import {
  join,
  dirname
} from "node:path";

import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const ROOT = fileURLToPath(
  new URL("../", import.meta.url)
);

const EXPECTED = [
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
].sort();

let workspace;
let dist;

function write(relative, content) {
  const path = join(workspace, relative);

  mkdirSync(dirname(path), {
    recursive: true
  });

  writeFileSync(path, content);
}

function runBuild() {
  return spawnSync(
    process.execPath,
    [join(workspace, "scripts/build-public.mjs")],
    {
      cwd: workspace,
      encoding: "utf8",
      timeout: 30000
    }
  );
}

function assertBuildPassed(result) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /PUBLIC-BUILD: PASS/);
}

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
    } else {
      assert.ok(entry.isFile());
      files.push(relative);
    }
  }

  return files.sort();
}

function sha256(path) {
  return createHash("sha256")
    .update(readFileSync(path))
    .digest("hex");
}

before(() => {
  workspace = mkdtempSync(
    join(tmpdir(), "dorsalaq-build-")
  );

  dist = join(workspace, "dist");

  mkdirSync(join(workspace, "scripts"), {
    recursive: true
  });

  copyFileSync(
    join(ROOT, "scripts/build-public.mjs"),
    join(workspace, "scripts/build-public.mjs")
  );

  for (const relative of EXPECTED) {
    write(relative, `Fixture: ${relative}`);
  }

  // Synthetic internal files, never real secrets.
  write("audit/internal.json", "{}");
  write("knowledge/approved-facts.json", "{}");
  write("tests/internal.test.mjs", "// fixture");
  write("docs/internal.md", "Internal fixture");
  write("netlify/functions/internal.mjs", "// fixture");
  write(".env", "SYNTHETIC_TEST_VALUE=true");
});

after(() => {
  if (workspace) {
    rmSync(workspace, {
      recursive: true,
      force: true
    });
  }
});

test("DEP-001: public build succeeds", () => {
  assertBuildPassed(runBuild());
});

test("DEP-002: exact public inventory", () => {
  assertBuildPassed(runBuild());

  assert.deepEqual(
    listFiles(dist),
    EXPECTED
  );
});

test("DEP-003: internal resources excluded", () => {
  assertBuildPassed(runBuild());

  const forbidden = [
    ".git",
    ".env",
    ".venv",
    "audit",
    "tests",
    "scripts",
    "knowledge",
    "docs",
    "netlify",
    "netlify.toml",
    "README.md"
  ];

  for (const relative of forbidden) {
    assert.equal(
      existsSync(join(dist, relative)),
      false,
      `Unexpected public resource: ${relative}`
    );
  }
});

test("DEP-004: published bytes match sources", () => {
  assertBuildPassed(runBuild());

  for (const relative of EXPECTED) {
    assert.equal(
      sha256(join(dist, relative)),
      sha256(join(workspace, relative)),
      `File digest mismatch: ${relative}`
    );
  }
});

test("DEP-005: stale deployment files removed", () => {
  assertBuildPassed(runBuild());

  write("dist/unexpected.txt", "Stale fixture");
  write("dist/audit/leak.json", "{}");

  assertBuildPassed(runBuild());

  assert.equal(
    existsSync(join(dist, "unexpected.txt")),
    false
  );

  assert.equal(
    existsSync(join(dist, "audit")),
    false
  );

  assert.deepEqual(listFiles(dist), EXPECTED);
});

test("DEP-006: unapproved assets excluded", () => {
  write(
    "assets/unapproved-private.json",
    '{"synthetic":true}'
  );

  assertBuildPassed(runBuild());

  assert.equal(
    existsSync(
      join(dist, "assets/unapproved-private.json")
    ),
    false
  );

  assert.deepEqual(listFiles(dist), EXPECTED);
});

test("DEP-007: missing required source fails build", () => {
  const required = join(
    workspace,
    "assets/dorsal-aq-hero.webp"
  );

  rmSync(required);

  try {
    const result = runBuild();

    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(
      result.stdout,
      /PUBLIC-BUILD: PASS/
    );
  } finally {
    write(
      "assets/dorsal-aq-hero.webp",
      "Fixture: assets/dorsal-aq-hero.webp"
    );
  }
});
