/**
 * Verifies that timeline groups fall back to a deduplicated location summary
 * when card locations are hidden by cramped preview sizes.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9251;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-timeline-locations");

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

async function setTimelineSlider(id, value) {
  await evaluate(`(() => {
    const input = document.querySelector('#${id}');
    input.value = String(${value});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(450);
}

async function groupInfo() {
  return evaluate(`(() => [...document.querySelectorAll('.timeline-group')].map((group) => {
    const summary = group.querySelector('[data-timeline-locations]');
    const locations = [...(summary?.querySelectorAll('.timeline-day-location') || [])].map((node) => node.textContent.trim());
    const cards = [...group.querySelectorAll('.timeline-photos')];
    return {
      day: group.querySelector('.timeline-date__day')?.textContent.trim(),
      locations,
      summaryHidden: summary?.hidden,
      summaryAfterDayHead: summary?.previousElementSibling?.classList.contains('timeline-day-head'),
      columns: cards.map((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length),
      cardWidths: [...group.querySelectorAll('.timeline-card')].map((node) => Math.round(node.getBoundingClientRect().width)),
      visibleLocations: [...group.querySelectorAll('.timeline-card__location')].map((node) => node.getClientRects().length > 0)
    };
  }))()`);
}

let albumId = null;
let photoIds = [];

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
  await navigate(`${BASE}/?timeline-locations=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '时间线地点测试', description: '临时地点聚合测试' })
    }).then((response) => response.json());
    const blob = await fetch('/assets/seed/coast.jpg').then((response) => response.blob());
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const locationsA = ['青岛 · 小麦岛', '青岛 · 小麦岛', '青岛 · 小麦岛', '青岛 · 栈桥', '青岛 · 栈桥', '青岛 · 栈桥'];
    const locationsB = ['青岛 · 大学路', '青岛 · 大学路', '青岛 · 大学路', '青岛 · 大学路', '青岛 · 大学路', '青岛 · 大学路'];
    const photos = [];
    for (let i = 0; i < 12; i += 1) {
      const groupA = i < 6;
      photos.push({
        dataUrl,
        name: 'location-' + i + '.jpg',
        title: '地点测试 ' + String(i + 1).padStart(2, '0'),
        description: '地点聚合测试',
        location: groupA ? locationsA[i] : locationsB[i - 6],
        price: 0,
        takenAt: groupA ? '2026-12-15' : '2026-12-14',
        width: 1600,
        height: 1100
      });
    }
    const upload = await fetch('/api/photos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumId: album.album.id, photos })
    }).then((response) => response.json());
    return { albumId: album.album.id, photoIds: upload.photos.map((photo) => photo.id) };
  })()`);
  albumId = setup.albumId;
  photoIds = setup.photoIds;
  console.log("Temporary timeline-location album:", JSON.stringify({ albumId, photos: photoIds.length }));

  await navigate(`${BASE}/?timeline-locations=2#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('[data-action="set-album-view"][data-view="timeline"]')?.click()`);
  await waitUntil(`!!document.querySelector('.album-timeline')`, 5000, "album timeline");
  await sleep(400);

  const defaultGroups = await groupInfo();
  console.log("Album timeline default:", JSON.stringify(defaultGroups));
  if (defaultGroups.length !== 2) throw new Error(`Expected two timeline groups, got ${defaultGroups.length}`);
  if (defaultGroups.some((group) => group.summaryHidden !== true)) {
    throw new Error(`Location summary should stay hidden while card locations are visible: ${JSON.stringify(defaultGroups)}`);
  }
  if (defaultGroups.some((group) => group.visibleLocations.some((visible) => !visible))) {
    throw new Error(`Card locations should be visible at the default preview size: ${JSON.stringify(defaultGroups)}`);
  }

  await setTimelineSlider("album-timeline-density", 1);
  const compactGroups = await groupInfo();
  console.log("Album timeline compact:", JSON.stringify(compactGroups));
  const twoLocationGroup = compactGroups.find((group) => group.day === "15");
  const oneLocationGroup = compactGroups.find((group) => group.day === "14");
  if (!twoLocationGroup || !oneLocationGroup) throw new Error("Expected groups for the 15th and 14th");
  if (twoLocationGroup.summaryHidden !== false || oneLocationGroup.summaryHidden !== false) {
    throw new Error(`Location summary should appear when card locations are hidden: ${JSON.stringify(compactGroups)}`);
  }
  if (twoLocationGroup.locations.length !== 2 || oneLocationGroup.locations.length !== 1) {
    throw new Error(`Locations should be deduplicated per day: ${JSON.stringify(compactGroups)}`);
  }
  if (twoLocationGroup.visibleLocations.some(Boolean) || oneLocationGroup.visibleLocations.some(Boolean)) {
    throw new Error(`Card locations should be hidden at ten-column compact sizes: ${JSON.stringify(compactGroups)}`);
  }
  if (!twoLocationGroup.summaryAfterDayHead || !oneLocationGroup.summaryAfterDayHead) {
    throw new Error("Location summary should sit directly under the timeline day header");
  }
  await screenshot("57-album-timeline-location-summary");

  await setTimelineSlider("album-timeline-density", 8);
  const expanded = await groupInfo();
  console.log("Album timeline expanded:", JSON.stringify(expanded));
  if (expanded.some((group) => group.summaryHidden !== true)) {
    throw new Error(`Location summary should hide again when cards show locations: ${JSON.stringify(expanded)}`);
  }

  await evaluate(`location.hash = '#/timeline'`);
  await waitUntil(`!!document.querySelector('.timeline-list')`, 5000, "global timeline");
  await setTimelineSlider("timeline-density", 1);
  const globalGroups = await groupInfo();
  console.log("Global timeline compact:", JSON.stringify(globalGroups));
  const globalTwo = globalGroups.find((group) => group.day === "15");
  const globalOne = globalGroups.find((group) => group.day === "14");
  if (!globalTwo || !globalOne || globalTwo.locations.length !== 2 || globalOne.locations.length !== 1) {
    throw new Error(`Global timeline location summary is wrong: ${JSON.stringify(globalGroups)}`);
  }
  if (globalTwo.summaryHidden !== false || globalOne.summaryHidden !== false) {
    throw new Error(`Global timeline summaries should be visible at compact size: ${JSON.stringify(globalGroups)}`);
  }
  await screenshot("58-global-timeline-location-summary");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Timeline location verification failed:", error.stack || error.message);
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
      console.log("Temporary timeline-location content cleaned up.");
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
