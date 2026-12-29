import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  retrieveDocuments
} from "../netlify/lib/retrieval.mjs";

test("patent question retrieves patent document", () => {
  const result = retrieveDocuments(
    "What patent is identified?"
  );

  assert.equal(result.status, "CONTEXT_RETRIEVED");
  assert.equal(result.retrieved_document_ids[0], "dor-002");
});

test("licensing question retrieves commercial document", () => {
  const result = retrieveDocuments(
    "Is licensing available?"
  );

  assert.equal(result.retrieved_document_ids[0], "dor-005");
});

test("operating principle retrieves design document", () => {
  const result = retrieveDocuments(
    "How does the air-lock housing work?"
  );

  assert.equal(result.retrieved_document_ids[0], "dor-003");
  assert.match(result.documents[0].content, /dorsal-fin housing geometry/i);
});
test("unrelated question produces insufficient context", () => {
  const result = retrieveDocuments(
    "What is the capital of France?"
  );

  assert.equal(result.status, "INSUFFICIENT_CONTEXT");
  assert.deepEqual(result.documents, []);
  assert.deepEqual(result.retrieved_document_ids, []);
});

test("retrieval is deterministic", () => {
  const question = "Explain the mechanical float valve";

  assert.deepEqual(
    retrieveDocuments(question),
    retrieveDocuments(question)
  );
});

test("retrieval respects document limit", () => {
  const result = retrieveDocuments(
    "Patent licensing prototype snorkel",
    { limit: 2 }
  );

  assert.equal(result.documents.length, 2);
});

test("retrieval is case insensitive", () => {
  assert.deepEqual(
    retrieveDocuments("PATENT"),
    retrieveDocuments("patent")
  );
});

test("patent number normalization", () => {
  assert.equal(
    normalize("10,549,829"),
    "10549829"
  );

  const result = retrieveDocuments("10,549,829");

  assert.equal(result.retrieved_document_ids[0], "dor-002");
});

test("invalid retrieval input is rejected", () => {
  assert.throws(() => retrieveDocuments(""));
  assert.throws(() => retrieveDocuments(null));
  assert.throws(() =>
    retrieveDocuments("patent", { limit: 0 })
  );
});

test("substring does not create false keyword match", () => {
  const result = retrieveDocuments("airplane");

  assert.equal(result.status, "INSUFFICIENT_CONTEXT");
});

test("retrieval includes knowledge identity", () => {
  const result = retrieveDocuments("patent");

  assert.equal(result.knowledge_version, "1.1.4");
  assert.match(result.knowledge_sha256, /^[a-f0-9]{64}$/);
});

test("inventor question retrieves inventor document", () => {
  const result = retrieveDocuments(
    "Who invented Dorsal AQ?"
  );

  assert.equal(
    result.status,
    "CONTEXT_RETRIEVED"
  );

  assert.ok(
    result.retrieved_document_ids.includes("dor-007")
  );
});

test("float valve question retrieves its intended function", () => {
  const result = retrieveDocuments(
    "What does a float valve do in a conventional dry snorkel?"
  );

  const document = result.documents.find(doc => doc.id === "dor-004");

  assert.ok(document, "Expected to retrieve dor-004");
  assert.match(
    document.content,
    /valve is intended to prevent water from entering the snorkel tube/i
  );
});

test("price question retrieves licensing inquiry information", () => {
  const result = retrieveDocuments(
    "How much does the snorkel cost?"
  );

  const document = result.documents.find(doc => doc.id === "dor-005");

  assert.ok(document, "Expected to retrieve dor-005");
  assert.match(document.content, /licensing inquiry form/i);
});

test("patent slot question retrieves slot orientation", () => {
  const result = retrieveDocuments(
    "How is the housing slot oriented when the snorkel described in the patent is upright?"
  );

  const document = result.documents.find(doc => doc.id === "dor-008");

  assert.ok(document, "Expected to retrieve dor-008");
  assert.match(document.content, /horizontal.*parallel to the water surface/i);
});

test("patent breathing question retrieves submerged-slot fact", () => {
  const result = retrieveDocuments(
    "Does the DorsalAQ patent describe breathing through the snorkel while its housing is underwater?"
  );

  const document = result.documents.find(doc => doc.id === "dor-009");

  assert.ok(document, "Expected to retrieve dor-009");
  assert.match(document.content, /breathing through the snorkel stopping when the slot is submerged/i);
});
test("slot and air-pocket question retrieves the operating principle", () => {
  const result = retrieveDocuments(
    "According to the DorsalAQ patent, what role does the slot play in forming the air pocket that protects the breathing tube opening when the housing is submerged?"
  );

  const document = result.documents.find(doc => doc.id === "dor-003");

  assert.ok(document, "Expected to retrieve dor-003");
  assert.match(document.content, /water entering through the slot/i);
  assert.match(document.content, /air pocket inside the housing/i);
});
