import test from "node:test";
import assert from "node:assert/strict";
import {
  VISION_MODEL,
  buildVisionRequest,
  cleanText,
  classifyDeviceError,
  parseDeviceCode,
  parseExplanation,
  readDeviceToken,
  userPrompt,
} from "../src/logic.js";

const DATA_URL = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

test("buildVisionRequest sends a system guide and an image part with the data URI", () => {
  const request = buildVisionRequest({
    dataUrl: DATA_URL,
    note: "is it granite?",
  });
  assert.equal(request.model, VISION_MODEL);
  assert.equal(request.messages[0].role, "system");
  assert.match(request.messages[0].content, /plain language/);
  assert.equal(request.messages[1].content[0].type, "text");
  assert.match(request.messages[1].content[0].text, /granite/);
  assert.deepEqual(request.messages[1].content[1], {
    type: "image_url",
    image_url: { url: DATA_URL, detail: "high" },
  });
  assert.equal(request.reasoning_effort, "low");
  assert.ok(request.max_tokens > 0);
  assert.ok(
    !("key" in request),
    "the key belongs in the header, never the body",
  );
});

test("buildVisionRequest rejects anything that is not an inline image", () => {
  assert.throws(
    () => buildVisionRequest({ dataUrl: "https://example.com/a.jpg" }),
    /captured image/,
  );
  assert.equal(userPrompt(""), "What am I looking at? Explain this frame.");
});

test("cleanText strips fences, headings, links and emphasis", () => {
  assert.equal(
    cleanText("```markdown\n# **Hello** [world](https://x)\n\n\nDone\n```"),
    "Hello world\n\nDone",
  );
});

test("parseExplanation reads the labelled format without markdown leftovers", () => {
  const raw = [
    "```",
    "EXPLANATION: This is a granite boulder. Rain and wind rounded its edges over many years, so the shape you see is slow work, not a single event.",
    "QUESTIONS:",
    "1. How old is this rock?",
    "2. What made the cracks?",
    "3. Could plants grow here?",
    "```",
  ].join("\n");
  const result = parseExplanation(raw);
  assert.match(result.explanation, /^This is a granite boulder/);
  assert.ok(!result.explanation.includes("EXPLANATION"));
  assert.deepEqual(result.questions, [
    "How old is this rock?",
    "What made the cracks?",
    "Could plants grow here?",
  ]);
});

test("parseExplanation falls back to plain paragraphs and numbered questions", () => {
  const result = parseExplanation(
    "A rounded boulder in a field.\n1. How old is it?\n2. What caused the cracks?\n3. Is it safe to climb?",
  );
  assert.equal(result.explanation, "A rounded boulder in a field.");
  assert.equal(result.questions.length, 3);
});

test("parseExplanation handles empty, unhelpful and overlong answers", () => {
  assert.deepEqual(parseExplanation("   "), { explanation: "", questions: [] });
  assert.deepEqual(
    parseExplanation("I cannot tell from this frame.").questions,
    [],
  );
  assert.match(
    parseExplanation("**Hi** [there](https://x)").explanation,
    /Hi there/,
  );
  const long = parseExplanation(
    `EXPLANATION: ${"word ".repeat(300)}\nQUESTIONS:\n1. Why?`,
  );
  assert.ok(long.explanation.length <= 700);
  assert.ok(long.explanation.endsWith("…"));
});

test("device flow helpers validate codes, errors and tokens", () => {
  const code = parseDeviceCode({
    device_code: "d",
    user_code: "ABCD-1234",
    verification_uri: "https://enter.pollinations.ai/device",
    interval: 1,
    expires_in: 60,
  });
  assert.equal(code.interval, 3);
  assert.equal(code.userCode, "ABCD-1234");
  assert.ok(code.expiresAt > Date.now());
  assert.throws(() => parseDeviceCode({ device_code: "d" }), /device code/);

  assert.equal(
    classifyDeviceError({ error: "authorization_pending" }),
    "pending",
  );
  assert.equal(classifyDeviceError({ error: "slow_down" }), "pending");
  assert.equal(classifyDeviceError({ error: "expired_token" }), "expired");
  assert.equal(classifyDeviceError({ error: "access_denied" }), "denied");
  assert.equal(classifyDeviceError({}), "error");
  assert.equal(readDeviceToken({ access_token: "sk_user" }), "sk_user");
  assert.equal(readDeviceToken({ access_token: "pk_app" }), null);
  assert.equal(readDeviceToken({}), null);
});
