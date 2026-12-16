import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  addPhotos,
  batchUpdatePhotos,
  createAlbum,
  createSession,
  createUser,
  deleteAlbum,
  deletePhotos,
  deleteSession,
  findUserByEmail,
  getAlbum,
  getPhoto,
  getSession,
  movePhotos,
  passwordMatches,
  publicState,
  removePhoto,
  replacePhotoImage,
  setAlbumCover,
  updateAlbum,
  updatePhoto,
  updateUserAvatar,
  updateUserPassword,
  updateUserProfile,
  userPhotos,
} from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const UPLOAD_DIR = path.join(ROOT, "data", "uploads");
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const SESSION_COOKIE = "lumen_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const MAX_PHOTO_BYTES = 16 * 1024 * 1024;
const MAX_BODY_BYTES = 140 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
};

function parseCookies(header = "") {
  const cookies = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function sessionCookie(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error instanceof HttpError ? error.status : 500;
  const message = status >= 500 ? "服务器暂时无法完成请求，请稍后再试" : error.message;
  if (status >= 500) console.error(error);
  sendJson(res, status, { error: message });
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > limit) {
      reject(new HttpError(413, "提交的内容过大，请减少文件数量后重试"));
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(new HttpError(413, "提交的内容过大，请减少文件数量后重试"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

async function readJson(req, limit) {
  const type = String(req.headers["content-type"] || "");
  if (!type.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "请求格式不正确");
  }
  const buffer = await readBody(req, limit);
  if (!buffer.length) return {};
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new HttpError(400, "请求内容不是有效的 JSON");
  }
}

function cleanText(value, { field, max, required = false }) {
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `请填写${field}`);
    return "";
  }
  if (typeof value !== "string") throw new HttpError(400, `${field}格式不正确`);
  const text = value.trim();
  if (required && !text) throw new HttpError(400, `请填写${field}`);
  if (text.length > max) throw new HttpError(400, `${field}不能超过 ${max} 个字符`);
  return text;
}

function cleanPrice(value, field = "价格") {
  if (value === undefined || value === null || value === "") return 0;
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, `${field}必须是有效金额`);
  if (price > 9_999_999) throw new HttpError(400, `${field}超出允许范围`);
  return Math.round(price * 100) / 100;
}

function cleanDate(value, field = "拍摄日期") {
  if (!value) throw new HttpError(400, `请填写${field}`);
  let date;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      throw new HttpError(400, `${field}格式不正确`);
    }
  } else {
    date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new HttpError(400, `${field}格式不正确`);
  }
  const year = date.getFullYear();
  if (year < 1900 || year > 2100) throw new HttpError(400, `${field}超出允许范围`);
  return `${year}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function cleanAlbumColor(value) {
  let hex = String(value || "").trim().replace(/^#/, "").toLowerCase();
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((char) => char + char)
      .join("");
  }
  if (!/^[0-9a-f]{6}$/.test(hex)) throw new HttpError(400, "请输入有效的颜色代码（例如 #C86543）");
  return `#${hex}`;
}

function currentUser(req) {
  const cookies = parseCookies(req.headers.cookie || "");
  const token = cookies[SESSION_COOKIE];
  const found = getSession(token);
  return found ? { ...found, token } : null;
}

function requireUser(req) {
  const found = currentUser(req);
  if (!found) throw new HttpError(401, "请先登录");
  return found;
}

function validateAlbumId(userId, albumId, { optional = false } = {}) {
  if (albumId === undefined || albumId === null || albumId === "") {
    if (optional) return null;
    throw new HttpError(400, "请选择相册");
  }
  if (typeof albumId !== "string") throw new HttpError(400, "相册参数不正确");
  const album = getAlbum(userId, albumId);
  if (!album) throw new HttpError(404, "找不到这个相册");
  return album.id;
}

function validatePhotoIds(value) {
  if (!Array.isArray(value) || value.length === 0) throw new HttpError(400, "请选择至少一张拍立得");
  if (value.length > 100) throw new HttpError(400, "一次最多操作 100 张拍立得");
  const ids = [...new Set(value.filter((id) => typeof id === "string" && id))];
  if (!ids.length) throw new HttpError(400, "请选择至少一张拍立得");
  return ids;
}

const LOGIN_WINDOW = 15 * 60 * 1000;
const LOGIN_LIMIT = 20;
const loginAttempts = new Map();

function loginKey(req) {
  return req.socket.remoteAddress || "local";
}

function checkLoginLimit(req) {
  const key = loginKey(req);
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < Date.now()) {
    loginAttempts.delete(key);
    return;
  }
  if (entry.count >= LOGIN_LIMIT) {
    throw new HttpError(429, "尝试次数过多，请稍后再试");
  }
}

function noteLoginFailure(req) {
  const key = loginKey(req);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW });
  } else {
    entry.count += 1;
  }
}

async function handleAuth(req, res, url) {
  if (url.pathname === "/api/auth/register" && req.method === "POST") {
    const body = await readJson(req);
    const name = cleanText(body.name, { field: "昵称", max: 24, required: true });
    if (name.length < 2) throw new HttpError(400, "昵称至少需要 2 个字符");
    const email = cleanText(body.email, { field: "邮箱", max: 120, required: true }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "请输入有效的邮箱地址");
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 6) throw new HttpError(400, "密码至少需要 6 个字符");
    if (password.length > 72) throw new HttpError(400, "密码不能超过 72 个字符");
    if (findUserByEmail(email)) throw new HttpError(409, "这个邮箱已经注册过了");
    const user = createUser({ name, email, password });
    const session = createSession(user.id);
    sendJson(res, 201, { state: publicState(user) }, { "Set-Cookie": sessionCookie(session.token) });
    return true;
  }

  if (url.pathname === "/api/auth/login" && req.method === "POST") {
    checkLoginLimit(req);
    const body = await readJson(req);
    const email = cleanText(body.email, { field: "邮箱", max: 120, required: true }).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const user = findUserByEmail(email);
    if (!user || !passwordMatches(user, password)) {
      noteLoginFailure(req);
      throw new HttpError(401, "邮箱或密码不正确");
    }
    loginAttempts.delete(loginKey(req));
    const session = createSession(user.id);
    sendJson(res, 200, { state: publicState(user) }, { "Set-Cookie": sessionCookie(session.token) });
    return true;
  }

  if (url.pathname === "/api/auth/logout" && req.method === "POST") {
    const found = currentUser(req);
    if (found) deleteSession(found.token);
    sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie() });
    return true;
  }

  if (url.pathname === "/api/state" && req.method === "GET") {
    const found = currentUser(req);
    sendJson(res, 200, { state: found ? publicState(found.user) : null });
    return true;
  }

  return false;
}

async function handleAccount(req, res, url) {
  if (url.pathname === "/api/account/profile" && req.method === "PATCH") {
    const { user } = requireUser(req);
    const body = await readJson(req);
    const name = cleanText(body.name, { field: "用户名", max: 24, required: true });
    if (name.length < 2) throw new HttpError(400, "用户名至少需要 2 个字符");
    const email = cleanText(body.email, { field: "邮箱", max: 120, required: true }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "请输入有效的邮箱地址");
    const existing = findUserByEmail(email);
    if (existing && existing.id !== user.id) throw new HttpError(409, "这个邮箱已经被其他账号绑定");
    updateUserProfile(user, { name, email });
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  if (url.pathname === "/api/account/password" && req.method === "PATCH") {
    const { user, token } = requireUser(req);
    const body = await readJson(req);
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    if (!passwordMatches(user, currentPassword)) throw new HttpError(400, "当前密码不正确");
    if (newPassword.length < 6) throw new HttpError(400, "新密码至少需要 6 个字符");
    if (newPassword.length > 72) throw new HttpError(400, "新密码不能超过 72 个字符");
    updateUserPassword(user, newPassword, token);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  if (url.pathname === "/api/account/avatar" && (req.method === "POST" || req.method === "DELETE")) {
    const { user } = requireUser(req);
    if (req.method === "DELETE") {
      removeAvatarFile(user.avatar, null);
      updateUserAvatar(user, null);
      sendJson(res, 200, { state: publicState(user) });
      return true;
    }
    const body = await readJson(req, 20 * 1024 * 1024);
    const { buffer, extension } = decodeImageData(body.dataUrl);
    if (buffer.length > 2 * 1024 * 1024) throw new HttpError(413, "头像图片不能超过 2 MB");
    const filename = `avatar-${user.id}-${randomUUID().slice(0, 10)}.${extension}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
    removeAvatarFile(user.avatar, filename);
    updateUserAvatar(user, `/uploads/${filename}`);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  return false;
}

function removeAvatarFile(previousAvatar, keepFilename) {
  if (typeof previousAvatar !== "string" || !previousAvatar.startsWith("/uploads/")) return;
  const filename = path.basename(previousAvatar);
  if (!filename || filename === keepFilename) return;
  const filePath = path.join(UPLOAD_DIR, filename);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (error) {
    console.warn("Could not remove previous avatar:", error.message);
  }
}

async function handleAlbums(req, res, url) {
  if (url.pathname === "/api/albums" && req.method === "POST") {
    const { user } = requireUser(req);
    const body = await readJson(req);
    const name = cleanText(body.name, { field: "相册名称", max: 40, required: true });
    const description = cleanText(body.description, { field: "相册简介", max: 500 });
    const color = body.color !== undefined ? cleanAlbumColor(body.color) : undefined;
    const album = createAlbum(user.id, { name, description, color });
    sendJson(res, 201, { album, state: publicState(user) });
    return true;
  }

  const coverMatch = url.pathname.match(/^\/api\/albums\/([^/]+)\/cover$/);
  if (coverMatch) {
    if (req.method !== "POST") throw new HttpError(405, "不支持这个操作");
    const { user } = requireUser(req);
    const album = getAlbum(user.id, decodeURIComponent(coverMatch[1]));
    if (!album) throw new HttpError(404, "找不到这个相册");
    const body = await readJson(req);
    const photoId = cleanText(body.photoId, { field: "封面拍立得", max: 80, required: true });
    const photo = getPhoto(user.id, photoId);
    if (!photo) throw new HttpError(404, "找不到这张拍立得");
    if (photo.albumId !== album.id) throw new HttpError(400, "只能选择这本相册中的拍立得作为封面");
    setAlbumCover(album, photo);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  const match = url.pathname.match(/^\/api\/albums\/([^/]+)$/);
  if (!match) return false;
  const { user } = requireUser(req);
  const album = getAlbum(user.id, decodeURIComponent(match[1]));
  if (!album) throw new HttpError(404, "找不到这个相册");

  if (req.method === "PATCH") {
    const body = await readJson(req);
    const fields = {};
    if (body.name !== undefined) {
      fields.name = cleanText(body.name, { field: "相册名称", max: 40, required: true });
    }
    if (body.description !== undefined) {
      fields.description = cleanText(body.description, { field: "相册简介", max: 500 });
    }
    if (body.color !== undefined) fields.color = cleanAlbumColor(body.color);
    updateAlbum(album, fields);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  if (req.method === "DELETE") {
    deleteAlbum(album);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  throw new HttpError(405, "不支持这个操作");
}

function decodeImageData(dataUrl) {
  if (typeof dataUrl !== "string") throw new HttpError(400, "图片数据不完整");
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) throw new HttpError(400, "仅支持 JPG、PNG 或 WebP 格式的图片");
  const mime = match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase();
  const extension = mime === "jpeg" ? "jpg" : mime;
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!buffer.length) throw new HttpError(400, "图片内容为空");
  if (buffer.length > MAX_PHOTO_BYTES) throw new HttpError(413, `单张图片不能超过 ${MAX_PHOTO_BYTES / 1024 / 1024} MB`);
  const signatures = {
    jpeg: buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    png: buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    webp: buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP",
  };
  if (!signatures[mime]) throw new HttpError(400, "图片文件似乎已损坏，请重新选择");
  return { buffer, extension };
}

async function handlePhotos(req, res, url) {
  if (url.pathname === "/api/photos" && req.method === "POST") {
    const { user } = requireUser(req);
    const body = await readJson(req, MAX_BODY_BYTES);
    const albumId = validateAlbumId(user.id, body.albumId, { optional: true });
    if (!Array.isArray(body.photos) || body.photos.length === 0) {
      throw new HttpError(400, "请选择要上传的拍立得");
    }
    if (body.photos.length > 12) throw new HttpError(400, "一次最多上传 12 张拍立得");
    const prepared = [];
    for (const item of body.photos) {
      const { buffer, extension } = decodeImageData(item.dataUrl);
      const title =
        cleanText(item.title, { field: "拍立得名称", max: 80 }) ||
        cleanText(item.name, { field: "文件名", max: 120 }).replace(/\.[^.]+$/, "") ||
        "未命名拍立得";
      const description = cleanText(item.description, { field: "拍立得简介", max: 600 });
      const location = cleanText(item.location, { field: "拍摄地点", max: 120 });
      const price = cleanPrice(item.price);
      const takenAt = cleanDate(item.takenAt || new Date());
      const width = Number(item.width);
      const height = Number(item.height);
      prepared.push({
        buffer,
        extension,
        title: title.slice(0, 80),
        description,
        location,
        price,
        takenAt,
        width: Number.isFinite(width) && width > 0 ? Math.min(Math.round(width), 12000) : null,
        height: Number.isFinite(height) && height > 0 ? Math.min(Math.round(height), 12000) : null,
      });
    }

    const written = [];
    try {
      for (const item of prepared) {
        const filename = `${randomUUID()}.${item.extension}`;
        const destination = path.join(UPLOAD_DIR, filename);
        fs.writeFileSync(destination, item.buffer, { mode: 0o600 });
        written.push(destination);
        item.src = `/uploads/${filename}`;
      }
      const created = addPhotos(user.id, albumId, prepared);
      sendJson(res, 201, { photos: created, state: publicState(user) });
    } catch (error) {
      for (const file of written) {
        try {
          fs.unlinkSync(file);
        } catch {
          /* best effort */
        }
      }
      throw error;
    }
    return true;
  }

  if (url.pathname === "/api/photos/batch-move" && req.method === "POST") {
    const { user } = requireUser(req);
    const body = await readJson(req);
    const photoIds = validatePhotoIds(body.ids);
    const targetAlbumId = validateAlbumId(user.id, body.albumId, { optional: true });
    const ownedIds = new Set(userPhotos(user.id).map((photo) => photo.id));
    if (photoIds.some((id) => !ownedIds.has(id))) throw new HttpError(404, "部分拍立得不存在");
    const moved = movePhotos(user.id, photoIds, targetAlbumId);
    sendJson(res, 200, { moved, state: publicState(user) });
    return true;
  }

  if (url.pathname === "/api/photos/batch-delete" && req.method === "POST") {
    const { user } = requireUser(req);
    const body = await readJson(req);
    const photoIds = validatePhotoIds(body.ids);
    const ownedIds = new Set(userPhotos(user.id).map((photo) => photo.id));
    if (photoIds.some((id) => !ownedIds.has(id))) throw new HttpError(404, "部分拍立得不存在");
    const deleted = deletePhotos(user.id, photoIds);
    sendJson(res, 200, { deleted, state: publicState(user) });
    return true;
  }

  if (url.pathname === "/api/photos/batch-update" && req.method === "POST") {
    const { user } = requireUser(req);
    const body = await readJson(req);
    const photoIds = validatePhotoIds(body.ids);
    const fields = {};
    if (body.price !== undefined) fields.price = cleanPrice(body.price);
    if (body.takenAt !== undefined) fields.takenAt = cleanDate(body.takenAt);
    if (body.location !== undefined) {
      fields.location = cleanText(body.location, { field: "拍摄地点", max: 120 });
    }
    if (!Object.keys(fields).length) {
      throw new HttpError(400, "请至少选择价格、拍摄日期或地点中的一项进行修改");
    }
    const ownedIds = new Set(userPhotos(user.id).map((photo) => photo.id));
    if (photoIds.some((id) => !ownedIds.has(id))) throw new HttpError(404, "部分拍立得不存在");
    const updated = batchUpdatePhotos(user.id, photoIds, fields);
    sendJson(res, 200, { updated, state: publicState(user) });
    return true;
  }

  const imageMatch = url.pathname.match(/^\/api\/photos\/([^/]+)\/image$/);
  if (imageMatch) {
    if (req.method !== "POST") throw new HttpError(405, "不支持这个操作");
    const { user } = requireUser(req);
    const photo = getPhoto(user.id, decodeURIComponent(imageMatch[1]));
    if (!photo) throw new HttpError(404, "找不到这张拍立得");
    const body = await readJson(req, 40 * 1024 * 1024);
    const { buffer, extension } = decodeImageData(body.dataUrl);
    const width = Number(body.width);
    const height = Number(body.height);
    if (!Number.isFinite(width) || width < 1 || width > 12000) {
      throw new HttpError(400, "图片宽度不正确");
    }
    if (!Number.isFinite(height) || height < 1 || height > 12000) {
      throw new HttpError(400, "图片高度不正确");
    }

    const filename = `${randomUUID()}.${extension}`;
    const destination = path.join(UPLOAD_DIR, filename);
    const previousSource = photo.src;
    fs.writeFileSync(destination, buffer, { mode: 0o600 });
    try {
      replacePhotoImage(photo, {
        src: `/uploads/${filename}`,
        width: Math.round(width),
        height: Math.round(height),
      });
    } catch (error) {
      try {
        fs.unlinkSync(destination);
      } catch {
        /* best effort */
      }
      throw error;
    }

    if (previousSource?.startsWith("/uploads/")) {
      const previousFile = path.join(UPLOAD_DIR, path.basename(previousSource));
      if (previousFile !== destination) {
        try {
          if (fs.existsSync(previousFile)) fs.unlinkSync(previousFile);
        } catch (error) {
          console.warn("Could not remove replaced upload:", error.message);
        }
      }
    }

    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  const match = url.pathname.match(/^\/api\/photos\/([^/]+)$/);
  if (!match) return false;
  const { user } = requireUser(req);
  const photo = getPhoto(user.id, decodeURIComponent(match[1]));
  if (!photo) throw new HttpError(404, "找不到这张拍立得");

  if (req.method === "PATCH") {
    const body = await readJson(req);
    const fields = {};
    if (body.title !== undefined) {
      fields.title = cleanText(body.title, { field: "拍立得名称", max: 80, required: true });
    }
    if (body.description !== undefined) {
      fields.description = cleanText(body.description, { field: "拍立得简介", max: 600 });
    }
    if (body.location !== undefined) {
      fields.location = cleanText(body.location, { field: "拍摄地点", max: 120 });
    }
    if (body.price !== undefined) fields.price = cleanPrice(body.price);
    if (body.takenAt !== undefined) fields.takenAt = cleanDate(body.takenAt);
    if (body.albumId !== undefined) {
      fields.albumId = validateAlbumId(user.id, body.albumId, { optional: true });
    }
    updatePhoto(photo, fields);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  if (req.method === "DELETE") {
    removePhoto(photo);
    sendJson(res, 200, { state: publicState(user) });
    return true;
  }

  throw new HttpError(405, "不支持这个操作");
}

async function handleApi(req, res, url) {
  if (url.pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, { ok: true, service: "lumen-gallery" });
    return;
  }
  if (await handleAuth(req, res, url)) return;
  if (await handleAccount(req, res, url)) return;
  if (await handleAlbums(req, res, url)) return;
  if (await handlePhotos(req, res, url)) return;
  throw new HttpError(404, "接口不存在");
}

function safeStaticPath(root, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const relative = decoded.replace(/^\/+/, "");
  const fullPath = path.resolve(root, relative);
  const rootWithSeparator = path.resolve(root) + path.sep;
  if (fullPath !== path.resolve(root) && !fullPath.startsWith(rootWithSeparator)) return null;
  return fullPath;
}

function serveFile(req, res, filePath, cacheControl = "public, max-age=3600") {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const extension = path.extname(filePath).toLowerCase();
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": cacheControl,
    "Last-Modified": stat.mtime.toUTCString(),
  };
  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  fs.createReadStream(filePath)
    .on("error", () => {
      if (!res.headersSent) sendError(res, new HttpError(500, "无法读取文件"));
      else res.destroy();
    })
    .pipe(res);
  return true;
}

function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendError(res, new HttpError(405, "不支持这个操作"));
    return;
  }
  const pathname = url.pathname;
  if (pathname.startsWith("/uploads/")) {
    if (!currentUser(req)) {
      sendError(res, new HttpError(401, "请先登录后查看拍立得"));
      return;
    }
    const filename = path.basename(pathname);
    if (!filename || filename !== pathname.slice("/uploads/".length)) {
      sendError(res, new HttpError(404, "文件不存在"));
      return;
    }
    const filePath = path.join(UPLOAD_DIR, filename);
    if (serveFile(req, res, filePath, "public, max-age=31536000, immutable")) return;
    sendError(res, new HttpError(404, "文件不存在"));
    return;
  }

  if (pathname.startsWith("/api/")) {
    sendError(res, new HttpError(404, "接口不存在"));
    return;
  }

  if (pathname === "/" || pathname === "/index.html") {
    serveFile(req, res, path.join(PUBLIC_DIR, "index.html"), "no-cache");
    return;
  }

  if (pathname.startsWith("/assets/") || pathname.startsWith("/css/") || pathname.startsWith("/js/") || pathname === "/favicon.svg") {
    const filePath = safeStaticPath(PUBLIC_DIR, pathname);
    if (filePath && serveFile(req, res, filePath, pathname.startsWith("/assets/seed/") ? "public, max-age=86400" : "no-cache")) return;
    sendError(res, new HttpError(404, "文件不存在"));
    return;
  }

  // SPA fallback for direct links such as /albums.
  if ((req.headers.accept || "").includes("text/html")) {
    serveFile(req, res, path.join(PUBLIC_DIR, "index.html"), "no-cache");
    return;
  }
  sendError(res, new HttpError(404, "页面不存在"));
}

const server = http.createServer(async (req, res) => {
  const startedAt = performance.now();
  let url;
  try {
    url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  } catch {
    sendError(res, new HttpError(400, "请求地址不正确"));
    return;
  }

  res.on("finish", () => {
    const ms = Math.round(performance.now() - startedAt);
    if (url.pathname.startsWith("/api/")) {
      console.log(`${req.method} ${url.pathname} ${res.statusCode} ${ms}ms`);
    }
  });

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url);
    }
  } catch (error) {
    if (!res.headersSent) {
      sendError(res, error);
    } else {
      res.destroy();
    }
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Start with PORT=4174 npm start to use another port.`);
    process.exit(1);
  }
  console.error(error);
  process.exit(1);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});

server.listen(PORT, HOST, () => {
  console.log(`Lumen Gallery running at http://${HOST}:${PORT}`);
  console.log("Demo account: demo@lumen.app / lumen123");
});
