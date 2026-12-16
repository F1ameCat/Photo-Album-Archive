/**
 * Browser check for the global and in-album timeline preview sliders.
 * Uses existing photos only and does not modify content.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9241;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-timeline-slider");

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

async function setTimelineSlider(id, value) {
  await evaluate(`(() => {
    const input = document.querySelector('#${id}');
    input.value = String(${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(400);
}

async function timelineInfo() {
  return evaluate(`(() => {
    const slider = document.querySelector('[data-timeline-density]');
    const list = document.querySelector('.timeline-list');
    const singleCard = document.querySelector('.timeline-photos--single .timeline-card');
    const groups = [...document.querySelectorAll('.timeline-photos')].map((node) => ({
      count: Number(node.dataset.photoCount),
      columns: getComputedStyle(node).gridTemplateColumns.split(' ').length
    }));
    return {
      exists: !!slider,
      value: slider?.value,
      max: slider?.max,
      output: document.querySelector('[data-timeline-density-output]')?.textContent,
      singleMax: list ? getComputedStyle(list).getPropertyValue('--timeline-single-max').trim() : null,
      singleWidth: Math.round(singleCard?.getBoundingClientRect().width || 0),
      groups,
      cardDates: [...document.querySelectorAll('.timeline-card__time')].map((node) => node.textContent.trim()),
      dayHeads: [...document.querySelectorAll('.timeline-day-head')].map((node) => node.textContent.trim())
    };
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
  await navigate(`${BASE}/?timeline-slider=1#/albums`, 900);
  const albumId = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => data.state.albums.find((album) => album.photoCount > 0)?.id)`);
  if (!albumId) throw new Error("No album with photos available for timeline test");

  await navigate(`${BASE}/?timeline-slider=2#/albums/${albumId}`, 900);
  await evaluate(`document.querySelector('[data-action="set-album-view"][data-view="timeline"]')?.click()`);
  await waitUntil(`!!document.querySelector('#album-timeline-density')`, 5000, "album timeline slider");
  const albumDefault = await timelineInfo();
  console.log("Album timeline default:", JSON.stringify(albumDefault));
  if (!albumDefault.exists || albumDefault.output !== "每行 3 张") {
    throw new Error(`Album timeline slider default is wrong: ${JSON.stringify(albumDefault)}`);
  }
  if (albumDefault.cardDates.some((text) => !/^\d{4}\.\d{2}\.\d{2}$/.test(text))) {
    throw new Error(`Timeline cards should show dates only: ${JSON.stringify(albumDefault.cardDates)}`);
  }
  if (albumDefault.dayHeads.some((text) => /\d{1,2}:\d{2}/.test(text))) {
    throw new Error(`Timeline day headers should not include clock times: ${JSON.stringify(albumDefault.dayHeads)}`);
  }
  await setTimelineSlider("album-timeline-density", 1);
  const albumCompact = await timelineInfo();
  console.log("Album timeline compact:", JSON.stringify(albumCompact));
  if (albumCompact.output !== "每行 10 张" || albumCompact.singleMax !== "520px") {
    throw new Error(`Album timeline compact state is wrong: ${JSON.stringify(albumCompact)}`);
  }
  await screenshot("41-album-timeline-density");

  await setTimelineSlider("album-timeline-density", 8);
  const albumLarge = await timelineInfo();
  console.log("Album timeline large:", JSON.stringify(albumLarge));
  if (albumLarge.output !== "每行 3 张" || albumLarge.singleMax !== "880px") {
    throw new Error(`Album timeline large state is wrong: ${JSON.stringify(albumLarge)}`);
  }
  if (!(albumLarge.singleWidth > albumCompact.singleWidth)) {
    throw new Error(`Album single-card width did not grow: ${albumCompact.singleWidth} -> ${albumLarge.singleWidth}`);
  }

  await navigate(`${BASE}/?timeline-slider=3#/timeline`, 900);
  await waitUntil(`!!document.querySelector('#timeline-density')`, 5000, "global timeline slider");
  const globalDefault = await timelineInfo();
  console.log("Global timeline default:", JSON.stringify(globalDefault));
  if (!globalDefault.exists || globalDefault.output !== "每行 3 张") {
    throw new Error(`Global timeline should keep saved size preference: ${JSON.stringify(globalDefault)}`);
  }
  await setTimelineSlider("timeline-density", 1);
  const globalCompact = await timelineInfo();
  console.log("Global timeline compact:", JSON.stringify(globalCompact));
  if (globalCompact.output !== "每行 10 张" || globalCompact.singleMax !== "520px") {
    throw new Error(`Global timeline compact state is wrong: ${JSON.stringify(globalCompact)}`);
  }
  const multi = globalCompact.groups.find((group) => group.count > 1);
  if (multi && multi.columns !== Math.min(10, multi.count)) {
    throw new Error(`Multi-photo group columns are wrong: ${JSON.stringify(globalCompact.groups)}`);
  }
  await screenshot("42-global-timeline-density");

  await setViewport(390, 844);
  await sleep(600);
  const mobileInfo = await timelineInfo();
  console.log("Mobile timeline:", JSON.stringify(mobileInfo));
  if (mobileInfo.max !== "8") throw new Error(`Timeline slider should use the 10/3 range, got max ${mobileInfo.max}`);
  await screenshot("43-timeline-density-mobile");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Timeline slider verification failed:", error.stack || error.message);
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
