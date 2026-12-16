import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
export const DATA_DIR = path.join(ROOT, "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const DB_PATH = path.join(DATA_DIR, "lumen-db.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const SESSION_TTL = 1000 * 60 * 60 * 24 * 30;

export const ALBUM_COLOR_VALUES = [
  "#ff4d6d",
  "#ff8c1a",
  "#ffd60a",
  "#a3e635",
  "#2dd4bf",
  "#38bdf8",
  "#a855f7",
  "#ff5fc8",
];

const LEGACY_ALBUM_COLOR_VALUES = new Map([
  ["#c86543", "#ff4d6d"],
  ["#c79a4a", "#ff8c1a"],
  ["#7f916b", "#a3e635"],
  ["#5f9c95", "#2dd4bf"],
  ["#6f88ad", "#38bdf8"],
  ["#8c78a8", "#a855f7"],
  ["#b56f7d", "#ff5fc8"],
  ["#8b867d", "#ffd60a"],
]);

function isAlbumColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""));
}

function createSeedDb() {
  const salt = randomBytes(16).toString("hex");
  const passwordHash = scryptSync("lumen123", salt, 64).toString("hex");
  const now = new Date().toISOString();
  const demoId = "u_demo";
  const albums = [
    {
      id: "a_north",
      userId: demoId,
      name: "北境回声",
      description: "穿过雾与雪的七天，风声比语言更清晰。",
      color: "#38bdf8",
      createdAt: "2026-10-03T09:00:00+08:00",
      updatedAt: "2026-10-07T20:10:00+08:00",
    },
    {
      id: "a_coast",
      userId: demoId,
      name: "海岸线以南",
      description: "潮汐退去以后，光留在了沙滩上。",
      color: "#ff4d6d",
      createdAt: "2026-11-21T15:20:00+08:00",
      updatedAt: "2026-11-24T18:30:00+08:00",
    },
    {
      id: "a_road",
      userId: demoId,
      name: "在路上的光",
      description: "没有目的地的公路旅行，窗外一直有风。",
      color: "#ff8c1a",
      createdAt: "2026-09-17T08:45:00+08:00",
      updatedAt: "2026-09-21T21:15:00+08:00",
    },
    {
      id: "a_night",
      userId: demoId,
      name: "夜行手记",
      description: "霓虹、雨水的反光，还有凌晨两点的城市。",
      color: "#a855f7",
      createdAt: "2026-07-11T19:10:00+08:00",
      updatedAt: "2026-08-04T23:50:00+08:00",
    },
  ];

  const rawPhotos = [
    {
      albumId: "a_coast",
      file: "dawn.jpg",
      title: "日出之前",
      description: "海平面仍在等待，天空先亮了起来。",
      price: 880,
      takenAt: "2026-11-23T06:12:00+08:00",
      width: 1200,
      height: 1500,
    },
    {
      albumId: "a_coast",
      file: "wave.jpg",
      title: "潮汐练习",
      description: "浪一遍遍靠近，又一遍遍退后。",
      price: 650,
      takenAt: "2026-11-23T07:18:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_coast",
      file: "coast.jpg",
      title: "南岸黄昏",
      description: "太阳落在海面上，像一枚缓慢融化的硬币。",
      price: 520,
      takenAt: "2026-11-22T17:42:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_north",
      file: "snow.jpg",
      title: "雪线之上",
      description: "清晨六点，第一束光越过山脊。",
      price: 760,
      takenAt: "2026-10-06T06:48:00+08:00",
      width: 1600,
      height: 1200,
    },
    {
      albumId: "a_north",
      file: "alpine.jpg",
      title: "群山无言",
      description: "在雾散之前，山只剩下深浅不一的轮廓。",
      price: 960,
      takenAt: "2026-10-05T15:10:00+08:00",
      width: 1600,
      height: 1200,
    },
    {
      albumId: "a_north",
      file: "forest.jpg",
      title: "林间来信",
      description: "光穿过针叶林，在地上写下很短的句子。",
      price: 480,
      takenAt: "2026-10-04T09:30:00+08:00",
      width: 1200,
      height: 1500,
    },
    {
      albumId: "a_road",
      file: "road.jpg",
      title: "公路尽头",
      description: "路一直向前，黄昏把一切都染成蜜色。",
      price: 580,
      takenAt: "2026-09-18T17:25:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_road",
      file: "meadow.jpg",
      title: "风经过麦田",
      description: "草叶低下去的方向，就是风的方向。",
      price: 320,
      takenAt: "2026-09-19T10:05:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_road",
      file: "lake.jpg",
      title: "湖面微光",
      description: "在水边站了很久，直到山影变成一种蓝。",
      price: 680,
      takenAt: "2026-09-20T06:32:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_night",
      file: "city.jpg",
      title: "雨夜霓虹",
      description: "城市在雨里失焦，只剩下一粒粒暖光。",
      price: 450,
      takenAt: "2026-08-02T22:40:00+08:00",
      width: 1200,
      height: 1500,
    },
    {
      albumId: "a_night",
      file: "bloom.jpg",
      title: "午夜花园",
      description: "有人把春天留在了深夜的窗台上。",
      price: 390,
      takenAt: "2026-08-03T16:12:00+08:00",
      width: 1600,
      height: 1100,
    },
    {
      albumId: "a_night",
      file: "dunes.jpg",
      title: "风蚀之地",
      description: "沙丘的褶皱，是时间留下的手稿。",
      price: 720,
      takenAt: "2026-07-12T18:05:00+08:00",
      width: 1600,
      height: 1200,
    },
  ];

  const photos = rawPhotos.map((photo, index) => ({
    id: `p_seed_${String(index + 1).padStart(2, "0")}`,
    userId: demoId,
    albumId: photo.albumId,
    title: photo.title,
    description: photo.description,
    price: photo.price,
    takenAt: photo.takenAt.slice(0, 10),
    src: `/assets/seed/${photo.file}`,
    width: photo.width,
    height: photo.height,
    createdAt: photo.takenAt,
    updatedAt: photo.takenAt,
  }));

  return {
    version: 1,
    users: [
      {
        id: demoId,
        name: "林见光",
        email: "demo@lumen.app",
        password: { salt, hash: passwordHash },
        createdAt: "2026-07-01T10:00:00+08:00",
      },
    ],
    sessions: [],
    albums,
    photos,
    meta: { seededAt: now },
  };
}

function toLocalDateString(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function normalizePhotoDates(database) {
  let changed = 0;
  for (const photo of database.photos) {
    const dateOnly = toLocalDateString(photo.takenAt);
    if (dateOnly && photo.takenAt !== dateOnly) {
      photo.takenAt = dateOnly;
      changed += 1;
    }
  }
  return changed;
}

function normalizeAlbumColors(database) {
  const counts = new Map();
  let changed = 0;
  for (const album of database.albums) {
    const index = counts.get(album.userId) || 0;
    const legacy = LEGACY_ALBUM_COLOR_VALUES.get(String(album.color || "").toLowerCase());
    if (legacy) {
      album.color = legacy;
      changed += 1;
    } else if (!isAlbumColor(album.color)) {
      album.color = ALBUM_COLOR_VALUES[index % ALBUM_COLOR_VALUES.length];
      changed += 1;
    }
    counts.set(album.userId, index + 1);
  }
  return changed;
}

function loadDb() {
  if (!fs.existsSync(DB_PATH)) {
    const seeded = createSeedDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(seeded, null, 2), "utf8");
    return seeded;
  }
  try {
    const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    if (!Array.isArray(db.users) || !Array.isArray(db.albums) || !Array.isArray(db.photos)) {
      throw new Error("Unexpected database shape");
    }
    db.sessions = Array.isArray(db.sessions) ? db.sessions : [];
    const dateMigrated = normalizePhotoDates(db);
    const colorMigrated = normalizeAlbumColors(db);
    if (dateMigrated || colorMigrated) {
      const backup = `${DB_PATH}.before-data-migration-${Date.now()}`;
      fs.writeFileSync(backup, fs.readFileSync(DB_PATH, "utf8"), "utf8");
      fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf8");
      console.log(
        `Data migration: ${dateMigrated} photo dates normalized, ${colorMigrated} album colors assigned. Backup: ${backup}`,
      );
    }
    return db;
  } catch (error) {
    const backup = `${DB_PATH}.broken-${Date.now()}`;
    fs.copyFileSync(DB_PATH, backup);
    const seeded = createSeedDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(seeded, null, 2), "utf8");
    console.error(`Database could not be read (${error.message}). A backup was saved to ${backup}.`);
    return seeded;
  }
}

const db = loadDb();

export function persist() {
  const temp = path.join(DATA_DIR, `.lumen-db-${process.pid}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(temp, DB_PATH);
}

export function pruneSessions() {
  const now = Date.now();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((session) => new Date(session.expiresAt).getTime() > now);
  if (db.sessions.length !== before) persist();
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(password, salt, 64).toString("hex") };
}

export function passwordMatches(user, password) {
  if (!user?.password?.salt || !user?.password?.hash) return false;
  const attempted = scryptSync(password, user.password.salt, 64);
  const stored = Buffer.from(user.password.hash, "hex");
  return attempted.length === stored.length && timingSafeEqual(attempted, stored);
}

export function findUserByEmail(email) {
  return db.users.find((user) => user.email.toLowerCase() === email.toLowerCase());
}

export function createUser({ name, email, password }) {
  const now = new Date().toISOString();
  const user = {
    id: `u_${randomUUID().slice(0, 12)}`,
    name,
    email,
    password: hashPassword(password),
    createdAt: now,
  };
  db.users.push(user);
  persist();
  return user;
}

export function updateUserProfile(user, { name, email }) {
  if (name !== undefined) user.name = name;
  if (email !== undefined) user.email = email;
  user.updatedAt = new Date().toISOString();
  persist();
  return user;
}

export function updateUserPassword(user, password, keepSessionToken) {
  user.password = hashPassword(password);
  user.updatedAt = new Date().toISOString();
  db.sessions = db.sessions.filter((session) => session.userId !== user.id || session.token === keepSessionToken);
  persist();
  return user;
}

export function updateUserAvatar(user, avatar) {
  user.avatar = avatar;
  user.updatedAt = new Date().toISOString();
  persist();
  return user;
}

export function createSession(userId) {
  pruneSessions();
  const token = randomBytes(32).toString("base64url");
  const session = {
    token,
    userId,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + SESSION_TTL).toISOString(),
  };
  db.sessions.push(session);
  persist();
  return session;
}

export function getSession(token) {
  if (!token) return null;
  const session = db.sessions.find((entry) => entry.token === token);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    db.sessions = db.sessions.filter((entry) => entry.token !== token);
    persist();
    return null;
  }
  const user = db.users.find((entry) => entry.id === session.userId);
  return user ? { session, user } : null;
}

export function deleteSession(token) {
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((entry) => entry.token !== token);
  if (db.sessions.length !== before) persist();
}

export function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatar: user.avatar || null,
    createdAt: user.createdAt,
    initial: user.name.trim().slice(0, 1).toUpperCase(),
  };
}

export function userAlbums(userId) {
  return db.albums
    .filter((album) => album.userId === userId)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

export function userPhotos(userId) {
  return db.photos
    .filter((photo) => photo.userId === userId)
    .sort((a, b) => new Date(b.takenAt) - new Date(a.takenAt));
}

export function getAlbum(userId, albumId) {
  return db.albums.find((album) => album.id === albumId && album.userId === userId);
}

export function createAlbum(userId, { name, description, color }) {
  const now = new Date().toISOString();
  const albumCount = db.albums.filter((album) => album.userId === userId).length;
  const albumColor = isAlbumColor(color)
    ? String(color).toLowerCase()
    : ALBUM_COLOR_VALUES[albumCount % ALBUM_COLOR_VALUES.length];
  const album = {
    id: `a_${randomUUID().slice(0, 12)}`,
    userId,
    name,
    description: description || "",
    color: albumColor,
    coverPhotoId: null,
    createdAt: now,
    updatedAt: now,
  };
  db.albums.push(album);
  persist();
  return album;
}

export function updateAlbum(album, fields) {
  if (fields.name !== undefined) album.name = fields.name;
  if (fields.description !== undefined) album.description = fields.description;
  if (fields.color !== undefined) album.color = fields.color;
  album.updatedAt = new Date().toISOString();
  persist();
  return album;
}

export function deleteAlbum(album) {
  db.albums = db.albums.filter((entry) => entry.id !== album.id);
  for (const photo of db.photos) {
    if (photo.userId === album.userId && photo.albumId === album.id) photo.albumId = null;
  }
  persist();
}

export function setAlbumCover(album, photo) {
  album.coverPhotoId = photo.id;
  album.updatedAt = new Date().toISOString();
  persist();
  return album;
}

function clearCoverReference(photoId) {
  for (const album of db.albums) {
    if (album.coverPhotoId === photoId) album.coverPhotoId = null;
  }
}

export function addPhotos(userId, albumId, preparedPhotos) {
  const now = new Date().toISOString();
  const created = preparedPhotos.map((photo) => ({
    id: `p_${randomUUID().slice(0, 12)}`,
    userId,
    albumId: albumId || null,
    title: photo.title,
    description: photo.description || "",
    location: photo.location || "",
    price: photo.price,
    takenAt: photo.takenAt,
    src: photo.src,
    width: photo.width,
    height: photo.height,
    createdAt: now,
    updatedAt: now,
  }));
  db.photos.push(...created);
  touchAlbum(albumId);
  persist();
  return created;
}

export function getPhoto(userId, photoId) {
  return db.photos.find((photo) => photo.id === photoId && photo.userId === userId);
}

export function updatePhoto(photo, fields) {
  const previousAlbum = photo.albumId;
  for (const key of ["title", "description", "price", "takenAt", "albumId", "location"]) {
    if (fields[key] !== undefined) photo[key] = fields[key];
  }
  photo.updatedAt = new Date().toISOString();
  if (previousAlbum && previousAlbum !== photo.albumId) {
    clearCoverReference(photo.id);
    touchAlbum(previousAlbum);
  }
  touchAlbum(photo.albumId);
  persist();
  return photo;
}

export function replacePhotoImage(photo, fields) {
  photo.src = fields.src;
  photo.width = fields.width;
  photo.height = fields.height;
  photo.updatedAt = new Date().toISOString();
  touchAlbum(photo.albumId, false);
  persist();
  return photo;
}

export function removePhoto(photo) {
  clearCoverReference(photo.id);
  db.photos = db.photos.filter((entry) => entry.id !== photo.id);
  if (photo.src?.startsWith("/uploads/")) {
    const filename = path.basename(photo.src);
    const filePath = path.join(UPLOAD_DIR, filename);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (error) {
      console.warn("Could not remove upload:", error.message);
    }
  }
  touchAlbum(photo.albumId);
  persist();
}

export function batchUpdatePhotos(userId, photoIds, fields) {
  const ids = new Set(photoIds);
  const now = new Date().toISOString();
  const affectedAlbums = new Set();
  let updated = 0;
  for (const photo of db.photos) {
    if (photo.userId !== userId || !ids.has(photo.id)) continue;
    if (fields.price !== undefined) photo.price = fields.price;
    if (fields.takenAt !== undefined) photo.takenAt = fields.takenAt;
    if (fields.location !== undefined) photo.location = fields.location;
    photo.updatedAt = now;
    if (photo.albumId) affectedAlbums.add(photo.albumId);
    updated += 1;
  }
  for (const albumId of affectedAlbums) touchAlbum(albumId, false);
  persist();
  return updated;
}

export function movePhotos(userId, photoIds, targetAlbumId) {
  const ids = new Set(photoIds);
  let moved = 0;
  const previousAlbums = new Set();
  for (const photo of db.photos) {
    if (photo.userId === userId && ids.has(photo.id)) {
      if (photo.albumId) previousAlbums.add(photo.albumId);
      if (photo.albumId && photo.albumId !== (targetAlbumId || null)) clearCoverReference(photo.id);
      photo.albumId = targetAlbumId || null;
      photo.updatedAt = new Date().toISOString();
      moved += 1;
    }
  }
  for (const albumId of previousAlbums) touchAlbum(albumId, false);
  touchAlbum(targetAlbumId, false);
  persist();
  return moved;
}

export function deletePhotos(userId, photoIds) {
  const ids = new Set(photoIds);
  const targets = db.photos.filter((photo) => photo.userId === userId && ids.has(photo.id));
  for (const photo of targets) removePhoto(photo);
  return targets.length;
}

export function touchAlbum(albumId, save = true) {
  if (!albumId) return;
  const album = db.albums.find((entry) => entry.id === albumId);
  if (album) album.updatedAt = new Date().toISOString();
  if (save) persist();
}

export function publicState(user) {
  const albums = userAlbums(user.id);
  const photos = userPhotos(user.id);
  const photosByAlbum = new Map();
  for (const photo of photos) {
    if (!photo.albumId) continue;
    if (!photosByAlbum.has(photo.albumId)) photosByAlbum.set(photo.albumId, []);
    photosByAlbum.get(photo.albumId).push(photo);
  }

  const publicAlbums = albums.map((album) => {
    const albumPhotos = photosByAlbum.get(album.id) || [];
    const totalCents = albumPhotos.reduce((sum, photo) => sum + Math.round(Number(photo.price) * 100), 0);
    const chronological = [...albumPhotos].sort((a, b) => new Date(a.takenAt) - new Date(b.takenAt));
    const selectedCover = album.coverPhotoId
      ? albumPhotos.find((photo) => photo.id === album.coverPhotoId)
      : null;
    const coverPhoto = selectedCover || albumPhotos[0] || null;
    return {
      id: album.id,
      name: album.name,
      description: album.description,
      color: album.color,
      createdAt: album.createdAt,
      updatedAt: album.updatedAt,
      photoCount: albumPhotos.length,
      totalPrice: totalCents / 100,
      cover: coverPhoto?.src || null,
      coverPhotoId: coverPhoto?.id || null,
      firstTakenAt: chronological[0]?.takenAt || null,
      lastTakenAt: chronological[chronological.length - 1]?.takenAt || null,
    };
  });

  return {
    user: publicUser(user),
    albums: publicAlbums,
    photos: photos.map((photo) => ({
      id: photo.id,
      albumId: photo.albumId,
      title: photo.title,
      description: photo.description,
      location: photo.location || "",
      price: photo.price,
      takenAt: photo.takenAt,
      src: photo.src,
      width: photo.width,
      height: photo.height,
      createdAt: photo.createdAt,
      updatedAt: photo.updatedAt,
    })),
  };
}

export function rawDb() {
  return db;
}
