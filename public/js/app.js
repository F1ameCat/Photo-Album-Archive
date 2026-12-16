/* global window, document, location, history, fetch, URL, Image, FormData */

const appRoot = document.querySelector("#app");
const overlayRoot = document.querySelector("#overlay-root");
const imageEditorRoot = document.querySelector("#image-editor-root");
const confirmRoot = document.querySelector("#confirm-root");
const toastRoot = document.querySelector("#toast-root");

const ALBUM_COLUMNS_KEY = "lumen.albumColumns";
const PHOTO_COLUMNS_KEY = "lumen.photoColumns";
const TIMELINE_COLUMNS_KEY = "lumen.timelineColumns";
const SHOW_VALUES_KEY = "lumen.showValues";
const THEME_KEY = "lumen.theme";
const ALBUM_SORT_KEY = "lumen.albumSort";
const ALBUM_SORT_DIR_KEY = "lumen.albumSortDir";
const ALBUM_SORT_OPTIONS = [
  { id: "firstSeen", label: "初见时间", defaultDirection: "asc" },
  { id: "photoCount", label: "拍立得数量", defaultDirection: "desc" },
  { id: "name", label: "名称首字母", defaultDirection: "asc" },
];

const THEMES = [
  { id: "soda", label: "草莓苏打", colors: ["#ff5c8a", "#ffd166", "#58c9d8"], themeColor: "#261438" },
  { id: "lemon", label: "柠檬舞台", colors: ["#ff7b1c", "#ffe66d", "#1ec8b8"], themeColor: "#102f39" },
  { id: "mint", label: "薄荷电波", colors: ["#ff4fa3", "#a78bfa", "#56c8f5"], themeColor: "#21143a" },
  { id: "sky", label: "晴空汽水", colors: ["#3aa8f5", "#9edcff", "#ffe680"], themeColor: "#12324a" },
];

function readStoredTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return THEMES.some((theme) => theme.id === saved) ? saved : THEMES[0].id;
  } catch {
    return THEMES[0].id;
  }
}

function themeById(id) {
  return THEMES.find((theme) => theme.id === id) || THEMES[0];
}

function applyTheme(id = app.theme) {
  const theme = themeById(id);
  app.theme = theme.id;
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.themeColor);
}

const ALBUM_COLORS = [
  { value: "#ff4d6d", label: "草莓红" },
  { value: "#ff8c1a", label: "蜜橘" },
  { value: "#ffd60a", label: "柠檬黄" },
  { value: "#a3e635", label: "青柠" },
  { value: "#2dd4bf", label: "薄荷" },
  { value: "#38bdf8", label: "汽水蓝" },
  { value: "#a855f7", label: "葡萄糖" },
  { value: "#ff5fc8", label: "泡泡糖" },
];

function normalizeHexColor(value) {
  let hex = String(value || "").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) {
    hex = hex
      .split("")
      .map((char) => char + char)
      .join("");
  }
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

function albumColor(album) {
  return normalizeHexColor(album?.color) || ALBUM_COLORS[0].value;
}

function albumColorDot(album, extraClass = "") {
  return `<span class="album-color-dot ${extraClass}" style="--album-color:${albumColor(album)}" aria-hidden="true"></span>`;
}

function setAlbumColorControls(color, { syncHex = true, syncPicker = true } = {}) {
  const normalized = normalizeHexColor(color);
  if (!normalized) return;
  const hidden = document.querySelector("#album-color-value");
  const hexInput = document.querySelector("#album-color-hex");
  const picker = document.querySelector("#album-color-picker");
  if (hidden) hidden.value = normalized;
  if (hexInput && syncHex) hexInput.value = normalized;
  if (picker && syncPicker) picker.value = normalized;
  const preview = document.querySelector("#album-color-preview");
  if (preview) preview.style.setProperty("--album-color", normalized);
  const code = document.querySelector("[data-album-color-code]");
  if (code) code.textContent = normalized;
  document.querySelectorAll("[data-album-color-preset]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.albumColorPreset === normalized));
  });
}

function renderAlbumColorControls(selectedColor) {
  const color = normalizeHexColor(selectedColor) || ALBUM_COLORS[0].value;
  return `<input type="hidden" name="color" id="album-color-value" value="${color}" />
  <div class="album-color-picker" role="group" aria-label="预设颜色">
    ${ALBUM_COLORS.map(
      (entry) => `<button class="album-color-option" type="button" data-action="album-color-preset" data-album-color-preset="${
        entry.value
      }" style="--swatch:${entry.value}" title="${entry.label}" aria-label="${
        entry.label
      }" aria-pressed="${color === entry.value}">
        <span class="album-color-swatch"></span>
      </button>`,
    ).join("")}
  </div>
  <div class="album-color-custom">
    <label class="album-color-custom__control album-color-custom__control--picker">
      <span>取色盘</span>
      <input class="album-color-native" id="album-color-picker" type="color" value="${color}" aria-label="自定义相册颜色" />
    </label>
    <label class="album-color-custom__control album-color-custom__control--hex">
      <span>颜色代码</span>
      <input class="input album-color-hex" id="album-color-hex" type="text" value="${color}" maxlength="7" placeholder="#C86543" spellcheck="false" autocomplete="off" aria-label="相册颜色代码" />
    </label>
  </div>`;
}

function readStoredColumns(key) {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value >= 1 ? Math.round(value) : null;
  } catch {
    return null;
  }
}

function readStoredFlag(key, fallback = true) {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value === "true";
  } catch {
    return fallback;
  }
}

function albumSortOption(id) {
  return ALBUM_SORT_OPTIONS.find((option) => option.id === id) || ALBUM_SORT_OPTIONS[0];
}

function readStoredAlbumSort() {
  try {
    const value = window.localStorage.getItem(ALBUM_SORT_KEY);
    return ALBUM_SORT_OPTIONS.some((option) => option.id === value) ? value : ALBUM_SORT_OPTIONS[0].id;
  } catch {
    return ALBUM_SORT_OPTIONS[0].id;
  }
}

function readStoredAlbumSortDir(sortId) {
  try {
    const value = window.localStorage.getItem(ALBUM_SORT_DIR_KEY);
    if (value === "asc" || value === "desc") return value;
    return albumSortOption(sortId).defaultDirection;
  } catch {
    return albumSortOption(sortId).defaultDirection;
  }
}

function persistAlbumSort() {
  try {
    window.localStorage.setItem(ALBUM_SORT_KEY, app.albumSort);
    window.localStorage.setItem(ALBUM_SORT_DIR_KEY, app.albumSortDir);
  } catch {
    /* storage can be unavailable */
  }
}

function defaultAlbumColumns() {
  if (window.innerWidth <= 720) return 1;
  if (window.innerWidth <= 1180) return 2;
  return 3;
}

function defaultPhotoColumns() {
  return window.innerWidth <= 720 ? 2 : 3;
}

const initialAlbumSort = readStoredAlbumSort();

const app = {
  user: null,
  albums: [],
  photos: [],
  authMode: "login",
  hasRendered: false,
  albumColumns: readStoredColumns(ALBUM_COLUMNS_KEY),
  albumSort: initialAlbumSort,
  albumSortDir: readStoredAlbumSortDir(initialAlbumSort),
  photoColumns: readStoredColumns(PHOTO_COLUMNS_KEY),
  timelineColumns: readStoredColumns(TIMELINE_COLUMNS_KEY),
  showValues: readStoredFlag(SHOW_VALUES_KEY, true),
  theme: readStoredTheme(),
  albumView: "grid",
  albumTimelineSort: "desc",
  sort: "desc",
  timelineAlbum: "all",
  placeFilter: "all",
  selectMode: false,
  rangeSelectMode: false,
  rangeAnchor: null,
  selection: new Set(),
  sidebarOpen: false,
  uploadFiles: [],
  uploadBusy: false,
  uploadAlbumId: null,
  moveTarget: undefined,
  activePhotoId: null,
  overlayType: null,
};

const CROP_RATIOS = [
  { id: "free", label: "自由", ratio: null },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "4:5", label: "4:5", ratio: 4 / 5 },
  { id: "3:4", label: "3:4", ratio: 3 / 4 },
];

let imageEdit = null;
let fineAngleFrame = null;

/* ==========================================================================
   Icons
   ========================================================================== */

const ICON_PATHS = {
  images:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  album:
    '<path d="M4 7h6l2 2h8v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7Z"/><path d="M2 7V5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2"/>',
  timeline:
    '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  logout:
    '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  upload:
    '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M20 16v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  calendar:
    '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  tag: '<path d="M12.6 2.6H5a2 2 0 0 0-2 2v7.6a2 2 0 0 0 .6 1.4l8.8 8.8a2 2 0 0 0 2.8 0l7.6-7.6a2 2 0 0 0 0-2.8l-8.8-8.8a2 2 0 0 0-1.4-.6Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 13h7"/><path d="m13 10 3 3-3 3"/>',
  trash:
    '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6M14 11v6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  camera:
    '<path d="M14.5 4h-5L8 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4Z"/><circle cx="12" cy="13" r="3.5"/>',
  mapPin:
    '<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  star: '<path d="m12 2.8 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.4l6.2-.9Z"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  rotateCcw:
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  rotateCw:
    '<path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
  folderPlus:
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/>',
  user:
    '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  lock:
    '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  eye:
    '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="m3 3 18 18"/><path d="M10.6 5.2A11.7 11.7 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.4"/><path d="M6.6 6.6C3.6 8.6 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 5.4-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sparkles:
    '<path d="m12 3-1.2 3.1L8 7.3l2.8 1.2L12 12l1.2-3.5L16 7.3l-2.8-1.2Z"/><path d="m5 14-.8 2.2L2 17l2.2.8L5 20l.8-2.2L8 17l-2.2-.8Z"/><path d="m19 13-.8 2.2L16 16l2.2.8L19 19l.8-2.2L22 16l-2.2-.8Z"/>',
  pencil:
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  imagePlus:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/><path d="M16 5h6M19 2v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hardDrive:
    '<path d="M21 15H3"/><path d="M6 15v3M18 15v3"/><path d="M5 15 3.7 8.5A2 2 0 0 1 5.6 6h12.8a2 2 0 0 1 1.9 2.5L19 15"/><rect x="2" y="15" width="20" height="5" rx="2"/>',
  shield:
    '<path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  grid:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers:
    '<path d="m12 2 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert:
    '<path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  chevronsUpDown: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
};

function icon(name, className = "") {
  return `<svg${className ? ` class="${className}"` : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ICON_PATHS.images}</svg>`;
}

function brandMark() {
  return `<span class="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 64 64">
      <circle cx="32" cy="24" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/>
      <path d="M9 42c8-5 15-7 23-7s15 2 23 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M16 50c6-3 11-4 16-4s10 1 16 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>
    </svg>
  </span>`;
}

function brandHtml() {
  return `<span class="brand">${brandMark()}<span class="brand-copy"><span class="brand-name">光屿</span><span class="brand-sub">Idol Cheki Archive</span></span></span>`;
}

/* ==========================================================================
   Utilities
   ========================================================================== */

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatMoney(value) {
  const amount = Number(value) || 0;
  const hasDecimals = Math.abs(amount - Math.round(amount)) > 0.001;
  return amount.toLocaleString("zh-CN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

function moneyHtml(value) {
  return `<small>¥</small>${formatMoney(value)}`;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function dateParts(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const localDate = new Date(year, month - 1, day);
    if (localDate.getFullYear() === year && localDate.getMonth() === month - 1 && localDate.getDate() === day) {
      return { date: localDate, valid: true };
    }
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: new Date(), valid: false };
  return { date, valid: true };
}

function formatDate(value) {
  const { date } = dateParts(value);
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}



function formatMonthYear(value) {
  const { date } = dateParts(value);
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}`;
}

function formatAlbumRange(photos) {
  if (!photos.length) return "等待第一束光";
  const sorted = [...photos].sort((a, b) => new Date(a.takenAt) - new Date(b.takenAt));
  const first = formatMonthYear(sorted[0].takenAt);
  const last = formatMonthYear(sorted[sorted.length - 1].takenAt);
  if (first === last) return first;
  const firstYear = first.slice(0, 4);
  const lastYear = last.slice(0, 4);
  if (firstYear === lastYear) return `${first} — ${last.slice(5)}`;
  return `${first} — ${last}`;
}

function daysSince(value) {
  const { date, valid } = dateParts(value);
  if (!valid) return null;
  const now = new Date();
  const firstDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - firstDay) / 86400000));
}

function albumFirstTakenAt(album) {
  if (album.firstTakenAt) return album.firstTakenAt;
  const photos = albumPhotos(album.id);
  if (!photos.length) return null;
  return photos.reduce(
    (earliest, photo) => (new Date(photo.takenAt) < new Date(earliest) ? photo.takenAt : earliest),
    photos[0].takenAt,
  );
}

function sortAlbums(albums = app.albums, sortKey = app.albumSort, direction = app.albumSortDir) {
  const byName = (a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "zh-CN", { numeric: true, sensitivity: "base" });
  const dir = direction === "desc" ? -1 : 1;
  const list = [...albums];
  if (sortKey === "firstSeen") {
    list.sort((a, b) => {
      const aFirst = albumFirstTakenAt(a);
      const bFirst = albumFirstTakenAt(b);
      if (!aFirst && !bFirst) return byName(a, b);
      if (!aFirst) return 1;
      if (!bFirst) return -1;
      return dir * aFirst.localeCompare(bFirst) || byName(a, b);
    });
  } else if (sortKey === "photoCount") {
    list.sort((a, b) => {
      const aCount = Number(a.photoCount) || 0;
      const bCount = Number(b.photoCount) || 0;
      return dir * (aCount - bCount) || byName(a, b);
    });
  } else {
    list.sort((a, b) => dir * byName(a, b));
  }
  return list;
}

function albumSortDirectionLabel(sortKey = app.albumSort, direction = app.albumSortDir) {
  if (sortKey === "firstSeen") return direction === "asc" ? "由早到晚" : "由近及远";
  if (sortKey === "photoCount") return direction === "asc" ? "由少到多" : "由多到少";
  return direction === "asc" ? "A–Z" : "Z–A";
}

function renderAlbumSortDirectionButton() {
  const current = albumSortDirectionLabel(app.albumSort, app.albumSortDir);
  const nextDirection = app.albumSortDir === "asc" ? "desc" : "asc";
  const next = albumSortDirectionLabel(app.albumSort, nextDirection);
  const label = `当前${current}，点击切换为${next}`;
  return `<button class="icon-btn album-sort-dir" type="button" data-action="toggle-album-sort-dir" data-direction="${
    app.albumSortDir
  }" aria-label="${label}" title="${label}">${icon(app.albumSortDir === "asc" ? "arrowUp" : "arrowDown")}</button>`;
}

function localDateKey(value) {
  const { date } = dateParts(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toDateInput(value) {
  const { date } = dateParts(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function albumById(id) {
  return app.albums.find((album) => album.id === id) || null;
}

function photoById(id) {
  return app.photos.find((photo) => photo.id === id) || null;
}

function albumPhotos(albumId) {
  return app.photos.filter((photo) => photo.albumId === albumId);
}

function calculateTotal(photos) {
  return Math.round(photos.reduce((sum, photo) => sum + Math.round(Number(photo.price) * 100), 0)) / 100;
}

function selectedPhotos() {
  return app.photos.filter((photo) => app.selection.has(photo.id));
}

function totalStats() {
  const days = new Set(app.photos.map((photo) => localDateKey(photo.takenAt)));
  return {
    albums: app.albums.length,
    photos: app.photos.length,
    total: calculateTotal(app.photos),
    days: days.size,
  };
}

function totalDays(photos) {
  return new Set(photos.map((photo) => localDateKey(photo.takenAt))).size;
}

function photoLocationStats(photos = app.photos) {
  const counts = new Map();
  let unknown = 0;
  for (const photo of photos) {
    const location = String(photo.location || "").trim();
    if (location) counts.set(location, (counts.get(location) || 0) + 1);
    else unknown += 1;
  }
  const items = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
  return { items, unknown, unique: items.length, total: photos.length };
}

function groupPhotosByDay(photos) {
  const groups = [];
  const byKey = new Map();
  for (const photo of photos) {
    const key = localDateKey(photo.takenAt);
    let group = byKey.get(key);
    if (!group) {
      group = { key, photos: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.photos.push(photo);
  }
  return groups;
}

function isMobilePreviewViewport() {
  return window.innerWidth <= 720;
}

function previewColumnFloor() {
  return isMobilePreviewViewport() ? 1 : 3;
}

function previewCompactColumns(total) {
  return Math.max(previewColumnFloor(), Math.min(10, Math.max(1, total)));
}

function previewSliderMax(total) {
  return Math.max(1, previewCompactColumns(total) - previewColumnFloor() + 1);
}

function resolvedAlbumColumns(total) {
  const floor = previewColumnFloor();
  const cap = previewCompactColumns(total);
  const fallback = Math.min(cap, Math.max(floor, defaultAlbumColumns()));
  const raw = Number(app.albumColumns);
  const value = Number.isFinite(raw) && raw >= 1 ? Math.round(raw) : fallback;
  return Math.min(Math.max(floor, value), cap);
}

function resolvedPhotoColumns(total) {
  const floor = previewColumnFloor();
  const cap = previewCompactColumns(total);
  const fallback = Math.min(cap, Math.max(floor, defaultPhotoColumns()));
  const raw = Number(app.photoColumns);
  const value = Number.isFinite(raw) && raw >= 1 ? Math.round(raw) : fallback;
  return Math.min(Math.max(floor, value), cap);
}

function timelineColumnFloor() {
  return 3;
}

function timelineColumnCompact() {
  return 10;
}

function timelineSliderMax() {
  return Math.max(1, timelineColumnCompact() - timelineColumnFloor() + 1);
}

function defaultTimelineColumns() {
  return timelineColumnFloor();
}

function resolvedTimelineColumns() {
  const raw = Number(app.timelineColumns);
  const fallback = defaultTimelineColumns();
  const value = Number.isFinite(raw) && raw >= 1 ? Math.round(raw) : fallback;
  return Math.min(Math.max(timelineColumnFloor(), value), timelineColumnCompact());
}

function timelineSingleMaxWidth(columns) {
  if (columns >= 10) return 520;
  if (columns >= 8) return 580;
  if (columns >= 6) return 660;
  if (columns >= 4) return 760;
  return 880;
}

function renderTimelineDensitySlider(id, columns) {
  const floor = timelineColumnFloor();
  const compact = timelineColumnCompact();
  const sliderMax = timelineSliderMax();
  const safeColumns = Math.min(Math.max(floor, columns), compact);
  const value = compact - safeColumns + 1;
  const progress = sliderProgress(value, sliderMax);
  const output = `每行 ${safeColumns} 张`;
  return `<div class="preview-slider preview-slider--timeline">
    <div class="preview-slider__head">
      <span>预览尺寸</span>
      <output id="${id}-output" data-timeline-density-output for="${id}">${output}</output>
    </div>
    <div class="preview-slider__control">
      <span class="preview-slider__end">${compact} 张</span>
      <input class="preview-range" id="${id}" data-timeline-density type="range" min="1" max="${sliderMax}" step="1" value="${value}" style="--range-progress:${progress}%" aria-label="时间线预览尺寸，向左缩小、向右放大" aria-valuetext="${output}" />
      <span class="preview-slider__end">${floor} 张</span>
    </div>
  </div>`;
}

function updateTimelineDensity(columns) {
  const floor = timelineColumnFloor();
  const compact = timelineColumnCompact();
  const sliderMax = timelineSliderMax();
  const safeColumns = Math.min(Math.max(floor, columns), compact);
  const value = compact - safeColumns + 1;
  const output = `每行 ${safeColumns} 张`;
  document.querySelectorAll("[data-timeline-density]").forEach((input) => {
    input.value = String(value);
    input.style.setProperty("--range-progress", `${sliderProgress(value, sliderMax)}%`);
    input.setAttribute("aria-valuetext", output);
  });
  document.querySelectorAll("[data-timeline-density-output]").forEach((node) => {
    node.textContent = output;
  });
  document.querySelectorAll(".timeline-list").forEach((list) => {
    list.style.setProperty("--timeline-single-max", `${timelineSingleMaxWidth(safeColumns)}px`);
  });
  document.querySelectorAll(".timeline-photos").forEach((photos) => {
    const count = Number(photos.dataset.photoCount) || 1;
    photos.style.setProperty("--group-columns", String(Math.max(1, Math.min(safeColumns, count))));
  });
  updateTimelineLocationSummaries();
}

function sliderValueForColumns(total, columns) {
  const compact = previewCompactColumns(total);
  const sliderMax = previewSliderMax(total);
  return Math.min(sliderMax, Math.max(1, compact - columns + 1));
}

function columnsForSliderValue(value, total) {
  const floor = previewColumnFloor();
  const compact = previewCompactColumns(total);
  const sliderMax = previewSliderMax(total);
  const safeValue = Math.min(Math.max(1, value), sliderMax);
  return Math.min(compact, Math.max(floor, compact - safeValue + 1));
}

function previewColumnsLabel(total, columns, unit) {
  return `每行 ${columns} ${unit}`;
}

function previewGapForColumns(columns) {
  if (columns >= 10) return 4;
  if (columns >= 7) return 7;
  if (columns >= 5) return 10;
  return 18;
}

function albumGapForColumns(columns) {
  if (columns >= 9) return 7;
  if (columns >= 7) return 10;
  if (columns >= 5) return 14;
  return 23;
}

function sliderProgress(value, total) {
  if (total <= 1) return 100;
  return ((value - 1) / (total - 1)) * 100;
}

function renderPreviewSlider({ id, label, total, columns, unit, compact = false }) {
  const safeTotal = Math.max(1, total);
  const safeColumns = Math.max(1, columns);
  const sliderMax = previewSliderMax(safeTotal);
  const value = sliderValueForColumns(safeTotal, safeColumns);
  const progress = sliderProgress(value, sliderMax);
  const output = previewColumnsLabel(safeTotal, safeColumns, unit);
  return `<div class="preview-slider ${compact ? "preview-slider--compact" : ""}">
    <div class="preview-slider__head">
      <span>${label}</span>
      <output id="${id}-output" for="${id}">${output}</output>
    </div>
    <div class="preview-slider__control">
      <span class="preview-slider__end">${previewCompactColumns(safeTotal)} ${unit}</span>
      <input class="preview-range" id="${id}" type="range" min="1" max="${sliderMax}" step="1" value="${value}" style="--range-progress:${progress}%" aria-label="${label}，向左缩小、向右放大，最左每行最多 ${previewCompactColumns(
        safeTotal,
      )} ${unit}" aria-valuetext="${output}" ${
        sliderMax === 1 ? "disabled" : ""
      } />
      <span class="preview-slider__end">${previewColumnFloor()} ${unit}</span>
    </div>
  </div>`;
}

function persistColumnPreference(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* Preferences are optional. */
  }
}

function updateAlbumGridPresentation(columns) {
  const total = app.albums.length;
  const floor = previewColumnFloor();
  const cap = previewCompactColumns(total);
  const safeColumns = Math.min(Math.max(floor, columns), cap);
  const grid = document.querySelector(".album-grid");
  const output = document.querySelector("#album-density-output");
  const input = document.querySelector("#album-density");
  if (grid) {
    grid.style.setProperty("--album-columns", String(safeColumns));
    grid.style.setProperty("--album-gap", `${albumGapForColumns(safeColumns)}px`);
    grid.classList.toggle("is-all", safeColumns >= total);
    const newCard = grid.querySelector(".album-card--new");
    newCard?.classList.toggle("is-hidden", safeColumns >= total);
  }
  const label = previewColumnsLabel(total, safeColumns, "本");
  if (output) output.textContent = label;
  if (input) {
    input.setAttribute("aria-valuetext", label);
    input.style.setProperty(
      "--range-progress",
      `${sliderProgress(Number(input.value), previewSliderMax(total))}%`,
    );
  }
}

function updatePhotoGridPresentation(columns) {
  const route = getRoute();
  if (route.name !== "album") return;
  const total = albumPhotos(route.albumId).length;
  const floor = previewColumnFloor();
  const cap = previewCompactColumns(total);
  const safeColumns = Math.min(Math.max(floor, columns), cap);
  const grid = document.querySelector(".photo-grid");
  const output = document.querySelector("#photo-density-output");
  const input = document.querySelector("#photo-density");
  if (grid) {
    grid.style.setProperty("--photo-columns", String(safeColumns));
    grid.style.setProperty("--photo-gap", `${previewGapForColumns(safeColumns)}px`);
    grid.classList.toggle("is-all", safeColumns >= total);
  }
  const label = previewColumnsLabel(total, safeColumns, "张");
  if (output) output.textContent = label;
  if (input) {
    input.setAttribute("aria-valuetext", label);
    input.style.setProperty(
      "--range-progress",
      `${sliderProgress(Number(input.value), previewSliderMax(total))}%`,
    );
  }
}

function albumsForSelect(selectedId = "") {
  return [
    `<option value="">未归档</option>`,
    ...app.albums.map(
      (album) =>
        `<option value="${escapeHtml(album.id)}"${album.id === selectedId ? " selected" : ""}>${escapeHtml(
          album.name,
        )}</option>`,
    ),
  ].join("");
}

function getRoute() {
  const raw = (location.hash || "#/albums").replace(/^#/, "");
  if (raw.startsWith("/albums/")) {
    const id = decodeURIComponent(raw.slice("/albums/".length).split("?")[0]);
    const album = albumById(id);
    if (album) return { name: "album", albumId: album.id };
  }
  if (raw.startsWith("/timeline")) return { name: "timeline" };
  if (raw.startsWith("/places")) return { name: "places" };
  if (raw.startsWith("/account")) return { name: "account" };
  return { name: "albums" };
}

function currentDateLabel() {
  return new Date().toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function weekdayLabel(value) {
  return new Intl.DateTimeFormat("zh-CN", { weekday: "long" }).format(new Date(value));
}

function monthEnglish(value) {
  return new Date(value).toLocaleString("en-US", { month: "short" }).toUpperCase();
}

function pageTitleForRoute(route) {
  if (route.name === "timeline") return "时间线";
  if (route.name === "places") return "地点";
  if (route.name === "album") return albumById(route.albumId)?.name || "相册";
  if (route.name === "account") return "账户设置";
  return "相册";
}

function charCounter(value, max) {
  return `<span class="char-count" data-count-display>${String(value || "").length} / ${max}</span>`;
}

/* ==========================================================================
   API
   ========================================================================== */

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || "网络连接出现问题，请稍后再试");
    error.status = response.status;
    throw error;
  }
  return data;
}

function applyState(state) {
  if (!state) return;
  app.user = state.user;
  app.albums = state.albums || [];
  app.photos = state.photos || [];
  const validIds = new Set(app.photos.map((photo) => photo.id));
  for (const id of [...app.selection]) {
    if (!validIds.has(id)) app.selection.delete(id);
  }
  if (app.timelineAlbum !== "all" && !app.albums.some((album) => album.id === app.timelineAlbum)) {
    app.timelineAlbum = "all";
  }
  if (app.placeFilter !== "all") {
    const locations = new Set(app.photos.map((photo) => String(photo.location || "").trim()).filter(Boolean));
    const hasUnknown = app.photos.some((photo) => !String(photo.location || "").trim());
    if (app.placeFilter === "__none__" ? !hasUnknown : !locations.has(app.placeFilter)) {
      app.placeFilter = "all";
    }
  }
}

/* ==========================================================================
   Toasts, confirm, modals
   ========================================================================== */

function showToast(message, type = "success", title = "") {
  const el = document.createElement("div");
  el.className = `toast toast--${type}`;
  const iconName = type === "error" ? "alert" : type === "success" ? "check" : "info";
  const heading = title || (type === "error" ? "没有完成" : type === "success" ? "已完成" : "提示");
  el.innerHTML = `<span class="toast__icon">${icon(iconName)}</span><span class="toast__copy"><strong>${escapeHtml(
    heading,
  )}</strong><span>${escapeHtml(message)}</span></span>`;
  toastRoot.appendChild(el);
  window.setTimeout(() => {
    el.classList.add("is-leaving");
    window.setTimeout(() => el.remove(), 280);
  }, 3400);
}

function setFormError(form, message) {
  const box = form.querySelector(".form-error");
  if (!box) return;
  if (!message) {
    box.textContent = "";
    box.classList.remove("is-visible");
    return;
  }
  box.textContent = message;
  box.classList.add("is-visible");
}

function setButtonBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="btn__spinner"></span>${escapeHtml(busyLabel || "处理中")}`;
  } else {
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
    button.disabled = false;
  }
}

function closeOverlay({ force = false } = {}) {
  if (app.uploadBusy && !force) return;
  overlayRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
  app.overlayType = null;
  app.activePhotoId = null;
  for (const item of app.uploadFiles) {
    try {
      URL.revokeObjectURL(item.url);
    } catch {
      /* already revoked */
    }
  }
  app.uploadFiles = [];
  app.uploadBusy = false;
  app.uploadAlbumId = null;
}

function mountOverlay(panelHtml, type) {
  overlayRoot.innerHTML = `<div class="modal-backdrop">${panelHtml}</div>`;
  document.body.classList.add("modal-open");
  app.overlayType = type;
  window.requestAnimationFrame(() => {
    const target = overlayRoot.querySelector("[data-autofocus]") || overlayRoot.querySelector("button, input, textarea");
    target?.focus({ preventScroll: true });
  });
}

function confirmAction({ title, message, confirmLabel = "确认删除", danger = true }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey, true);
      confirmRoot.innerHTML = "";
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(false);
      }
    };
    confirmRoot.innerHTML = `<div class="confirm-backdrop">
      <section class="confirm-panel" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="confirm-icon">${icon(danger ? "trash" : "info")}</div>
        <h2 class="confirm-title" id="confirm-title">${escapeHtml(title)}</h2>
        <p class="confirm-message">${escapeHtml(message)}</p>
        <div class="confirm-actions">
          <button class="btn btn--ghost btn--sm" type="button" data-confirm="no">再想想</button>
          <button class="btn ${danger ? "btn--danger" : "btn--primary"} btn--sm" type="button" data-confirm="yes">${escapeHtml(
            confirmLabel,
          )}</button>
        </div>
      </section>
    </div>`;
    document.addEventListener("keydown", onKey, true);
    confirmRoot.querySelector('[data-confirm="no"]').addEventListener("click", () => finish(false));
    confirmRoot.querySelector('[data-confirm="yes"]').addEventListener("click", () => finish(true));
    confirmRoot.querySelector(".confirm-backdrop").addEventListener("click", (event) => {
      if (event.target.classList.contains("confirm-backdrop")) finish(false);
    });
    window.requestAnimationFrame(() => confirmRoot.querySelector('[data-confirm="yes"]')?.focus());
  });
}

/* ==========================================================================
   Auth
   ========================================================================== */

function renderAuth(mode = app.authMode) {
  applyTheme();
  app.authMode = mode;
  app.hasRendered = false;
  app.sidebarOpen = false;
  app.selection.clear();
  document.body.classList.remove("sidebar-open", "modal-open", "hide-values");
  closeImageEditor({ force: true });
  closeOverlay({ force: true });
  confirmRoot.innerHTML = "";
  const register = mode === "register";

  appRoot.innerHTML = `<div class="auth-page">
    <section class="auth-visual" aria-label="光屿偶像拍立得档案馆">
      <img class="auth-visual__image" src="/assets/seed/dawn.jpg" alt="" />
      <div class="auth-visual__overlay"></div>
      <div class="auth-visual__top">
        <div class="auth-brand">${brandHtml()}</div>
        <span class="auth-visual__index">No. 001 / Cheki</span>
      </div>
      <div class="auth-visual__body">
        <p class="auth-quote__number">A bright place for every underground stage memory.</p>
        <h2 class="auth-quote__text">把心动，<br />收进<em>拍立得</em>里。</h2>
        <div class="auth-quote__line"></div>
        <div class="auth-quote__foot">
          <p class="auth-quote__caption">这里收藏的不是文件，<br />而是每一次地下舞台相遇的心动。</p>
          <span class="auth-coords">IDOL STAGE / CHEKI DIARY<br />LUMEN CHEKI — EST. 2026</span>
        </div>
      </div>
    </section>

    <section class="auth-panel">
      <div class="auth-card">
        <div class="auth-panel-brand">${brandHtml()}</div>
        <div class="auth-tabs" role="tablist" aria-label="登录或创建账号">
          <button class="auth-tab ${register ? "" : "is-active"}" type="button" role="tab" aria-selected="${
            !register
          }" data-action="auth-mode" data-mode="login">登录</button>
          <button class="auth-tab ${register ? "is-active" : ""}" type="button" role="tab" aria-selected="${
            register
          }" data-action="auth-mode" data-mode="register">创建账号</button>
        </div>

        <p class="eyebrow eyebrow--plain">${register ? "Start your idol diary" : "Welcome back, fan"}</p>
        <h1 class="auth-title">${register ? "建立你的<br /><em>拍立得档案</em>" : "翻开你的<br /><em>拍立得册</em>"}</h1>
        <p class="auth-sub">${
          register
            ? "创建只属于你的应援空间，收藏地下偶像拍立得、记录价格与相遇日期，把每一次舞台心动整理成册。"
            : "登录后继续整理拍立得、补充故事，并在时间线和地点里重新遇见那些地下舞台的心动。"
        }</p>

        <form class="auth-form" id="auth-form" data-mode="${mode}" novalidate>
          ${
            register
              ? `<label class="field">
                  <span class="field__label">你的称呼</span>
                  <span class="input-shell">${icon("user")}<input type="text" name="name" placeholder="例如：林见光" autocomplete="name" maxlength="24" required /></span>
                </label>`
              : ""
          }
          <label class="field">
            <span class="field__label">邮箱</span>
            <span class="input-shell">${icon("mail")}<input type="email" name="email" placeholder="you@example.com" autocomplete="email" maxlength="120" required value="${
              register ? "" : "demo@lumen.app"
            }" /></span>
          </label>
          <label class="field">
            <span class="field__label">密码<em>${register ? "至少 6 个字符" : ""}</em></span>
            <span class="input-shell input-shell--password">${icon("lock")}<input type="password" name="password" placeholder="${
              register ? "设置一个密码" : "输入你的密码"
            }" autocomplete="${register ? "new-password" : "current-password"}" minlength="6" maxlength="72" required value="${
              register ? "" : "lumen123"
            }" /><button class="auth-eye" type="button" data-action="toggle-password" aria-label="显示密码">${icon(
              "eye",
            )}</button></span>
          </label>
          <div class="form-error" role="alert"></div>
          <button class="btn btn--primary btn--block auth-submit" type="submit">${
            register ? "创建我的拍立得档案" : "打开我的拍立得相册"
          } ${icon("arrowUpRight")}</button>
        </form>

        ${
          register
            ? ""
            : `<div class="auth-divider">或体验一下</div>
              <div class="auth-demo">
                <span class="auth-demo__copy">
                  <span class="auth-demo__title">演示账号，已备好示例相册与拍立得</span>
                  <span class="auth-demo__credentials">demo@lumen.app · lumen123</span>
                </span>
                <button class="auth-demo__button" type="button" data-action="fill-demo">一键填入</button>
              </div>`
        }

        <p class="auth-footnote">${register ? "创建账号即表示你同意仅将本空间用于私人拍立得整理。" : "你的拍立得与应援记录仅保存在这台设备的本地数据目录中。"}</p>
        <p class="auth-switch">${register ? "已经有账号？" : "第一次来？"}<button type="button" data-action="auth-mode" data-mode="${
          register ? "login" : "register"
        }">${register ? "直接登录" : "创建账号"}</button></p>
      </div>
    </section>
  </div>`;
}

async function handleAuthSubmit(form) {
  const mode = form.dataset.mode;
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);
  const payload = {
    email: String(data.get("email") || "").trim(),
    password: String(data.get("password") || ""),
  };
  if (mode === "register") payload.name = String(data.get("name") || "").trim();
  setFormError(form, "");
  setButtonBusy(button, true, mode === "register" ? "正在创建" : "正在进入");
  try {
    const result = await api(mode === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    applyState(result.state);
    if (!location.hash || location.hash === "#") {
      history.replaceState(null, "", "#/albums");
    }
    render();
    showToast(
      mode === "register" ? "你的偶像拍立得档案馆已经准备好了。" : `欢迎回来，${app.user.name}。`,
      "success",
      mode === "register" ? "档案已建立" : "已登录",
    );
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

/* ==========================================================================
   Shell
   ========================================================================== */

function userAvatarMarkup(user, extraClass = "") {
  const classes = ["avatar", extraClass].filter(Boolean).join(" ");
  return `<span class="${classes}">${
    user.avatar ? `<img src="${escapeHtml(user.avatar)}" alt="" />` : escapeHtml(user.initial)
  }</span>`;
}

function renderUserMenu(variant) {
  const side = variant === "side";
  return `<div class="avatar-menu ${side ? "avatar-menu--side" : "avatar-menu--top"}">
    <button class="avatar-menu__trigger" type="button" data-action="toggle-user-menu" aria-haspopup="true" aria-expanded="false" aria-label="打开 ${escapeHtml(
      app.user.name,
    )} 的用户菜单">
      ${userAvatarMarkup(app.user, side ? "account__avatar" : "")}
    </button>
    <div class="avatar-menu__panel">
      <div class="avatar-menu__card">
        <div class="avatar-menu__identity">
          ${userAvatarMarkup(app.user, "avatar-menu__avatar")}
          <span><strong>${escapeHtml(app.user.name)}</strong><small>${escapeHtml(app.user.email)}</small></span>
        </div>
        <a class="avatar-menu__item" href="#/account" data-action="close-user-menu">${icon("user")}<span>账户设置</span></a>
        <label class="avatar-menu__item avatar-menu__toggle">
          <span class="avatar-menu__toggle-label">${icon(app.showValues ? "eye" : "eyeOff")}<span>显示价值</span></span>
          <input class="sr-only" type="checkbox" data-action="toggle-show-values" ${
            app.showValues ? "checked" : ""
          } aria-label="显示价值" />
          <span class="avatar-menu__switch" aria-hidden="true"></span>
        </label>
        <div class="avatar-menu__themes">
          <span class="avatar-menu__themes-label">${icon("sparkles")}<span>整体配色</span></span>
          <div class="avatar-menu__theme-dots" role="group" aria-label="整体配色方案">
            ${THEMES.map(
              (theme) => `<button class="theme-dot ${app.theme === theme.id ? "is-active" : ""}" type="button" data-action="set-theme" data-theme="${
                theme.id
              }" title="${theme.label}" aria-label="切换到${theme.label}配色" aria-pressed="${
                app.theme === theme.id
              }" style="--dot-a:${theme.colors[0]};--dot-b:${theme.colors[1]};--dot-c:${theme.colors[2]}">
                <span></span>
              </button>`,
            ).join("")}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function closeUserMenus() {
  document.querySelectorAll(".avatar-menu.is-open").forEach((menu) => {
    menu.classList.remove("is-open");
    menu.querySelector(".avatar-menu__trigger")?.setAttribute("aria-expanded", "false");
  });
}

function render() {
  applyTheme();
  if (!app.user) {
    renderAuth(app.authMode);
    return;
  }
  document.body.classList.toggle("hide-values", !app.showValues);
  const route = getRoute();
  app.sidebarOpen = document.body.classList.contains("sidebar-open");
  let content = "";
  if (route.name === "timeline") content = renderTimelinePage();
  else if (route.name === "places") content = renderPlacesPage();
  else if (route.name === "album") content = renderAlbumPage(albumById(route.albumId));
  else if (route.name === "account") content = renderAccountPage();
  else content = renderAlbumsPage();

  const activeNav =
    route.name === "timeline"
      ? "timeline"
      : route.name === "places"
        ? "places"
        : route.name === "albums" || route.name === "album"
          ? "albums"
          : "";
  const activeAlbumId = route.name === "album" ? route.albumId : null;
  const crumbLabel =
    route.name === "timeline"
      ? "时间线"
      : route.name === "places"
        ? "地点"
        : route.name === "album"
          ? "相册详情"
          : route.name === "account"
            ? "账户设置"
            : "相册";
  const selectionDock =
    route.name === "album" && app.albumView !== "timeline" && app.selection.size > 0
      ? renderSelectionDock()
      : "";

  appRoot.innerHTML = `<div class="app-shell ${app.hasRendered ? "is-rerender" : ""}">
    <aside class="sidebar" aria-label="主导航">
      <div class="sidebar__inner">
        <a href="#/albums" class="side-brand" aria-label="光屿首页">${brandHtml()}</a>

        <div class="side-section">
          <p class="side-label"><span>空间</span></p>
          <nav class="nav-list">
            <a class="nav-link ${activeNav === "albums" ? "is-active" : ""}" href="#/albums">
              ${icon("images")}<span>相册</span><span class="nav-count">${app.albums.length}</span>
            </a>
            <a class="nav-link ${activeNav === "timeline" ? "is-active" : ""}" href="#/timeline">
              ${icon("timeline")}<span>时间线</span><span class="nav-count">${app.photos.length}</span>
            </a>
            <a class="nav-link ${activeNav === "places" ? "is-active" : ""}" href="#/places">
              ${icon("mapPin")}<span>地点</span><span class="nav-count">${photoLocationStats().unique}</span>
            </a>
          </nav>
          <button class="side-create" type="button" data-action="create-album">${icon("plus")}新建相册</button>
        </div>

        <div class="side-section side-collections">
          <p class="side-label"><span>最近的相册</span><span>${String(app.albums.length).padStart(2, "0")}</span></p>
          <div class="mini-albums">
            ${
              app.albums.length
                ? app.albums
                    .map(
                      (album) => `<a class="mini-album ${
                        album.id === activeAlbumId ? "is-active" : ""
                      }" href="#/albums/${encodeURIComponent(album.id)}">
                        <span class="mini-dot" style="--album-color:${albumColor(album)}"></span>
                        <span class="mini-album__name">${escapeHtml(album.name)}</span>
                        <span class="mini-count">${album.photoCount}</span>
                      </a>`,
                    )
                    .join("")
                : `<p class="mini-empty">还没有相册。创建第一本，把心动收进来。</p>`
            }
          </div>
        </div>

        <div class="side-foot">
          <div class="archive-note">${icon("shield")}<span>地下应援档案 · 数据仅保存在本地</span></div>
          <div class="account">
            ${renderUserMenu("side")}
            <span class="account__copy">
              <span class="account__name">${escapeHtml(app.user.name)}</span>
              <span class="account__email">${escapeHtml(app.user.email)}</span>
            </span>
            <button class="account__logout" type="button" data-action="logout" aria-label="退出登录" title="退出登录">${icon(
              "logout",
            )}</button>
          </div>
        </div>
      </div>
    </aside>
    <div class="sidebar-scrim" data-action="close-sidebar"></div>

    <main class="main">
      <header class="topbar">
        <div class="topbar__left">
          <button class="icon-btn icon-btn--plain menu-btn" type="button" data-action="open-sidebar" aria-label="打开导航">${icon(
            "menu",
          )}</button>
          <span class="mobile-brand">${icon("sun")}光屿</span>
          <span class="crumb"><span>光屿 CHEKI</span>${icon("chevronRight")}<strong>${escapeHtml(
            crumbLabel,
          )}</strong></span>
        </div>
        <div class="topbar__right">
          <span class="topbar-date">${escapeHtml(currentDateLabel())}</span>
          ${renderUserMenu("top")}
        </div>
      </header>
      <div class="page">${content}</div>
    </main>
    ${selectionDock}
  </div>`;

  updateTimelineLocationSummaries();
  document.title = `${pageTitleForRoute(route)} · 光屿 CHEKI`;
  document.body.classList.toggle("sidebar-open", app.sidebarOpen);
  app.hasRendered = true;
}

/* ==========================================================================
   Albums page
   ========================================================================== */

function renderAlbumsPage() {
  const stats = totalStats();
  const hasAlbums = app.albums.length > 0;
  const sortedAlbums = sortAlbums(app.albums, app.albumSort);
  const albumColumns = resolvedAlbumColumns(stats.albums);
  const allAlbumsVisible = hasAlbums && albumColumns >= stats.albums;

  return `<section class="page-head">
      <div class="page-head__copy">
        <p class="eyebrow">Underground idol cheki · ${new Date().getFullYear()}</p>
        <h1 class="page-title">我的拍立得相册</h1>
        <p class="page-sub">把每一次地下舞台的心动收进册子里，让每个闪亮瞬间都有归处。</p>
      </div>
      <div class="page-head__actions">
        <button class="btn btn--primary" type="button" data-action="create-album">${icon("plus")}<span>新建相册</span></button>
      </div>
    </section>

    <section class="summary" aria-label="档案概况">
      <div class="summary__total" data-value-sensitive>
        <span class="summary__label">${icon("sparkles")}拍立得总值 · Cheki value</span>
        <p class="summary__value"><small>¥</small>${formatMoney(stats.total)}</p>
        <p class="summary__note">${stats.photos ? "全部相册中拍立得价格之和" : "上传并标价后，会在这里汇总"}</p>
      </div>
      <div class="summary__stat">
        <span class="summary__stat-value">${stats.albums}<span>本</span></span>
        <span class="summary__stat-label">相册数量</span>
      </div>
      <div class="summary__stat">
        <span class="summary__stat-value">${stats.photos}<span>张</span></span>
        <span class="summary__stat-label">珍藏拍立得</span>
      </div>
      <div class="summary__stat">
        <span class="summary__stat-value">${stats.days}<span>天</span></span>
        <span class="summary__stat-label">记录心动的日子</span>
      </div>
    </section>

    <div class="section-row section-row--albums">
      <h2 class="section-title">所有相册 <span>${String(stats.albums).padStart(2, "0")} ALBUMS</span></h2>
      ${
        hasAlbums
          ? `<div class="album-view-tools">
              <div class="album-sort-controls">
                <select class="select album-sort-select" id="album-sort" aria-label="相册排序方式" title="相册排序方式">
                  ${ALBUM_SORT_OPTIONS.map(
                    (option) =>
                      `<option value="${option.id}" ${app.albumSort === option.id ? "selected" : ""}>${option.label}</option>`,
                  ).join("")}
                </select>
                ${renderAlbumSortDirectionButton()}
              </div>
              ${renderPreviewSlider({
                id: "album-density",
                label: "预览尺寸",
                total: stats.albums,
                columns: albumColumns,
                unit: "本",
              })}
            </div>`
          : `<span class="section-note">按初见时间排序</span>`
      }
    </div>

    ${
      hasAlbums
        ? `<div class="album-grid ${allAlbumsVisible ? "is-all" : ""}" style="--album-columns:${albumColumns};--album-gap:${albumGapForColumns(
            albumColumns,
          )}px">
            ${sortedAlbums.map((album, index) => renderAlbumCard(album, index)).join("")}
            <article class="album-card album-card--new ${allAlbumsVisible ? "is-hidden" : ""}" style="--i:${app.albums.length}">
              <button class="new-album" type="button" data-action="create-album">
                <span class="new-album__icon">${icon("folderPlus")}</span>
                <strong>新的相册</strong>
                <span>为每一次舞台心动取一个名字，<br />安放一段闪亮的记忆。</span>
              </button>
            </article>
          </div>`
        : `<div class="empty-state">
            <div class="empty-state__art" aria-hidden="true"><span></span><span></span><span></span></div>
            <h2>第一本拍立得册，从一次心动开始</h2>
            <p>创建一本拍立得册，上传第一张应援拍立得，为它补充名字、简介、价格和相遇日期。</p>
            <button class="btn btn--primary" type="button" data-action="create-album">${icon("plus")}创建第一本拍立得册</button>
          </div>`
    }`;
}

function renderAlbumCard(album, index) {
  const firstTakenAt = albumFirstTakenAt(album);
  const firstSeenDays = firstTakenAt ? daysSince(firstTakenAt) : null;
  const cardLabel = firstTakenAt
    ? `打开相册 ${album.name}，初见时间 ${formatDate(firstTakenAt)}，距今 ${firstSeenDays} 天，共 ${album.photoCount} 张拍立得`
    : `打开相册 ${album.name}，暂未收录拍立得`;
  return `<a class="album-card" href="#/albums/${encodeURIComponent(album.id)}" style="--i:${index}" title="${escapeHtml(
    album.name,
  )}" aria-label="${escapeHtml(cardLabel)}">
    <div class="album-card__cover ${album.cover ? "" : "album-card__cover--empty"}">
      ${album.cover ? `<img class="album-card__image" src="${escapeHtml(album.cover)}" alt="" loading="lazy" />` : ""}
      <span class="album-card__shade"></span>
      <div class="album-card__top">
        <span class="album-card__index">VOL. ${String(index + 1).padStart(2, "0")}</span>
        <span class="album-card__count">${icon("images")}${album.photoCount} 张</span>
      </div>
      <div class="album-card__cover-title">
        <div class="album-card__title-block">
          <h3>${albumColorDot(album)}<span class="album-card__name">${escapeHtml(album.name)}</span></h3>
          ${
            firstTakenAt
              ? `<p class="album-card__cover-meta">
                  <span><em>初见时间</em><time datetime="${escapeHtml(firstTakenAt)}">${formatDate(firstTakenAt)}</time></span>
                  <span><em>距今</em><strong>${firstSeenDays} 天</strong></span>
                </p>`
              : `<p class="album-card__cover-meta album-card__cover-meta--empty">尚未收录拍立得</p>`
          }
        </div>
        <span class="album-card__arrow" aria-hidden="true">${icon("arrowUpRight")}</span>
      </div>
    </div>
    <div class="album-card__body">
      <p class="album-card__desc">${escapeHtml(album.description || "尚未写下这本相册的简介。")}</p>
      <div class="album-card__foot">
        <span class="album-card__meta">${album.photoCount ? `最近整理于 ${formatDate(album.updatedAt)}` : "等待加入拍立得"}</span>
        <span class="album-card__price" data-value-sensitive>${moneyHtml(album.totalPrice)}</span>
      </div>
    </div>
  </a>`;
}

function renderAccountPage() {
  const user = app.user;
  return `<section class="page-head">
      <div class="page-head__copy">
        <p class="eyebrow">Fan profile</p>
        <h1 class="page-title">账户设置</h1>
        <p class="page-sub">管理你的应援身份：头像、用户名、绑定邮箱与登录密码。</p>
      </div>
      <div class="page-head__actions">
        <a class="btn btn--ghost" href="#/albums">${icon("images")}<span>返回相册</span></a>
      </div>
    </section>

    <div class="account-settings">
      <section class="account-panel">
        <div class="account-panel__head">
          <p class="modal-kicker">Profile</p>
          <h2>个人资料</h2>
          <p>更新头像、应援名与账户身份信息。</p>
        </div>
        <div class="account-avatar-row">
          <div class="account-avatar-preview">${userAvatarMarkup(user, "account-avatar")}</div>
          <div class="account-avatar-actions">
            <label class="btn btn--ghost btn--sm account-avatar-upload" for="avatar-upload">${icon(
              "camera",
            )}<span>更换头像</span></label>
            <input class="sr-only" id="avatar-upload" type="file" accept="image/jpeg,image/png,image/webp" />
            ${
              user.avatar
                ? `<button class="btn btn--ghost btn--sm" type="button" data-action="remove-avatar">${icon(
                    "trash",
                  )}<span>移除头像</span></button>`
                : ""
            }
            <p class="account-hint">支持 JPG / PNG / WebP，上传后会裁成方形。</p>
          </div>
        </div>
        <form id="account-profile-form" class="account-form" novalidate>
          <label class="field">
            <span class="field__label">用户名</span>
            <input class="input" type="text" name="name" maxlength="24" required minlength="2" autocomplete="nickname" value="${escapeHtml(
              user.name,
            )}" />
          </label>
          <label class="field">
            <span class="field__label">绑定邮箱</span>
            <input class="input" type="email" name="email" maxlength="120" required autocomplete="email" value="${escapeHtml(
              user.email,
            )}" />
          </label>
          <div class="form-error" role="alert"></div>
          <div class="account-form__foot">
            <button class="btn btn--primary btn--sm" type="submit">保存资料 ${icon("check")}</button>
          </div>
        </form>
      </section>

      <section class="account-panel">
        <div class="account-panel__head">
          <p class="modal-kicker">Security</p>
          <h2>修改密码</h2>
          <p>修改后，其他已登录设备会退出登录。</p>
        </div>
        <form id="account-password-form" class="account-form" novalidate>
          <label class="field">
            <span class="field__label">当前密码</span>
            <input class="input" type="password" name="currentPassword" required autocomplete="current-password" />
          </label>
          <label class="field">
            <span class="field__label">新密码</span>
            <input class="input" type="password" name="newPassword" required minlength="6" maxlength="72" autocomplete="new-password" />
          </label>
          <label class="field">
            <span class="field__label">确认新密码</span>
            <input class="input" type="password" name="confirmPassword" required minlength="6" maxlength="72" autocomplete="new-password" />
          </label>
          <div class="form-error" role="alert"></div>
          <div class="account-form__foot">
            <button class="btn btn--primary btn--sm" type="submit">保存新密码 ${icon("lock")}</button>
          </div>
        </form>
      </section>
    </div>`;
}

/* ==========================================================================
   Album detail
   ========================================================================== */

function renderAlbumPage(album) {
  if (!album) {
    window.location.hash = "#/albums";
    return "";
  }
  const photos = albumPhotos(album.id);
  const selectedCount = photos.filter((photo) => app.selection.has(photo.id)).length;
  const albumIndex = app.albums.findIndex((entry) => entry.id === album.id);
  const photoColumns = resolvedPhotoColumns(photos.length);
  const timelineView = app.albumView === "timeline" && photos.length > 0;

  return `<a class="back-link" href="#/albums">${icon("chevronLeft")}返回全部相册</a>

    <section class="album-hero">
      ${
        album.cover
          ? `<img class="album-hero__bg" src="${escapeHtml(album.cover)}" alt="" />`
          : ""
      }
      <div class="album-hero__shade"></div>
      <div class="album-hero__top">
        <span class="album-kicker">Vol. ${String(albumIndex + 1).padStart(2, "0")} · Idol cheki album</span>
        <div class="album-hero__actions">
          <button class="btn btn--light btn--sm" type="button" data-action="edit-album" data-id="${escapeHtml(
            album.id,
          )}" aria-label="编辑相册信息">${icon("pencil")}<span>编辑相册</span></button>
          <button class="btn btn--accent btn--sm" type="button" data-action="open-upload" data-id="${escapeHtml(
            album.id,
          )}">${icon("upload")}<span>上传拍立得</span></button>
        </div>
      </div>
      <div class="album-hero__content">
        <h1 class="album-hero__title">
          <button class="album-color-dot album-color-dot--hero album-color-dot--button" type="button" data-action="open-album-color" data-id="${escapeHtml(
            album.id,
          )}" style="--album-color:${albumColor(album)}" title="修改相册颜色" aria-label="修改相册颜色"></button>
          <span>${escapeHtml(album.name)}</span>
        </h1>
        <p class="album-hero__desc">${escapeHtml(album.description || "这本相册还没有简介。")}</p>
        <div class="album-hero__stats">
          <span class="hero-stat"><strong>${photos.length}</strong><span>张拍立得</span></span>
          <span class="hero-stat hero-stat--price" data-value-sensitive><strong>¥${formatMoney(
            album.totalPrice,
          )}</strong><span>相册总价</span></span>
          <span class="hero-stat"><strong>${escapeHtml(formatAlbumRange(photos))}</strong><span>相遇区间</span></span>
        </div>
      </div>
    </section>

    <div class="album-toolbar">
      <div class="toolbar-left">
        <h2 class="toolbar-title">拍立得</h2>
        <span class="toolbar-count">${photos.length} 张${selectedCount ? ` · 已选 ${selectedCount} 张` : ""}</span>
      </div>
      <div class="toolbar-right">
        ${
          photos.length
            ? `<div class="album-view-switch" role="group" aria-label="相册展示方式">
                <button class="album-view-btn ${timelineView ? "" : "is-active"}" type="button" data-action="set-album-view" data-view="grid" aria-pressed="${
                  !timelineView
                }">${icon("grid")}<span>网格</span></button>
                <button class="album-view-btn ${timelineView ? "is-active" : ""}" type="button" data-action="set-album-view" data-view="timeline" aria-pressed="${timelineView}">${icon(
                  "timeline",
                )}<span>时间线</span></button>
              </div>`
            : ""
        }
        ${
          photos.length && !timelineView
            ? renderPreviewSlider({
                id: "photo-density",
                label: "预览尺寸",
                total: photos.length,
                columns: photoColumns,
                unit: "张",
                compact: true,
              })
            : ""
        }
        ${
          timelineView
            ? renderTimelineDensitySlider("album-timeline-density", resolvedTimelineColumns())
            : ""
        }
        ${
          timelineView
            ? `<div class="segmented album-timeline-sort" role="group" aria-label="相册时间线排序">
                <button class="seg-btn ${app.albumTimelineSort === "desc" ? "is-active" : ""}" type="button" data-action="set-album-timeline-sort" data-sort="desc" aria-pressed="${
                  app.albumTimelineSort === "desc"
                }">由近及远</button>
                <button class="seg-btn ${app.albumTimelineSort === "asc" ? "is-active" : ""}" type="button" data-action="set-album-timeline-sort" data-sort="asc" aria-pressed="${
                  app.albumTimelineSort === "asc"
                }">由远及近</button>
              </div>`
            : ""
        }
        ${
          !timelineView && app.selectMode && photos.length
            ? `<button class="select-toggle is-active" type="button" data-action="select-all">${icon("check")}${
                selectedCount === photos.length ? "取消全选" : "全选"
              }</button>`
            : ""
        }
        ${
          !timelineView && app.selectMode && photos.length
            ? `<button class="select-toggle ${app.rangeSelectMode ? "is-active" : ""}" type="button" data-action="toggle-range-select" aria-pressed="${
                app.rangeSelectMode
              }">${icon("chevronsUpDown")}${app.rangeSelectMode ? "退出区间" : "区间选择"}</button>`
            : ""
        }
        ${
          !timelineView && photos.length
            ? `<button class="select-toggle ${app.selectMode ? "is-active" : ""}" type="button" data-action="toggle-select-mode">${icon(
                "layers",
              )}${app.selectMode ? "退出选择" : "批量选择"}</button>`
            : ""
        }
      </div>
    </div>

    ${
      photos.length
        ? timelineView
          ? renderAlbumTimeline(photos)
          : `<div class="range-select-hint ${app.selectMode && app.rangeSelectMode ? "is-visible" : ""}">
              ${icon("info")}<span>${
                app.rangeAnchor ? "已选定起点，请点击终点自动选择之间所有拍立得" : "区间选择：先点击起点，再点击终点"
              }</span>
            </div>
            <div class="photo-grid" style="--photo-columns:${photoColumns};--photo-gap:${previewGapForColumns(
              photoColumns,
            )}px">
              ${photos.map((photo, index) => renderPhotoCard(photo, index)).join("")}
            </div>`
        : `<div class="album-empty">
            <div class="album-empty__icon">${icon("camera")}</div>
            <h2>这里还没有拍立得</h2>
            <p>上传第一张应援拍立得，为它写下名字、简介、价格和相遇日期。</p>
            <button class="btn btn--primary" type="button" data-action="open-upload" data-id="${escapeHtml(
              album.id,
            )}">${icon("upload")}上传第一张应援拍立得</button>
          </div>`
    }`;
}

function renderAlbumTimeline(photos) {
  const sorted = [...photos].sort((a, b) => {
    const delta = new Date(a.takenAt) - new Date(b.takenAt);
    return app.albumTimelineSort === "asc" ? delta : -delta;
  });
  const groups = groupPhotosByDay(sorted);
  const chronological = [...sorted].sort((a, b) => new Date(a.takenAt) - new Date(b.takenAt));
  const range = chronological.length
    ? `${formatDate(chronological[0].takenAt)} — ${formatDate(chronological[chronological.length - 1].takenAt)}`
    : "尚无拍摄日期";
  return `<section class="album-timeline" aria-label="相册时间线">
    <div class="album-timeline__head">
      <div>
        <p class="eyebrow">Cheki chronology</p>
        <h3>相册时间线</h3>
      </div>
      <p class="album-timeline__note">${photos.length} 张拍立得 · ${groups.length} 个相遇日 · ${escapeHtml(range)}</p>
    </div>
    <div class="timeline-list album-timeline__list" style="--timeline-single-max:${timelineSingleMaxWidth(
      resolvedTimelineColumns(),
    )}px">
      ${groups.map((group, index) => renderTimelineGroup(group, index)).join("")}
    </div>
  </section>`;
}

function renderPhotoCard(photo, index) {
  const selected = app.selection.has(photo.id);
  const album = albumById(photo.albumId);
  const isCover = album?.coverPhotoId === photo.id;
  return `<article class="photo-card ${selected ? "is-selected" : ""} ${
    app.selectMode ? "is-selecting" : ""
  } ${app.rangeAnchor === photo.id ? "is-range-start" : ""}" style="--i:${index}">
    <button class="photo-card__check" type="button" data-action="toggle-photo" data-id="${escapeHtml(
      photo.id,
    )}" aria-label="${selected ? "取消选择" : "选择"} ${escapeHtml(photo.title)}" aria-pressed="${selected}">${icon(
      "check",
    )}</button>
    ${
      album
        ? `<button class="photo-card__cover-action ${isCover ? "is-cover" : ""}" type="button" data-action="set-album-cover-direct" data-id="${escapeHtml(
            photo.id,
          )}" aria-pressed="${isCover}" title="${
            isCover ? "当前相册封面" : `设为《${escapeHtml(album.name)}》封面`
          }" ${isCover ? "disabled" : ""}>${icon("star")}<span>${isCover ? "封面" : "设为封面"}</span></button>`
        : ""
    }
    <button class="photo-card__open" type="button" data-action="photo-card" data-id="${escapeHtml(
      photo.id,
    )}" title="${escapeHtml(photo.title)}" aria-label="编辑拍立得 ${escapeHtml(photo.title)}">
      <span class="photo-card__media">
        <img class="photo-card__img" src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.title)}" loading="lazy" />
        <span class="photo-card__price" data-value-sensitive>${moneyHtml(photo.price)}</span>
      </span>
      <span class="photo-card__body">
        <span class="photo-card__title-row">
          <span class="photo-card__title">${escapeHtml(photo.title)}</span>
          <span class="photo-card__meta">${formatDate(photo.takenAt)}</span>
        </span>
        <span class="photo-card__desc">${escapeHtml(photo.description || "还没有写下简介。")}</span>
        ${
          photo.location
            ? `<span class="photo-card__location">${icon("mapPin")}${escapeHtml(photo.location)}</span>`
            : ""
        }
        <span class="photo-card__foot">
          <span class="photo-card__album">${
            album ? `${albumColorDot(album, "album-color-dot--tiny")}${escapeHtml(album.name)}` : "未归档"
          }</span>
        </span>
      </span>
    </button>
  </article>`;
}

function renderSelectionDock() {
  const selected = selectedPhotos();
  const total = calculateTotal(selected);
  return `<div class="selection-dock" role="region" aria-label="已选拍立得操作">
    <span class="selection-dock__count"><strong>${selected.length}</strong><span>张已选</span></span>
    <span class="selection-dock__sum" data-value-sensitive><span>所选总价</span><strong>¥${formatMoney(
      total,
    )}</strong></span>
    <span class="selection-dock__actions">
      <button class="btn btn--light btn--sm" type="button" data-action="open-move">${icon("move")}<span>移动到相册</span></button>
      <button class="btn btn--light btn--sm" type="button" data-action="open-batch-edit" title="批量修改价格与拍摄日期">${icon(
        "pencil",
      )}<span>批量修改</span></button>
      <button class="icon-btn" type="button" data-action="batch-delete" aria-label="删除所选拍立得" title="删除所选">${icon(
        "trash",
      )}</button>
      <button class="icon-btn selection-dock__close" type="button" data-action="clear-selection" aria-label="取消选择">${icon(
        "x",
      )}</button>
    </span>
  </div>`;
}

/* ==========================================================================
   Timeline
   ========================================================================== */

function renderPlacesPage() {
  const locationStats = photoLocationStats();
  let photos = app.photos.filter((photo) => {
    const location = String(photo.location || "").trim();
    if (app.placeFilter === "all") return true;
    if (app.placeFilter === "__none__") return !location;
    return location === app.placeFilter;
  });
  photos = [...photos].sort((a, b) => {
    const delta = new Date(a.takenAt) - new Date(b.takenAt);
    return app.sort === "asc" ? delta : -delta;
  });
  const groups = groupPhotosByDay(photos);
  const timelineColumns = resolvedTimelineColumns();
  const dayCount = groups.length;
  const rangeText = photos.length
    ? (() => {
        const sorted = [...photos].sort((a, b) => new Date(a.takenAt) - new Date(b.takenAt));
        const first = formatMonthYear(sorted[0].takenAt);
        const last = formatMonthYear(sorted[sorted.length - 1].takenAt);
        return first === last ? first : `${first} — ${last}`;
      })()
    : "等待第一束光";

  const placeChip = (name, label, count, active) => `<button class="place-chip ${active ? "is-active" : ""}" type="button" data-action="set-place-filter" data-place="${escapeHtml(
    name,
  )}" aria-pressed="${active}" title="${escapeHtml(label)} ${count} 张">
      ${icon("mapPin")}<span class="place-chip__name">${escapeHtml(label)}</span><span class="place-chip__count">${count}</span>
    </button>`;

  return `<section class="page-head">
      <div class="page-head__copy">
        <p class="eyebrow">Cheki places</p>
        <h1 class="page-title">地点</h1>
        <p class="page-sub">按拍立得里的相遇地点筛选，再沿着时间线重新展开那些心动。</p>
      </div>
      <div class="page-head__actions">
        <a class="btn btn--ghost" href="#/timeline">${icon("timeline")}<span>查看时间线</span></a>
      </div>
    </section>

    <section class="place-filter-panel" aria-label="按地点筛选拍立得">
      <div class="place-filter-panel__head">
        <div>
          <p class="modal-kicker">Filter by place</p>
          <h2>按相遇地点筛选</h2>
        </div>
        <span class="place-filter-panel__meta">${locationStats.unique} 个地点 · ${locationStats.total} 张拍立得</span>
      </div>
      <div class="place-filters" role="group" aria-label="拍摄地点">
        <button class="place-chip ${app.placeFilter === "all" ? "is-active" : ""}" type="button" data-action="set-place-filter" data-place="all" aria-pressed="${
          app.placeFilter === "all"
        }">
          ${icon("images")}<span class="place-chip__name">全部拍立得</span><span class="place-chip__count">${locationStats.total}</span>
        </button>
        ${locationStats.items
          .map((item) => placeChip(item.name, item.name, item.count, app.placeFilter === item.name))
          .join("")}
        ${
          locationStats.unknown
            ? placeChip("__none__", "未记录地点", locationStats.unknown, app.placeFilter === "__none__")
            : ""
        }
      </div>
      ${
        !locationStats.unique
          ? `<p class="place-filter-panel__empty">${icon("info")}还没有拍立得填写相遇地点，可以在拍立得编辑中补充地点信息。</p>`
          : ""
      }
    </section>

    <div class="timeline-controls">
      <span class="timeline-summary">${photos.length} 张拍立得 · ${dayCount} 个相遇日 · ${escapeHtml(rangeText)}</span>
      <div class="timeline-controls__right">
        ${renderTimelineDensitySlider("places-density", timelineColumns)}
        <div class="segmented" role="group" aria-label="地点时间线排序">
          <button class="seg-btn ${app.sort === "desc" ? "is-active" : ""}" type="button" data-action="set-sort" data-sort="desc">由近及远</button>
          <button class="seg-btn ${app.sort === "asc" ? "is-active" : ""}" type="button" data-action="set-sort" data-sort="asc">由远及近</button>
        </div>
      </div>
    </div>

    ${
      groups.length
        ? `<div class="timeline-list" style="--timeline-single-max:${timelineSingleMaxWidth(
            timelineColumns,
          )}px">
            ${groups.map((group, index) => renderTimelineGroup(group, index)).join("")}
          </div>`
        : `<div class="timeline-empty">
            <div class="timeline-empty__icon">${icon("mapPin")}</div>
            <h2>${app.photos.length ? "这个筛选下还没有拍立得" : "还没有按地点整理的拍立得"}</h2>
            <p>${
              app.photos.length
                ? "换一个地点，或回到全部拍立得查看。"
                : "上传拍立得并填写相遇地点后，它们会在这里按地点与日期展开。"
            }</p>
            <a class="btn btn--primary" href="#/albums">${icon("images")}前往相册</a>
          </div>`
    }`;
}

function renderTimelinePage() {
  let photos = app.photos.filter(
    (photo) => app.timelineAlbum === "all" || photo.albumId === app.timelineAlbum,
  );
  photos = [...photos].sort((a, b) => {
    const delta = new Date(a.takenAt) - new Date(b.takenAt);
    return app.sort === "asc" ? delta : -delta;
  });

  const groups = groupPhotosByDay(photos);
  const timelineColumns = resolvedTimelineColumns();
  const dayCount = groups.length;
  const rangeText = photos.length
    ? (() => {
        const sorted = [...photos].sort((a, b) => new Date(a.takenAt) - new Date(b.takenAt));
        const first = formatMonthYear(sorted[0].takenAt);
        const last = formatMonthYear(sorted[sorted.length - 1].takenAt);
        return first === last ? first : `${first} — ${last}`;
      })()
    : "等待第一束光";

  return `<section class="page-head">
      <div class="page-head__copy">
        <p class="eyebrow">Cheki chronology</p>
        <h1 class="page-title">时间线</h1>
        <p class="page-sub">所有拍立得，沿着相遇的日期从上往下闪亮展开。</p>
      </div>
      <div class="page-head__actions">
        <a class="btn btn--ghost" href="#/albums">${icon("images")}<span>查看相册</span></a>
      </div>
    </section>

    <div class="timeline-controls">
      <span class="timeline-summary">${photos.length} 张拍立得 · ${dayCount} 个相遇日 · ${escapeHtml(rangeText)}</span>
      <div class="timeline-controls__right">
        ${renderTimelineDensitySlider("timeline-density", timelineColumns)}
        <div class="segmented" role="group" aria-label="时间排序">
          <button class="seg-btn ${app.sort === "desc" ? "is-active" : ""}" type="button" data-action="set-sort" data-sort="desc">由近及远</button>
          <button class="seg-btn ${app.sort === "asc" ? "is-active" : ""}" type="button" data-action="set-sort" data-sort="asc">由远及近</button>
        </div>
        <label class="filter-wrap">
          ${icon("folder")}
          <select class="filter-select" id="timeline-album" aria-label="按相册筛选">
            <option value="all"${app.timelineAlbum === "all" ? " selected" : ""}>全部相册</option>
            ${app.albums
              .map(
                (album) =>
                  `<option value="${escapeHtml(album.id)}"${
                    app.timelineAlbum === album.id ? " selected" : ""
                  }>${escapeHtml(album.name)}</option>`,
              )
              .join("")}
          </select>
        </label>
      </div>
    </div>

    ${
      groups.length
        ? `<div class="timeline-list" style="--timeline-single-max:${timelineSingleMaxWidth(
            timelineColumns,
          )}px">
            ${groups.map((group, index) => renderTimelineGroup(group, index)).join("")}
          </div>`
        : `<div class="timeline-empty">
            <div class="timeline-empty__icon">${icon("timeline")}</div>
            <h2>${app.photos.length ? "这个相册还没有拍立得" : "还没有遇见第一张拍立得"}</h2>
            <p>${
              app.photos.length
                ? "换一个相册筛选，或到相册中上传新的拍立得。"
                : "当你上传拍立得并填写日期，它们会在这里按相遇日期依次展开。"
            }</p>
            <a class="btn btn--primary" href="#/albums">${icon("images")}前往相册</a>
          </div>`
    }`;
}

function updateTimelineLocationSummaries() {
  document.querySelectorAll(".timeline-group").forEach((group) => {
    const summary = group.querySelector("[data-timeline-locations]");
    if (!summary) return;
    const locationNodes = [...group.querySelectorAll(".timeline-card__location")];
    const everyLocationHidden =
      locationNodes.length > 0 && locationNodes.every((node) => node.getClientRects().length === 0);
    summary.hidden = !everyLocationHidden;
  });
}

function renderTimelineGroup(group, groupIndex) {
  const dayDate = dateParts(group.photos[0].takenAt).date;
  const locations = [
    ...new Set(group.photos.map((photo) => String(photo.location || "").trim()).filter(Boolean)),
  ];
  const groupColumns = Math.max(1, Math.min(resolvedTimelineColumns(), group.photos.length));

  return `<article class="timeline-group" style="--i:${groupIndex}">
    <aside class="timeline-date" aria-label="${escapeHtml(
      dayDate.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" }),
    )}">
      <div class="timeline-date__day">${pad(dayDate.getDate())}</div>
      <div class="timeline-date__meta"><span>${monthEnglish(dayDate)}</span><span>${dayDate.getFullYear()}</span></div>
      <div class="timeline-date__weekday">${weekdayLabel(dayDate)}</div>
      <span class="timeline-date__dot" aria-hidden="true"></span>
    </aside>
    <div class="timeline-content">
      <div class="timeline-day-head"><span>${group.photos.length} 张拍立得</span></div>
      ${
        locations.length
          ? `<div class="timeline-day-locations" data-timeline-locations hidden>
              ${locations
                .map(
                  (location) =>
                    `<span class="timeline-day-location">${icon("mapPin")}${escapeHtml(location)}</span>`,
                )
                .join("")}
            </div>`
          : ""
      }
      <div class="timeline-photos ${group.photos.length === 1 ? "timeline-photos--single" : ""}" data-photo-count="${
        group.photos.length
      }" style="--group-columns:${groupColumns}">
        ${group.photos.map((photo, index) => renderTimelineCard(photo, index)).join("")}
      </div>
    </div>
  </article>`;
}

function renderTimelineCard(photo, index) {
  const album = albumById(photo.albumId);
  return `<article class="timeline-card" style="--i:${index}">
    <button class="timeline-card__open" type="button" data-action="open-photo" data-id="${escapeHtml(
      photo.id,
    )}" aria-label="编辑拍立得 ${escapeHtml(photo.title)}">
      <span class="timeline-card__media">
        <img class="timeline-card__img" src="${escapeHtml(photo.src)}" alt="${escapeHtml(
          photo.title,
        )}" loading="lazy" />
        <span class="timeline-card__badge" data-value-sensitive>${moneyHtml(photo.price)}</span>
      </span>
      <span class="timeline-card__body">
        <span class="timeline-card__top">
          <span class="timeline-card__time">${icon("calendar")}${formatDate(photo.takenAt)}</span>
          <span class="timeline-card__album">${
            album ? `${albumColorDot(album, "album-color-dot--tiny")}${escapeHtml(album.name)}` : "未归档"
          }</span>
        </span>
        <span class="timeline-card__title">${escapeHtml(photo.title)}</span>
        <span class="timeline-card__desc">${escapeHtml(photo.description || "还没有写下这段拍立得的故事。")}</span>
        ${
          photo.location
            ? `<span class="timeline-card__location">${icon("mapPin")}${escapeHtml(photo.location)}</span>`
            : ""
        }
      </span>
    </button>
  </article>`;
}

/* ==========================================================================
   Album modal
   ========================================================================== */

function openAlbumModal(album = null) {
  const editing = Boolean(album);
  const selectedColor = album ? albumColor(album) : ALBUM_COLORS[app.albums.length % ALBUM_COLORS.length].value;
  mountOverlay(
    `<section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="album-modal-title">
      <div class="modal-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">${editing ? "Edit album" : "New album"}</p>
          <h2 class="modal-title" id="album-modal-title">${editing ? "编辑相册" : "新建一本相册"}</h2>
          <p class="modal-sub">${editing ? "修改相册的名字、颜色和简介，拍立得不会受到影响。" : "给这段记忆一个名字和颜色。创建后即可上传拍立得。"}</p>
        </div>
        <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="album-form" data-id="${editing ? escapeHtml(album.id) : ""}">
        <div class="modal-body">
          <div class="modal-form">
            <label class="field">
              <span class="field__label">相册名称 ${charCounter(album?.name || "", 40).replace(
                'class="char-count"',
                'class="char-count" data-count-for="album-name"',
              )}</span>
              <input class="input" type="text" name="name" maxlength="40" required value="${escapeHtml(
                album?.name || "",
              )}" placeholder="例如：北境回声" data-autofocus data-count-input="album-name" />
            </label>
            <div class="field">
              <span class="field__label">相册颜色</span>
              ${renderAlbumColorControls(selectedColor)}
            </div>
            <label class="field">
              <span class="field__label">相册简介 ${charCounter(album?.description || "", 500).replace(
                'class="char-count"',
                'class="char-count" data-count-for="album-description"',
              )}</span>
              <textarea class="textarea" name="description" maxlength="500" placeholder="写下这本相册里的故事，或仅仅是一句心情。" data-count-input="album-description">${escapeHtml(
                album?.description || "",
              )}</textarea>
            </label>
            <p class="modal-note">${icon("info")}相册总价会自动计算为相册内每张拍立得价格之和。</p>
            <div class="form-error" role="alert"></div>
          </div>
        </div>
        <div class="modal-foot">
          ${
            editing
              ? `<button class="editor-delete" type="button" data-action="delete-album" data-id="${escapeHtml(
                  album.id,
                )}">${icon("trash")}<span>删除相册</span></button>`
              : `<span></span>`
          }
          <div class="modal-foot__right">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
            <button class="btn btn--primary btn--sm" type="submit">${editing ? "保存修改" : "创建相册"} ${icon(
              "arrowUpRight",
            )}</button>
          </div>
        </div>
      </form>
    </section>`,
    "album",
  );
}

function openAlbumColorModal(album) {
  if (!album) return;
  const selectedColor = albumColor(album);
  mountOverlay(
    `<section class="modal-panel modal-panel--color" role="dialog" aria-modal="true" aria-labelledby="album-color-modal-title">
      <div class="modal-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">Album color</p>
          <h2 class="modal-title" id="album-color-modal-title">修改相册颜色</h2>
          <p class="modal-sub">仅更新《${escapeHtml(album.name)}》的主题色，名称、简介与拍立得不会受到影响。</p>
        </div>
        <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="album-color-form" data-id="${escapeHtml(album.id)}">
        <div class="modal-body">
          <div class="modal-form">
            <div class="album-color-preview">
              <span class="album-color-dot album-color-dot--hero" id="album-color-preview" style="--album-color:${selectedColor}"></span>
              <span class="album-color-preview__copy"><strong>${escapeHtml(album.name)}</strong><span data-album-color-code>${selectedColor}</span></span>
            </div>
            <div class="field">
              <span class="field__label">选择颜色</span>
              ${renderAlbumColorControls(selectedColor)}
            </div>
            <div class="form-error" role="alert"></div>
          </div>
        </div>
        <div class="modal-foot">
          <span class="modal-note">${icon("info")}保存后会立即更新所有颜色圆点。</span>
          <div class="modal-foot__right">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
            <button class="btn btn--primary btn--sm" type="submit">保存颜色 ${icon("check")}</button>
          </div>
        </div>
      </form>
    </section>`,
    "album-color",
  );
}

async function handleAlbumColorSubmit(form) {
  const id = form.dataset.id;
  const album = albumById(id);
  const color = String(form.querySelector("#album-color-value")?.value || "");
  const button = form.querySelector('button[type="submit"]');
  setFormError(form, "");
  setButtonBusy(button, true, "正在保存");
  try {
    const result = await api(`/api/albums/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ color }),
    });
    applyState(result.state);
    closeOverlay({ force: true });
    render();
    showToast(`《${album?.name || "相册"}》的颜色已更新。`, "success", "已保存");
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

async function handleAlbumSubmit(form) {
  const id = form.dataset.id;
  const data = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  const payload = {
    name: String(data.get("name") || "").trim(),
    description: String(data.get("description") || "").trim(),
    color: String(data.get("color") || ""),
  };
  setFormError(form, "");
  setButtonBusy(button, true, id ? "正在保存" : "正在创建");
  try {
    const result = await api(id ? `/api/albums/${encodeURIComponent(id)}` : "/api/albums", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    });
    applyState(result.state);
    closeOverlay({ force: true });
    if (!id && result.album) {
      location.hash = `#/albums/${encodeURIComponent(result.album.id)}`;
      showToast(`《${result.album.name}》已经建好，可以开始放入拍立得了。`, "success", "相册已创建");
    } else {
      render();
      showToast("相册信息已更新。", "success", "已保存");
    }
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

/* ==========================================================================
   Upload
   ========================================================================== */

function openUploadModal(album) {
  app.uploadFiles.forEach((item) => URL.revokeObjectURL(item.url));
  app.uploadFiles = [];
  app.uploadBusy = false;
  app.uploadAlbumId = album.id;
  const targetCover = album.cover
    ? `<img src="${escapeHtml(album.cover)}" alt="" />`
    : `<span class="album-option--none" style="display:grid;width:100%;height:100%;place-items:center">${icon(
        "folder",
      )}</span>`;
  mountOverlay(
    `<section class="modal-panel modal-panel--upload" role="dialog" aria-modal="true" aria-labelledby="upload-modal-title">
      <div class="modal-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">Add images</p>
          <h2 class="modal-title" id="upload-modal-title">上传拍立得</h2>
          <p class="modal-sub">一次最多 12 张。上传后可逐张编辑名称、简介、价格与拍摄日期，也可以旋转和裁剪图片。</p>
        </div>
        <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="upload-form">
        <div class="modal-body">
          <div class="upload-target">
            <span class="upload-target__thumb">${targetCover}</span>
            <span class="upload-target__copy"><span>上传至相册</span><strong>${albumColorDot(
              album,
              "album-color-dot--inline",
            )}${escapeHtml(album.name)}</strong></span>
            <span class="upload-target__count" id="upload-target-count">0 / 12</span>
          </div>

          <label class="dropzone" id="dropzone" for="upload-input">
            <input class="is-hidden" id="upload-input" type="file" accept="image/jpeg,image/png,image/webp" multiple />
            <span class="dropzone__icon">${icon("imagePlus")}</span>
            <span class="dropzone__title">把拍立得放到这里，或 <em>点击选择</em></span>
            <span class="dropzone__hint">支持 JPG / PNG / WebP · 单张不超过 16MB · 一次最多 12 张<br />拍立得会在浏览器中自动优化尺寸，不会降低观看质量。</span>
          </label>

          <div class="upload-previews" id="upload-previews"></div>

          <div class="upload-progress" id="upload-progress">
            <div class="upload-progress__copy"><span id="upload-progress-text">正在准备拍立得…</span><span id="upload-progress-percent">0%</span></div>
            <div class="progress-track"><div class="progress-fill" id="upload-progress-fill"></div></div>
          </div>
          <div class="form-error" role="alert" style="margin-top:14px"></div>
        </div>
        <div class="modal-foot">
          <span class="modal-note">${icon("shield")}拍立得将保存在本地，不会上传至第三方。</span>
          <div class="modal-foot__right">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
            <button class="btn btn--primary btn--sm" type="submit" id="upload-submit" disabled>${icon(
              "upload",
            )}上传拍立得</button>
          </div>
        </div>
      </form>
    </section>`,
    "upload",
  );
  bindUploadEvents();
}

function bindUploadEvents() {
  const input = overlayRoot.querySelector("#upload-input");
  const dropzone = overlayRoot.querySelector("#dropzone");
  input?.addEventListener("change", () => {
    addUploadFiles([...input.files]);
    input.value = "";
  });
  if (!dropzone) return;
  for (const eventName of ["dragenter", "dragover"]) {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-dragging");
    });
  }
  for (const eventName of ["dragleave", "dragend"]) {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (event.target === dropzone) dropzone.classList.remove("is-dragging");
    });
  }
  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-dragging");
    addUploadFiles([...event.dataTransfer.files]);
  });
}

function addUploadFiles(files) {
  const remaining = 12 - app.uploadFiles.length;
  if (remaining <= 0) {
    showToast("一次最多上传 12 张拍立得。", "error", "数量已满");
    return;
  }
  const valid = [];
  let skipped = 0;
  for (const file of files.slice(0, remaining)) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      skipped += 1;
      continue;
    }
    if (file.size > 32 * 1024 * 1024) {
      skipped += 1;
      continue;
    }
    valid.push({
      file,
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
      url: URL.createObjectURL(file),
    });
  }
  app.uploadFiles.push(...valid);
  if (files.length > remaining) {
    showToast("超出 12 张的拍立得没有加入上传队列。", "info", "已截取前 12 张");
  } else if (skipped) {
    showToast(`${skipped} 个文件不是支持的图片格式，已跳过。`, "info", "已跳过部分文件");
  }
  updateUploadUI();
}

function removeUploadFile(index) {
  const [removed] = app.uploadFiles.splice(index, 1);
  if (removed) URL.revokeObjectURL(removed.url);
  updateUploadUI();
}

function updateUploadUI() {
  const count = app.uploadFiles.length;
  const previews = overlayRoot.querySelector("#upload-previews");
  const submit = overlayRoot.querySelector("#upload-submit");
  const targetCount = overlayRoot.querySelector("#upload-target-count");
  if (!previews) return;
  if (targetCount) targetCount.textContent = `${count} / 12`;
  previews.classList.toggle("has-items", count > 0);
  previews.innerHTML = count
    ? `<div class="upload-previews__head"><strong>已选择 ${count} 张拍立得</strong><button type="button" data-action="choose-files">继续添加</button></div>
       <div class="upload-grid">${app.uploadFiles
         .map(
           (item, index) => `<article class="upload-item">
             <img class="upload-item__img" src="${item.url}" alt="" />
             <button class="upload-item__remove" type="button" data-action="remove-upload" data-index="${index}" aria-label="移除 ${escapeHtml(
               item.file.name,
             )}">${icon("x")}</button>
             <div class="upload-item__meta"><strong>${escapeHtml(item.file.name)}</strong><span>${formatFileSize(
               item.file.size,
             )}</span></div>
           </article>`,
         )
         .join("")}</div>`
    : "";
  if (submit) {
    submit.disabled = count === 0 || app.uploadBusy;
    if (!app.uploadBusy) {
      submit.innerHTML = `${icon("upload")}${count ? `上传 ${count} 张拍立得` : "上传拍立得"}`;
    }
  }
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setUploadProgress(percent, text) {
  const wrap = overlayRoot.querySelector("#upload-progress");
  const fill = overlayRoot.querySelector("#upload-progress-fill");
  const label = overlayRoot.querySelector("#upload-progress-text");
  const percentLabel = overlayRoot.querySelector("#upload-progress-percent");
  wrap?.classList.add("is-visible");
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  if (label) label.textContent = text;
  if (percentLabel) percentLabel.textContent = `${Math.round(percent)}%`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`无法读取「${file.name}」，请选择 JPG、PNG 或 WebP 图片。`));
    };
    image.src = url;
  });
}

async function compressPhoto(file) {
  const image = await loadImage(file);
  const maxSide = 2400;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#f2eee5";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  const title = file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "未命名拍立得";
  return {
    dataUrl,
    name: file.name,
    title,
    description: "",
    price: 0,
    takenAt: toDateInput(new Date(file.lastModified || Date.now())),
    width,
    height,
  };
}

async function prepareAvatar(file) {
  if (!file) throw new Error("请选择一张头像图片");
  if (file.size > 12 * 1024 * 1024) throw new Error("头像原图不能超过 12 MB");
  const image = await loadImage(file);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const startX = Math.round((image.naturalWidth - side) / 2);
  const startY = Math.round((image.naturalHeight - side) / 2);
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  context.fillStyle = "#f2eee5";
  context.fillRect(0, 0, size, size);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, startX, startY, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.9);
}

async function handleAvatarUpload(file) {
  try {
    const dataUrl = await prepareAvatar(file);
    const result = await api("/api/account/avatar", {
      method: "POST",
      body: JSON.stringify({ dataUrl }),
    });
    applyState(result.state);
    render();
    showToast("头像已更新。", "success", "已保存");
  } catch (error) {
    showToast(error.message, "error");
    const input = document.querySelector("#avatar-upload");
    if (input) input.value = "";
  }
}

async function removeAvatarFlow() {
  try {
    const result = await api("/api/account/avatar", { method: "DELETE" });
    applyState(result.state);
    render();
    showToast("头像已移除，恢复为姓名首字。", "success", "已移除");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleAccountProfileSubmit(form) {
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);
  setFormError(form, "");
  setButtonBusy(button, true, "正在保存");
  try {
    const result = await api("/api/account/profile", {
      method: "PATCH",
      body: JSON.stringify({
        name: String(data.get("name") || "").trim(),
        email: String(data.get("email") || "").trim(),
      }),
    });
    applyState(result.state);
    render();
    showToast("用户名与绑定邮箱已更新。", "success", "已保存");
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

async function handleAccountPasswordSubmit(form) {
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);
  const currentPassword = String(data.get("currentPassword") || "");
  const newPassword = String(data.get("newPassword") || "");
  const confirmPassword = String(data.get("confirmPassword") || "");
  setFormError(form, "");
  if (!currentPassword) {
    setFormError(form, "请输入当前密码");
    return;
  }
  if (newPassword.length < 6) {
    setFormError(form, "新密码至少需要 6 个字符");
    return;
  }
  if (newPassword !== confirmPassword) {
    setFormError(form, "两次输入的新密码不一致");
    return;
  }
  setButtonBusy(button, true, "正在保存");
  try {
    const result = await api("/api/account/password", {
      method: "PATCH",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    applyState(result.state);
    render();
    showToast("密码已更新，其他已登录设备已退出。", "success", "已保存");
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

async function handleUploadSubmit(form, album) {
  if (!app.uploadFiles.length || !album) return;
  const submit = overlayRoot.querySelector("#upload-submit");
  const files = [...app.uploadFiles];
  app.uploadBusy = true;
  setFormError(form, "");
  setButtonBusy(submit, true, "正在处理");
  setUploadProgress(5, "正在准备拍立得…");
  try {
    const prepared = [];
    for (let index = 0; index < files.length; index += 1) {
      setUploadProgress(
        8 + (index / files.length) * 45,
        `正在优化第 ${index + 1} / ${files.length} 张拍立得…`,
      );
      prepared.push(await compressPhoto(files[index].file));
    }
    setUploadProgress(58, `正在上传 ${prepared.length} 张拍立得…`);
    const result = await api("/api/photos", {
      method: "POST",
      body: JSON.stringify({ albumId: album.id, photos: prepared }),
    });
    setUploadProgress(100, "上传完成");
    applyState(result.state);
    app.uploadBusy = false;
    closeOverlay({ force: true });
    render();
    showToast(
      `《${album.name}》新增了 ${result.photos.length} 张拍立得。点击任意拍立得，可补充信息或旋转、裁剪图片。`,
      "success",
      "拍立得已上传",
    );
  } catch (error) {
    app.uploadBusy = false;
    setFormError(form, error.message);
    setUploadProgress(0, "上传没有完成");
    const wrap = overlayRoot.querySelector("#upload-progress");
    wrap?.classList.remove("is-visible");
    setButtonBusy(submit, false);
    updateUploadUI();
  }
}

/* ==========================================================================
   Photo editor
   ========================================================================== */

function openPhotoEditor(photoId) {
  const photo = photoById(photoId);
  if (!photo) return;
  app.activePhotoId = photo.id;
  const album = albumById(photo.albumId);
  const isAlbumCover = Boolean(album && album.coverPhotoId === photo.id);
  const index = app.photos.findIndex((entry) => entry.id === photo.id);
  mountOverlay(
    `<section class="modal-panel modal-panel--editor" role="dialog" aria-modal="true" aria-labelledby="photo-editor-title">
      <div class="editor-layout">
        <div class="editor-visual">
          <img class="editor-visual__bg" src="${escapeHtml(photo.src)}" alt="" aria-hidden="true" />
          <img class="editor-visual__img" src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.title)}" />
          <button class="icon-btn editor-visual__close" type="button" data-action="close-modal" aria-label="关闭编辑器">${icon(
            "x",
          )}</button>
          <div class="editor-visual__caption">
            <span class="editor-visual__dimensions">${icon("camera")}${photo.width || "—"} × ${photo.height || "—"} px</span>
            <span>FRAME ${String(index + 1).padStart(3, "0")} / ${formatDate(photo.takenAt)}</span>
          </div>
        </div>
        <div class="editor-panel">
          <div class="editor-panel__head">
            <div class="modal-head__copy">
              <p class="modal-kicker">Edit image</p>
              <h2 class="modal-title" id="photo-editor-title">${escapeHtml(photo.title)}</h2>
              <p class="modal-sub">${album ? `属于《${escapeHtml(album.name)}》` : "当前为未归档拍立得"}</p>
            </div>
            <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
          </div>
          <form class="editor-form" id="photo-form" data-id="${escapeHtml(photo.id)}">
            <div class="editor-form__body">
              <button class="image-adjust-banner" type="button" data-action="crop-photo" data-id="${escapeHtml(
                photo.id,
              )}">
                <span class="image-adjust-banner__icon">${icon("crop")}</span>
                <span class="image-adjust-banner__copy">
                  <strong>旋转 / 裁剪图片</strong>
                  <small>调整方向与构图 · 支持自由、1:1、4:5、3:4 比例</small>
                </span>
                ${icon("chevronRight", "image-adjust-banner__chevron")}
              </button>
              <label class="field">
                <span class="field__label">拍立得名称 ${charCounter(photo.title, 80).replace(
                  'class="char-count"',
                  'class="char-count" data-count-for="photo-title"',
                )}</span>
                <input class="input" type="text" name="title" maxlength="80" required value="${escapeHtml(
                  photo.title,
                )}" data-autofocus data-count-input="photo-title" />
              </label>
              <label class="field">
                <span class="field__label">拍立得简介 ${charCounter(photo.description || "", 600).replace(
                  'class="char-count"',
                  'class="char-count" data-count-for="photo-description"',
                )}</span>
                <textarea class="textarea" name="description" maxlength="600" placeholder="这张拍立得背后的故事……" data-count-input="photo-description">${escapeHtml(
                  photo.description || "",
                )}</textarea>
              </label>
              <div class="form-grid">
                <label class="field" data-value-sensitive>
                  <span class="field__label">价格</span>
                  <span class="price-shell"><span>¥</span><input class="input" type="number" name="price" min="0" step="0.01" value="${escapeHtml(
                    String(photo.price ?? 0),
                  )}" placeholder="0" /></span>
                </label>
                <label class="field">
                  <span class="field__label">拍摄日期</span>
                  <input class="input" type="date" name="takenAt" value="${toDateInput(
                    photo.takenAt,
                  )}" required />
                </label>
              </div>
              <label class="field">
                <span class="field__label">所属相册</span>
                <select class="select" name="albumId">${albumsForSelect(photo.albumId || "")}</select>
              </label>
              <label class="field">
                <span class="field__label">拍摄地点 <em>选填</em> ${charCounter(photo.location || "", 120).replace(
                  'class="char-count"',
                  'class="char-count" data-count-for="photo-location"',
                )}</span>
                <span class="location-shell">
                  ${icon("mapPin")}
                  <input class="input location-input" type="text" name="location" maxlength="120" value="${escapeHtml(
                    photo.location || "",
                  )}" placeholder="例如：青岛 · 小麦岛" data-count-input="photo-location" />
                </span>
              </label>
              <p class="modal-note" data-value-sensitive>${icon("info")}价格会立即计入相册总价；移动到其他相册后，两边总价会同步更新。</p>
              <div class="form-error" role="alert"></div>
            </div>
            <div class="editor-form__foot">
              <div class="editor-form__foot-left">
                ${
                  album
                    ? `<button class="editor-cover ${isAlbumCover ? "is-current" : ""}" type="button" data-action="set-album-cover" data-id="${escapeHtml(
                        photo.id,
                      )}" title="${isAlbumCover ? "这本相册的当前封面" : `设为《${escapeHtml(album.name)}》封面`}" ${
                        isAlbumCover ? "disabled" : ""
                      }>${icon(isAlbumCover ? "check" : "star")}<span>${
                        isAlbumCover ? "当前封面" : "设为封面"
                      }</span></button>`
                    : ""
                }
                <button class="editor-delete" type="button" data-action="delete-photo" data-id="${escapeHtml(
                  photo.id,
                )}">${icon("trash")}<span>删除这张拍立得</span></button>
              </div>
              <div class="editor-form__foot-right">
                <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
                <button class="btn btn--primary btn--sm" type="submit">保存修改 ${icon("check")}</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </section>`,
    "photo",
  );
}

async function handlePhotoSubmit(form) {
  const id = form.dataset.id;
  const data = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  const payload = {
    title: String(data.get("title") || "").trim(),
    description: String(data.get("description") || "").trim(),
    location: String(data.get("location") || "").trim(),
    price: data.get("price") === "" ? 0 : Number(data.get("price")),
    takenAt: data.get("takenAt") ? String(data.get("takenAt")) : toDateInput(new Date()),
    albumId: String(data.get("albumId") || "") || null,
  };
  setFormError(form, "");
  setButtonBusy(button, true, "正在保存");
  try {
    const result = await api(`/api/photos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    applyState(result.state);
    closeOverlay({ force: true });
    render();
    showToast("拍立得信息已更新，相册总价已重新计算。", "success", "已保存");
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

/* ==========================================================================
   Image rotation & crop editor
   ========================================================================== */

function loadImageFromSrc(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("无法读取这张拍立得，请稍后重试。"));
    image.src = src;
  });
}

function createOrientedCanvas(image, rotation, fineAngle = 0, maxSide = 3000) {
  const normalized = ((rotation % 360) + 360) % 360;
  const angle = normalized + (Number(fineAngle) || 0);
  const radians = (angle * Math.PI) / 180;
  const swapped = normalized % 180 !== 0;
  const orientedWidth = swapped ? image.naturalHeight : image.naturalWidth;
  const orientedHeight = swapped ? image.naturalWidth : image.naturalHeight;
  const baseScale = Math.min(1, maxSide / Math.max(orientedWidth, orientedHeight));
  const width = Math.max(1, Math.round(orientedWidth * baseScale));
  const height = Math.max(1, Math.round(orientedHeight * baseScale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const absCos = Math.abs(Math.cos(radians));
  const absSin = Math.abs(Math.sin(radians));
  const coverScale = Math.max(
    (width * absCos + height * absSin) / image.naturalWidth,
    (width * absSin + height * absCos) / image.naturalHeight,
  );
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.translate(width / 2, height / 2);
  context.rotate(radians);
  const drawWidth = image.naturalWidth * coverScale;
  const drawHeight = image.naturalHeight * coverScale;
  context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  return canvas;
}

function imageEditRatio() {
  return CROP_RATIOS.find((entry) => entry.id === imageEdit?.aspect)?.ratio || null;
}

function formatFineAngle(value) {
  const angle = Number(value) || 0;
  const rounded = Math.round(angle * 2) / 2;
  return `${rounded > 0 ? "+" : ""}${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}°`;
}

function fineAngleProgress(value) {
  return ((Number(value) + 15) / 30) * 100;
}

function updateFineAngleControl() {
  if (!imageEdit) return;
  const input = imageEditorRoot.querySelector("#fine-angle");
  const output = imageEditorRoot.querySelector("#fine-angle-output");
  const text = formatFineAngle(imageEdit.fineAngle);
  if (input) {
    input.value = String(imageEdit.fineAngle);
    input.style.setProperty("--range-progress", `${fineAngleProgress(imageEdit.fineAngle)}%`);
    input.setAttribute("aria-valuetext", text);
  }
  if (output) output.textContent = text;
}

function scheduleFineAngleLayout() {
  if (fineAngleFrame) window.cancelAnimationFrame(fineAngleFrame);
  fineAngleFrame = window.requestAnimationFrame(() => {
    fineAngleFrame = null;
    layoutImageEditor({ preserveCrop: true });
  });
}

function defaultCropForAspect() {
  if (!imageEdit) return { x: 0, y: 0, w: 0, h: 0 };
  const { surfaceW, surfaceH } = imageEdit;
  const ratio = imageEditRatio();
  if (!ratio) return { x: 0, y: 0, w: surfaceW, h: surfaceH };
  let width = surfaceW;
  let height = width / ratio;
  if (height > surfaceH) {
    height = surfaceH;
    width = height * ratio;
  }
  return {
    x: Math.max(0, (surfaceW - width) / 2),
    y: Math.max(0, (surfaceH - height) / 2),
    w: width,
    h: height,
  };
}

function updateCropReadout() {
  if (!imageEdit?.crop) return;
  const output = imageEditorRoot.querySelector("#crop-output-size");
  if (!output) return;
  const swapped = imageEdit.rotation % 180 !== 0;
  const sourceWidth = swapped ? imageEdit.image.naturalHeight : imageEdit.image.naturalWidth;
  const sourceHeight = swapped ? imageEdit.image.naturalWidth : imageEdit.image.naturalHeight;
  const width = Math.max(1, Math.round((imageEdit.crop.w / imageEdit.surfaceW) * sourceWidth));
  const height = Math.max(1, Math.round((imageEdit.crop.h / imageEdit.surfaceH) * sourceHeight));
  output.textContent = `${width} × ${height}`;
}

function updateImageRatioButtons() {
  imageEditorRoot.querySelectorAll("[data-action='crop-ratio']").forEach((button) => {
    const selected = button.dataset.ratio === imageEdit?.aspect;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function applyCrop(crop) {
  if (!imageEdit) return;
  const width = imageEdit.surfaceW;
  const height = imageEdit.surfaceH;
  const x = Math.min(Math.max(0, crop.x), Math.max(0, width - 1));
  const y = Math.min(Math.max(0, crop.y), Math.max(0, height - 1));
  const w = Math.min(Math.max(1, crop.w), width - x);
  const h = Math.min(Math.max(1, crop.h), height - y);
  imageEdit.crop = { x, y, w, h };
  const frame = imageEditorRoot.querySelector("#crop-frame");
  if (frame) {
    frame.style.left = `${x}px`;
    frame.style.top = `${y}px`;
    frame.style.width = `${w}px`;
    frame.style.height = `${h}px`;
  }
  updateCropReadout();
}

function setImageCropRatio(ratioId) {
  if (!imageEdit || imageEdit.busy) return;
  if (!CROP_RATIOS.some((entry) => entry.id === ratioId)) return;
  imageEdit.aspect = ratioId;
  updateImageRatioButtons();
  applyCrop(defaultCropForAspect());
}

function rotateImage(angle) {
  if (!imageEdit || imageEdit.busy) return;
  imageEdit.rotation = ((imageEdit.rotation + angle) % 360 + 360) % 360;
  layoutImageEditor();
}

function resetFineAngle() {
  if (!imageEdit || imageEdit.busy) return;
  imageEdit.fineAngle = 0;
  updateFineAngleControl();
  layoutImageEditor({ preserveCrop: true });
}

function resetImageEditor() {
  if (!imageEdit || imageEdit.busy) return;
  if (fineAngleFrame) {
    window.cancelAnimationFrame(fineAngleFrame);
    fineAngleFrame = null;
  }
  imageEdit.rotation = 0;
  imageEdit.fineAngle = 0;
  imageEdit.aspect = "free";
  updateImageRatioButtons();
  updateFineAngleControl();
  layoutImageEditor();
}

function renderImageEditorLoading() {
  return `<div class="image-editor-backdrop">
    <section class="image-editor-panel image-editor-panel--loading" role="dialog" aria-modal="true" aria-labelledby="image-loading-title">
      <button class="modal-close image-editor-loading__close" type="button" data-action="close-image-editor" aria-label="关闭">${icon(
        "x",
      )}</button>
      <div class="image-editor-loading">
        <span class="spinner"></span>
        <p id="image-loading-title">正在读取拍立得…</p>
      </div>
    </section>
  </div>`;
}

function renderImageEditorShell(photo) {
  const ratios = CROP_RATIOS.map(
    (entry) => `<button class="ratio-btn ${imageEdit?.aspect === entry.id ? "is-active" : ""}" type="button" data-action="crop-ratio" data-ratio="${entry.id}" aria-pressed="${
      imageEdit?.aspect === entry.id
    }">${entry.label}</button>`,
  ).join("");

  return `<div class="image-editor-backdrop">
    <section class="image-editor-panel" role="dialog" aria-modal="true" aria-labelledby="image-editor-title" tabindex="-1">
      <div class="image-editor-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">Retouch image</p>
          <h2 class="modal-title" id="image-editor-title">旋转与裁剪</h2>
          <p class="modal-sub">正在调整《${escapeHtml(photo.title)}》。图片调整会单独保存，不会影响文字信息。</p>
        </div>
        <button class="modal-close" type="button" data-action="close-image-editor" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="image-editor-main">
        <div class="image-editor-stage" id="image-editor-stage">
          <div class="image-editor-loading"><span class="spinner"></span></div>
        </div>
        <aside class="image-editor-controls" aria-label="图片调整工具">
          <section class="tool-section">
            <p class="tool-label">旋转</p>
            <div class="tool-button-row">
              <button class="image-tool-btn" type="button" data-action="rotate-image" data-angle="-90">${icon(
                "rotateCcw",
              )}<span>向左 90°</span></button>
              <button class="image-tool-btn" type="button" data-action="rotate-image" data-angle="90">${icon(
                "rotateCw",
              )}<span>向右 90°</span></button>
            </div>
            <div class="fine-angle">
              <div class="fine-angle__head">
                <span>微调角度</span>
                <span class="fine-angle__read">
                  <output id="fine-angle-output" for="fine-angle">0°</output>
                  <button class="fine-angle__reset" type="button" data-action="reset-fine-angle">归零</button>
                </span>
              </div>
              <input class="preview-range fine-angle__range" id="fine-angle" type="range" min="-15" max="15" step="0.5" value="0" style="--range-progress:50%" aria-label="微调旋转角度" aria-valuetext="0°" />
              <div class="fine-angle__scale"><span>-15°</span><span>0°</span><span>+15°</span></div>
            </div>
          </section>
          <section class="tool-section">
            <p class="tool-label">裁剪比例</p>
            <div class="ratio-grid" role="group" aria-label="裁剪比例">${ratios}</div>
          </section>
          <div class="crop-readout">
            <span>输出尺寸</span>
            <strong id="crop-output-size">—</strong>
            <small>像素</small>
          </div>
          <p class="image-editor-tip">${icon("info")}拖动裁剪框移动位置，拖动四角改变裁剪大小；微调角度会自动裁去空白边角。</p>
          <p class="image-editor-tip">${icon("shield")}调整后的图片会替换原图，并保存在本地。</p>
          <div class="form-error" id="image-edit-error" role="alert"></div>
        </aside>
      </div>
      <div class="image-editor-foot">
        <button class="image-reset-btn" type="button" data-action="reset-image-edit">${icon(
          "refresh",
        )}<span>重置</span></button>
        <div class="image-editor-foot__right">
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-image-editor">取消</button>
          <button class="btn btn--primary btn--sm" type="button" id="image-edit-save" data-action="save-image-edit">应用调整 ${icon(
            "check",
          )}</button>
        </div>
      </div>
    </section>
  </div>`;
}

function setImageEditorError(message) {
  const box = imageEditorRoot.querySelector("#image-edit-error");
  if (!box) return;
  if (!message) {
    box.textContent = "";
    box.classList.remove("is-visible");
    return;
  }
  box.textContent = message;
  box.classList.add("is-visible");
}

function layoutImageEditor({ preserveCrop = false } = {}) {
  if (!imageEdit) return;
  const stage = imageEditorRoot.querySelector("#image-editor-stage");
  if (!stage) return;
  const previousCrop =
    preserveCrop && imageEdit.crop && imageEdit.surfaceW
      ? {
          x: imageEdit.crop.x / imageEdit.surfaceW,
          y: imageEdit.crop.y / imageEdit.surfaceH,
          w: imageEdit.crop.w / imageEdit.surfaceW,
          h: imageEdit.crop.h / imageEdit.surfaceH,
        }
      : null;
  const availableWidth = Math.max(180, stage.clientWidth - 56);
  const availableHeight = Math.max(180, stage.clientHeight - 56);
  if (stage.clientHeight < 120) {
    window.setTimeout(() => layoutImageEditor({ preserveCrop }), 60);
    return;
  }
  const oriented = createOrientedCanvas(imageEdit.image, imageEdit.rotation, imageEdit.fineAngle, 1800);
  const scale = Math.min(availableWidth / oriented.width, availableHeight / oriented.height);
  const displayWidth = Math.max(48, Math.round(oriented.width * scale));
  const displayHeight = Math.max(48, Math.round(oriented.height * scale));
  imageEdit.surfaceW = displayWidth;
  imageEdit.surfaceH = displayHeight;

  stage.innerHTML = `<div class="crop-surface" id="crop-surface" style="width:${displayWidth}px;height:${displayHeight}px">
    <canvas id="crop-preview-canvas"></canvas>
    <div class="crop-frame" id="crop-frame" tabindex="0" role="application" aria-label="裁剪框">
      <span class="crop-grid" aria-hidden="true"></span>
      <span class="crop-handle crop-handle--nw" data-handle="nw"></span>
      <span class="crop-handle crop-handle--ne" data-handle="ne"></span>
      <span class="crop-handle crop-handle--sw" data-handle="sw"></span>
      <span class="crop-handle crop-handle--se" data-handle="se"></span>
    </div>
  </div>`;

  const canvas = imageEditorRoot.querySelector("#crop-preview-canvas");
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(displayWidth * ratio);
  canvas.height = Math.round(displayHeight * ratio);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(oriented, 0, 0, canvas.width, canvas.height);

  const frame = imageEditorRoot.querySelector("#crop-frame");
  frame?.addEventListener("pointerdown", handleImagePointerDown);
  updateImageRatioButtons();
  updateFineAngleControl();
  applyCrop(
    previousCrop
      ? {
          x: previousCrop.x * displayWidth,
          y: previousCrop.y * displayHeight,
          w: previousCrop.w * displayWidth,
          h: previousCrop.h * displayHeight,
        }
      : defaultCropForAspect(),
  );
}

async function openImageEditor(photoId) {
  const photo = photoById(photoId);
  if (!photo || imageEdit?.busy) return;
  closeImageEditor({ force: true });
  imageEditorRoot.innerHTML = renderImageEditorLoading();
  document.body.classList.add("modal-open");
  try {
    const image = await loadImageFromSrc(photo.src);
    if (!imageEditorRoot.querySelector(".image-editor-panel--loading")) return;
    imageEdit = {
      photoId: photo.id,
      image,
      rotation: 0,
      fineAngle: 0,
      aspect: "free",
      crop: null,
      drag: null,
      busy: false,
    };
    imageEditorRoot.innerHTML = renderImageEditorShell(photo);
    await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    layoutImageEditor();
    imageEditorRoot.querySelector(".image-editor-panel")?.focus({ preventScroll: true });
  } catch (error) {
    const panel = imageEditorRoot.querySelector(".image-editor-panel--loading");
    if (panel) {
      panel.innerHTML = `<button class="modal-close image-editor-loading__close" type="button" data-action="close-image-editor" aria-label="关闭">${icon(
        "x",
      )}</button>
        <div class="image-editor-loading image-editor-loading--error">
          <span class="image-editor-error-icon">${icon("alert")}</span>
          <p>${escapeHtml(error.message)}</p>
          <button class="btn btn--ghost btn--sm" type="button" data-action="close-image-editor">关闭</button>
        </div>`;
    }
  }
}

function closeImageEditor({ force = false } = {}) {
  if (imageEdit?.busy && !force) return;
  if (fineAngleFrame) {
    window.cancelAnimationFrame(fineAngleFrame);
    fineAngleFrame = null;
  }
  imageEditorRoot.innerHTML = "";
  imageEdit = null;
  if (!overlayRoot.children.length) document.body.classList.remove("modal-open");
}

function handleImagePointerDown(event) {
  if (!imageEdit || imageEdit.busy) return;
  const frame = event.currentTarget;
  const handle = event.target.closest("[data-handle]");
  if (!handle && !event.target.closest("#crop-frame")) return;
  const surface = frame.parentElement;
  if (!surface) return;
  event.preventDefault();
  imageEdit.drag = {
    mode: handle ? handle.dataset.handle : "move",
    startCrop: { ...imageEdit.crop },
    startX: event.clientX,
    startY: event.clientY,
    surfaceRect: surface.getBoundingClientRect(),
  };
  document.body.classList.add("is-cropping");
  try {
    frame.setPointerCapture(event.pointerId);
  } catch {
    /* Pointer capture is a progressive enhancement. */
  }
}

function handleImagePointerMove(event) {
  if (!imageEdit?.drag) return;
  event.preventDefault();
  const drag = imageEdit.drag;
  const width = imageEdit.surfaceW;
  const height = imageEdit.surfaceH;
  const minSide = Math.min(54, width, height);
  const start = drag.startCrop;

  if (drag.mode === "move") {
    const x = Math.min(Math.max(0, start.x + event.clientX - drag.startX), width - start.w);
    const y = Math.min(Math.max(0, start.y + event.clientY - drag.startY), height - start.h);
    applyCrop({ x, y, w: start.w, h: start.h });
    return;
  }

  const pointerX = event.clientX - drag.surfaceRect.left;
  const pointerY = event.clientY - drag.surfaceRect.top;
  const ratio = imageEditRatio();

  if (ratio) {
    let anchorX;
    let anchorY;
    let maxWidth;
    let maxHeight;
    let signX;
    let signY;
    if (drag.mode === "nw") {
      anchorX = start.x + start.w;
      anchorY = start.y + start.h;
      maxWidth = anchorX;
      maxHeight = anchorY;
      signX = -1;
      signY = -1;
    } else if (drag.mode === "ne") {
      anchorX = start.x;
      anchorY = start.y + start.h;
      maxWidth = width - anchorX;
      maxHeight = anchorY;
      signX = 1;
      signY = -1;
    } else if (drag.mode === "sw") {
      anchorX = start.x + start.w;
      anchorY = start.y;
      maxWidth = anchorX;
      maxHeight = height - anchorY;
      signX = -1;
      signY = 1;
    } else {
      anchorX = start.x;
      anchorY = start.y;
      maxWidth = width - anchorX;
      maxHeight = height - anchorY;
      signX = 1;
      signY = 1;
    }
    const pointerWidth = Math.max(0, (pointerX - anchorX) * signX);
    const pointerHeight = Math.max(0, (pointerY - anchorY) * signY);
    const maxRatioWidth = Math.min(maxWidth, maxHeight * ratio);
    let nextWidth = Math.max(pointerWidth, pointerHeight * ratio);
    nextWidth = Math.min(nextWidth, maxRatioWidth);
    nextWidth = Math.max(nextWidth, Math.min(minSide, maxRatioWidth));
    const nextHeight = nextWidth / ratio;
    applyCrop({
      x: signX > 0 ? anchorX : anchorX - nextWidth,
      y: signY > 0 ? anchorY : anchorY - nextHeight,
      w: nextWidth,
      h: nextHeight,
    });
    return;
  }

  if (drag.mode === "nw") {
    const x = Math.min(Math.max(0, pointerX), start.x + start.w - minSide);
    const y = Math.min(Math.max(0, pointerY), start.y + start.h - minSide);
    applyCrop({ x, y, w: start.x + start.w - x, h: start.y + start.h - y });
  } else if (drag.mode === "ne") {
    const y = Math.min(Math.max(0, pointerY), start.y + start.h - minSide);
    const right = Math.min(Math.max(start.x + minSide, pointerX), width);
    applyCrop({ x: start.x, y, w: right - start.x, h: start.y + start.h - y });
  } else if (drag.mode === "sw") {
    const x = Math.min(Math.max(0, pointerX), start.x + start.w - minSide);
    const bottom = Math.min(Math.max(start.y + minSide, pointerY), height);
    applyCrop({ x, y: start.y, w: start.x + start.w - x, h: bottom - start.y });
  } else if (drag.mode === "se") {
    const right = Math.min(Math.max(start.x + minSide, pointerX), width);
    const bottom = Math.min(Math.max(start.y + minSide, pointerY), height);
    applyCrop({ x: start.x, y: start.y, w: right - start.x, h: bottom - start.y });
  }
}

function handleImagePointerUp() {
  if (!imageEdit?.drag) return;
  imageEdit.drag = null;
  document.body.classList.remove("is-cropping");
}

function refreshOpenPhotoEditor(photoId) {
  const photo = photoById(photoId);
  if (!photo) return;
  const mainImage = overlayRoot.querySelector(".editor-visual__img");
  const backgroundImage = overlayRoot.querySelector(".editor-visual__bg");
  if (mainImage) {
    mainImage.src = photo.src;
    mainImage.alt = photo.title;
  }
  if (backgroundImage) backgroundImage.src = photo.src;
  const dimensions = overlayRoot.querySelector(".editor-visual__dimensions");
  if (dimensions) {
    dimensions.innerHTML = `${icon("camera")}${photo.width || "—"} × ${photo.height || "—"} px`;
  }
}

async function saveEditedImage() {
  if (!imageEdit || imageEdit.busy) return;
  const photoId = imageEdit.photoId;
  const saveButton = imageEditorRoot.querySelector("#image-edit-save");
  const oriented = createOrientedCanvas(imageEdit.image, imageEdit.rotation, imageEdit.fineAngle, 3000);
  const scaleX = oriented.width / imageEdit.surfaceW;
  const scaleY = oriented.height / imageEdit.surfaceH;
  const sourceX = Math.max(0, Math.min(oriented.width - 1, Math.round(imageEdit.crop.x * scaleX)));
  const sourceY = Math.max(0, Math.min(oriented.height - 1, Math.round(imageEdit.crop.y * scaleY)));
  const sourceWidth = Math.max(1, Math.min(oriented.width - sourceX, Math.round(imageEdit.crop.w * scaleX)));
  const sourceHeight = Math.max(1, Math.min(oriented.height - sourceY, Math.round(imageEdit.crop.h * scaleY)));
  const output = document.createElement("canvas");
  output.width = sourceWidth;
  output.height = sourceHeight;
  const context = output.getContext("2d");
  context.fillStyle = "#f2eee5";
  context.fillRect(0, 0, output.width, output.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    oriented,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    sourceWidth,
    sourceHeight,
  );

  imageEdit.busy = true;
  setImageEditorError("");
  setButtonBusy(saveButton, true, "正在应用");
  try {
    const dataUrl = output.toDataURL("image/jpeg", 0.9);
    const result = await api(`/api/photos/${encodeURIComponent(photoId)}/image`, {
      method: "POST",
      body: JSON.stringify({ dataUrl, width: output.width, height: output.height }),
    });
    applyState(result.state);
    refreshOpenPhotoEditor(photoId);
    closeImageEditor({ force: true });
    render();
    showToast("拍立得的方向与构图已更新。", "success", "图片已调整");
  } catch (error) {
    imageEdit.busy = false;
    setButtonBusy(saveButton, false);
    setImageEditorError(error.message);
  }
}

/* ==========================================================================
   Move modal
   ========================================================================== */

function openMoveModal() {
  const selected = selectedPhotos();
  if (!selected.length) return;
  const currentAlbumIds = new Set(selected.map((photo) => photo.albumId).filter(Boolean));
  const firstOther = app.albums.find((album) => !currentAlbumIds.has(album.id));
  app.moveTarget = firstOther ? firstOther.id : null;
  const targetLabel = firstOther ? `移动到《${escapeHtml(firstOther.name)}》` : "移出当前相册";

  mountOverlay(
    `<section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="move-modal-title">
      <div class="modal-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">Batch move</p>
          <h2 class="modal-title" id="move-modal-title">移动到相册</h2>
          <p class="modal-sub">已选择 ${selected.length} 张拍立得${
            app.showValues ? `，合计 ¥${formatMoney(calculateTotal(selected))}` : ""
          }。选择新的归属相册。</p>
        </div>
        <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="move-form">
        <div class="modal-body">
          <div class="album-options">
            ${
              app.albums.length
                ? app.albums
                    .map(
                      (album) => `<button class="album-option ${
                        app.moveTarget === album.id ? "is-selected" : ""
                      }" type="button" data-action="move-target" data-id="${escapeHtml(album.id)}" aria-pressed="${
                        app.moveTarget === album.id
                      }">
                        <span class="album-option__thumb">${
                          album.cover ? `<img src="${escapeHtml(album.cover)}" alt="" />` : ""
                        }</span>
                        <span class="album-option__copy"><strong>${albumColorDot(
                          album,
                          "album-color-dot--inline",
                        )}${escapeHtml(album.name)}</strong><span>${
                          album.photoCount
                        } 张拍立得${app.showValues ? ` · ¥${formatMoney(album.totalPrice)}` : ""}</span></span>
                        <span class="album-option__radio">${icon("check")}</span>
                      </button>`,
                    )
                    .join("")
                : `<p class="modal-note">${icon("info")}还没有其他相册，可以先创建一个相册，或把拍立得移出当前相册。</p>`
            }
            <button class="album-option album-option--none ${
              app.moveTarget === null ? "is-selected" : ""
            }" type="button" data-action="move-target" data-id="" aria-pressed="${app.moveTarget === null}">
              <span class="album-option__thumb">${icon("folder")}</span>
              <span class="album-option__copy"><strong>移出相册</strong><span>保留拍立得，但不归入任何相册</span></span>
              <span class="album-option__radio">${icon("check")}</span>
            </button>
          </div>
          <div class="form-error" role="alert" style="margin-top:14px"></div>
        </div>
        <div class="modal-foot">
          <span class="modal-note" data-value-sensitive>${icon("move")}移动后，两个相册的总价都会重新计算。</span>
          <div class="modal-foot__right">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
            <button class="btn btn--primary btn--sm" type="submit" id="move-submit">${escapeHtml(
              targetLabel,
            )} ${icon("arrowUpRight")}</button>
          </div>
        </div>
      </form>
    </section>`,
    "move",
  );
}

function updateMoveTarget(id) {
  app.moveTarget = id || null;
  overlayRoot.querySelectorAll(".album-option").forEach((button) => {
    const selected = (button.dataset.id || null) === app.moveTarget;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const submit = overlayRoot.querySelector("#move-submit");
  const album = app.moveTarget ? albumById(app.moveTarget) : null;
  if (submit) {
    submit.innerHTML = `${album ? `移动到《${escapeHtml(album.name)}》` : "移出当前相册"} ${icon("arrowUpRight")}`;
  }
}

async function handleMoveSubmit(form) {
  const selected = selectedPhotos();
  if (!selected.length) return;
  const button = form.querySelector('button[type="submit"]');
  setFormError(form, "");
  setButtonBusy(button, true, "正在移动");
  try {
    const result = await api("/api/photos/batch-move", {
      method: "POST",
      body: JSON.stringify({
        ids: selected.map((photo) => photo.id),
        albumId: app.moveTarget,
      }),
    });
    const album = app.moveTarget ? albumById(app.moveTarget) : null;
    applyState(result.state);
    app.selection.clear();
    app.selectMode = false;
    closeOverlay({ force: true });
    render();
    showToast(
      album ? `已移动到《${album.name}》，相册总价已重新计算。` : "拍立得已移出相册，仍保留在档案中。",
      "success",
      `已移动 ${result.moved} 张拍立得`,
    );
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

/* ==========================================================================
   Batch edit modal
   ========================================================================== */

function openBatchEditModal() {
  const selected = selectedPhotos();
  if (!selected.length) return;
  const previewPhotos = selected.slice(0, 6);
  const thumbnails = previewPhotos
    .map(
      (photo) =>
        `<img src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.title)}" title="${escapeHtml(photo.title)}" />`,
    )
    .join("");
  const more = selected.length > previewPhotos.length ? `<span>+${selected.length - previewPhotos.length}</span>` : "";
  const initialDate = toDateInput(selected[0].takenAt);
  const initialLocation = selected[0].location || "";

  mountOverlay(
    `<section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="batch-edit-title">
      <div class="modal-head">
        <div class="modal-head__copy">
          <p class="modal-kicker">Batch edit</p>
          <h2 class="modal-title" id="batch-edit-title">${
            app.showValues ? "批量修改价格、日期与地点" : "批量修改日期与地点"
          }</h2>
          <p class="modal-sub">已选择 ${selected.length} 张拍立得${
            app.showValues ? `，合计 ¥${formatMoney(calculateTotal(selected))}` : ""
          }。勾选需要统一修改的项目。</p>
        </div>
        <button class="modal-close" type="button" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="batch-edit-form" novalidate>
        <div class="modal-body">
          <div class="batch-selection-summary">
            <div class="batch-selection-summary__thumbs">${thumbnails}${more}</div>
            <div class="batch-selection-summary__copy">
              <strong>${selected.length} 张拍立得</strong>
              <span>修改后会立即同步相册总价与时间线</span>
            </div>
          </div>

          <div class="batch-option" data-batch-option="price" data-value-sensitive>
            <label class="batch-option__head">
              <input type="checkbox" data-batch-toggle="price" aria-label="批量修改价格" />
              <span class="batch-option__copy"><strong>统一价格</strong><small>将所选拍立得的价格全部设为同一金额</small></span>
            </label>
            <div class="batch-option__control">
              <span class="price-shell"><span>¥</span><input class="input" type="number" name="price" min="0" step="0.01" inputmode="decimal" placeholder="输入统一价格" data-batch-input="price" disabled /></span>
            </div>
          </div>

          <div class="batch-option" data-batch-option="takenAt">
            <label class="batch-option__head">
              <input type="checkbox" data-batch-toggle="takenAt" aria-label="批量修改拍摄日期" />
              <span class="batch-option__copy"><strong>统一拍摄日期</strong><small>将所选拍立得归入同一天</small></span>
            </label>
            <div class="batch-option__control">
              <input class="input" type="date" name="takenAt" value="${initialDate}" data-batch-input="takenAt" disabled />
            </div>
          </div>

          <div class="batch-option" data-batch-option="location">
            <label class="batch-option__head">
              <input type="checkbox" data-batch-toggle="location" aria-label="批量修改拍摄地点" />
              <span class="batch-option__copy"><strong>统一拍摄地点</strong><small>将所选拍立得的拍摄地点全部设为同一地点</small></span>
            </label>
            <div class="batch-option__control">
              <span class="location-shell">
                ${icon("mapPin")}
                <input class="input location-input" type="text" name="location" maxlength="120" value="${escapeHtml(
                  initialLocation,
                )}" placeholder="输入统一地点，留空可清空" data-batch-input="location" disabled />
              </span>
            </div>
          </div>

          <p class="modal-note">${icon("info")}未勾选的项目会保留每张拍立得原来的值。<span data-value-sensitive>价格支持小数，</span>日期只记录年月日，地点选填。</p>
          <div class="form-error" role="alert"></div>
        </div>
        <div class="modal-foot">
          <span class="modal-note">${icon("calendar")}这次操作会更新 ${selected.length} 张拍立得</span>
          <div class="modal-foot__right">
            <button class="btn btn--ghost btn--sm" type="button" data-action="close-modal">取消</button>
            <button class="btn btn--primary btn--sm" type="submit" id="batch-edit-submit" disabled>应用到 ${selected.length} 张 ${icon(
              "arrowUpRight",
            )}</button>
          </div>
        </div>
      </form>
    </section>`,
    "batch-edit",
  );
}

function updateBatchEditState() {
  const form = overlayRoot.querySelector("#batch-edit-form");
  if (!form) return;
  const toggles = [...form.querySelectorAll("[data-batch-toggle]")];
  let anyEnabled = false;
  for (const toggle of toggles) {
    const key = toggle.dataset.batchToggle;
    const option = toggle.closest(".batch-option");
    const input = form.querySelector(`[data-batch-input="${key}"]`);
    if (input) {
      input.disabled = !toggle.checked;
      input.required = toggle.checked;
    }
    option?.classList.toggle("is-enabled", toggle.checked);
    if (toggle.checked) anyEnabled = true;
  }
  const submit = form.querySelector("#batch-edit-submit");
  if (submit) submit.disabled = !anyEnabled;
}

async function handleBatchEditSubmit(form) {
  const selected = selectedPhotos();
  if (!selected.length) return;
  const priceEnabled = form.querySelector('[data-batch-toggle="price"]')?.checked;
  const timeEnabled = form.querySelector('[data-batch-toggle="takenAt"]')?.checked;
  const locationEnabled = form.querySelector('[data-batch-toggle="location"]')?.checked;
  if (!priceEnabled && !timeEnabled && !locationEnabled) {
    setFormError(form, "请至少勾选价格、拍摄日期或地点中的一项");
    return;
  }
  const fields = {};
  if (priceEnabled) {
    const raw = form.querySelector('[name="price"]')?.value.trim();
    if (raw === "" || raw === undefined) {
      setFormError(form, "请输入要统一设置的价格");
      form.querySelector('[name="price"]')?.focus();
      return;
    }
    const price = Number(raw);
    if (!Number.isFinite(price) || price < 0) {
      setFormError(form, "请输入有效的非负价格");
      return;
    }
    fields.price = Math.round(price * 100) / 100;
  }
  if (timeEnabled) {
    const raw = form.querySelector('[name="takenAt"]')?.value;
    if (!raw) {
      setFormError(form, "请选择要统一设置的拍摄日期");
      form.querySelector('[name="takenAt"]')?.focus();
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(new Date(`${raw}T00:00:00`).getTime())) {
      setFormError(form, "拍摄日期格式不正确");
      return;
    }
    fields.takenAt = raw;
  }
  if (locationEnabled) {
    fields.location = String(form.querySelector('[name="location"]')?.value || "").trim();
  }

  const button = form.querySelector('button[type="submit"]');
  setFormError(form, "");
  setButtonBusy(button, true, "正在批量更新");
  try {
    const result = await api("/api/photos/batch-update", {
      method: "POST",
      body: JSON.stringify({
        ids: selected.map((photo) => photo.id),
        ...fields,
      }),
    });
    applyState(result.state);
    app.selection.clear();
    app.selectMode = false;
    app.rangeSelectMode = false;
    app.rangeAnchor = null;
    closeOverlay({ force: true });
    render();
    const changed = [
      fields.price !== undefined ? "价格" : "",
      fields.takenAt !== undefined ? "拍摄日期" : "",
      fields.location !== undefined ? "地点" : "",
    ]
      .filter(Boolean)
      .join("、");
    showToast(`已更新 ${result.updated} 张拍立得的${changed}。`, "success", "批量修改完成");
  } catch (error) {
    setFormError(form, error.message);
    setButtonBusy(button, false);
  }
}

/* ==========================================================================
   Photo / album destructive actions
   ========================================================================== */

async function setAlbumCoverDirect(photoId) {
  const photo = photoById(photoId);
  const album = photo ? albumById(photo.albumId) : null;
  if (!photo || !album || album.coverPhotoId === photo.id) return;
  const button = [...document.querySelectorAll('[data-action="set-album-cover-direct"]')].find(
    (node) => node.dataset.id === photoId,
  );
  setButtonBusy(button, true, "设置中");
  try {
    const result = await api(`/api/albums/${encodeURIComponent(album.id)}/cover`, {
      method: "POST",
      body: JSON.stringify({ photoId: photo.id }),
    });
    applyState(result.state);
    render();
    showToast(`已把「${photo.title}」设为《${album.name}》的封面。`, "success", "封面已更换");
  } catch (error) {
    setButtonBusy(button, false);
    showToast(error.message, "error");
  }
}

async function setAlbumCoverFlow(photoId) {
  const photo = photoById(photoId);
  const album = photo ? albumById(photo.albumId) : null;
  if (!photo || !album) return;
  if (album.coverPhotoId === photo.id) return;
  const button = overlayRoot.querySelector('[data-action="set-album-cover"]');
  setButtonBusy(button, true, "正在设置");
  try {
    const result = await api(`/api/albums/${encodeURIComponent(album.id)}/cover`, {
      method: "POST",
      body: JSON.stringify({ photoId: photo.id }),
    });
    applyState(result.state);
    render();
    setButtonBusy(button, false);
    if (button) {
      button.disabled = true;
      button.classList.add("is-current");
      button.title = "这本相册的当前封面";
      button.innerHTML = `${icon("check")}<span>当前封面</span>`;
    }
    showToast(`《${album.name}》的封面已更新。`, "success", "封面已更换");
  } catch (error) {
    setButtonBusy(button, false);
    showToast(error.message, "error");
  }
}

async function deletePhotoFlow(photoId) {
  const photo = photoById(photoId);
  if (!photo) return;
  const ok = await confirmAction({
    title: "删除这张拍立得？",
    message: `「${photo.title}」及其价格记录会一起被删除，相册总价将重新计算。此操作无法撤销。`,
    confirmLabel: "确认删除",
  });
  if (!ok) return;
  try {
    const result = await api(`/api/photos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
    applyState(result.state);
    app.selection.delete(photoId);
    closeOverlay({ force: true });
    render();
    showToast("拍立得已从档案中删除。", "success", "已删除");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function batchDeleteFlow() {
  const selected = selectedPhotos();
  if (!selected.length) return;
  const ok = await confirmAction({
    title: `删除所选 ${selected.length} 张拍立得？`,
    message: "这些拍立得及其价格记录会一起被删除，相关相册总价将重新计算。此操作无法撤销。",
    confirmLabel: "确认删除",
  });
  if (!ok) return;
  try {
    const result = await api("/api/photos/batch-delete", {
      method: "POST",
      body: JSON.stringify({ ids: selected.map((photo) => photo.id) }),
    });
    applyState(result.state);
    app.selection.clear();
    app.selectMode = false;
    render();
    showToast(`已删除 ${result.deleted} 张拍立得。`, "success", "批量删除完成");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function deleteAlbumFlow(albumId) {
  const album = albumById(albumId);
  if (!album) return;
  const ok = await confirmAction({
    title: "删除这本相册？",
    message: `《${album.name}》将被删除，其中 ${album.photoCount} 张拍立得会保留并移至「未归档」。`,
    confirmLabel: "删除相册",
  });
  if (!ok) return;
  try {
    const result = await api(`/api/albums/${encodeURIComponent(albumId)}`, { method: "DELETE" });
    applyState(result.state);
    app.selection.clear();
    app.selectMode = false;
    closeOverlay({ force: true });
    history.replaceState(null, "", "#/albums");
    render();
    showToast("相册已删除，其中的拍立得已移至未归档。", "success", "相册已删除");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function logoutFlow() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {
    /* The local session is cleared visually even if the network request fails. */
  }
  app.user = null;
  app.albums = [];
  app.photos = [];
  app.selection.clear();
  app.selectMode = false;
  app.sidebarOpen = false;
  closeImageEditor({ force: true });
  closeOverlay({ force: true });
  renderAuth("login");
  showToast("档案已安全关闭，随时可以再回来。", "success", "已退出登录");
}

/* ==========================================================================
   Interactions
   ========================================================================== */

function handlePhotoBatchClick(photoId) {
  if (app.rangeSelectMode) {
    selectRangePhoto(photoId);
    return;
  }
  togglePhotoSelection(photoId);
}

function selectRangePhoto(photoId) {
  const route = getRoute();
  if (route.name !== "album") return;
  const photos = albumPhotos(route.albumId);
  if (!app.rangeAnchor) {
    app.rangeAnchor = photoId;
    app.selection.add(photoId);
    render();
    showToast("已选定起点，请点击终点自动选择之间所有拍立得。", "success", "区间起点");
    return;
  }
  const startIndex = photos.findIndex((photo) => photo.id === app.rangeAnchor);
  const endIndex = photos.findIndex((photo) => photo.id === photoId);
  if (startIndex < 0 || endIndex < 0) {
    app.rangeAnchor = null;
    render();
    return;
  }
  const from = Math.min(startIndex, endIndex);
  const to = Math.max(startIndex, endIndex);
  for (let index = from; index <= to; index += 1) {
    app.selection.add(photos[index].id);
  }
  const count = to - from + 1;
  app.rangeAnchor = null;
  render();
  showToast(`已选择区间内的 ${count} 张拍立得。`, "success", "区间已选择");
}

function togglePhotoSelection(photoId) {
  if (app.selection.has(photoId)) app.selection.delete(photoId);
  else app.selection.add(photoId);
  const route = getRoute();
  if (route.name === "album") {
    const album = albumById(route.albumId);
    const photos = albumPhotos(album.id);
    const selectedCount = photos.filter((photo) => app.selection.has(photo.id)).length;
    render();
    if (selectedCount > 0) {
      // Keep the floating dock out of the way of focus when selecting.
      window.requestAnimationFrame(() => document.querySelector(".selection-dock")?.focus?.());
    }
  } else {
    render();
  }
}

function toggleSelectAll() {
  const route = getRoute();
  const photos = route.name === "album" ? albumPhotos(route.albumId) : [];
  const selectedCount = photos.filter((photo) => app.selection.has(photo.id)).length;
  if (selectedCount === photos.length) {
    app.selection.clear();
  } else {
    photos.forEach((photo) => app.selection.add(photo.id));
  }
  app.rangeAnchor = null;
  render();
}

document.addEventListener("click", async (event) => {
  const authModeButton = event.target.closest("[data-auth-mode]");
  if (authModeButton) {
    event.preventDefault();
    renderAuth(authModeButton.dataset.authMode);
    return;
  }

  const target = event.target.closest("[data-action]");
  if (target) {
    const action = target.dataset.action;
    const id = target.dataset.id || "";
    try {
      switch (action) {
        case "auth-mode":
          renderAuth(target.dataset.mode);
          break;
        case "fill-demo": {
          const form = document.querySelector("#auth-form");
          if (!form) break;
          form.querySelector('[name="email"]').value = "demo@lumen.app";
          form.querySelector('[name="password"]').value = "lumen123";
          form.querySelector('[name="password"]').focus();
          break;
        }
        case "toggle-password": {
          const input = target.closest(".input-shell")?.querySelector("input");
          if (!input) break;
          const showing = input.type === "text";
          input.type = showing ? "password" : "text";
          target.innerHTML = icon(showing ? "eye" : "eyeOff");
          target.setAttribute("aria-label", showing ? "显示密码" : "隐藏密码");
          break;
        }
        case "logout":
          await logoutFlow();
          break;
        case "toggle-user-menu": {
          const menu = target.closest(".avatar-menu");
          const willOpen = Boolean(menu && !menu.classList.contains("is-open"));
          closeUserMenus();
          if (willOpen) {
            menu.classList.add("is-open");
            target.setAttribute("aria-expanded", "true");
          }
          break;
        }
        case "close-user-menu":
          closeUserMenus();
          break;
        case "remove-avatar":
          await removeAvatarFlow();
          break;
        case "create-album":
          openAlbumModal();
          break;
        case "edit-album":
          openAlbumModal(albumById(id));
          break;
        case "open-album-color":
          openAlbumColorModal(albumById(id));
          break;
        case "album-color-preset":
          setAlbumColorControls(target.dataset.albumColorPreset);
          break;
        case "delete-album":
          await deleteAlbumFlow(id);
          break;
        case "open-upload": {
          const album = albumById(id);
          if (album) openUploadModal(album);
          break;
        }
        case "photo-card": {
          if (app.selectMode) handlePhotoBatchClick(id);
          else openPhotoEditor(id);
          break;
        }
        case "open-photo":
          openPhotoEditor(id);
          break;
        case "toggle-photo":
          event.stopPropagation();
          handlePhotoBatchClick(id);
          break;
        case "toggle-select-mode":
          app.selectMode = !app.selectMode;
          app.rangeSelectMode = false;
          app.rangeAnchor = null;
          if (!app.selectMode) app.selection.clear();
          render();
          break;
        case "select-all":
          toggleSelectAll();
          break;
        case "toggle-range-select":
          app.rangeSelectMode = !app.rangeSelectMode;
          app.rangeAnchor = null;
          render();
          break;
        case "clear-selection":
          app.selection.clear();
          app.rangeAnchor = null;
          render();
          break;
        case "open-move":
          openMoveModal();
          break;
        case "open-batch-edit":
          openBatchEditModal();
          break;
        case "batch-delete":
          await batchDeleteFlow();
          break;
        case "move-target":
          updateMoveTarget(id);
          break;
        case "set-album-cover":
          await setAlbumCoverFlow(id);
          break;
        case "set-album-cover-direct":
          await setAlbumCoverDirect(id);
          break;
        case "delete-photo":
          await deletePhotoFlow(id);
          break;
        case "close-modal":
          closeOverlay();
          break;
        case "open-sidebar":
          app.sidebarOpen = true;
          document.body.classList.add("sidebar-open");
          break;
        case "close-sidebar":
          app.sidebarOpen = false;
          document.body.classList.remove("sidebar-open");
          break;
        case "set-sort":
          app.sort = target.dataset.sort === "asc" ? "asc" : "desc";
          render();
          break;
        case "toggle-album-sort-dir":
          app.albumSortDir = app.albumSortDir === "asc" ? "desc" : "asc";
          persistAlbumSort();
          render();
          break;
        case "set-place-filter":
          app.placeFilter = target.dataset.place || "all";
          render();
          break;
        case "set-theme": {
          const theme = themeById(target.dataset.theme);
          app.theme = theme.id;
          try {
            window.localStorage.setItem(THEME_KEY, theme.id);
          } catch {
            /* storage can be unavailable */
          }
          applyTheme(theme.id);
          document.querySelectorAll('[data-action="set-theme"]').forEach((button) => {
            const active = button.dataset.theme === theme.id;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", String(active));
          });
          showToast(`已切换为「${theme.label}」整体配色。`, "success", "配色已切换");
          break;
        }
        case "set-album-view":
          app.albumView = target.dataset.view === "timeline" ? "timeline" : "grid";
          app.selection.clear();
          app.selectMode = false;
          render();
          break;
        case "set-album-timeline-sort":
          app.albumTimelineSort = target.dataset.sort === "asc" ? "asc" : "desc";
          render();
          break;
        case "crop-photo":
          await openImageEditor(id);
          break;
        case "close-image-editor":
          closeImageEditor();
          break;
        case "rotate-image":
          rotateImage(Number(target.dataset.angle));
          break;
        case "reset-fine-angle":
          resetFineAngle();
          break;
        case "crop-ratio":
          setImageCropRatio(target.dataset.ratio);
          break;
        case "reset-image-edit":
          resetImageEditor();
          break;
        case "save-image-edit":
          await saveEditedImage();
          break;
        case "choose-files":
          overlayRoot.querySelector("#upload-input")?.click();
          break;
        case "remove-upload":
          removeUploadFile(Number(target.dataset.index));
          break;
        default:
          break;
      }
    } catch (error) {
      showToast(error.message || "操作没有完成，请稍后再试。", "error");
    }
  }

  if (!event.target.closest(".avatar-menu")) closeUserMenus();

  if (document.body.classList.contains("sidebar-open")) {
    if (event.target.closest(".nav-link, .mini-album, .side-brand, .side-create")) {
      app.sidebarOpen = false;
      document.body.classList.remove("sidebar-open");
    }
  }

  if (event.target.classList.contains("modal-backdrop")) {
    closeOverlay();
  }
});

document.addEventListener("change", (event) => {
  if (event.target.matches('[data-action="toggle-show-values"]')) {
    app.showValues = Boolean(event.target.checked);
    try {
      window.localStorage.setItem(SHOW_VALUES_KEY, String(app.showValues));
    } catch {
      /* storage can be unavailable */
    }
    document.body.classList.toggle("hide-values", !app.showValues);
    document.querySelectorAll('[data-action="toggle-show-values"]').forEach((input) => {
      input.checked = app.showValues;
    });
    document.querySelectorAll(".avatar-menu__toggle-label").forEach((label) => {
      label.innerHTML = `${icon(app.showValues ? "eye" : "eyeOff")}<span>显示价值</span>`;
    });
    showToast(app.showValues ? "已显示拍立得价值信息。" : "已隐藏总价、相册总价与单价。", "success", "显示设置");
    return;
  }
  if (event.target.id === "avatar-upload") {
    const file = event.target.files?.[0];
    if (file) handleAvatarUpload(file);
    return;
  }
  if (event.target.id === "album-color-hex") {
    const color = normalizeHexColor(event.target.value) || document.querySelector("#album-color-value")?.value;
    if (color) setAlbumColorControls(color);
    return;
  }
  if (event.target.id === "album-color-picker") {
    setAlbumColorControls(event.target.value, { syncPicker: false });
    return;
  }
  if (event.target.id === "album-sort") {
    const option = albumSortOption(event.target.value);
    app.albumSort = option.id;
    app.albumSortDir = option.defaultDirection;
    persistAlbumSort();
    render();
    return;
  }
  if (event.target.id === "timeline-album") {
    app.timelineAlbum = event.target.value;
    render();
    return;
  }
  if (event.target.matches("[data-batch-toggle]")) {
    updateBatchEditState();
    const key = event.target.dataset.batchToggle;
    if (event.target.checked) {
      overlayRoot.querySelector(`[data-batch-input="${key}"]`)?.focus();
    }
  }
});

document.addEventListener("input", (event) => {
  if (event.target.id === "album-color-picker") {
    const color = normalizeHexColor(event.target.value);
    if (color) setAlbumColorControls(color, { syncPicker: false });
    return;
  }
  if (event.target.id === "album-color-hex") {
    const color = normalizeHexColor(event.target.value);
    if (color) setAlbumColorControls(color, { syncHex: false });
    return;
  }
  if (event.target.id === "album-density") {
    const total = app.albums.length;
    const columns = columnsForSliderValue(Number(event.target.value), total);
    app.albumColumns = columns;
    persistColumnPreference(ALBUM_COLUMNS_KEY, columns);
    updateAlbumGridPresentation(columns);
    return;
  }
  if (event.target.id === "photo-density") {
    const route = getRoute();
    if (route.name !== "album") return;
    const total = albumPhotos(route.albumId).length;
    const columns = columnsForSliderValue(Number(event.target.value), total);
    app.photoColumns = columns;
    persistColumnPreference(PHOTO_COLUMNS_KEY, columns);
    updatePhotoGridPresentation(columns);
    return;
  }
  if (event.target.id === "fine-angle" && imageEdit) {
    imageEdit.fineAngle = Number(event.target.value);
    const text = formatFineAngle(imageEdit.fineAngle);
    const output = imageEditorRoot.querySelector("#fine-angle-output");
    if (output) output.textContent = text;
    event.target.style.setProperty("--range-progress", `${fineAngleProgress(imageEdit.fineAngle)}%`);
    event.target.setAttribute("aria-valuetext", text);
    scheduleFineAngleLayout();
    return;
  }
  if (event.target.matches("[data-timeline-density]")) {
    const value = Math.min(Math.max(1, Number(event.target.value)), timelineSliderMax());
    const columns = Math.min(
      timelineColumnCompact(),
      Math.max(timelineColumnFloor(), timelineColumnCompact() - value + 1),
    );
    app.timelineColumns = columns;
    persistColumnPreference(TIMELINE_COLUMNS_KEY, columns);
    updateTimelineDensity(columns);
    return;
  }

  const input = event.target.closest("[data-count-input]");
  if (!input) return;
  const key = input.dataset.countInput;
  const max = Number(input.getAttribute("maxlength") || 0);
  const counter = overlayRoot.querySelector(`[data-count-for="${key}"]`);
  if (counter) counter.textContent = `${input.value.length} / ${max}`;
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (
    ![
      "auth-form",
      "album-form",
      "album-color-form",
      "account-profile-form",
      "account-password-form",
      "upload-form",
      "photo-form",
      "move-form",
      "batch-edit-form",
    ].includes(form.id)
  ) {
    return;
  }
  event.preventDefault();
  if (app.uploadBusy && form.id === "upload-form") return;

  if (form.id === "auth-form") {
    await handleAuthSubmit(form);
    return;
  }
  if (form.id === "album-form") {
    await handleAlbumSubmit(form);
    return;
  }
  if (form.id === "album-color-form") {
    await handleAlbumColorSubmit(form);
    return;
  }
  if (form.id === "account-profile-form") {
    await handleAccountProfileSubmit(form);
    return;
  }
  if (form.id === "account-password-form") {
    await handleAccountPasswordSubmit(form);
    return;
  }
  if (form.id === "upload-form") {
    const album = app.uploadAlbumId ? albumById(app.uploadAlbumId) : null;
    await handleUploadSubmit(form, album);
    return;
  }
  if (form.id === "photo-form") {
    await handlePhotoSubmit(form);
    return;
  }
  if (form.id === "move-form") {
    await handleMoveSubmit(form);
    return;
  }
  if (form.id === "batch-edit-form") {
    await handleBatchEditSubmit(form);
  }
});

window.addEventListener("pointermove", handleImagePointerMove, { passive: false });
window.addEventListener("pointerup", handleImagePointerUp);
window.addEventListener("pointercancel", handleImagePointerUp);

let previewViewportIsMobile = window.innerWidth <= 720;
let previewResizeTimer = null;
window.addEventListener("resize", () => {
  if (previewResizeTimer) window.clearTimeout(previewResizeTimer);
  previewResizeTimer = window.setTimeout(() => {
    previewResizeTimer = null;
    const isMobile = window.innerWidth <= 720;
    if (isMobile !== previewViewportIsMobile) {
      previewViewportIsMobile = isMobile;
      if (app.user) render();
    } else if (app.user) {
      updateTimelineLocationSummaries();
    }
  }, 180);
});

imageEditorRoot.addEventListener("click", (event) => {
  if (event.target.classList.contains("image-editor-backdrop")) closeImageEditor();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (confirmRoot.children.length) return;
  if (imageEditorRoot.children.length) {
    event.preventDefault();
    closeImageEditor();
    return;
  }
  if (overlayRoot.children.length) {
    event.preventDefault();
    closeOverlay();
    return;
  }
  if (document.querySelector(".avatar-menu.is-open")) {
    closeUserMenus();
    return;
  }
  if (document.body.classList.contains("sidebar-open")) {
    app.sidebarOpen = false;
    document.body.classList.remove("sidebar-open");
  }
});

window.addEventListener("hashchange", () => {
  const route = getRoute();
  app.selection.clear();
  app.selectMode = false;
  app.sidebarOpen = false;
  document.body.classList.remove("sidebar-open");
  closeImageEditor({ force: true });
  closeOverlay();
  if (route.name === "album" && !albumById(route.albumId)) {
    history.replaceState(null, "", "#/albums");
  }
  render();
  window.scrollTo({ top: 0, behavior: "auto" });
});

/* ==========================================================================
   Boot
   ========================================================================== */

async function init() {
  applyTheme();
  try {
    const result = await api("/api/state");
    if (!result.state) {
      renderAuth("login");
      return;
    }
    applyState(result.state);
    if (!location.hash || location.hash === "#") history.replaceState(null, "", "#/albums");
    render();
  } catch (error) {
    if (error.status === 401) {
      renderAuth("login");
    } else {
      appRoot.innerHTML = `<div class="boot-screen">
        <div class="boot-mark">${icon("alert")}</div>
        <p style="max-width:320px;text-align:center;line-height:1.8">${escapeHtml(
          error.message || "无法连接到光屿服务。",
        )}</p>
        <button class="btn btn--light btn--sm" type="button" id="retry-boot">重新加载</button>
      </div>`;
      document.querySelector("#retry-boot")?.addEventListener("click", () => location.reload());
    }
  }
}

init();
