/**
 * Browser check for the three selectable overall themes and refreshed branding.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9255;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-themes");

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

async function openTopMenu() {
  await evaluate(`document.querySelector('.avatar-menu--top .avatar-menu__trigger')?.click()`);
  await sleep(250);
}

async function closeTopMenu() {
  await evaluate(`document.querySelector('.avatar-menu--top .avatar-menu__trigger')?.click()`);
  await sleep(250);
}

async function selectTheme(id) {
  await openTopMenu();
  await evaluate(`document.querySelector('.avatar-menu--top [data-action="set-theme"][data-theme="${id}"]')?.click()`);
  await sleep(450);
  const info = await themeInfo();
  await closeTopMenu();
  return info;
}

async function themeInfo() {
  return evaluate(`(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const activeDots = [...document.querySelectorAll('.avatar-menu--top .theme-dot.is-active')].map((node) => node.dataset.theme);
    return {
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('lumen.theme'),
      accent: rootStyle.getPropertyValue('--accent').trim(),
      paper: rootStyle.getPropertyValue('--paper').trim(),
      night: rootStyle.getPropertyValue('--night').trim(),
      activeDots,
      menuOpen: document.querySelector('.avatar-menu--top')?.classList.contains('is-open'),
      dotCount: document.querySelectorAll('.avatar-menu--top .theme-dot').length,
      dotLabels: [...document.querySelectorAll('.avatar-menu--top .theme-dot')].map((node) => node.title),
      brandSub: document.querySelector('.brand-sub')?.textContent.trim(),
      pageTitle: document.querySelector('.page-title')?.textContent.trim(),
      pageSub: document.querySelector('.page-sub')?.textContent.trim(),
      albumNameSize: getComputedStyle(document.querySelector('.album-card__cover-title h3')).fontSize
    };
  })()`);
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
  await navigate(`${BASE}/?theme-check=1#/albums`, 900);

  const initial = await themeInfo();
  console.log("Initial theme and copy:", JSON.stringify(initial));
  if (initial.theme !== "soda" || initial.dotCount !== 4 || initial.activeDots[0] !== "soda") {
    throw new Error(`Default theme or theme dots are wrong: ${JSON.stringify(initial)}`);
  }
  if (
    !initial.dotLabels.includes("草莓苏打") ||
    !initial.dotLabels.includes("柠檬舞台") ||
    !initial.dotLabels.includes("薄荷电波") ||
    !initial.dotLabels.includes("晴空汽水")
  ) {
    throw new Error(`Theme labels are wrong: ${JSON.stringify(initial.dotLabels)}`);
  }
  if (initial.brandSub !== "Idol Cheki Archive" || initial.pageTitle !== "我的拍立得相册" || !initial.pageSub?.includes("地下舞台")) {
    throw new Error(`Idol cheki branding copy is incomplete: ${JSON.stringify(initial)}`);
  }
  if (initial.albumNameSize !== "18px") {
    throw new Error(`Album card names should use the smaller 18px size: ${JSON.stringify(initial.albumNameSize)}`);
  }
  await openTopMenu();
  await screenshot("63-theme-switch-menu");
  await closeTopMenu();

  await evaluate(`document.querySelector('.avatar-menu--side .avatar-menu__trigger')?.click()`);
  await sleep(300);
  const sideMenu = await evaluate(`(() => {
    const menu = document.querySelector('.avatar-menu--side');
    const panel = menu?.querySelector('.avatar-menu__panel');
    const card = menu?.querySelector('.avatar-menu__card');
    const theme = menu?.querySelector('.avatar-menu__themes');
    const sidebar = document.querySelector('.sidebar');
    const panelRect = panel?.getBoundingClientRect();
    const cardRect = card?.getBoundingClientRect();
    const themeRect = theme?.getBoundingClientRect();
    const sidebarRect = sidebar?.getBoundingClientRect();
    return {
      visible: panel ? getComputedStyle(panel).visibility === 'visible' : false,
      dotCount: menu?.querySelectorAll('.theme-dot').length,
      themeFits: Boolean(themeRect && cardRect && themeRect.right <= cardRect.right + 1),
      sidebarFits: Boolean(panelRect && sidebarRect && panelRect.left >= sidebarRect.left && panelRect.right <= sidebarRect.right + 1),
      scrollOverflow: theme ? theme.scrollWidth - theme.clientWidth : null
    };
  })()`);
  console.log("Sidebar theme menu:", JSON.stringify(sideMenu));
  if (!sideMenu.visible || sideMenu.dotCount !== 4 || !sideMenu.themeFits || !sideMenu.sidebarFits || sideMenu.scrollOverflow > 1) {
    throw new Error(`Sidebar theme dots do not fit: ${JSON.stringify(sideMenu)}`);
  }
  await screenshot("74-side-theme-menu");
  await evaluate(`document.querySelector('.avatar-menu--side .avatar-menu__trigger')?.click()`);
  await sleep(250);

  const lemon = await selectTheme("lemon");
  console.log("Lemon theme:", JSON.stringify(lemon));
  if (lemon.theme !== "lemon" || lemon.accent !== "#ff7b1c" || lemon.paper !== "#fffbe7" || lemon.activeDots[0] !== "lemon") {
    throw new Error(`Lemon theme did not apply: ${JSON.stringify(lemon)}`);
  }
  await screenshot("64-theme-lemon");

  const mint = await selectTheme("mint");
  console.log("Mint theme:", JSON.stringify(mint));
  if (mint.theme !== "mint" || mint.accent !== "#ff4fa3" || mint.paper !== "#f2fff9" || mint.activeDots[0] !== "mint") {
    throw new Error(`Mint theme did not apply: ${JSON.stringify(mint)}`);
  }
  await screenshot("65-theme-mint");

  const sky = await selectTheme("sky");
  console.log("Sky theme:", JSON.stringify(sky));
  if (sky.theme !== "sky" || sky.accent !== "#3aa8f5" || sky.paper !== "#f2faff" || sky.activeDots[0] !== "sky") {
    throw new Error(`Sky theme did not apply: ${JSON.stringify(sky)}`);
  }
  await screenshot("73-theme-sky");

  await navigate(`${BASE}/?theme-check=2#/albums`, 900);
  const persisted = await themeInfo();
  console.log("Persisted theme after reload:", JSON.stringify({ theme: persisted.theme, stored: persisted.stored, accent: persisted.accent }));
  if (persisted.theme !== "sky" || persisted.stored !== "sky" || persisted.accent !== "#3aa8f5") {
    throw new Error(`Theme did not persist after reload: ${JSON.stringify(persisted)}`);
  }

  const soda = await selectTheme("soda");
  console.log("Soda theme restored:", JSON.stringify(soda));
  if (soda.theme !== "soda" || soda.accent !== "#ff5c8a" || soda.paper !== "#fff5ee" || soda.activeDots[0] !== "soda") {
    throw new Error(`Soda theme did not apply: ${JSON.stringify(soda)}`);
  }
  await screenshot("66-theme-soda");

  await evaluate(`fetch('/api/auth/logout', { method: 'POST' }).then((response) => response.text())`);
  await navigate(`${BASE}/`, 900);
  await waitUntil(`!!document.querySelector('#auth-form')`, 5000, "login page");
  const auth = await evaluate(`(() => ({
    brandSub: document.querySelector('.auth-panel-brand .brand-sub')?.textContent.trim(),
    quote: document.querySelector('.auth-quote__text')?.textContent.replace(/\\s+/g, " ").trim(),
    caption: document.querySelector('.auth-quote__caption')?.textContent.replace(/\\s+/g, " ").trim(),
    title: document.querySelector('.auth-title')?.textContent.replace(/\\s+/g, " ").trim(),
    footnote: document.querySelector('.auth-footnote')?.textContent.trim()
  }))()`);
  console.log("Login page copy:", JSON.stringify(auth));
  if (auth.brandSub !== "Idol Cheki Archive" || !auth.quote?.includes("拍立得") || !auth.title?.includes("拍立得册")) {
    throw new Error(`Login page copy is incomplete: ${JSON.stringify(auth)}`);
  }
  await screenshot("67-login-cheki");

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Theme verification failed:", error.stack || error.message);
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
