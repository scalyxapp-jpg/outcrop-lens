/**
 * Thin Pollinations client. The visitor authorises a scoped sk_ key through
 * the device flow; this app has no key of its own and stores none on disk.
 */
import {
  buildVisionRequest,
  classifyDeviceError,
  parseDeviceCode,
  readDeviceToken,
} from "./logic.js";

const ENTER = "https://enter.pollinations.ai";
const GEN = "https://gen.pollinations.ai";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function readBody(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function post(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    body: await readBody(response),
    status: response.status,
    ok: response.ok,
  };
}

function auth(key) {
  return key ? { Authorization: `Bearer ${key}` } : {};
}

function friendlyError(body, status) {
  if (status === 401)
    return "Pollinations could not accept the key. Please connect again.";
  if (status === 402)
    return "This budget is out of Pollen. Top up in your Pollinations account.";
  if (status === 429)
    return "Pollinations is busy. Wait a moment and try again.";
  return (
    body?.error?.message ||
    body?.message ||
    `Pollinations request failed (${status}).`
  );
}

export async function requestDeviceCode() {
  const { body, status, ok } = await post(`${ENTER}/api/device/code`, {});
  if (!ok) throw new ApiError(friendlyError(body, status), status);
  return parseDeviceCode(body);
}

export async function pollDeviceToken(deviceCode) {
  const { body, status } = await post(`${ENTER}/api/device/token`, {
    device_code: deviceCode,
  });
  const key = readDeviceToken(body);
  if (key) return { key, state: "approved" };

  const state = classifyDeviceError(body);
  if (state === "pending") return { key: null, state };
  if (state === "expired") {
    throw new ApiError(
      "The sign-in code expired. Please connect again.",
      status,
    );
  }
  if (state === "denied") {
    throw new ApiError("Sign-in was declined. Please try again.", status);
  }
  throw new ApiError(friendlyError(body, status), status);
}

export async function fetchBalance(key) {
  const response = await fetch(`${GEN}/account/balance`, {
    headers: auth(key),
  });
  const body = await readBody(response);
  if (!response.ok)
    throw new ApiError(friendlyError(body, response.status), response.status);
  return Number(body.balance ?? body.available ?? 0);
}

function messageText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }
  return "";
}

export async function explainImage({ key, dataUrl, note }) {
  const response = await fetch(`${GEN}/v1/chat/completions`, {
    method: "POST",
    headers: { ...auth(key), "Content-Type": "application/json" },
    body: JSON.stringify(buildVisionRequest({ dataUrl, note })),
  });
  const body = await readBody(response);
  if (!response.ok)
    throw new ApiError(friendlyError(body, response.status), response.status);

  const answer = messageText(body?.choices?.[0]?.message?.content).trim();
  if (!answer)
    throw new ApiError(
      "The model sent an empty answer. Please try again.",
      response.status,
    );
  return answer;
}
