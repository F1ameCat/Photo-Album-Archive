/**
 * End-to-end verification for the rotate/crop workspace.
 * Creates a temporary album + photo, edits the image through the real UI,
 * checks that the new file and dimensions are persisted, then cleans up.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9235;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-editor");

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

async function drag(x1, y1, x2, y2) {
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: x1,
    y: y1,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await sleep(60);
  for (let i = 1; i <= 6; i += 1) {
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: x1 + ((x2 - x1) * i) / 6,
      y: y1 + ((y2 - y1) * i) / 6,
      button: "left",
      buttons: 1,
    });
    await sleep(30);
  }
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x2,
    y: y2,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await sleep(250);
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
  await navigate(`${BASE}/?editor-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '图片编辑验证', description: '旋转与裁剪自动化验证' })
    }).then((response) => response.json());
    const blob = await fetch('/assets/seed/forest.jpg').then((response) => response.blob());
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
          name: 'forest.jpg',
          title: '构图测试',
          description: '未保存的简介',
          price: 88,
          takenAt: '2026-12-10T09:30:00+08:00',
          width: 1200,
          height: 1500
        }]
      })
    }).then((response) => response.json());
    return {
      albumId: album.album.id,
      photoId: upload.photos[0].id,
      src: upload.photos[0].src
    };
  })()`);
  albumId = setup.albumId;
  photoId = setup.photoId;
  console.log("Temporary photo:", JSON.stringify(setup));

  await navigate(`${BASE}/?editor-check=2#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await waitUntil(`!!document.querySelector('.image-adjust-banner')`, 5000, "photo editor");
  await evaluate(`(() => {
    const title = document.querySelector('#photo-form [name="title"]');
    title.value = '暂未保存的标题';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await evaluate(`document.querySelector('.image-adjust-banner')?.click()`);
  await waitUntil(`!!document.querySelector('#crop-frame')`, 8000, "crop workspace");
  await screenshot("22-image-editor-desktop");

  const before = await evaluate(`(() => {
    const canvas = document.querySelector('#crop-preview-canvas');
    const frame = document.querySelector('#crop-frame').getBoundingClientRect();
    return {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      frameWidth: frame.width,
      frameHeight: frame.height,
      readout: document.querySelector('#crop-output-size').textContent
    };
  })()`);
  console.log("Initial crop:", JSON.stringify(before));

  await evaluate(`document.querySelector('[data-action="crop-ratio"][data-ratio="4:5"]')?.click()`);
  await sleep(400);
  const ratioState = await evaluate(`(() => {
    const frame = document.querySelector('#crop-frame').getBoundingClientRect();
    return {
      width: frame.width,
      height: frame.height,
      ratio: frame.width / frame.height,
      active: document.querySelector('[data-action="crop-ratio"].is-active')?.dataset.ratio,
      readout: document.querySelector('#crop-output-size').textContent
    };
  })()`);
  console.log("4:5 crop:", JSON.stringify(ratioState));
  if (ratioState.active !== "4:5" || Math.abs(ratioState.ratio - 0.8) > 0.02) {
    throw new Error("The 4:5 crop ratio was not applied correctly");
  }

  const handle = await evaluate(`(() => {
    const rect = document.querySelector('.crop-handle--se').getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, beforeWidth: document.querySelector('#crop-frame').getBoundingClientRect().width };
  })()`);
  await drag(handle.x, handle.y, handle.x - 50, handle.y - 60);
  const resized = await evaluate(`(() => {
    const rect = document.querySelector('#crop-frame').getBoundingClientRect();
    return { width: rect.width, height: rect.height, ratio: rect.width / rect.height };
  })()`);
  console.log("After resize:", JSON.stringify(resized));
  if (!(resized.width < handle.beforeWidth) || Math.abs(resized.ratio - 0.8) > 0.03) {
    throw new Error("Dragging the crop handle did not preserve the 4:5 ratio");
  }

  await evaluate(`(() => {
    const fine = document.querySelector('#fine-angle');
    fine.value = '6.5';
    fine.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(700);
  const fine = await evaluate(`(() => {
    const frame = document.querySelector('#crop-frame').getBoundingClientRect();
    return {
      value: document.querySelector('#fine-angle').value,
      readout: document.querySelector('#fine-angle-output').textContent,
      width: frame.width,
      height: frame.height,
      ratio: frame.width / frame.height
    };
  })()`);
  console.log("Fine angle:", JSON.stringify(fine));
  if (fine.readout !== "+6.5°") throw new Error(`Fine angle readout is wrong: ${fine.readout}`);
  if (Math.abs(fine.width - resized.width) > 2 || Math.abs(fine.ratio - 0.8) > 0.03) {
    throw new Error(`Fine angle should preserve the crop: ${JSON.stringify(fine)}`);
  }

  await evaluate(`document.querySelector('[data-action="rotate-image"][data-angle="90"]')?.click()`);
  await sleep(500);
  const rotated = await evaluate(`(() => {
    const canvas = document.querySelector('#crop-preview-canvas');
    const frame = document.querySelector('#crop-frame').getBoundingClientRect();
    return { canvasWidth: canvas.width, canvasHeight: canvas.height, ratio: frame.width / frame.height };
  })()`);
  console.log("After rotate + reset crop:", JSON.stringify(rotated));
  if ((before.canvasWidth - before.canvasHeight) * (rotated.canvasWidth - rotated.canvasHeight) >= 0) {
    throw new Error("Rotating did not flip the preview orientation");
  }
  await screenshot("23-image-editor-rotated-crop");

  await evaluate(`document.querySelector('#image-edit-save')?.click()`);
  await waitUntil(`!document.querySelector('#image-editor-root .image-editor-panel')`, 20000, "image save");
  const after = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const photo = data.state.photos.find((entry) => entry.id === ${JSON.stringify(photoId)});
    return {
      src: photo.src,
      width: photo.width,
      height: photo.height,
      editorStillOpen: !!document.querySelector('#photo-form'),
      imageEditorClosed: !document.querySelector('#image-editor-root .image-editor-panel'),
      preservedTitle: document.querySelector('#photo-form [name="title"]')?.value,
      previewSrc: document.querySelector('.editor-visual__img')?.getAttribute('src')
    };
  })()`);
  console.log("After save:", JSON.stringify(after));
  if (after.src === setup.src) throw new Error("Saved photo still uses the original file");
  if (!after.editorStillOpen || !after.imageEditorClosed) {
    throw new Error("Save should return to the metadata editor");
  }
  if (after.preservedTitle !== "暂未保存的标题") {
    throw new Error("Unsaved metadata was lost while editing the image");
  }
  if (after.previewSrc !== after.src) throw new Error("Metadata editor did not refresh the new image");
  await screenshot("24-photo-editor-after-crop");

  await evaluate(`document.querySelector('[data-action="close-modal"]')?.click()`);
  await sleep(250);
  await setViewport(390, 844);
  await navigate(`${BASE}/?editor-check=3#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await waitUntil(`!!document.querySelector('.image-adjust-banner')`, 5000, "mobile photo editor");
  await evaluate(`document.querySelector('.image-adjust-banner')?.click()`);
  await waitUntil(`!!document.querySelector('#crop-frame')`, 8000, "mobile crop workspace");
  await screenshot("25-image-editor-mobile");
  if (await evaluate(`document.body.scrollWidth > window.innerWidth`)) {
    throw new Error("Horizontal overflow in mobile image editor");
  }

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Image editor verification failed:", error.stack || error.message);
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
      console.log("Temporary album and photo cleaned up.");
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
