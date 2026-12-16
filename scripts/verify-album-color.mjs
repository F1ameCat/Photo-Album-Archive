/**
 * Browser check for choosing an album color and rendering dots before the name.
 * Creates and removes a temporary album.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9247;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-album-color");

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

let albumId = null;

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
  await navigate(`${BASE}/?album-color=1#/albums`, 900);

  await evaluate(`document.querySelector('[data-action="create-album"]')?.click()`);
  await waitUntil(`!!document.querySelector('#album-form')`, 5000, "album modal");
  await sleep(500);
  const picker = await evaluate(`(() => {
    const options = [...document.querySelectorAll('.album-color-option')];
    const native = document.querySelector('#album-color-picker');
    return {
      count: options.length,
      checked: options.find((button) => button.getAttribute('aria-pressed') === 'true')?.dataset.albumColorPreset,
      swatches: options.map((button) => getComputedStyle(button.querySelector('.album-color-swatch')).backgroundColor),
      nativeType: native?.type,
      hexMaxLength: document.querySelector('#album-color-hex')?.maxLength,
      hiddenValue: document.querySelector('#album-color-value')?.value
    };
  })()`);
  console.log("Album color picker:", JSON.stringify(picker));
  if (picker.count !== 8 || !picker.checked) throw new Error(`Preset colors should offer 8 selectable colors: ${JSON.stringify(picker)}`);
  if (picker.nativeType !== "color" || picker.hexMaxLength !== 7 || !picker.hiddenValue) {
    throw new Error(`Custom color controls are incomplete: ${JSON.stringify(picker)}`);
  }

  await evaluate(`(() => {
    const set = (selector, value) => {
      const input = document.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('#album-form [name="name"]', '颜色选择验证');
    set('#album-form [name="description"]', '临时颜色测试相册');
    const hex = document.querySelector('#album-color-hex');
    hex.value = '#2F6F8F';
    hex.dispatchEvent(new Event('input', { bubbles: true }));
    hex.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  const custom = await evaluate(`(() => ({
    hiddenValue: document.querySelector('#album-color-value').value,
    hexValue: document.querySelector('#album-color-hex').value,
    pickerValue: document.querySelector('#album-color-picker').value,
    pressed: [...document.querySelectorAll('.album-color-option[aria-pressed="true"]')].map((button) => button.dataset.albumColorPreset)
  }))()`);
  console.log("Custom hex controls:", JSON.stringify(custom));
  if (custom.hiddenValue !== "#2f6f8f" || custom.pickerValue !== "#2f6f8f" || custom.pressed.length !== 0) {
    throw new Error(`Typing a custom hex color did not update the controls: ${JSON.stringify(custom)}`);
  }
  await screenshot("48-album-color-picker");
  await evaluate(`document.querySelector('#album-form button[type="submit"]')?.click()`);
  await waitUntil(`!document.querySelector('#album-form')`, 15000, "create colored album");
  await sleep(700);
  albumId = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => data.state.albums.find((album) => album.name === '颜色选择验证')?.id)`);
  if (!albumId) throw new Error("New album was not created");

  const created = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const album = data.state.albums.find((entry) => entry.id === ${JSON.stringify(albumId)});
    const rgb = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
    return {
      color: album.color,
      heroDot: rgb('.album-hero__title .album-color-dot'),
      sideDot: rgb('.mini-album.is-active .mini-dot'),
      route: location.hash
    };
  })()`);
  console.log("Created album colors:", JSON.stringify(created));
  if (created.color !== "#2f6f8f") throw new Error(`Custom album color was not saved: ${JSON.stringify(created)}`);
  if (created.heroDot !== "rgb(47, 111, 143)") throw new Error(`Hero dot color is wrong: ${created.heroDot}`);
  if (created.sideDot !== "rgb(47, 111, 143)") throw new Error(`Sidebar dot color is wrong: ${created.sideDot}`);

  await evaluate(`document.querySelector('[data-action="edit-album"]')?.click()`);
  await waitUntil(`!!document.querySelector('#album-form')`, 5000, "edit album modal");
  const editSelected = await evaluate(`(() => ({
    hiddenValue: document.querySelector('#album-color-value').value,
    hexValue: document.querySelector('#album-color-hex').value,
    pickerValue: document.querySelector('#album-color-picker').value,
    pressed: [...document.querySelectorAll('.album-color-option[aria-pressed="true"]')].map((button) => button.dataset.albumColorPreset)
  }))()`);
  console.log("Edit modal preselects custom color:", JSON.stringify(editSelected));
  if (editSelected.hiddenValue !== "#2f6f8f" || editSelected.pickerValue !== "#2f6f8f" || editSelected.pressed.length !== 0) {
    throw new Error(`Edit modal should preselect the custom color: ${JSON.stringify(editSelected)}`);
  }

  const presets = await evaluate(`(() => {
    document.querySelector('.album-color-option[data-album-color-preset="#ff5fc8"]').click();
    return {
      hiddenValue: document.querySelector('#album-color-value').value,
      hexValue: document.querySelector('#album-color-hex').value,
      pressed: document.querySelector('.album-color-option[aria-pressed="true"]')?.dataset.albumColorPreset
    };
  })()`);
  console.log("Preset click sync:", JSON.stringify(presets));
  if (presets.hiddenValue !== "#ff5fc8" || presets.hexValue !== "#ff5fc8" || presets.pressed !== "#ff5fc8") {
    throw new Error(`Preset click did not sync custom controls: ${JSON.stringify(presets)}`);
  }

  const nativePick = await evaluate(`(() => {
    const native = document.querySelector('#album-color-picker');
    native.value = '#7A4F8F';
    native.dispatchEvent(new Event('input', { bubbles: true }));
    native.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      hiddenValue: document.querySelector('#album-color-value').value,
      hexValue: document.querySelector('#album-color-hex').value,
      pressed: [...document.querySelectorAll('.album-color-option[aria-pressed="true"]')].length
    };
  })()`);
  console.log("Native color picker sync:", JSON.stringify(nativePick));
  if (nativePick.hiddenValue !== "#7a4f8f" || nativePick.hexValue !== "#7a4f8f" || nativePick.pressed !== 0) {
    throw new Error(`Native color picker did not sync: ${JSON.stringify(nativePick)}`);
  }
  await sleep(200);
  await evaluate(`document.querySelector('#album-form button[type="submit"]')?.click()`);
  await waitUntil(`!document.querySelector('#album-form')`, 15000, "album color edit");
  await sleep(700);

  const edited = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const album = data.state.albums.find((entry) => entry.id === ${JSON.stringify(albumId)});
    const rgb = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
    return {
      color: album.color,
      heroDot: rgb('.album-hero__title .album-color-dot'),
      sideDot: rgb('.mini-album.is-active .mini-dot')
    };
  })()`);
  console.log("Edited album colors:", JSON.stringify(edited));
  if (edited.color !== "#7a4f8f") throw new Error(`Custom edited color was not saved: ${JSON.stringify(edited)}`);
  if (edited.heroDot !== "rgb(122, 79, 143)" || edited.sideDot !== "rgb(122, 79, 143)") {
    throw new Error(`Dots did not follow the custom color: ${JSON.stringify(edited)}`);
  }
  await screenshot("49-album-color-saved");

  await navigate(`${BASE}/?album-color=2#/albums`, 900);
  const card = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.album-card')].find((node) => node.querySelector('.album-card__name')?.textContent.trim() === '颜色选择验证');
    const dot = card?.querySelector('.album-card__cover-title h3 .album-color-dot');
    return {
      found: !!card,
      dotColor: dot ? getComputedStyle(dot).backgroundColor : null,
      dotBeforeName: dot === card?.querySelector('.album-card__cover-title h3')?.firstElementChild,
      name: card?.querySelector('.album-card__name')?.textContent.trim()
    };
  })()`);
  console.log("Album card dot:", JSON.stringify(card));
  if (!card.found || card.dotColor !== "rgb(122, 79, 143)" || !card.dotBeforeName) {
    throw new Error(`Album card dot is wrong: ${JSON.stringify(card)}`);
  }
  await screenshot("50-album-color-card");

  await navigate(`${BASE}/?album-color=3#/albums/${albumId}`, 900);
  const directTrigger = await evaluate(`(() => {
    const dot = document.querySelector('.album-hero__title .album-color-dot');
    return {
      exists: !!dot,
      isButton: dot?.tagName === 'BUTTON',
      action: dot?.dataset.action,
      label: dot?.getAttribute('aria-label'),
      separateButton: !!document.querySelector('.album-color-edit')
    };
  })()`);
  console.log("Direct color trigger:", JSON.stringify(directTrigger));
  if (
    !directTrigger.exists ||
    !directTrigger.isButton ||
    directTrigger.action !== "open-album-color" ||
    directTrigger.label !== "修改相册颜色" ||
    directTrigger.separateButton
  ) {
    throw new Error(`The existing title color dot should open the color modal: ${JSON.stringify(directTrigger)}`);
  }
  await evaluate(`document.querySelector('.album-hero__title .album-color-dot--button')?.click()`);
  await waitUntil(`!!document.querySelector('#album-color-form')`, 5000, "quick color modal");
  const quick = await evaluate(`(() => ({
    presets: document.querySelectorAll('#album-color-form .album-color-option').length,
    preview: getComputedStyle(document.querySelector('#album-color-preview')).backgroundColor,
    code: document.querySelector('[data-album-color-code]')?.textContent,
    title: document.querySelector('#album-color-modal-title')?.textContent.trim()
  }))()`);
  console.log("Quick color modal:", JSON.stringify(quick));
  if (quick.presets !== 8 || quick.preview !== "rgb(122, 79, 143)" || quick.code !== "#7a4f8f") {
    throw new Error(`Quick color modal default state is wrong: ${JSON.stringify(quick)}`);
  }
  const quickSet = await evaluate(`(() => {
    const hex = document.querySelector('#album-color-hex');
    hex.value = '#0F7A8A';
    hex.dispatchEvent(new Event('input', { bubbles: true }));
    hex.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      preview: getComputedStyle(document.querySelector('#album-color-preview')).backgroundColor,
      code: document.querySelector('[data-album-color-code]')?.textContent,
      hidden: document.querySelector('#album-color-value')?.value
    };
  })()`);
  console.log("Quick color live preview:", JSON.stringify(quickSet));
  if (quickSet.preview !== "rgb(15, 122, 138)" || quickSet.code !== "#0f7a8a" || quickSet.hidden !== "#0f7a8a") {
    throw new Error(`Quick color preview did not update: ${JSON.stringify(quickSet)}`);
  }
  await sleep(200);
  await screenshot("51-album-color-quick-modal");
  await evaluate(`document.querySelector('#album-color-form button[type="submit"]')?.click()`);
  await waitUntil(`!document.querySelector('#album-color-form')`, 15000, "quick color save");
  await sleep(700);
  const quickSaved = await evaluate(`(async () => {
    const data = await fetch('/api/state').then((response) => response.json());
    const album = data.state.albums.find((entry) => entry.id === ${JSON.stringify(albumId)});
    const rgb = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
    return {
      color: album.color,
      name: album.name,
      description: album.description,
      heroDot: rgb('.album-hero__title .album-color-dot'),
      sideDot: rgb('.mini-album.is-active .mini-dot')
    };
  })()`);
  console.log("Quick color saved:", JSON.stringify(quickSaved));
  if (quickSaved.color !== "#0f7a8a" || quickSaved.name !== "颜色选择验证" || quickSaved.description !== "临时颜色测试相册") {
    throw new Error(`Quick color edit changed unrelated album fields: ${JSON.stringify(quickSaved)}`);
  }
  if (quickSaved.heroDot !== "rgb(15, 122, 138)" || quickSaved.sideDot !== "rgb(15, 122, 138)") {
    throw new Error(`Quick color dots did not update: ${JSON.stringify(quickSaved)}`);
  }
  await screenshot("52-album-quick-color");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Album color verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && albumId) {
    try {
      await evaluate(`fetch('/api/albums/' + encodeURIComponent(${JSON.stringify(albumId)}), { method: 'DELETE' }).then((response) => response.text())`);
      console.log("Temporary color album cleaned up.");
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
