/**
 * Browser check that the sidebar's recent-albums list fills the available height,
 * keeps the footer visible, and scrolls when there are more albums than fit.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9259;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-sidebar-albums");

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
    "--disable-features=OverlayScrollbar",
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

let createdAlbumIds = [];

async function cleanupAlbums() {
  if (!socket || !createdAlbumIds.length) return;
  const ids = createdAlbumIds;
  await evaluate(`(async () => {
    for (const id of ${JSON.stringify(ids)}) await fetch('/api/albums/' + encodeURIComponent(id), { method: 'DELETE' });
    return true;
  })()`);
  createdAlbumIds = [];
  console.log("Temporary sidebar albums cleaned up.");
}

try {
  await waitForDebugger();
  const target = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent("about:blank")}`, {
    method: "PUT",
  }).then((response) => response.json());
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
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await navigate(`${BASE}/`, 500);
  await evaluate(`fetch('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'demo@lumen.app', password: 'lumen123' })
  }).then((response) => response.text())`);
  await navigate(`${BASE}/?sidebar-albums-check=1#/albums`, 900);

  createdAlbumIds = await evaluate(`(async () => {
    const ids = [];
    for (let i = 1; i <= 20; i += 1) {
      const number = String(i).padStart(2, '0');
      const result = await fetch('/api/albums', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '侧栏最近相册 ' + number, description: '侧栏空间验证' })
      }).then((response) => response.json());
      ids.push(result.album.id);
    }
    return ids;
  })()`);
  console.log("Temporary sidebar albums:", createdAlbumIds.length);

  await navigate(`${BASE}/?sidebar-albums-check=2#/albums`, 900);
  await waitUntil(`document.querySelectorAll('.mini-album').length > 5`, 5000, "sidebar albums list");

  const layout = await evaluate(`(() => {
    const list = document.querySelector('.mini-albums');
    const items = [...list.querySelectorAll('.mini-album')];
    const listRect = list.getBoundingClientRect();
    const visibleItems = items.filter((item) => {
      const rect = item.getBoundingClientRect();
      return rect.bottom > listRect.top + 1 && rect.top < listRect.bottom - 1;
    });
    const foot = document.querySelector('.side-foot').getBoundingClientRect();
    const account = document.querySelector('.account').getBoundingClientRect();
    const sidebar = document.querySelector('.sidebar');
    return {
      totalRendered: items.length,
      visibleCount: visibleItems.length,
      listHeight: listRect.height,
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
      scrollable: list.scrollHeight > list.clientHeight + 1,
      footerVisible: foot.bottom <= window.innerHeight + 1,
      accountVisible: account.bottom <= window.innerHeight + 1,
      sidebarNeedsScroll: sidebar.scrollHeight > sidebar.clientHeight + 1,
      names: items.map((item) => item.querySelector('.mini-album__name')?.textContent.trim())
    };
  })()`);
  console.log("Sidebar albums layout:", JSON.stringify(layout));
  if (layout.totalRendered < 23) throw new Error(`Sidebar should render all 23 albums: ${JSON.stringify(layout)}`);
  if (layout.visibleCount <= 5) throw new Error(`Sidebar should show more than the old five albums: ${JSON.stringify(layout)}`);
  if (!layout.scrollable) throw new Error(`Sidebar album list should scroll internally when it overflows: ${JSON.stringify(layout)}`);
  if (!layout.footerVisible || !layout.accountVisible) throw new Error(`Sidebar footer should stay visible: ${JSON.stringify(layout)}`);
  await screenshot("75-sidebar-recent-albums");

  await evaluate(`(() => {
    const list = document.querySelector('.mini-albums');
    list.scrollTop = list.scrollHeight;
  })()`);
  await sleep(250);
  const scrolled = await evaluate(`(() => {
    const list = document.querySelector('.mini-albums');
    const last = list.querySelector('.mini-album:last-child');
    const listRect = list.getBoundingClientRect();
    const lastRect = last.getBoundingClientRect();
    return { atBottom: Math.abs(list.scrollTop + list.clientHeight - list.scrollHeight) <= 1, lastVisible: lastRect.bottom <= listRect.bottom + 1 && lastRect.top >= listRect.top - 1 };
  })()`);
  console.log("Sidebar list scrolled to bottom:", JSON.stringify(scrolled));
  if (!scrolled.atBottom || !scrolled.lastVisible) throw new Error(`Sidebar album list should scroll to the last album: ${JSON.stringify(scrolled)}`);

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
  if (browserErrors.length) throw new Error("Browser logged errors while checking sidebar albums");
} catch (error) {
  console.error("Sidebar albums verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  try {
    await cleanupAlbums();
  } catch (error) {
    console.error("Cleanup failed:", error.message);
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
