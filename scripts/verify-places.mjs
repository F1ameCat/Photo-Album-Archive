/**
 * Browser check for the frosted album-name pill and the new Places timeline view.
 * Creates a temporary album and cleans it up.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9253;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-places");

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

async function clickPlace(name) {
  const clicked = await evaluate(`(() => {
    const chip = [...document.querySelectorAll('.place-chip')].find((node) => node.querySelector('.place-chip__name')?.textContent.trim() === ${JSON.stringify(
      name,
    )});
    chip?.click();
    return Boolean(chip);
  })()`);
  if (!clicked) throw new Error(`Place filter was not found: ${name}`);
  await sleep(350);
}

async function placeInfo() {
  return evaluate(`(() => ({
    route: location.hash,
    active: document.querySelector('.place-chip.is-active .place-chip__name')?.textContent.trim(),
    summary: document.querySelector('.timeline-summary')?.textContent.trim(),
    cards: [...document.querySelectorAll('.timeline-card__title')].map((node) => node.textContent.trim()),
    dates: document.querySelectorAll('.timeline-date').length,
    density: !!document.querySelector('#places-density')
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
  await navigate(`${BASE}/?places-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const album = await fetch('/api/albums', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '地点视图验证', description: '临时地点筛选测试' })
    }).then((response) => response.json());
    const blob = await fetch('/assets/seed/coast.jpg').then((response) => response.blob());
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const rows = [
      ['地点视图 A', '2026-12-15', '地点视图 A 1'],
      ['地点视图 A', '2026-12-15', '地点视图 A 2'],
      ['地点视图 A', '2026-12-15', '地点视图 A 3'],
      ['地点视图 B', '2026-12-14', '地点视图 B 1'],
      ['地点视图 B', '2026-12-14', '地点视图 B 2'],
      ['', '2026-12-13', '地点视图 未记录']
    ];
    const photos = rows.map(([location, takenAt, title], index) => ({
      dataUrl,
      name: 'place-' + index + '.jpg',
      title,
      description: '地点视图测试',
      location,
      price: 0,
      takenAt,
      width: 1600,
      height: 1100
    }));
    const upload = await fetch('/api/photos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumId: album.album.id, photos })
    }).then((response) => response.json());
    return { albumId: album.album.id, photoIds: upload.photos.map((photo) => photo.id) };
  })()`);
  albumId = setup.albumId;
  photoIds = setup.photoIds;
  console.log("Temporary places album:", JSON.stringify({ albumId, photos: photoIds.length }));

  await navigate(`${BASE}/?places-check=2#/albums`, 900);
  const pill = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.album-card')].find((node) => node.querySelector('.album-card__name')?.textContent.trim() === '地点视图验证');
    const title = card?.querySelector('.album-card__cover-title h3');
    if (!title) return null;
    const style = getComputedStyle(title);
    return {
      background: style.backgroundColor,
      backdrop: style.backdropFilter || style.webkitBackdropFilter,
      radius: style.borderRadius,
      paddingTop: style.paddingTop,
      name: card.querySelector('.album-card__name')?.textContent.trim()
    };
  })()`);
  console.log("Album name pill:", JSON.stringify(pill));
  if (!pill) throw new Error("Temporary album card was not found");
  if (pill.background === "rgba(0, 0, 0, 0)" || pill.backdrop === "none" || pill.radius !== "999px" || pill.paddingTop === "0px") {
    throw new Error(`Album name should have a frosted capsule: ${JSON.stringify(pill)}`);
  }
  await screenshot("60-album-name-pill");

  await evaluate(`document.querySelector('a[href="#/places"]')?.click()`);
  await waitUntil(`!!document.querySelector('.place-filter-panel')`, 5000, "places page");
  await sleep(400);
  const places = await evaluate(`(() => ({
    nav: document.querySelector('a[href="#/places"]')?.textContent.trim(),
    title: document.querySelector('.page-title')?.textContent.trim(),
    chips: [...document.querySelectorAll('.place-chip')].map((node) => ({
      name: node.querySelector('.place-chip__name')?.textContent.trim(),
      count: node.querySelector('.place-chip__count')?.textContent.trim(),
      active: node.classList.contains('is-active')
    })),
    hasSlider: !!document.querySelector('#places-density'),
    hasDateNodes: document.querySelectorAll('.timeline-date').length > 0
  }))()`);
  console.log("Places page:", JSON.stringify(places));
  if (!places.nav?.includes("地点") || places.title !== "地点") throw new Error(`Places route is incomplete: ${JSON.stringify(places)}`);
  if (!places.hasSlider || !places.hasDateNodes) throw new Error(`Places page should include timeline controls and date nodes: ${JSON.stringify(places)}`);
  for (const name of ["地点视图 A", "地点视图 B", "未记录地点"]) {
    if (!places.chips.some((chip) => chip.name === name)) throw new Error(`Missing location filter: ${name}`);
  }
  if (places.chips.find((chip) => chip.name === "地点视图 A")?.count !== "3") {
    throw new Error(`Location A count should be 3: ${JSON.stringify(places.chips)}`);
  }
  await screenshot("61-places-view");

  await clickPlace("地点视图 A");
  const filteredA = await placeInfo();
  console.log("Filtered by A:", JSON.stringify(filteredA));
  if (filteredA.active !== "地点视图 A" || filteredA.cards.length !== 3 || filteredA.cards.some((title) => !title.startsWith("地点视图 A"))) {
    throw new Error(`Location A filter is wrong: ${JSON.stringify(filteredA)}`);
  }
  if (!filteredA.dates || !filteredA.summary?.includes("3 张拍立得")) {
    throw new Error(`Location A filtered timeline is wrong: ${JSON.stringify(filteredA)}`);
  }
  await screenshot("62-places-filtered");

  await clickPlace("地点视图 B");
  const filteredB = await placeInfo();
  console.log("Filtered by B:", JSON.stringify(filteredB));
  if (filteredB.active !== "地点视图 B" || filteredB.cards.length !== 2 || filteredB.cards.some((title) => !title.startsWith("地点视图 B"))) {
    throw new Error(`Location B filter is wrong: ${JSON.stringify(filteredB)}`);
  }

  await clickPlace("未记录地点");
  const filteredUnknown = await placeInfo();
  console.log("Filtered by unknown:", JSON.stringify(filteredUnknown));
  if (filteredUnknown.active !== "未记录地点" || !filteredUnknown.cards.includes("地点视图 未记录")) {
    throw new Error(`Unknown-location filter is wrong: ${JSON.stringify(filteredUnknown)}`);
  }
  if (filteredUnknown.cards.some((title) => title.startsWith("地点视图 A") || title.startsWith("地点视图 B"))) {
    throw new Error("Unknown-location filter must not include located photos");
  }

  await clickPlace("全部拍立得");
  const all = await placeInfo();
  console.log("All images:", JSON.stringify({ active: all.active, count: all.cards.length }));
  if (
    all.active !== "全部拍立得" ||
    !all.cards.includes("地点视图 A 1") ||
    !all.cards.includes("地点视图 B 1") ||
    !all.cards.includes("地点视图 未记录")
  ) {
    throw new Error(`All images filter should include the temporary six photos: ${JSON.stringify(all)}`);
  }

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Places verification failed:", error.stack || error.message);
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
      console.log("Temporary places content cleaned up.");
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
