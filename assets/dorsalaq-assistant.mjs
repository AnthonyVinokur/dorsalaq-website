import {
  validateQuestion,
  MAX_QUESTION_LENGTH
} from "./question-contract.mjs";

export const validateInput = validateQuestion;

export function getErrorMessage(status, error) {
  if (status === 429) {
    return "The request limit has been reached. Please try again later.";
  }

  if (error === "public_ai_disabled") {
    return "The AI assistant is currently unavailable.";
  }

  if (status === 400 || status === 413) {
    return "Please enter a valid question of 3 to 400 characters.";
  }

  return "The assistant is temporarily unavailable. Please try again later.";
}

export function safeSourceUrl(value) {
  try {
    const url = new URL(value);

    if (
      url.origin !== "https://dorsalaq.dev" ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.href;
  } catch {
    return null;
  }
}

export async function submitQuestion(
  question,
  { fetchImpl = globalThis.fetch } = {}
) {
  if (!validateInput(question)) {
    throw new Error("Please enter a valid question.");
  }

  let response;
  let payload;

  try {
    response = await fetchImpl(
      "/api/ask-dorsalaq-public",
      {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          question: question.trim()
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(20000)
      }
    );

    payload = await response.json();

  } catch {
    throw new Error(
      "The assistant is temporarily unavailable. Please try again later."
    );
  }

  if (!response.ok) {
    throw new Error(
      getErrorMessage(response.status, payload?.error)
    );
  }

  if (
    typeof payload?.response !== "string" ||
    !payload.response.trim()
  ) {
    throw new Error("The assistant returned an invalid response.");
  }

  const sources = Array.isArray(payload.retrieved_sources)
    ? payload.retrieved_sources
        .filter(source => source && typeof source.title === "string")
        .map(source => ({
          title: source.title,
          url: safeSourceUrl(source.url)
        }))
        .filter(source => source.url)
    : [];

  return {
    answer: payload.response,
    status: payload.answer_status,
    sources
  };
}

export function initializeAssistant(doc = document) {
  const form = doc.getElementById("assistant-form");
  const question = doc.getElementById("question");
  const counter = doc.getElementById("character-count");
  const submit = doc.getElementById("submit-question");
  const status = doc.getElementById("request-status");
  const panel = doc.getElementById("answer-panel");
  const answer = doc.getElementById("answer-text");
  const sources = doc.getElementById("answer-sources");
  const sourcesHeading = doc.getElementById("sources-heading");

  if (!form) return;

  let busy = false;

  function updateCounter() {
    counter.textContent =
      `${question.value.length} / ${MAX_QUESTION_LENGTH} characters`;

    submit.disabled =
      busy || !validateInput(question.value);
  }

  question.addEventListener("input", updateCounter);

  for (const button of doc.querySelectorAll("[data-question]")) {
    button.addEventListener("click", () => {
      if (busy) return;

      question.value = button.dataset.question;
      updateCounter();
      question.focus();
    });
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (busy || !validateInput(question.value)) {
      return;
    }

    busy = true;
    question.disabled = true;
    updateCounter();

    panel.hidden = true;
    answer.textContent = "";
    sources.replaceChildren();

    status.textContent = "Retrieving information...";
    submit.textContent = "Please wait...";
    form.setAttribute("aria-busy", "true");

    try {
      const result = await submitQuestion(question.value);

      answer.textContent = result.answer;

      for (const source of result.sources) {
        const item = doc.createElement("li");
        const link = doc.createElement("a");

        link.href = source.url;
        link.textContent = source.title;
        link.target = "_blank";
        link.rel = "noopener noreferrer";

        item.append(link);
        sources.append(item);
      }

      sourcesHeading.hidden = result.sources.length === 0;
      sources.hidden = result.sources.length === 0;

      panel.hidden = false;

      status.textContent =
        result.status === "ANSWER_GENERATED"
          ? "Response received."
          : "Response received with limited information.";

    } catch (error) {
      status.textContent = error.message;

    } finally {
      busy = false;
      question.disabled = false;
      submit.textContent = "Ask Dorsal AQ";
      form.setAttribute("aria-busy", "false");
      updateCounter();
    }
  });

  updateCounter();
}

if (typeof document !== "undefined") {
  initializeAssistant(document);
}
