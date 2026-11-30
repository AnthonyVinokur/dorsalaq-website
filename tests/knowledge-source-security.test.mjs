import test from "node:test";
import assert from "node:assert/strict";

import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
  rmSync
} from "node:fs";

import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  fileURLToPath,
  pathToFileURL
} from "node:url";

const ROOT = fileURLToPath(
  new URL("../", import.meta.url)
);

const scenarios = [
  {
    name: "approved HTTPS source accepted",
    url: "https://dorsalaq.dev/#patent",
    accepted: true
  },
  {
    name: "blob source rejected",
    url: "blob:https://dorsalaq.dev/example",
    accepted: false
  },
  {
    name: "embedded credentials rejected",
    url: "https://user:password@dorsalaq.dev/",
    accepted: false
  },
  {
    name: "external domain rejected",
    url: "https://example.com/",
    accepted: false
  },
  {
    name: "JavaScript source rejected",
    url: "javascript:alert(1)",
    accepted: false
  },
  {
    name: "HTTP source rejected",
    url: "http://dorsalaq.dev/",
    accepted: false
  },
  {
    name: "malformed source rejected",
    url: "invalid",
    accepted: false
  }
];

for (const scenario of scenarios) {
  test(`KNOWLEDGE-SEC: ${scenario.name}`, async () => {
    const workspace = mkdtempSync(
      join(tmpdir(), "dorsalaq-knowledge-")
    );

    try {
      for (const relative of [
        "netlify/lib/knowledge.mjs",
        "assets/source-contract.mjs"
      ]) {
        const destination = join(
          workspace, relative
        );

        mkdirSync(dirname(destination), {
          recursive: true
        });

        copyFileSync(
          join(ROOT, relative),
          destination
        );
      }

      const knowledge = JSON.parse(
        readFileSync(
          join(ROOT, "knowledge/approved-facts.json"),
          "utf8"
        ).replace(/^\uFEFF/, "")
      );

      knowledge.documents[0].source = scenario.url;

      const knowledgePath = join(
        workspace,
        "knowledge/approved-facts.json"
      );

      mkdirSync(dirname(knowledgePath), {
        recursive: true
      });

      writeFileSync(
        knowledgePath,
        JSON.stringify(knowledge),
        "utf8"
      );

      const { loadKnowledge } = await import(
        pathToFileURL(
          join(workspace, "netlify/lib/knowledge.mjs")
        ).href
      );

      if (scenario.accepted) {
        assert.equal(
          loadKnowledge().documents[0].source,
          scenario.url
        );
      } else {
        assert.throws(
          () => loadKnowledge(),
          /Invalid knowledge document/
        );
      }

    } finally {
      rmSync(workspace, {
        recursive: true,
        force: true
      });
    }
  });
}
