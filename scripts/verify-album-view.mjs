/**
 * Focused visual/behavior check for the album/photo preview sliders and
 * first-seen metadata. Starts a local headless Chrome, signs in to the demo
 * account, and exercises both ends of each slider. Does not modify content.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9233;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-density");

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

async function albumGridInfo() {
  return evaluate(`(() => {
    const grid = document.querySelector('.album-grid');
    const input = document.querySelector('#album-density');
    const firstCard = document.querySelector('.album-card:not(.album-card--new)');
    const cardRect = firstCard?.getBoundingClientRect();
    const title = firstCard?.querySelector('.album-card__cover-title');
    const body = firstCard?.querySelector('.album-card__body');
    return {
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      output: document.querySelector('#album-density-output')?.textContent,
      sliderValue: input?.value,
      sliderMax: input?.max,
      stored: localStorage.getItem('lumen.albumColumns'),
      cardCount: document.querySelectorAll('.album-card:not(.album-card--new)').length,
      newCardHidden: document.querySelector('.album-card--new')?.classList.contains('is-hidden'),
      cardWidth: Math.round(cardRect?.width || 0),
      titleDisplay: title ? getComputedStyle(title).display : null,
      bodyDisplay: body ? getComputedStyle(body).display : null,
      meta: [...document.querySelectorAll('.album-card__cover-meta')].map((node) => node.innerText.trim())
    };
  })()`);
}

async function photoGridInfo() {
  return evaluate(`(() => {
    const grid = document.querySelector('.photo-grid');
    const input = document.querySelector('#photo-density');
    const firstCard = document.querySelector('.photo-card');
    const cardRect = firstCard?.getBoundingClientRect();
    const body = firstCard?.querySelector('.photo-card__body');
    return {
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
      output: document.querySelector('#photo-density-output')?.textContent,
      sliderValue: input?.value,
      sliderMax: input?.max,
      sliderDisabled: input?.disabled,
      cardCount: document.querySelectorAll('.photo-card').length,
      cardWidth: Math.round(cardRect?.width || 0),
      bodyDisplay: body ? getComputedStyle(body).display : null,
      stored: localStorage.getItem('lumen.photoColumns')
    };
  })()`);
}

async function setSlider(id, value) {
  return evaluate(`(() => {
    const input = document.querySelector('#${id}');
    if (!input) return null;
    input.value = String(${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { value: input.value, max: input.max, min: input.min };
  })()`);
}

async function setSliderEnd(id, end) {
  return evaluate(`(() => {
    const input = document.querySelector('#${id}');
    if (!input) return null;
    input.value = input.${end};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { value: input.value, max: input.max, min: input.min };
  })()`);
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
  await navigate(`${BASE}/?density-check=1#/albums`, 1200);

  const standard = await albumGridInfo();
  await screenshot("26-albums-slider-standard");
  console.log("Standard:", JSON.stringify(standard));
  if (standard.columns !== 3) throw new Error(`Default album columns should be 3, got ${standard.columns}`);
  if (!standard.output.includes("每行 3 本")) throw new Error(`Unexpected default label: ${standard.output}`);
  const coastMeta = standard.meta.find((text) => text.includes("初见时间") && text.includes("2026.11.22"));
  const now = new Date();
  const firstSeen = new Date("2026-11-22T17:42:00+08:00");
  const expectedDays = Math.max(
    0,
    Math.round(
      (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
        Date.UTC(firstSeen.getFullYear(), firstSeen.getMonth(), firstSeen.getDate())) /
        86400000,
    ),
  );
  if (!coastMeta || !coastMeta.includes(`${expectedDays} 天`)) {
    throw new Error(`First-seen/day count is wrong (expected ${expectedDays} days): ${JSON.stringify(standard.meta)}`);
  }

  await setSliderEnd("album-density", "min");
  await sleep(500);
  const all = await albumGridInfo();
  await screenshot("27-albums-slider-all");
  console.log("All albums:", JSON.stringify(all));
  if (all.columns !== all.cardCount) {
    throw new Error(`Leftmost slider should show all ${all.cardCount} albums, got ${all.columns} columns`);
  }
  if (!all.output.includes("全部") || !all.newCardHidden) {
    throw new Error(`All-albums state is incomplete: ${JSON.stringify(all)}`);
  }
  if (all.stored !== String(all.cardCount)) {
    throw new Error(`Album slider preference was not persisted: ${all.stored}`);
  }

  await setSliderEnd("album-density", "max");
  await sleep(400);
  const largest = await albumGridInfo();
  await screenshot("28-albums-slider-largest");
  console.log("Largest desktop albums:", JSON.stringify(largest));
  if (largest.columns !== 3 || !largest.output.includes("每行 3 本")) {
    throw new Error(`Desktop album previews should cap at 3 per row: ${JSON.stringify(largest)}`);
  }

  await setViewport(390, 844);
  await sleep(500);
  await setSliderEnd("album-density", "min");
  await sleep(500);
  const mobileAll = await albumGridInfo();
  await screenshot("29-albums-slider-mobile-all");
  console.log("Mobile all albums:", JSON.stringify(mobileAll));
  if (mobileAll.columns !== mobileAll.cardCount) throw new Error("Mobile slider did not show all albums");
  if (mobileAll.titleDisplay !== "none" || mobileAll.bodyDisplay !== "none") {
    throw new Error(`Tiny album cards should hide title/body: ${JSON.stringify(mobileAll)}`);
  }
  if (await evaluate(`document.body.scrollWidth > window.innerWidth`)) {
    throw new Error("Horizontal overflow in mobile all-albums view");
  }

  await setSliderEnd("album-density", "max");
  await sleep(400);
  const mobileLargest = await albumGridInfo();
  console.log("Mobile largest albums:", JSON.stringify(mobileLargest));
  if (mobileLargest.columns !== 1 || !mobileLargest.output.includes("每行 1 本")) {
    throw new Error(`Mobile should allow a single large album: ${JSON.stringify(mobileLargest)}`);
  }

  await setViewport(1440, 1000);
  await navigate(`${BASE}/?density-check=2#/albums/a_coast`, 900);
  const photoAll = await photoGridInfo();
  await screenshot("30-photo-slider-all");
  console.log("Photos default/all:", JSON.stringify(photoAll));
  if (photoAll.columns !== 3 || photoAll.cardCount !== 3) {
    throw new Error(`Desktop photos should cap at 3 columns: ${JSON.stringify(photoAll)}`);
  }
  if (!photoAll.output.includes("全部 3 张") || !photoAll.sliderDisabled) {
    throw new Error(`Photo slider should be disabled when all photos fit the cap: ${JSON.stringify(photoAll)}`);
  }

  await setViewport(390, 844);
  await navigate(`${BASE}/?density-check=3#/albums/a_coast`, 900);
  await setSliderEnd("photo-density", "max");
  await sleep(500);
  const mobilePhotoSingle = await photoGridInfo();
  await screenshot("31-photo-slider-mobile-single");
  console.log("Mobile single photo:", JSON.stringify(mobilePhotoSingle));
  if (mobilePhotoSingle.columns !== 1 || !mobilePhotoSingle.output.includes("每行 1 张")) {
    throw new Error(`Mobile photo slider did not allow one large photo: ${JSON.stringify(mobilePhotoSingle)}`);
  }

  await setSliderEnd("photo-density", "min");
  await sleep(500);
  const mobilePhotos = await photoGridInfo();
  await screenshot("32-photo-slider-mobile-all");
  console.log("Mobile all photos:", JSON.stringify(mobilePhotos));
  if (mobilePhotos.columns !== mobilePhotos.cardCount) throw new Error("Mobile photo slider did not show all photos");
  if (mobilePhotos.bodyDisplay !== "none") {
    throw new Error(`Tiny photo cards should hide their text body: ${JSON.stringify(mobilePhotos)}`);
  }
  if (await evaluate(`document.body.scrollWidth > window.innerWidth`)) {
    throw new Error("Horizontal overflow in mobile all-photos view");
  }

  await setViewport(1440, 1000);
  await navigate(`${BASE}/?density-check=4#/albums/a_coast`, 900);
  await evaluate(`document.querySelector('[data-action="set-album-view"][data-view="timeline"]')?.click()`);
  await sleep(700);
  const albumTimeline = await evaluate(`(() => ({
    exists: !!document.querySelector('.album-timeline'),
    groups: document.querySelectorAll('.album-timeline .timeline-group').length,
    dates: [...document.querySelectorAll('.album-timeline .timeline-date__day')].map((node) => node.textContent.trim()),
    activeView: document.querySelector('[data-action="set-album-view"].is-active')?.dataset.view,
    hasGrid: !!document.querySelector('.photo-grid'),
    hasTimelineSort: !!document.querySelector('.album-timeline-sort')
  }))()`);
  console.log("Album timeline:", JSON.stringify(albumTimeline));
  if (!albumTimeline.exists || albumTimeline.groups < 1 || albumTimeline.hasGrid) {
    throw new Error(`Album timeline did not render: ${JSON.stringify(albumTimeline)}`);
  }
  if (albumTimeline.activeView !== "timeline" || !albumTimeline.hasTimelineSort) {
    throw new Error(`Album timeline controls are incomplete: ${JSON.stringify(albumTimeline)}`);
  }
  if (albumTimeline.dates[0] !== "23") {
    throw new Error(`Album timeline should start with the latest day: ${JSON.stringify(albumTimeline.dates)}`);
  }
  await screenshot("33-album-timeline-desktop");

  await evaluate(`document.querySelector('[data-action="set-album-timeline-sort"][data-sort="asc"]')?.click()`);
  await sleep(500);
  const sortedDates = await evaluate(
    `[...document.querySelectorAll('.album-timeline .timeline-date__day')].map((node) => node.textContent.trim())`,
  );
  console.log("Album timeline ascending dates:", JSON.stringify(sortedDates));
  if (sortedDates[0] !== "22") {
    throw new Error(`Album timeline sort did not reverse: ${JSON.stringify(sortedDates)}`);
  }

  await setViewport(390, 844);
  await sleep(700);
  await screenshot("34-album-timeline-mobile");
  if (!(await evaluate(`!!document.querySelector('.album-timeline')`))) {
    throw new Error("Album timeline disappeared after resizing to mobile");
  }
  if (await evaluate(`document.body.scrollWidth > window.innerWidth`)) {
    throw new Error("Horizontal overflow in mobile album timeline");
  }

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Verification failed:", error.stack || error.message);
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
