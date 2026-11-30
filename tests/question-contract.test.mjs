import test from "node:test";
import assert from "node:assert/strict";

import {
  validateQuestion,
  MIN_QUESTION_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_REQUEST_BYTES
} from "../assets/question-contract.mjs";

import {
  validateQuestion as backendValidation
} from "../netlify/lib/request-validation.mjs";

import {
  validateInput as frontendValidation
} from "../assets/dorsalaq-assistant.mjs";

test("question limits match approved configuration", () => {
  assert.equal(MIN_QUESTION_LENGTH, 3);
  assert.equal(MAX_QUESTION_LENGTH, 400);
  assert.equal(MAX_REQUEST_BYTES, 2048);
});

test("frontend and backend use the same validation function", () => {
  assert.equal(frontendValidation, validateQuestion);
  assert.equal(backendValidation, validateQuestion);
});

test("minimum question length boundary", () => {
  assert.equal(validateQuestion("ab"), false);
  assert.equal(validateQuestion("abc"), true);
});

test("maximum question length boundary", () => {
  assert.equal(validateQuestion("a".repeat(400)), true);
  assert.equal(validateQuestion("a".repeat(401)), false);
});

test("whitespace-only questions are rejected", () => {
  assert.equal(validateQuestion("   "), false);
});

test("disallowed control characters are rejected", () => {
  for (const code of [
    0, 1, 8, 11, 12, 14, 31, 127
  ]) {
    assert.equal(
      validateQuestion(
        "patent" + String.fromCharCode(code)
      ),
      false
    );
  }
});

test("multilingual questions are accepted", () => {
  for (const question of [
    "What patent?",
    "\u041A\u0430\u043A\u043E\u0439 \u043F\u0430\u0442\u0435\u043D\u0442?",
    "\u7279\u8BB8\u53F7\u7801\u662F\u4EC0\u4E48"
  ]) {
    assert.equal(validateQuestion(question), true);
  }
});

test("non-string inputs are rejected", () => {
  for (const value of [
    null, undefined, 123, {}, [], true
  ]) {
    assert.equal(validateQuestion(value), false);
  }
});
