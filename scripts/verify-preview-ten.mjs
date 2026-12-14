/**
 * Verifies that the smallest album/photo preview size is capped at ten per row
 * instead of showing every item. Creates temporary content and cleans it up.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9243;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-preview-ten");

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

async function setSliderEnd(id, end) {
  await evaluate(`(() => {
    const input = document.querySelector('#${id}');
    input.value = input.${end};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(450);
}

let tempAlbumIds = [];
let tempPhotoIds = [];
let photoAlbumId = null;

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
  await navigate(`${BASE}/?preview-ten=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const headers = { 'Content-Type': 'application/json' };
    const ids = [];
    for (let i = 1; i <= 12; i += 1) {
      const result = await fetch('/api/albums', {
        method: 'POST', headers,
        body: JSON.stringify({ name: '密度测试 ' + String(i).padStart(2, '0'), description: '临时相册' })
      }).then((response) => response.json());
      ids.push(result.album.id);
    }
    const photoAlbum = await fetch('/api/albums', {
      method: 'POST', headers,
      body: JSON.stringify({ name: '密度照片测试', description: '临时照片' })
    }).then((response) => response.json());
    ids.push(photoAlbum.album.id);
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nS0AAAAASUVORK5CYII=';
    const photos = Array.from({ length: 12 }, (_, index) => ({
      dataUrl: 'data:image/png;base64,' + png,
      name: 'pixel-' + index + '.png',
      title: '像素 ' + (index + 1),
      description: '',
      price: 0,
      takenAt: '2026-12-0' + ((index % 5) + 1) + 'T10:00:00+08:00',
      width: 1,
      height: 1
    }));
    const upload = await fetch('/api/photos', {
      method: 'POST', headers,
      body: JSON.stringify({ albumId: photoAlbum.album.id, photos })
    }).then((response) => response.json());
    return {
      albumIds: ids,
      photoAlbumId: photoAlbum.album.id,
      photoIds: upload.photos.map((photo) => photo.id)
    };
  })()`);
  tempAlbumIds = setup.albumIds;
  tempPhotoIds = setup.photoIds;
  photoAlbumId = setup.photoAlbumId;
  console.log("Temporary preview content:", JSON.stringify({ albums: tempAlbumIds.length, photos: tempPhotoIds.length }));

  await navigate(`${BASE}/?preview-ten=2#/albums`, 1000);
  const albumDefault = await evaluate(`(() => {
    const slider = document.querySelector('#album-density');
    return { value: slider.value, max: slider.max, output: document.querySelector('#album-density-output').textContent };
  })()`);
  console.log("Album slider default:", JSON.stringify(albumDefault));

  await setSliderEnd("album-density", "min");
  const albumMin = await evaluate(`(() => {
    const grid = document.querySelector('.album-grid');
    const slider = document.querySelector('#album-density');
    const root = slider.closest('.preview-slider');
    return {
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      output: document.querySelector('#album-density-output').textContent,
      sliderValue: slider.value,
      sliderMax: slider.max,
      leftLabel: root.querySelectorAll('.preview-slider__end')[0].textContent.trim(),
      rightLabel: root.querySelectorAll('.preview-slider__end')[1].textContent.trim(),
      hasAllLabel: root.textContent.includes('全部'),
      albumCount: document.querySelectorAll('.album-card:not(.album-card--new)').length
    };
  })()`);
  console.log("Album minimum size:", JSON.stringify(albumMin));
  if (albumMin.columns !== 10 || albumMin.output !== "每行 10 本" || albumMin.hasAllLabel) {
    throw new Error(`Album minimum should be 10 per row, got ${JSON.stringify(albumMin)}`);
  }
  if (albumMin.columns >= albumMin.albumCount) {
    throw new Error("Album minimum must not display every album in one row");
  }
  await screenshot("44-albums-min-10-columns");

  await setSliderEnd("album-density", "max");
  const albumMax = await evaluate(`(() => ({
    columns: getComputedStyle(document.querySelector('.album-grid')).gridTemplateColumns.split(' ').length,
    output: document.querySelector('#album-density-output').textContent
  }))()`);
  console.log("Album maximum size:", JSON.stringify(albumMax));
  if (albumMax.columns !== 3 || albumMax.output !== "每行 3 本") {
    throw new Error(`Album maximum should be 3 per row: ${JSON.stringify(albumMax)}`);
  }

  await navigate(`${BASE}/?preview-ten=3#/albums/${photoAlbumId}`, 900);
  await setSliderEnd("photo-density", "min");
  const photoMin = await evaluate(`(() => {
    const grid = document.querySelector('.photo-grid');
    const slider = document.querySelector('#photo-density');
    const root = slider.closest('.preview-slider');
    return {
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      output: document.querySelector('#photo-density-output').textContent,
      leftLabel: root.querySelectorAll('.preview-slider__end')[0].textContent.trim(),
      rightLabel: root.querySelectorAll('.preview-slider__end')[1].textContent.trim(),
      hasAllLabel: root.textContent.includes('全部'),
      photoCount: document.querySelectorAll('.photo-card').length
    };
  })()`);
  console.log("Photo minimum size:", JSON.stringify(photoMin));
  if (photoMin.columns !== 10 || photoMin.output !== "每行 10 张" || photoMin.hasAllLabel) {
    throw new Error(`Photo minimum should be 10 per row, got ${JSON.stringify(photoMin)}`);
  }
  if (photoMin.columns >= photoMin.photoCount) {
    throw new Error("Photo minimum must not display every photo in one row");
  }
  await screenshot("45-photos-min-10-columns");

  await setSliderEnd("photo-density", "max");
  const photoMax = await evaluate(`(() => ({
    columns: getComputedStyle(document.querySelector('.photo-grid')).gridTemplateColumns.split(' ').length,
    output: document.querySelector('#photo-density-output').textContent
  }))()`);
  console.log("Photo maximum size:", JSON.stringify(photoMax));
  if (photoMax.columns !== 3 || photoMax.output !== "每行 3 张") {
    throw new Error(`Photo maximum should be 3 per row: ${JSON.stringify(photoMax)}`);
  }

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Preview minimum verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && tempAlbumIds.length) {
    try {
      await evaluate(`(async () => {
        for (const id of ${JSON.stringify(tempPhotoIds)}) await fetch('/api/photos/' + encodeURIComponent(id), { method: 'DELETE' });
        for (const id of ${JSON.stringify(tempAlbumIds)}) await fetch('/api/albums/' + encodeURIComponent(id), { method: 'DELETE' });
        return true;
      })()`);
      console.log("Temporary preview content cleaned up.");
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
