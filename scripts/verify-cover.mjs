/**
 * End-to-end check for choosing a photo as its album cover.
 * Creates a temporary album with two photos and cleans up afterwards.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9245;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-cover");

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
let photoIds = [];
let targetPhotoId = null;
let targetSrc = null;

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
  await navigate(`${BASE}/?cover-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '封面选择验证', description: '临时封面测试' })
    }).then((response) => response.json());
    const seeds = ['coast.jpg', 'alpine.jpg'];
    const photos = [];
    for (let i = 0; i < seeds.length; i += 1) {
      const blob = await fetch('/assets/seed/' + seeds[i]).then((response) => response.blob());
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      photos.push({
        dataUrl, name: seeds[i], title: '封面候选 ' + (i + 1),
        description: '', price: 0,
        takenAt: '2026-12-0' + (i + 1) + 'T10:00:00+08:00',
        width: 1600, height: 1100
      });
    }
    const upload = await fetch('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumId: album.album.id, photos })
    }).then((response) => response.json());
    const albumState = upload.state.albums.find((entry) => entry.id === album.album.id);
    const target = upload.photos.find((photo) => photo.id !== albumState.coverPhotoId);
    return {
      albumId: album.album.id,
      photoIds: upload.photos.map((photo) => photo.id),
      initialCoverId: albumState.coverPhotoId,
      targetPhotoId: target.id,
      targetSrc: target.src
    };
  })()`);
  albumId = setup.albumId;
  photoIds = setup.photoIds;
  targetPhotoId = setup.targetPhotoId;
  targetSrc = setup.targetSrc;
  console.log("Temporary cover album:", JSON.stringify(setup));

  await navigate(`${BASE}/?cover-check=2#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('.photo-card__open[data-id="${targetPhotoId}"]')?.click()`);
  await waitUntil(`!!document.querySelector('.editor-cover')`, 5000, "photo editor cover action");
  const beforeButton = await evaluate(`(() => ({
    text: document.querySelector('.editor-cover')?.textContent.trim(),
    disabled: document.querySelector('.editor-cover')?.disabled
  }))()`);
  console.log("Cover button before:", JSON.stringify(beforeButton));
  if (beforeButton.disabled || !beforeButton.text.includes("设为封面")) {
    throw new Error(`Cover action should be available: ${JSON.stringify(beforeButton)}`);
  }
  await screenshot("46-set-cover-action");

  await evaluate(`document.querySelector('.editor-cover')?.click()`);
  await waitUntil(`document.querySelector('.editor-cover')?.disabled === true`, 10000, "cover saved");
  await sleep(500);
  const afterButton = await evaluate(`(() => ({
    text: document.querySelector('.editor-cover')?.textContent.trim(),
    disabled: document.querySelector('.editor-cover')?.disabled
  }))()`);
  console.log("Cover button after:", JSON.stringify(afterButton));
  if (!afterButton.disabled || !afterButton.text.includes("当前封面")) {
    throw new Error(`Cover action did not become current: ${JSON.stringify(afterButton)}`);
  }

  await evaluate(`document.querySelector('[data-action="close-modal"]')?.click()`);
  await sleep(500);
  const after = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const album = data.state.albums.find((entry) => entry.id === ${JSON.stringify(albumId)});
    const marked = [...document.querySelectorAll('.photo-card__cover-mark')].map((node) => node.closest('.photo-card')?.querySelector('.photo-card__open')?.dataset.id);
    return {
      coverPhotoId: album.coverPhotoId,
      coverSrc: album.cover,
      marked,
      heroSrc: document.querySelector('.album-hero__bg')?.getAttribute('src')
    };
  })()`);
  console.log("Album cover after:", JSON.stringify(after));
  if (after.coverPhotoId !== targetPhotoId) throw new Error("Album coverPhotoId was not updated");
  if (after.coverSrc !== targetSrc || after.heroSrc !== targetSrc) throw new Error("Album cover image did not update");
  if (!after.marked.includes(targetPhotoId)) throw new Error("Cover badge is missing from the selected photo");
  await screenshot("47-album-cover-updated");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Cover verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && albumId) {
    try {
      await evaluate(`(async () => {
        for (const id of ${JSON.stringify(photoIds)}) await fetch('/api/photos/' + encodeURIComponent(id), { method: 'DELETE' });
        await fetch('/api/albums/' + encodeURIComponent(${JSON.stringify(albumId)}), { method: 'DELETE' });
        return true;
      })()`);
      console.log("Temporary cover content cleaned up.");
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
