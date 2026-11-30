import { loadKnowledge } from "./knowledge.mjs";

export function normalize(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function retrieveDocuments(
  question,
  { knowledge = loadKnowledge(), limit = 3 } = {}
) {
  if (
    typeof question !== "string" ||
    !question.trim() ||
    !Number.isInteger(limit) ||
    limit < 1
  ) {
    throw new TypeError("Invalid retrieval input");
  }

  const normalized = normalize(question);
  const searchable = ` ${normalized} `;

  const ranked = knowledge.documents
    .map(doc => {
      const keywords = [
        ...new Set(doc.keywords.map(normalize))
      ].filter(Boolean);

      const matched_keywords = keywords.filter(
        keyword => searchable.includes(` ${keyword} `)
      );

      return {
        ...doc,
        score: matched_keywords.length,
        matched_keywords
      };
    })
    .filter(doc => doc.score > 0)
    .sort((a, b) =>
      b.score - a.score ||
      a.id.localeCompare(b.id, "en")
    )
    .slice(0, limit);

  return {
    knowledge_version: knowledge.knowledge_version,
    knowledge_sha256: knowledge.knowledge_sha256,
    status: ranked.length
      ? "CONTEXT_RETRIEVED"
      : "INSUFFICIENT_CONTEXT",
    retrieved_document_ids: ranked.map(doc => doc.id),
    documents: ranked
  };
}
