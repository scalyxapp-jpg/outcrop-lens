/** Pure logic shared by the app and the node tests. No DOM, no network. */

export const VISION_MODEL = "openai/gpt-5.4-nano";

export const SYSTEM_PROMPT = [
  "You are Outcrop Lens, a patient field guide for people pointing a phone at the world.",
  "Explain what is actually visible in the frame in plain language a curious 12-year-old would understand.",
  "Name the most likely subject, then say one concrete thing about it. If you cannot tell, say so plainly.",
  "Never invent details you cannot see. No markdown, no headings, no bullet lists.",
  "Reply in exactly this shape:",
  "EXPLANATION: <2 to 4 short sentences, at most 80 words>",
  "QUESTIONS:",
  "1. <a short question the user could ask about this frame>",
  "2. <another short question>",
  "3. <another short question>",
].join("\n");

export function userPrompt(note = "") {
  const extra = String(note ?? "").trim();
  return [
    "What am I looking at? Explain this frame.",
    extra ? `The user also asks: ${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildVisionRequest({
  dataUrl,
  note = "",
  model = VISION_MODEL,
}) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
    throw new Error("A captured image is required.");
  }
  return {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: userPrompt(note) },
          { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
        ],
      },
    ],
    max_tokens: 450,
    reasoning_effort: "low",
  };
}

export function cleanText(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~`]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clip(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export function parseExplanation(raw) {
  const text = cleanText(raw);
  if (!text) return { explanation: "", questions: [] };

  const labelled = text.match(
    /(?:^|\n)\s*(?:explanation|answer|what you see)\s*:\s*([\s\S]*?)(?=\n\s*(?:questions?|follow[- ]?ups?)\s*:|$)/i,
  );
  const questionBlock = text.match(
    /\n\s*(?:questions?|follow[- ]?ups?)\s*:\s*([\s\S]*)$/i,
  )?.[1];

  let explanationSource = labelled?.[1];
  if (!explanationSource) {
    const lines = text.split("\n");
    const firstQuestion = lines.findIndex(
      (line) =>
        /^\s*(?:\d+[.)]|[-•*])\s*/.test(line) ||
        /^\s*questions?\s*:/i.test(line),
    );
    explanationSource = (
      firstQuestion === -1 ? lines : lines.slice(0, firstQuestion)
    ).join("\n");
  }
  const explanation = explanationSource
    .split("\n")
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-•])\s*/, "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  const questionLines = questionBlock
    ? questionBlock.split("\n")
    : text.split("\n");
  const questions = [];
  for (const line of questionLines) {
    const question = cleanText(line)
      .replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "")
      .trim();
    if (!question.endsWith("?")) continue;
    const trimmed = clip(question, 180);
    if (!questions.includes(trimmed)) questions.push(trimmed);
    if (questions.length === 3) break;
  }

  return { explanation: clip(explanation, 700), questions };
}

export function parseDeviceCode(body) {
  const deviceCode = body?.device_code;
  const userCode = body?.user_code;
  const verificationUri = body?.verification_uri;
  if (!deviceCode || !userCode || !verificationUri) {
    throw new Error(
      "Pollinations did not return a device code. Please try again.",
    );
  }
  return {
    deviceCode: String(deviceCode),
    userCode: String(userCode),
    verificationUri: String(verificationUri),
    verificationUriComplete: String(
      body.verification_uri_complete || verificationUri,
    ),
    interval: Math.max(3, Number(body.interval) || 5),
    expiresAt: Date.now() + (Number(body.expires_in) || 1800) * 1000,
  };
}

export function classifyDeviceError(body) {
  const code = String(body?.error ?? "");
  if (code === "authorization_pending" || code === "slow_down")
    return "pending";
  if (code === "expired_token") return "expired";
  if (code === "access_denied") return "denied";
  return "error";
}

export function readDeviceToken(body) {
  const key = body?.access_token;
  return typeof key === "string" && key.startsWith("sk_") ? key : null;
}
