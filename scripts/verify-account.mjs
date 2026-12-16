/**
 * Browser check for the avatar dropdown, value visibility switch,
 * account page, profile editing, avatar upload and password validation.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const PORT = 9249;
const OUT = path.resolve("screenshots");
const PROFILE = path.resolve(".chrome-profile-account");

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

async function hover(selector) {
  const box = await evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  if (!box) throw new Error(`Cannot hover missing element: ${selector}`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
  await sleep(350);
}

async function moveAway() {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500, y: 500 });
  await sleep(300);
}

let originalName = null;
let originalEmail = null;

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
  await navigate(`${BASE}/?account-check=1#/albums`, 900);
  const initialUser = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => data.state.user)`);
  originalName = initialUser.name;
  originalEmail = initialUser.email;
  console.log("Initial user:", JSON.stringify({ name: originalName, email: originalEmail, avatar: initialUser.avatar }));

  await hover(".avatar-menu--top .avatar-menu__trigger");
  const menu = await evaluate(`(() => {
    const panel = document.querySelector('.avatar-menu--top .avatar-menu__panel');
    const style = panel ? getComputedStyle(panel) : null;
    return {
      visibility: style?.visibility,
      opacity: style?.opacity,
      items: [...document.querySelectorAll('.avatar-menu--top .avatar-menu__item')].map((node) => node.textContent.trim()),
      switchChecked: document.querySelector('.avatar-menu--top [data-action="toggle-show-values"]')?.checked
    };
  })()`);
  console.log("Hover menu:", JSON.stringify(menu));
  if (menu.visibility !== "visible" || Number(menu.opacity) < 0.9) throw new Error(`Avatar hover menu is not visible: ${JSON.stringify(menu)}`);
  if (!menu.items.some((text) => text.includes("账户设置")) || !menu.items.some((text) => text.includes("显示价值"))) {
    throw new Error(`Avatar menu is missing required items: ${JSON.stringify(menu.items)}`);
  }
  await screenshot("53-user-menu-hover");
  await moveAway();

  await hover(".avatar-menu--side .avatar-menu__trigger");
  const sideMenu = await evaluate(`(() => {
    const panel = document.querySelector('.avatar-menu--side .avatar-menu__panel');
    const sidebar = document.querySelector('.sidebar');
    const p = panel.getBoundingClientRect();
    const s = sidebar.getBoundingClientRect();
    return {
      visibility: getComputedStyle(panel).visibility,
      insideSidebar: p.left >= s.left - 1 && p.right <= s.right + 1 && p.top >= s.top - 1 && p.bottom <= s.bottom + 1
    };
  })()`);
  console.log("Sidebar hover menu:", JSON.stringify(sideMenu));
  if (sideMenu.visibility !== "visible" || !sideMenu.insideSidebar) {
    throw new Error(`Sidebar avatar menu is not visible inside the sidebar: ${JSON.stringify(sideMenu)}`);
  }
  await screenshot("53b-sidebar-user-menu");
  await moveAway();

  const valuesVisibleBefore = await evaluate(`(() => ({
    summaryTotal: getComputedStyle(document.querySelector('.summary__total')).display,
    albumPrice: getComputedStyle(document.querySelector('.album-card__price')).display
  }))()`);
  console.log("Values before hiding:", JSON.stringify(valuesVisibleBefore));
  await hover(".avatar-menu--top .avatar-menu__trigger");
  await evaluate(`document.querySelector('.avatar-menu--top [data-action="toggle-show-values"]')?.click()`);
  await sleep(400);
  const hidden = await evaluate(`(() => ({
    stored: localStorage.getItem('lumen.showValues'),
    bodyClass: document.body.classList.contains('hide-values'),
    summaryTotal: getComputedStyle(document.querySelector('.summary__total')).display,
    albumPrice: getComputedStyle(document.querySelector('.album-card__price')).display,
    summaryColumns: getComputedStyle(document.querySelector('.summary')).gridTemplateColumns.split(' ').length
  }))()`);
  console.log("Values hidden:", JSON.stringify(hidden));
  if (hidden.stored !== "false" || !hidden.bodyClass || hidden.summaryTotal !== "none" || hidden.albumPrice !== "none") {
    throw new Error(`Values were not hidden: ${JSON.stringify(hidden)}`);
  }
  if (hidden.summaryColumns !== 3) throw new Error(`Summary should reflow to three columns: ${JSON.stringify(hidden)}`);
  await moveAway();
  await screenshot("54-values-hidden");

  const albumId = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => data.state.albums.find((album) => album.photoCount > 0)?.id)`);
  await evaluate(`location.hash = '#/albums/${albumId}'`);
  await waitUntil(`!!document.querySelector('.album-hero__stats')`, 5000, "album page");
  const albumHidden = await evaluate(`(() => ({
    heroPrice: getComputedStyle(document.querySelector('.hero-stat--price')).display,
    photoPrice: getComputedStyle(document.querySelector('.photo-card__price')).display
  }))()`);
  console.log("Album values hidden:", JSON.stringify(albumHidden));
  if (albumHidden.heroPrice !== "none" || albumHidden.photoPrice !== "none") {
    throw new Error(`Album prices should be hidden: ${JSON.stringify(albumHidden)}`);
  }
  await evaluate(`document.querySelector('[data-action="toggle-select-mode"]')?.click()`);
  await sleep(300);
  await evaluate(`document.querySelector('.photo-card__check')?.click()`);
  await waitUntil(`!!document.querySelector('.selection-dock')`, 5000, "selection dock");
  const dockHidden = await evaluate(`getComputedStyle(document.querySelector('.selection-dock__sum')).display`);
  if (dockHidden !== "none") throw new Error(`Selection total should be hidden: ${dockHidden}`);
  await evaluate(`document.querySelector('[data-action="clear-selection"]')?.click()`);
  await evaluate(`document.querySelector('[data-action="toggle-select-mode"]')?.click()`);
  await sleep(250);
  await evaluate(`document.querySelector('.photo-card__open')?.click()`);
  await waitUntil(`!!document.querySelector('#photo-form')`, 5000, "photo editor");
  const editorPriceHidden = await evaluate(`getComputedStyle(document.querySelector('#photo-form .field[data-value-sensitive]')).display`);
  if (editorPriceHidden !== "none") throw new Error(`Editor price field should be hidden: ${editorPriceHidden}`);
  await evaluate(`document.querySelector('#overlay-root [data-action="close-modal"]')?.click()`);
  await sleep(300);

  await evaluate(`location.hash = '#/timeline'`);
  await waitUntil(`!!document.querySelector('.timeline-list')`, 5000, "timeline");
  const timelineHidden = await evaluate(`[...document.querySelectorAll('.timeline-card__badge')].map((node) => getComputedStyle(node).display)`);
  console.log("Timeline badge display:", JSON.stringify(timelineHidden));
  if (timelineHidden.some((display) => display !== "none")) throw new Error(`Timeline prices should be hidden: ${timelineHidden}`);

  await evaluate(`location.hash = '#/albums'`);
  await waitUntil(`!!document.querySelector('.summary')`, 5000, "albums page");
  await hover(".avatar-menu--top .avatar-menu__trigger");
  await evaluate(`document.querySelector('.avatar-menu--top [data-action="toggle-show-values"]')?.click()`);
  await sleep(400);
  const shown = await evaluate(`(() => ({
    stored: localStorage.getItem('lumen.showValues'),
    bodyClass: document.body.classList.contains('hide-values'),
    summaryTotal: getComputedStyle(document.querySelector('.summary__total')).display,
    albumPrice: getComputedStyle(document.querySelector('.album-card__price')).display
  }))()`);
  console.log("Values shown again:", JSON.stringify(shown));
  if (shown.stored !== "true" || shown.bodyClass || shown.summaryTotal === "none" || shown.albumPrice === "none") {
    throw new Error(`Values were not shown again: ${JSON.stringify(shown)}`);
  }
  await moveAway();

  await hover(".avatar-menu--top .avatar-menu__trigger");
  await evaluate(`document.querySelector('.avatar-menu--top a[href="#/account"]')?.click()`);
  await waitUntil(`!!document.querySelector('#account-profile-form')`, 5000, "account page");
  const account = await evaluate(`(() => ({
    route: location.hash,
    title: document.querySelector('.page-title')?.textContent.trim(),
    name: document.querySelector('#account-profile-form [name="name"]')?.value,
    email: document.querySelector('#account-profile-form [name="email"]')?.value,
    hasPasswordForm: !!document.querySelector('#account-password-form'),
    avatarPreview: !!document.querySelector('.account-avatar-preview .avatar')
  }))()`);
  console.log("Account page:", JSON.stringify(account));
  if (account.route !== "#/account" || account.title !== "账户设置" || account.name !== originalName || account.email !== originalEmail || !account.hasPasswordForm || !account.avatarPreview) {
    throw new Error(`Account page is incomplete: ${JSON.stringify(account)}`);
  }
  await moveAway();
  await sleep(300);
  await screenshot("55-account-page");

  const profileChange = await evaluate(`(() => {
    const form = document.querySelector('#account-profile-form');
    const name = form.querySelector('[name="name"]');
    const email = form.querySelector('[name="email"]');
    name.value = '林见光测试账户';
    email.value = 'demo+uitest@lumen.app';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    email.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();
    return true;
  })()`);
  await waitUntil(`document.querySelector('.account__name')?.textContent.trim() === '林见光测试账户'`, 10000, "profile update");
  const profileUpdated = await evaluate(`fetch('/api/state').then((response) => response.json()).then((data) => ({ name: data.state.user.name, email: data.state.user.email, initial: data.state.user.initial }))`);
  console.log("Profile updated:", JSON.stringify(profileUpdated));
  if (profileUpdated.name !== "林见光测试账户" || profileUpdated.email !== "demo+uitest@lumen.app" || profileUpdated.initial !== "林") {
    throw new Error(`Profile update failed: ${JSON.stringify(profileUpdated)}`);
  }
  await evaluate(`(() => {
    const form = document.querySelector('#account-profile-form');
    const name = form.querySelector('[name="name"]');
    const email = form.querySelector('[name="email"]');
    name.value = ${JSON.stringify(originalName)};
    email.value = ${JSON.stringify(originalEmail)};
    name.dispatchEvent(new Event('input', { bubbles: true }));
    email.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();
    return true;
  })()`);
  await waitUntil(`document.querySelector('.account__name')?.textContent.trim() === ${JSON.stringify(originalName)}`, 10000, "profile restore");

  await evaluate(`(async () => {
    const blob = await fetch('/assets/seed/coast.jpg').then((response) => response.blob());
    const file = new File([blob], 'avatar-test.jpg', { type: 'image/jpeg' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.querySelector('#avatar-upload');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitUntil(`fetch('/api/state').then((response) => response.json()).then((data) => Boolean(data.state.user.avatar))`, 15000, "avatar upload");
  await sleep(600);
  const avatar = await evaluate(`(() => ({
    preview: !!document.querySelector('.account-avatar-preview .avatar img'),
    topbar: !!document.querySelector('.avatar-menu--top .avatar img'),
    sidebar: !!document.querySelector('.avatar-menu--side .avatar img'),
    hasRemove: !!document.querySelector('[data-action="remove-avatar"]')
  }))()`);
  console.log("Avatar rendered:", JSON.stringify(avatar));
  if (!avatar.preview || !avatar.topbar || !avatar.sidebar || !avatar.hasRemove) {
    throw new Error(`Avatar did not render everywhere: ${JSON.stringify(avatar)}`);
  }
  await screenshot("56-account-avatar");

  await evaluate(`document.querySelector('[data-action="remove-avatar"]')?.click()`);
  await waitUntil(`fetch('/api/state').then((response) => response.json()).then((data) => !data.state.user.avatar)`, 10000, "avatar removal");
  await sleep(500);
  const noAvatar = await evaluate(`(() => ({
    previewImg: !!document.querySelector('.account-avatar-preview .avatar img'),
    previewInitial: document.querySelector('.account-avatar-preview .avatar')?.textContent.trim(),
    topbarImg: !!document.querySelector('.avatar-menu--top .avatar img')
  }))()`);
  console.log("Avatar removed:", JSON.stringify(noAvatar));
  if (noAvatar.previewImg || noAvatar.topbarImg || noAvatar.previewInitial !== originalName.slice(0, 1).toUpperCase()) {
    throw new Error(`Avatar fallback is wrong: ${JSON.stringify(noAvatar)}`);
  }

  const mismatch = await evaluate(`(() => {
    const form = document.querySelector('#account-password-form');
    form.querySelector('[name="currentPassword"]').value = 'lumen123';
    form.querySelector('[name="newPassword"]').value = 'newpass1';
    form.querySelector('[name="confirmPassword"]').value = 'newpass2';
    form.requestSubmit();
    return true;
  })()`);
  await sleep(400);
  const mismatchError = await evaluate(`document.querySelector('#account-password-form .form-error')?.textContent.trim()`);
  console.log("Password mismatch error:", JSON.stringify(mismatchError));
  if (!mismatchError?.includes("不一致")) throw new Error(`Password confirmation validation missing: ${mismatchError}`);

  console.log("Browser errors:", browserErrors.length ? JSON.stringify(browserErrors, null, 2) : "none");
} catch (error) {
  console.error("Account verification failed:", error.stack || error.message);
  console.error("Browser errors:", JSON.stringify(browserErrors, null, 2));
  process.exitCode = 1;
} finally {
  if (socket && originalName) {
    try {
      await evaluate(`(async () => {
        await fetch('/api/account/profile', {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ${JSON.stringify(originalName)}, email: ${JSON.stringify(originalEmail)} })
        });
        const state = await fetch('/api/state').then((response) => response.json());
        if (state.state?.user?.avatar) await fetch('/api/account/avatar', { method: 'DELETE' });
        return true;
      })()`);
      console.log("Account profile and avatar restored.");
    } catch (error) {
      console.error("Account cleanup failed:", error.message);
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
