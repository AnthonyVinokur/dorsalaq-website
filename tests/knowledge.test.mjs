import test from "node:test";
import assert from "node:assert/strict";
import { loadKnowledge } from "../netlify/lib/knowledge.mjs";

test("knowledge base loads successfully", () => {
  const knowledge = loadKnowledge();

  assert.equal(knowledge.schema_version, "1.0");
  assert.equal(knowledge.knowledge_version, "1.0.0");
  assert.equal(knowledge.application_id, "dorsalaq-website");
  assert.equal(knowledge.documents.length, 6);
});

test("knowledge document identifiers are unique", () => {
  const { documents } = loadKnowledge();
  const ids = documents.map(doc => doc.id);

  assert.equal(new Set(ids).size, ids.length);
});

test("knowledge contains the expected patent", () => {
  const { documents } = loadKnowledge();
  const patent = documents.find(doc => doc.id === "dor-002");

  assert.ok(patent);
  assert.match(patent.content, /10,549,829/);
});

test("knowledge digest is deterministic", () => {
  const first = loadKnowledge();
  const second = loadKnowledge();

  assert.match(first.knowledge_sha256, /^[a-f0-9]{64}$/);
  assert.equal(first.knowledge_sha256, second.knowledge_sha256);
});

test("knowledge sources belong to DorsalAQ", () => {
  const { documents } = loadKnowledge();

  for (const doc of documents) {
    assert.equal(new URL(doc.source).origin, "https://dorsalaq.dev");
  }
});
