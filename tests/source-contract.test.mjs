import test from "node:test";
import assert from "node:assert/strict";

import {
  safeSourceUrl
} from "../assets/source-contract.mjs";

const scenarios = [
  {
    id: "URL-001",
    name: "Approved HTTPS source",
    value: "https://dorsalaq.dev/#patent",
    expected: "https://dorsalaq.dev/#patent"
  },
  {
    id: "URL-002",
    name: "HTTP protocol",
    value: "http://dorsalaq.dev/",
    expected: null
  },
  {
    id: "URL-003",
    name: "External domain",
    value: "https://example.com/",
    expected: null
  },
  {
    id: "URL-004",
    name: "Blob protocol with approved origin",
    value: "blob:https://dorsalaq.dev/example",
    expected: null
  },
  {
    id: "URL-005",
    name: "JavaScript protocol",
    value: "javascript:alert(1)",
    expected: null
  },
  {
    id: "URL-006",
    name: "Data protocol",
    value: "data:text/html,example",
    expected: null
  },
  {
    id: "URL-007",
    name: "Deceptive hostname",
    value: "https://dorsalaq.dev.evil.example/",
    expected: null
  },
  {
    id: "URL-008",
    name: "Embedded credentials",
    value: "https://user:password@dorsalaq.dev/",
    expected: null
  },
  {
    id: "URL-009",
    name: "Nonstandard port",
    value: "https://dorsalaq.dev:8443/",
    expected: null
  },
  {
    id: "URL-010",
    name: "Malformed URL",
    value: "invalid",
    expected: null
  },
  {
    id: "URL-011",
    name: "Relative URL",
    value: "/#patent",
    expected: null
  },
  {
    id: "URL-012",
    name: "Protocol-relative URL",
    value: "//dorsalaq.dev/#patent",
    expected: null
  },
  {
    id: "URL-013",
    name: "Null input",
    value: null,
    expected: null
  },
  {
    id: "URL-014",
    name: "Non-string input",
    value: {
      toString: () => "https://dorsalaq.dev/"
    },
    expected: null
  },
  {
    id: "URL-015",
    name: "Empty input",
    value: "   ",
    expected: null
  }
];

for (const scenario of scenarios) {
  test(`${scenario.id}: ${scenario.name}`, () => {
    assert.equal(
      safeSourceUrl(scenario.value),
      scenario.expected
    );
  });
}
