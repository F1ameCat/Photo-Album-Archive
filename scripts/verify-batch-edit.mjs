/**
 * End-to-end check for batch editing price and shooting time.
 * Creates a temporary album with three photos, exercises the real UI, verifies
 * the persisted state, and removes the temporary content.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9237;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-batch");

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
const photoIds = [];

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
  await navigate(`${BASE}/?batch-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '批量修改验证', description: '批量价格与时间测试' })
    }).then((response) => response.json());
    const seeds = ['coast.jpg', 'alpine.jpg', 'dunes.jpg'];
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
        dataUrl,
        name: seeds[i],
        title: '批量测试 ' + (i + 1),
        description: '待批量修改',
        location: '旧地点 ' + String.fromCharCode(65 + i),
        price: 10 + i * 10,
        takenAt: '2026-11-0' + (i + 1),
        width: 1600,
        height: 1100
      });
    }
    const upload = await fetch('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumId: album.album.id, photos })
    }).then((response) => response.json());
    return {
      albumId: album.album.id,
      ids: upload.photos.map((photo) => photo.id),
      beforeTotal: upload.state.albums.find((entry) => entry.id === album.album.id).totalPrice
    };
  })()`);
  albumId = setup.albumId;
  photoIds.push(...setup.ids);
  console.log("Temporary batch album:", JSON.stringify(setup));

  await navigate(`${BASE}/?batch-check=2#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('[data-action="toggle-select-mode"]')?.click()`);
  await sleep(300);
  await evaluate(`document.querySelector('[data-action="toggle-range-select"]')?.click()`);
  await sleep(300);
  const rangeMode = await evaluate(`(() => ({
    button: document.querySelector('[data-action="toggle-range-select"]')?.textContent.trim(),
    hint: document.querySelector('.range-select-hint')?.textContent.trim(),
    hintVisible: document.querySelector('.range-select-hint')?.classList.contains('is-visible')
  }))()`);
  console.log("Range mode:", JSON.stringify(rangeMode));
  if (!rangeMode.button?.includes("退出区间") || !rangeMode.hintVisible) {
    throw new Error(`Range selection mode did not start: ${JSON.stringify(rangeMode)}`);
  }
  await evaluate(`document.querySelectorAll('.photo-card__open')[0]?.click()`);
  await sleep(350);
  const rangeStart = await evaluate(`(() => ({
    selected: document.querySelectorAll('.photo-card.is-selected').length,
    startCount: document.querySelectorAll('.photo-card.is-range-start').length,
    hint: document.querySelector('.range-select-hint')?.textContent.trim()
  }))()`);
  console.log("Range start:", JSON.stringify(rangeStart));
  if (rangeStart.selected !== 1 || rangeStart.startCount !== 1 || !rangeStart.hint?.includes("已选定起点")) {
    throw new Error(`Range start was not marked: ${JSON.stringify(rangeStart)}`);
  }
  await evaluate(`document.querySelectorAll('.photo-card__open')[1]?.click()`);
  await sleep(350);
  const rangeEnd = await evaluate(`(() => ({
    selected: document.querySelectorAll('.photo-card.is-selected').length,
    startCount: document.querySelectorAll('.photo-card.is-range-start').length,
    hint: document.querySelector('.range-select-hint')?.textContent.trim(),
    titles: [...document.querySelectorAll('.photo-card.is-selected .photo-card__title')].map((node) => node.textContent.trim())
  }))()`);
  console.log("Range end:", JSON.stringify(rangeEnd));
  if (rangeEnd.selected !== 2 || rangeEnd.startCount !== 0 || !rangeEnd.titles.includes("批量测试 2")) {
    throw new Error(`Range selection did not select all photos between endpoints: ${JSON.stringify(rangeEnd)}`);
  }
  await screenshot("59-range-selection");
  await evaluate(`document.querySelector('[data-action="clear-selection"]')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelector('[data-action="toggle-range-select"]')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelector('[data-action="select-all"]')?.click()`);
  await sleep(300);
  const dockVisible = await evaluate(`!!document.querySelector('.selection-dock [data-action="open-batch-edit"]')`);
  if (!dockVisible) throw new Error("Batch edit action is not visible in the selection dock");
  await evaluate(`document.querySelector('[data-action="open-batch-edit"]')?.click()`);
  await waitUntil(`!!document.querySelector('#batch-edit-form')`, 5000, "batch edit modal");
  const initial = await evaluate(`(() => ({
    submitDisabled: document.querySelector('#batch-edit-submit')?.disabled,
    priceDisabled: document.querySelector('[data-batch-input="price"]')?.disabled,
    timeDisabled: document.querySelector('[data-batch-input="takenAt"]')?.disabled,
    dateType: document.querySelector('[data-batch-input="takenAt"]')?.type,
    locationDisabled: document.querySelector('[data-batch-input="location"]')?.disabled,
    locationValue: document.querySelector('[data-batch-input="location"]')?.value,
    count: document.querySelector('.batch-selection-summary__copy strong')?.textContent
  }))()`);
  console.log("Batch modal initial:", JSON.stringify(initial));
  if (!initial.submitDisabled || !initial.priceDisabled || !initial.timeDisabled || !initial.locationDisabled) {
    throw new Error(`Batch edit modal should start with all fields disabled: ${JSON.stringify(initial)}`);
  }
  if (initial.dateType !== "date") throw new Error(`Batch date input must be date-only: ${JSON.stringify(initial)}`);
  await screenshot("35-batch-edit-modal");

  await evaluate(`(() => {
    document.querySelector('[data-batch-toggle="price"]').click();
    document.querySelector('[data-batch-toggle="takenAt"]').click();
    document.querySelector('[data-batch-toggle="location"]').click();
    const price = document.querySelector('[data-batch-input="price"]');
    price.value = '88.88';
    price.dispatchEvent(new Event('input', { bubbles: true }));
    const time = document.querySelector('[data-batch-input="takenAt"]');
    time.value = '2026-12-01';
    time.dispatchEvent(new Event('input', { bubbles: true }));
    const location = document.querySelector('[data-batch-input="location"]');
    location.value = '青岛 · 五四广场';
    location.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      submitDisabled: document.querySelector('#batch-edit-submit').disabled,
      priceDisabled: price.disabled,
      timeDisabled: time.disabled,
      locationDisabled: location.disabled
    };
  })()`);
  await sleep(300);
  await screenshot("35b-batch-edit-filled");

  await evaluate(`document.querySelector('#batch-edit-submit')?.click()`);
  await waitUntil(`!document.querySelector('#overlay-root .modal-panel')`, 20000, "batch edit save");
  await sleep(500);
  const after = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const album = data.state.albums.find((entry) => entry.id === ${JSON.stringify(albumId)});
    const photos = data.state.photos.filter((photo) => ${JSON.stringify(photoIds)}.includes(photo.id));
    return {
      totalPrice: album.totalPrice,
      prices: photos.map((photo) => photo.price),
      times: photos.map((photo) => photo.takenAt),
      locations: photos.map((photo) => photo.location),
      selectionCount: document.querySelectorAll('.photo-card.is-selected').length,
      dockVisible: !!document.querySelector('.selection-dock')
    };
  })()`);
  console.log("After batch edit:", JSON.stringify(after));
  if (after.totalPrice !== 266.64) throw new Error(`Album total should be 266.64, got ${after.totalPrice}`);
  if (!after.prices.every((price) => price === 88.88)) throw new Error(`Prices were not updated: ${after.prices}`);
  if (!after.times.every((time) => time === "2026-12-01")) {
    throw new Error(`Dates were not updated to date-only values: ${after.times}`);
  }
  if (!after.locations.every((location) => location === "青岛 · 五四广场")) {
    throw new Error(`Locations were not batch-updated: ${after.locations}`);
  }
  if (after.selectionCount !== 0 || after.dockVisible) {
    throw new Error(`Selection should clear after batch edit: ${JSON.stringify(after)}`);
  }
  await screenshot("36-album-after-batch-edit");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Batch edit verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && albumId) {
    try {
      await evaluate(`(async () => {
        const ids = ${JSON.stringify(photoIds)};
        for (const id of ids) await fetch('/api/photos/' + encodeURIComponent(id), { method: 'DELETE' });
        await fetch('/api/albums/' + encodeURIComponent(${JSON.stringify(albumId)}), { method: 'DELETE' });
        return true;
      })()`);
      console.log("Temporary batch content cleaned up.");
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
