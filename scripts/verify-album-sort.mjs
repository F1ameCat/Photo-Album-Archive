/**
 * Browser check for album overview sorting: first-seen date, photo count and name.
 * Creates temporary albums and removes them afterwards.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9257;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-album-sort");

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

const isTemporaryName = (name) => String(name || "").startsWith("排序测试 ");

async function albumInfo() {
  return evaluate(`(() => ({
    selected: document.querySelector('#album-sort')?.value,
    stored: localStorage.getItem('lumen.albumSort'),
    direction: document.querySelector('.album-sort-dir')?.dataset.direction,
    storedDirection: localStorage.getItem('lumen.albumSortDir'),
    directionTitle: document.querySelector('.album-sort-dir')?.title,
    options: [...document.querySelectorAll('#album-sort option')].map((option) => ({ value: option.value, label: option.textContent.trim() })),
    temporaryOrder: [...document.querySelectorAll('.album-card__name')]
      .map((node) => node.textContent.trim())
      .filter((name) => name.startsWith('排序测试 '))
  }))()`);
}

async function toggleDirection() {
  await evaluate(`document.querySelector('.album-sort-dir')?.click()`);
  await sleep(450);
  return albumInfo();
}

async function selectSort(id) {
  await evaluate(`(() => {
    const select = document.querySelector('#album-sort');
    select.value = ${JSON.stringify(id)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(450);
  return albumInfo();
}

async function cleanupTemporaryAlbums() {
  if (!socket || !createdAlbums.length) return;
  const albums = createdAlbums;
  await evaluate(`(async () => {
    const albums = ${JSON.stringify(albums)};
    for (const album of albums) {
      for (const id of album.photoIds) await fetch('/api/photos/' + encodeURIComponent(id), { method: 'DELETE' });
      await fetch('/api/albums/' + encodeURIComponent(album.id), { method: 'DELETE' });
    }
    return true;
  })()`);
  createdAlbums = [];
  console.log("Temporary sort albums cleaned up.");
}

let createdAlbums = [];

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
  await navigate(`${BASE}/?album-sort-check=1#/albums`, 900);

  const setup = await evaluate(`(async () => {
    const albumSpecs = [
      { name: '排序测试 Alpha', dates: ['2026-12-15', '2026-12-15'] },
      { name: '排序测试 Bravo', dates: ['2026-10-01'] },
      { name: '排序测试 Charlie', dates: ['2026-11-01', '2026-11-01', '2026-11-01'] },
      { name: '排序测试 Delta', dates: [] }
    ];
    const blob = await fetch('/assets/seed/coast.jpg').then((response) => response.blob());
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const created = [];
    for (const spec of albumSpecs) {
      const album = await fetch('/api/albums', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: spec.name, description: '相册排序验证' })
      }).then((response) => response.json());
      const record = { id: album.album.id, photoIds: [] };
      if (spec.dates.length) {
        const photos = spec.dates.map((takenAt, index) => ({
          dataUrl,
          name: spec.name + '-' + index + '.jpg',
          title: spec.name + ' ' + (index + 1),
          description: '相册排序验证',
          location: '',
          price: 0,
          takenAt,
          width: 1600,
          height: 1100
        }));
        const uploaded = await fetch('/api/photos', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ albumId: record.id, photos })
        }).then((response) => response.json());
        record.photoIds = uploaded.photos.map((photo) => photo.id);
      }
      created.push(record);
    }
    return created;
  })()`);
  createdAlbums = setup;
  console.log("Temporary sort albums:", JSON.stringify(createdAlbums.map((album) => ({ id: album.id, photos: album.photoIds.length }))));

  await navigate(`${BASE}/?album-sort-check=2#/albums`, 900);
  await waitUntil(`!!document.querySelector('#album-sort')`, 5000, "album sort select");
  const initial = await albumInfo();
  console.log("Initial sort control:", JSON.stringify(initial));
  if (initial.selected !== "firstSeen" || initial.direction !== "asc") {
    throw new Error(`Default sort should be first-seen ascending: ${JSON.stringify(initial)}`);
  }
  const expectedOptions = ["firstSeen", "photoCount", "name"];
  if (JSON.stringify(initial.options.map((option) => option.value)) !== JSON.stringify(expectedOptions)) {
    throw new Error(`Album sort options are wrong: ${JSON.stringify(initial.options)}`);
  }
  if (JSON.stringify(initial.options.map((option) => option.label)) !== JSON.stringify(["初见时间", "拍立得数量", "名称首字母"])) {
    throw new Error(`Album sort option labels should not include directions: ${JSON.stringify(initial.options)}`);
  }
  await screenshot("68-album-sort-first-seen");

  const firstSeenDesc = await toggleDirection();
  console.log("First-seen descending:", JSON.stringify({ direction: firstSeenDesc.direction, order: firstSeenDesc.temporaryOrder }));
  if (
    firstSeenDesc.direction !== "desc" ||
    JSON.stringify(firstSeenDesc.temporaryOrder) !==
      JSON.stringify(["排序测试 Alpha", "排序测试 Charlie", "排序测试 Bravo", "排序测试 Delta"])
  ) {
    throw new Error(`First-seen direction toggle is wrong: ${JSON.stringify(firstSeenDesc)}`);
  }

  const photoCount = await selectSort("photoCount");
  console.log("Photo-count order:", JSON.stringify(photoCount));
  if (
    photoCount.selected !== "photoCount" ||
    photoCount.direction !== "desc" ||
    JSON.stringify(photoCount.temporaryOrder) !==
      JSON.stringify(["排序测试 Charlie", "排序测试 Alpha", "排序测试 Bravo", "排序测试 Delta"])
  ) {
    throw new Error(`Photo-count sorting is wrong: ${JSON.stringify(photoCount)}`);
  }
  await screenshot("69-album-sort-photo-count");

  const photoCountAsc = await toggleDirection();
  console.log("Photo-count ascending:", JSON.stringify({ direction: photoCountAsc.direction, order: photoCountAsc.temporaryOrder }));
  if (
    photoCountAsc.direction !== "asc" ||
    JSON.stringify(photoCountAsc.temporaryOrder) !==
      JSON.stringify(["排序测试 Delta", "排序测试 Bravo", "排序测试 Alpha", "排序测试 Charlie"])
  ) {
    throw new Error(`Photo-count direction toggle is wrong: ${JSON.stringify(photoCountAsc)}`);
  }

  const byName = await selectSort("name");
  console.log("Name order:", JSON.stringify(byName));
  if (
    byName.selected !== "name" ||
    byName.direction !== "asc" ||
    JSON.stringify(byName.temporaryOrder) !==
      JSON.stringify(["排序测试 Alpha", "排序测试 Bravo", "排序测试 Charlie", "排序测试 Delta"])
  ) {
    throw new Error(`Name sorting is wrong: ${JSON.stringify(byName)}`);
  }
  await screenshot("70-album-sort-name");

  const nameDesc = await toggleDirection();
  console.log("Name descending:", JSON.stringify({ direction: nameDesc.direction, order: nameDesc.temporaryOrder }));
  if (
    nameDesc.direction !== "desc" ||
    JSON.stringify(nameDesc.temporaryOrder) !==
      JSON.stringify(["排序测试 Delta", "排序测试 Charlie", "排序测试 Bravo", "排序测试 Alpha"])
  ) {
    throw new Error(`Name direction toggle is wrong: ${JSON.stringify(nameDesc)}`);
  }

  await navigate(`${BASE}/?album-sort-check=3#/albums`, 900);
  await waitUntil(`!!document.querySelector('#album-sort')`, 5000, "album sort select after reload");
  const persisted = await albumInfo();
  console.log("Persisted sort after reload:", JSON.stringify(persisted));
  if (
    persisted.selected !== "name" ||
    persisted.stored !== "name" ||
    persisted.direction !== "desc" ||
    persisted.storedDirection !== "desc"
  ) {
    throw new Error(`Album sort did not persist: ${JSON.stringify(persisted)}`);
  }

  const firstSeenReset = await selectSort("firstSeen");
  console.log("First-seen reset after mode switch:", JSON.stringify({ direction: firstSeenReset.direction, order: firstSeenReset.temporaryOrder }));
  if (
    firstSeenReset.direction !== "asc" ||
    JSON.stringify(firstSeenReset.temporaryOrder) !==
      JSON.stringify(["排序测试 Bravo", "排序测试 Charlie", "排序测试 Alpha", "排序测试 Delta"])
  ) {
    throw new Error(`Sort direction should reset to the mode default: ${JSON.stringify(firstSeenReset)}`);
  }
  const nameAsc = await selectSort("name");
  if (nameAsc.direction !== "asc") throw new Error(`Name sort should reset to ascending: ${JSON.stringify(nameAsc)}`);

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(600);
  const mobile = await evaluate(`(() => {
    const select = document.querySelector('#album-sort');
    const arrow = document.querySelector('.album-sort-dir');
    const rect = select?.getBoundingClientRect();
    const arrowRect = arrow?.getBoundingClientRect();
    return {
      visible: Boolean(select && select.getClientRects().length),
      selected: select?.value,
      direction: arrow?.dataset.direction,
      arrowVisible: Boolean(arrow && arrow.getClientRects().length),
      arrowAfterSelect: select?.nextElementSibling === arrow,
      arrowLeft: arrowRect?.left,
      arrowRight: arrowRect?.right,
      left: rect?.left,
      right: rect?.right,
      width: rect?.width,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    };
  })()`);
  console.log("Mobile sort control:", JSON.stringify(mobile));
  if (
    !mobile.visible ||
    mobile.selected !== "name" ||
    mobile.direction !== "asc" ||
    !mobile.arrowVisible ||
    !mobile.arrowAfterSelect ||
    mobile.left < 0 ||
    mobile.right > 390 ||
    mobile.arrowLeft < 0 ||
    mobile.arrowRight > 390 ||
    mobile.overflow > 1
  ) {
    throw new Error(`Mobile album sort control is clipped or missing: ${JSON.stringify(mobile)}`);
  }
  await screenshot("71-album-sort-mobile");

  await cleanupTemporaryAlbums();
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await navigate(`${BASE}/?album-sort-check=4#/albums`, 900);
  await waitUntil(`!!document.querySelector('#album-sort')`, 5000, "album sort select after cleanup");
  const clean = await albumInfo();
  console.log("Clean overview after cleanup:", JSON.stringify({ selected: clean.selected, direction: clean.direction, temporaryOrder: clean.temporaryOrder }));
  if (clean.selected !== "name" || clean.direction !== "asc" || clean.temporaryOrder.length) {
    throw new Error(`Clean album overview is wrong after cleanup: ${JSON.stringify(clean)}`);
  }
  await screenshot("72-album-sort-clean");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
  if (browserErrors.length) throw new Error("Browser logged errors during album sorting verification");
} catch (error) {
  console.error("Album sort verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && createdAlbums.length) {
    try {
      await cleanupTemporaryAlbums();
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
