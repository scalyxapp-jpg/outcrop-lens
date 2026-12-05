import {
  fetchBalance,
  explainImage,
  pollDeviceToken,
  requestDeviceCode,
} from "./api.js";
import {
  NOTEBOOK_KEY,
  VISION_MODEL,
  addEntry,
  frameKey,
  parseExplanation,
  readNotebook,
} from "./logic.js";

const $ = (id) => document.getElementById(id);
const ui = {
  connectCard: $("connect-card"),
  connectButton: $("connect-button"),
  devicePanel: $("device-panel"),
  deviceLink: $("device-link"),
  deviceCode: $("device-code"),
  deviceStatus: $("device-status"),
  cancelDevice: $("cancel-device"),
  keyState: $("key-state"),
  camera: $("camera"),
  still: $("still"),
  frameEmpty: $("frame-empty"),
  reticle: document.querySelector(".reticle"),
  capture: $("capture"),
  file: $("file"),
  note: $("note"),
  cameraStatus: $("camera-status"),
  explain: $("explain"),
  answerStatus: $("answer-status"),
  answerHint: $("answer-hint"),
  result: $("result"),
  explanation: $("explanation"),
  questions: $("questions"),
  speak: $("speak"),
  modelLabel: $("model-label"),
  fresh: $("fresh"),
  notebook: $("notebook"),
  notebookCount: $("notebook-count"),
  notebookList: $("notebook-list"),
};

const params = new URLSearchParams(location.search);
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
const devKey = isLocal ? params.get("key") : null;
const demo = isLocal && params.get("demo") === "1";

function loadNotebook() {
  try {
    return readNotebook(localStorage.getItem(NOTEBOOK_KEY));
  } catch {
    return [];
  }
}

const state = {
  key: devKey || null,
  dataUrl: null,
  device: null,
  pollTimer: null,
  busy: false,
  forceFresh: false,
  entries: loadNotebook(),
};

ui.modelLabel.textContent = VISION_MODEL;

function setStatus(element, message, { error = false, good = false } = {}) {
  element.textContent = message;
  element.classList.toggle("error", error);
  element.classList.toggle("good", good);
}

function shortCameraError(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found.";
  }
  if (name === "NotReadableError") return "The camera is already in use.";
  return "The camera could not start.";
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    ui.frameEmpty.textContent = "No camera on this device";
    setStatus(
      ui.cameraStatus,
      "Camera unavailable here. Use a photo instead.",
      { error: true },
    );
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    ui.camera.srcObject = stream;
    ui.frameEmpty.hidden = true;
    ui.capture.disabled = false;
    setStatus(
      ui.cameraStatus,
      "Camera ready. Point it at a rock, plant, or everyday object.",
    );
  } catch (error) {
    ui.frameEmpty.textContent = "Camera unavailable";
    setStatus(
      ui.cameraStatus,
      `${shortCameraError(error)} You can still use a photo from your device.`,
      { error: true },
    );
  }
}

function captureFrame() {
  const video = ui.camera;
  if (!video.videoWidth) {
    setStatus(
      ui.cameraStatus,
      "The camera has no frame yet. Try again in a moment.",
      {
        error: true,
      },
    );
    return;
  }
  const scale = Math.min(
    1,
    1024 / Math.max(video.videoWidth, video.videoHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  showStill(canvas.toDataURL("image/jpeg", 0.82));
}

async function fileToFrame(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function showStill(dataUrl) {
  state.dataUrl = dataUrl;
  ui.still.src = dataUrl;
  ui.still.hidden = false;
  ui.camera.hidden = true;
  ui.frameEmpty.hidden = true;
  ui.reticle.hidden = true;
  ui.result.hidden = true;
  ui.explain.textContent = "Explain this frame";
  ui.explain.disabled = !state.key && !demo;
  ui.fresh.hidden = true;
  state.forceFresh = false;
  setStatus(ui.answerStatus, "");
  if (!state.key && !demo) {
    setStatus(
      ui.answerHint,
      "Connect above to let the vision model look at this frame.",
    );
  } else {
    setStatus(
      ui.answerHint,
      "Ready. The model sees this frame only when you tap Explain.",
    );
  }
  setStatus(
    ui.cameraStatus,
    "Frame captured. It stays on your device until you tap Explain.",
  );
}

function renderResult(explanation, questions) {
  ui.explanation.textContent = explanation;
  ui.questions.replaceChildren();
  for (const question of questions) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn ghost";
    button.textContent = question;
    button.addEventListener("click", () => {
      ui.note.value = question;
      ui.note.focus();
      ui.explain.textContent = "Ask this follow-up";
      ui.explain.scrollIntoView?.({ behavior: "smooth", block: "center" });
    });
    item.append(button);
    ui.questions.append(item);
  }
  ui.result.hidden = false;
}

function saveNotebook() {
  try {
    localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(state.entries));
  } catch {
    /* Storage can be full or blocked; the answers stay in memory. */
  }
}

function renderNotebook() {
  ui.notebookCount.textContent = String(state.entries.length);
  ui.notebookList.replaceChildren();
  for (const entry of state.entries) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "notebook-entry";
    if (entry.thumb) {
      const thumb = document.createElement("img");
      thumb.src = entry.thumb;
      thumb.alt = "";
      button.append(thumb);
    }
    const text = document.createElement("span");
    const preview = document.createElement("strong");
    preview.textContent =
      entry.explanation.length > 82
        ? `${entry.explanation.slice(0, 82)}…`
        : entry.explanation;
    const when = document.createElement("small");
    when.textContent = new Date(entry.at).toLocaleString();
    text.append(preview, when);
    button.append(text);
    button.addEventListener("click", () => {
      renderResult(entry.explanation, entry.questions);
      setStatus(ui.answerStatus, "From your notebook — no Pollen spent.", {
        good: true,
      });
      ui.fresh.hidden = false;
    });
    item.append(button);
    ui.notebookList.append(item);
  }
}

/** A small thumbnail keeps a saved look recognisable without a photo album. */
function makeThumb(dataUrl) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 160 / image.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas
          .getContext("2d")
          .drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.6));
      } catch {
        resolve("");
      }
    };
    image.onerror = () => resolve("");
    image.src = dataUrl;
  });
}

async function explain() {
  if (!state.dataUrl || state.busy) return;
  const note = ui.note.value.trim();
  const key = frameKey(state.dataUrl, note);
  const cached =
    !demo && !state.forceFresh
      ? state.entries.find((entry) => entry.key === key)
      : null;
  if (cached) {
    renderResult(cached.explanation, cached.questions);
    setStatus(ui.answerStatus, "From your notebook — no Pollen spent.", {
      good: true,
    });
    ui.fresh.hidden = false;
    state.forceFresh = false;
    return;
  }
  if (!state.key && !demo) {
    setStatus(ui.answerStatus, "Connect with Pollinations first.", {
      error: true,
    });
    return;
  }
  state.busy = true;
  ui.explain.disabled = true;
  setStatus(ui.answerStatus, "Asking a Pollinations vision model…");
  try {
    const raw = demo
      ? DEMO_ANSWER
      : await explainImage({
          key: state.key,
          dataUrl: state.dataUrl,
          note,
        });
    const answer = parseExplanation(raw);
    if (!answer.explanation)
      throw new Error("The answer was empty. Please try again.");
    renderResult(answer.explanation, answer.questions);
    if (!demo) {
      const thumb = await makeThumb(state.dataUrl);
      state.entries = addEntry(state.entries, {
        key,
        at: Date.now(),
        note,
        thumb,
        explanation: answer.explanation,
        questions: answer.questions,
      });
      saveNotebook();
      renderNotebook();
      ui.fresh.hidden = false;
    }
    setStatus(
      ui.answerStatus,
      demo
        ? "Demo preview — connect to ask a real model."
        : "Explained by a Pollinations vision model.",
      { good: !demo },
    );
  } catch (error) {
    setStatus(
      ui.answerStatus,
      error.message || "Something went wrong. Try again.",
      {
        error: true,
      },
    );
  } finally {
    state.busy = false;
    state.forceFresh = false;
    ui.explain.disabled = false;
  }
}

let speaking = false;
function toggleSpeech() {
  if (!("speechSynthesis" in window)) {
    setStatus(ui.answerStatus, "Speech is not supported in this browser.", {
      error: true,
    });
    return;
  }
  if (speaking) {
    speechSynthesis.cancel();
    return;
  }
  const lines = [ui.explanation.textContent];
  for (const button of ui.questions.querySelectorAll("button"))
    lines.push(button.textContent);
  const utterance = new SpeechSynthesisUtterance(lines.join(" "));
  utterance.lang = "en";
  utterance.onend = utterance.onerror = () => {
    speaking = false;
    ui.speak.textContent = "Hear it out loud";
  };
  speaking = true;
  ui.speak.textContent = "Stop reading";
  speechSynthesis.speak(utterance);
}

// --- DEVICE FLOW AND INIT ---

async function applyKey(key) {
  state.key = key || null;
  if (!state.key) {
    setStatus(
      ui.keyState,
      "Not connected. Sign in so your own Pollen pays for the answers.",
    );
    ui.explain.disabled = true;
    return;
  }
  setStatus(ui.keyState, "Connected · your Pollen, your budget.");
  ui.connectButton.textContent = "Reconnect";
  ui.explain.disabled = !state.dataUrl;
  try {
    const balance = await fetchBalance(state.key);
    if (Number.isFinite(balance)) {
      setStatus(
        ui.keyState,
        `Connected · ${balance.toFixed(2)} Pollen left in this budget.`,
        { good: true },
      );
    }
  } catch {
    // Balance is a nicety; it must never block an explanation.
  }
}

function stopPolling() {
  clearTimeout(state.pollTimer);
  state.pollTimer = null;
  state.device = null;
}

async function startConnect() {
  ui.connectButton.disabled = true;
  setStatus(ui.keyState, "Asking Pollinations for a sign-in code…");
  try {
    const device = await requestDeviceCode();
    state.device = device;
    ui.deviceLink.href = device.verificationUriComplete;
    ui.deviceLink.textContent = device.verificationUriComplete;
    ui.deviceCode.textContent = device.userCode;
    ui.devicePanel.hidden = false;
    setStatus(ui.deviceStatus, "Waiting for approval on the other device…");
    void pollDevice();
  } catch (error) {
    setStatus(ui.keyState, error.message || "Could not connect. Try again.", {
      error: true,
    });
  } finally {
    ui.connectButton.disabled = false;
  }
}

async function pollDevice() {
  const device = state.device;
  if (!device) return;
  if (Date.now() > device.expiresAt) {
    stopPolling();
    setStatus(ui.deviceStatus, "That code expired. Connect again.", {
      error: true,
    });
    return;
  }
  try {
    const result = await pollDeviceToken(device.deviceCode);
    if (result.state === "approved") {
      stopPolling();
      ui.devicePanel.hidden = true;
      await applyKey(result.key);
      return;
    }
    setStatus(
      ui.deviceStatus,
      "Still waiting — approve the code on the other device…",
    );
  } catch (error) {
    stopPolling();
    setStatus(ui.deviceStatus, error.message || "Sign-in failed. Try again.", {
      error: true,
    });
    return;
  }
  state.pollTimer = setTimeout(() => void pollDevice(), device.interval * 1000);
}

function cancelConnect() {
  stopPolling();
  ui.devicePanel.hidden = true;
  setStatus(ui.deviceStatus, "");
  setStatus(ui.keyState, "Sign-in cancelled. Connect again whenever you like.");
}

function initDemo() {
  ui.connectButton.hidden = true;
  setStatus(ui.keyState, "Demo preview — no sign-in and no Pollen spent.", {
    good: true,
  });
  ui.camera.hidden = true;
  ui.frameEmpty.hidden = true;
  ui.capture.disabled = true;
  ui.reticle.hidden = true;
  showStill(demoFrame());
  const answer = parseExplanation(DEMO_ANSWER);
  renderResult(answer.explanation, answer.questions);
  setStatus(ui.answerStatus, "Demo preview — connect to ask a real model.");
}

const DEMO_ANSWER = [
  "EXPLANATION: This is a granite boulder, likely left behind when harder rock around it wore away. Its rounded edges suggest years of rain and temperature changes, and the pale speckles are the different minerals that make up granite.",
  "QUESTIONS:",
  "1. How old is this boulder?",
  "2. What made the cracks across its face?",
  "3. Could moss or lichen grow on it?",
].join("\n");

function demoFrame() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, 720);
  sky.addColorStop(0, "#9dc4d1");
  sky.addColorStop(1, "#e8dcc0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 960, 720);
  ctx.fillStyle = "#f6e6ae";
  ctx.beginPath();
  ctx.arc(762, 146, 50, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#607668";
  ctx.beginPath();
  ctx.moveTo(0, 560);
  ctx.lineTo(250, 250);
  ctx.lineTo(470, 560);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#43594c";
  ctx.beginPath();
  ctx.moveTo(300, 560);
  ctx.lineTo(600, 190);
  ctx.lineTo(960, 560);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#7f8c63";
  ctx.fillRect(0, 540, 960, 180);
  ctx.fillStyle = "#8e8774";
  ctx.beginPath();
  ctx.ellipse(340, 630, 160, 82, -0.08, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#a49b86";
  ctx.beginPath();
  ctx.ellipse(315, 608, 96, 46, -0.08, 0, 7);
  ctx.fill();
  return canvas.toDataURL("image/jpeg", 0.86);
}

ui.connectButton.addEventListener("click", () => void startConnect());
ui.cancelDevice.addEventListener("click", cancelConnect);
ui.capture.addEventListener("click", captureFrame);
ui.explain.addEventListener("click", () => void explain());
ui.fresh.addEventListener("click", () => {
  state.forceFresh = true;
  void explain();
});
ui.speak.addEventListener("click", toggleSpeech);
ui.note.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void explain();
  }
});
ui.file.addEventListener("change", () => {
  const file = ui.file.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setStatus(ui.cameraStatus, "Please choose an image file.", { error: true });
    return;
  }
  fileToFrame(file)
    .then(showStill)
    .catch(() =>
      setStatus(ui.cameraStatus, "That photo could not be opened.", {
        error: true,
      }),
    );
});

renderNotebook();

if (demo) {
  initDemo();
} else {
  if (devKey) void applyKey(devKey);
  else
    setStatus(
      ui.keyState,
      "Not connected. Sign in so your own Pollen pays for the answers.",
    );
  void startCamera();
}
