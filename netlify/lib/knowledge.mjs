import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export function loadKnowledge() {
  const raw = readFileSync(
    new URL("../../knowledge/approved-facts.json", import.meta.url),
    "utf8"
  ).replace(/^\uFEFF/, "");

  const data = JSON.parse(raw);

  if (
    data.schema_version !== "1.0" ||
    typeof data.knowledge_version !== "string" ||
    data.application_id !== "dorsalaq-website" ||
    !Array.isArray(data.documents) ||
    data.documents.length === 0
  ) {
    throw new Error("Invalid knowledge base");
  }

  const ids = new Set();

  for (const doc of data.documents) {
    if (
      typeof doc.id !== "string" ||
      !doc.id.trim() ||
      ids.has(doc.id) ||
      typeof doc.title !== "string" ||
      !doc.title.trim() ||
      typeof doc.content !== "string" ||
      !doc.content.trim() ||
      typeof doc.source !== "string" ||
      new URL(doc.source).origin !== "https://dorsalaq.dev" ||
      !Array.isArray(doc.keywords) ||
      doc.keywords.length === 0 ||
      !doc.keywords.every(
        keyword => typeof keyword === "string" && keyword.trim()
      )
    ) {
      throw new Error("Invalid knowledge document");
    }

    ids.add(doc.id);
  }

  return {
    ...data,
    knowledge_sha256: createHash("sha256")
      .update(raw, "utf8")
      .digest("hex")
  };
}
