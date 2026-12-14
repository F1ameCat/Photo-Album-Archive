/**
 * Visual smoke test for the Lumen Gallery.
 *
 * Launches a local headless Chrome, signs in with the demo account through the
 * real HTTP API, captures key views, and reports browser console/runtime
 * errors. Requires network access to the local server only.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9231;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile");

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
      /* Chrome is still starting. */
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

async function navigate(url, waitMs = 1000) {
  const loaded = waitEvent("Page.loadEventFired").catch(() => null);
  await send("Page.navigate", { url });
  await loaded;
  await sleep(waitMs);
}

async function screenshot(name, fullPage = false) {
  const params = { format: "png", fromSurface: true, captureBeyondViewport: fullPage };
  if (fullPage) {
    const metrics = await send("Page.getLayoutMetrics");
    const size = metrics.cssContentSize;
    params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 };
  }
  const result = await send("Page.captureScreenshot", params);
  const file = path.join(OUT, `${name}.png`);
  await fs.writeFile(file, Buffer.from(result.data, "base64"));
  console.log(`Captured ${path.relative(process.cwd(), file)}`);
}

async function evaluate(expression, awaitPromise = true) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || "Page evaluation failed");
  }
  return result.result?.value;
}

async function setViewport(width, height) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 700,
  });
}

async function waitUntil(expression, timeout = 25000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await evaluate(expression);
    if (value) return value;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function runWorkflowTest() {
  console.log("Running end-to-end browser workflow…");
  const setup = await evaluate(`(async () => {
    const headers = { 'Content-Type': 'application/json' };
    const a = await fetch('/api/albums', {
      method: 'POST', headers, body: JSON.stringify({ name: '浏览器验证 A', description: 'E2E 总价测试' })
    }).then((response) => response.json());
    const b = await fetch('/api/albums', {
      method: 'POST', headers, body: JSON.stringify({ name: '浏览器验证 B', description: 'E2E 移动测试' })
    }).then((response) => response.json());
    return { a: a.album.id, b: b.album.id };
  })()`);
  const { a: albumA, b: albumB } = setup;

  await navigate(`${BASE}/?e2e=1#/albums/${albumA}`, 1000);
  await evaluate(`document.querySelector('[data-action="open-upload"]')?.click()`);
  await waitUntil(`!!document.querySelector('#upload-input')`, 5000, "upload input");

  await send("DOM.enable");
  const documentNode = await send("DOM.getDocument", { depth: -1, pierce: true });
  const inputNode = await send("DOM.querySelector", {
    nodeId: documentNode.root.nodeId,
    selector: "#upload-input",
  });
  if (!inputNode.nodeId) throw new Error("Upload input node not found");
  await send("DOM.setFileInputFiles", {
    nodeId: inputNode.nodeId,
    files: [path.resolve("public/assets/seed/coast.jpg")],
  });
  await sleep(500);
  const previewCount = await evaluate(`document.querySelectorAll('.upload-item').length`);
  if (previewCount !== 1) throw new Error(`Expected one upload preview, got ${previewCount}`);
  await screenshot("14-upload-preview-desktop");
  await evaluate(`document.querySelector('#upload-submit')?.click()`);
  await waitUntil(`!document.querySelector('#overlay-root .modal-panel')`, 30000, "upload completion");

  let albumState = await evaluate(
    `fetch('/api/state').then((response) => response.json()).then((data) => data.state.albums.find((album) => album.id === ${JSON.stringify(
      albumA,
    )}))`,
  );
  if (albumState.photoCount !== 1) throw new Error(`Upload did not add a photo: ${JSON.stringify(albumState)}`);
  console.log("Upload via UI: 1 photo, album total", albumState.totalPrice);

  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await waitUntil(`!!document.querySelector('#photo-form [name="price"]')`, 5000, "photo editor");
  await evaluate(`(() => {
    const price = document.querySelector('#photo-form [name="price"]');
    price.value = '321.5';
    price.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#photo-form button[type="submit"]').click();
    return true;
  })()`);
  await waitUntil(`!document.querySelector('#overlay-root .modal-panel')`, 15000, "photo save");
  albumState = await evaluate(
    `fetch('/api/state').then((response) => response.json()).then((data) => data.state.albums.find((album) => album.id === ${JSON.stringify(
      albumA,
    )}))`,
  );
  if (albumState.totalPrice !== 321.5) {
    throw new Error(`Editing price did not update album total: ${JSON.stringify(albumState)}`);
  }
  console.log("Photo edit via UI: album total", albumState.totalPrice);

  await evaluate(`document.querySelector('[data-action="toggle-select-mode"]')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelector('.photo-card__check')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelector('[data-action="open-move"]')?.click()`);
  await waitUntil(`!!document.querySelector('[data-action="move-target"]')`, 5000, "move modal");
  await evaluate(
    `document.querySelector('[data-action="move-target"][data-id=${JSON.stringify(albumB)}]')?.click()`,
  );
  await sleep(200);
  await evaluate(`document.querySelector('#move-submit')?.click()`);
  await waitUntil(`!document.querySelector('#overlay-root .modal-panel')`, 15000, "batch move completion");

  const movedState = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => ({
    a: data.state.albums.find((album) => album.id === ${JSON.stringify(albumA)}),
    b: data.state.albums.find((album) => album.id === ${JSON.stringify(albumB)})
  }))`);
  if (movedState.a.totalPrice !== 0 || movedState.b.totalPrice !== 321.5 || movedState.b.photoCount !== 1) {
    throw new Error(`Batch move did not update totals: ${JSON.stringify(movedState)}`);
  }
  console.log("Batch move via UI: A total 0, B total 321.5");

  await navigate(`${BASE}/#/albums/${albumB}`, 700);
  await screenshot("15-e2e-moved-desktop");

  await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const photo = data.state.photos.find((entry) => entry.albumId === ${JSON.stringify(albumB)});
    if (photo) await fetch('/api/photos/' + encodeURIComponent(photo.id), { method: 'DELETE' });
    await fetch('/api/albums/' + encodeURIComponent(${JSON.stringify(albumA)}), { method: 'DELETE' });
    await fetch('/api/albums/' + encodeURIComponent(${JSON.stringify(albumB)}), { method: 'DELETE' });
    return true;
  })()`);
  console.log("E2E cleanup complete.");
}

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
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      browserErrors.push(
        `Console: ${message.params.args.map((arg) => arg.value || arg.description || "").join(" ")}`,
      );
    }
    const waiter = eventWaiters.get(message.method);
    if (waiter) waiter(message.params);
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await setViewport(1440, 1000);
  await navigate(`${BASE}/`, 700);
  await screenshot("01-login-desktop");

  await evaluate(`(async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo@lumen.app', password: 'lumen123' })
    });
    return { status: response.status, body: await response.text() };
  })()`);
  await navigate(`${BASE}/?session=1#/albums`, 1400);
  await screenshot("02-albums-desktop");
  await screenshot("02-albums-desktop-full", true);

  await navigate(`${BASE}/#/albums/a_north`, 900);
  await screenshot("03-album-desktop");

  await evaluate(`document.querySelector('[data-action="open-upload"]')?.click()`);
  await sleep(450);
  await screenshot("04-upload-desktop");
  await evaluate(`document.querySelector('.modal-close')?.click()`);
  await sleep(250);

  await evaluate(`document.querySelector('.select-toggle')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelectorAll('.photo-card__check')[0]?.click()`);
  await sleep(200);
  await evaluate(`document.querySelectorAll('.photo-card__check')[1]?.click()`);
  await sleep(300);
  await screenshot("05-selection-desktop");
  await evaluate(`document.querySelector('[data-action="open-move"]')?.click()`);
  await sleep(350);
  await screenshot("06-move-desktop");
  await evaluate(`document.querySelector('.modal-close')?.click()`);
  await sleep(200);
  await evaluate(`document.querySelector('[data-action="toggle-select-mode"]')?.click()`);
  await sleep(250);

  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await sleep(600);
  await screenshot("07-editor-desktop");

  await evaluate(`document.querySelector('[data-action="close-modal"]')?.click()`);
  await sleep(250);
  await navigate(`${BASE}/#/timeline`, 1000);
  await screenshot("08-timeline-desktop");
  await screenshot("08-timeline-desktop-full", true);

  await setViewport(390, 844);
  await navigate(`${BASE}/#/albums`, 900);
  await screenshot("09-albums-mobile");
  await evaluate(`document.querySelector('[data-action="open-sidebar"]')?.click()`);
  await sleep(500);
  await screenshot("10-sidebar-mobile");
  await evaluate(`document.querySelector('[data-action="close-sidebar"]')?.click()`);
  await sleep(250);
  await navigate(`${BASE}/#/timeline`, 900);
  await screenshot("11-timeline-mobile");
  await evaluate(`document.querySelector('.timeline-card__open')?.click()`);
  await sleep(500);
  await screenshot("12-editor-mobile");
  await evaluate(`document.querySelector('.modal-close')?.click()`);
  await sleep(200);

  await setViewport(1440, 1000);
  await runWorkflowTest();
  await navigate(`${BASE}/?final=1#/timeline`, 1100);

  const state = await evaluate(`(async () => {
    const response = await fetch('/api/health');
    return {
      health: response.status,
      title: document.title,
      cards: document.querySelectorAll('.timeline-card').length,
      bodyWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth
    };
  })()`);
  console.log("Final page probe:", JSON.stringify(state));
  if (state.cards !== 12) throw new Error(`Expected 12 timeline cards, got ${state.cards}`);
  if (state.bodyWidth > state.viewportWidth) {
    throw new Error(`Horizontal overflow at ${state.viewportWidth}px: body ${state.bodyWidth}px`);
  }
  await screenshot("16-final-timeline-desktop");

  await setViewport(390, 844);
  await evaluate(`(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.reload();
    return true;
  })()`);
  await sleep(1000);
  await screenshot("13-login-mobile");
  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Capture failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  try {
    socket?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  await sleep(600);
  await fs.rm(PROFILE, { recursive: true, force: true }).catch(() => {});
}
