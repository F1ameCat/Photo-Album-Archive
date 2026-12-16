/**
 * End-to-end check for the per-photo shooting location field.
 * Uses a temporary album/photo and cleans up afterwards.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9239;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-location");

await fs.mkdir(OUT, { recursive: true });
await fs.rm(PROFILE, { recursive: true, force: true });

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--disable-crash-reporter",
    "--disable-breakpad",
    "--force-device-scale-factor=1",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDebugger() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (response.ok) return response.json();
    } catch {
      /* starting */
    }
    await sleep(250);
  }
  throw new Error("Chrome debugger did not become available");
}

let socket;
let nextId = 0;
const pending = new Map();
const eventWaiters = new Map();
const browserErrors = [];

function send(method, params = {}) {
  const id = (nextId += 1);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, method });
    socket.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`CDP timed out: ${method}`));
      }
    }, 30000);
  });
}

function waitEvent(method, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      eventWaiters.delete(method);
      reject(new Error(`Timed out waiting for ${method}`));
    }, timeout);
    eventWaiters.set(method, (params) => {
      clearTimeout(timer);
      eventWaiters.delete(method);
      resolve(params);
    });
  });
}

async function navigate(url, waitMs = 900) {
  const loaded = waitEvent("Page.loadEventFired").catch(() => null);
  await send("Page.navigate", { url });
  await loaded;
  await sleep(waitMs);
}

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "Page evaluation failed");
  return result.result?.value;
}

async function waitUntil(expression, timeout = 15000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expression)) return;
    await sleep(200);
  }
  throw new Error(`Timed out: ${label}`);
}

async function screenshot(name) {
  const result = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const file = path.join(OUT, `${name}.png`);
  await fs.writeFile(file, Buffer.from(result.data, "base64"));
  console.log(`Captured ${path.relative(process.cwd(), file)}`);
}

async function setViewport(width, height) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 700,
  });
}

let albumId = null;
let photoId = null;

try {
  await waitForDebugger();
  const targetResponse = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent("about:blank")}`, {
    method: "PUT",
  });
  const target = await targetResponse.json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject, method } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${method}: ${message.error.message}`));
      else resolve(message.result);
      return;
    }
    if (message.method === "Runtime.exceptionThrown") {
      browserErrors.push(`Runtime: ${message.params.exceptionDetails.text}`);
    }
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
      browserErrors.push(`Log: ${message.params.entry.text}`);
    }
    const waiter = eventWaiters.get(message.method);
    if (waiter) waiter(message.params);
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await setViewport(1440, 1000);
  await navigate(`${BASE}/`, 500);
  await evaluate(`fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'demo@lumen.app', password: 'lumen123' })
  }).then((response) => response.text())`);
  await navigate(`${BASE}/?location-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '拍摄地点验证', description: '地点字段自动化测试' })
    }).then((response) => response.json());
    const blob = await fetch('/assets/seed/coast.jpg').then((response) => response.blob());
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const upload = await fetch('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        albumId: album.album.id,
        photos: [{
          dataUrl,
          name: 'coast.jpg',
          title: '地点测试',
          description: '测试拍摄地点',
          price: 66,
          takenAt: '2026-12-02',
          width: 1600,
          height: 1100
        }]
      })
    }).then((response) => response.json());
    return { albumId: album.album.id, photoId: upload.photos[0].id };
  })()`);
  albumId = setup.albumId;
  photoId = setup.photoId;
  console.log("Temporary location album:", JSON.stringify(setup));

  await navigate(`${BASE}/?location-check=2#/albums/${albumId}`, 900);
  const cardDate = await evaluate(`(() => ({
    meta: document.querySelector('.photo-card__meta')?.textContent.trim(),
    removedClock: document.querySelectorAll('.photo-card__date').length,
    textHasTime: /\\b\\d{1,2}:\\d{2}\\b/.test(document.querySelector('.photo-card')?.innerText || '')
  }))()`);
  console.log("Photo card date:", JSON.stringify(cardDate));
  if (cardDate.meta !== "2026.12.02" || cardDate.removedClock !== 0 || cardDate.textHasTime) {
    throw new Error(`Photo card should display date only: ${JSON.stringify(cardDate)}`);
  }
  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await waitUntil(`!!document.querySelector('#photo-form [name="location"]')`, 5000, "photo editor");
  const dateField = await evaluate(`(() => {
    const input = document.querySelector('#photo-form [name="takenAt"]');
    return {
      type: input?.type,
      value: input?.value,
      label: input?.closest('.field')?.querySelector('.field__label')?.textContent.trim()
    };
  })()`);
  console.log("Photo editor date field:", JSON.stringify(dateField));
  if (dateField.type !== "date" || dateField.value !== "2026-12-02" || !dateField.label.includes("拍摄日期")) {
    throw new Error(`Photo editor should use a date-only field: ${JSON.stringify(dateField)}`);
  }
  await evaluate(`(() => {
    const input = document.querySelector('#photo-form [name="location"]');
    input.value = '青岛 · 小麦岛';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.scrollIntoView({ block: 'center' });
    return true;
  })()`);
  await sleep(400);
  await screenshot("37-location-editor");

  await evaluate(`document.querySelector('#photo-form button[type="submit"]')?.click()`);
  await waitUntil(`!document.querySelector('#overlay-root .modal-panel')`, 15000, "save location");
  await sleep(500);
  const after = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const photo = data.state.photos.find((entry) => entry.id === ${JSON.stringify(photoId)});
    return {
      location: photo.location,
      cardLocation: document.querySelector('.photo-card__location')?.textContent.trim(),
      cardTitle: document.querySelector('.photo-card__title')?.textContent.trim()
    };
  })()`);
  console.log("After location save:", JSON.stringify(after));
  if (after.location !== "青岛 · 小麦岛") throw new Error(`Location was not persisted: ${after.location}`);
  if (after.cardLocation !== "青岛 · 小麦岛") {
    throw new Error(`Location is missing from the photo card: ${after.cardLocation}`);
  }
  await screenshot("38-location-photo-card");

  await evaluate(`document.querySelector('[data-action="set-album-view"][data-view="timeline"]')?.click()`);
  await waitUntil(`!!document.querySelector('.timeline-card__location')`, 5000, "timeline location");
  const timelineLocation = await evaluate(`document.querySelector('.timeline-card__location')?.textContent.trim()`);
  console.log("Timeline location:", timelineLocation);
  if (timelineLocation !== "青岛 · 小麦岛") {
    throw new Error(`Location is missing from album timeline: ${timelineLocation}`);
  }
  await screenshot("39-location-timeline");

  const globalTimeline = await evaluate(`(async () => {
    location.hash = '#/timeline';
    await new Promise((resolve) => setTimeout(resolve, 500));
    return document.querySelector('.timeline-card__location')?.textContent.trim();
  })()`);
  console.log("Global timeline location:", globalTimeline);
  if (globalTimeline !== "青岛 · 小麦岛") {
    throw new Error(`Location is missing from global timeline: ${globalTimeline}`);
  }
  await screenshot("40-location-global-timeline");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Location verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && albumId && photoId) {
    try {
      await evaluate(`(async () => {
        await fetch('/api/photos/${photoId}', { method: 'DELETE' });
        await fetch('/api/albums/${albumId}', { method: 'DELETE' });
        return true;
      })()`);
      console.log("Temporary location content cleaned up.");
    } catch (error) {
      console.error("Cleanup failed:", error.message);
    }
  }
  try {
    socket?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  await sleep(600);
  await fs.rm(PROFILE, { recursive: true, force: true }).catch(() => {});
}
