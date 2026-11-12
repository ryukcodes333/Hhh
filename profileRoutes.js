'use strict';
// portal/profileRoutes.js - cover / avatar / frame / name colour for the dashboard (Express).
// Needs the profile snippet pasted into portal/db.js (getProfileMeta, setProfileImage, setProfileFrame, getProfileImage).
// The name colour is saved and read straight in Mongo, so portal/db.js needs no changes for it.
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const mongoose = require('mongoose');

const FRAMES = path.join(__dirname, 'public', 'frames');   // list.json (or names.txt), optional levels.json
const MAX = 1024 * 1024;                                   // 1 MB for cover and avatar
const IMG = /\.(png|webp|jpe?g|gif|avif|svg)$/i;
const base = f => String(f).replace(/\.[^.]+$/, '');
const digits = v => String(v || '').replace(/\D/g, '');
const sniff = b => {                                       // trust the bytes, not the header
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
};

// ---- name colour: saved and read straight in Mongo ----
const profileCol = () => mongoose.connection.collection('bk_profile');
async function setNameColor(phone, color) {
  await profileCol().updateOne(
    { _id: digits(phone) },
    { $set: { nameColor: color || null, updatedAt: Date.now() } },
    { upsert: true }
  );
}
async function getNameColor(phone) {
  const d = await profileCol().findOne({ _id: digits(phone) }, { projection: { nameColor: 1 } });
  return d && typeof d.nameColor === 'string' ? d.nameColor : null;
}

// true if the image bytes are an animation (APNG, animated GIF, animated WebP)
function isAnimatedBuffer(buf) {
  if (!buf || buf.length < 16) return false;
  const head = buf.slice(0, 12);
  if (head[0] === 0x89 && head.toString('ascii', 1, 4) === 'PNG') {
    const actl = buf.indexOf('acTL');
    const idat = buf.indexOf('IDAT');
    return actl !== -1 && (idat === -1 || actl < idat);
  }
  if (head.toString('ascii', 0, 3) === 'GIF') {
    let n = 0, i = 0;
    const gce = Buffer.from([0x21, 0xF9, 0x04]);
    while ((i = buf.indexOf(gce, i)) !== -1) { n++; i += 3; if (n > 1) return true; }
    return false;
  }
  if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') {
    return buf.indexOf('ANIM') !== -1 || buf.indexOf('ANMF') !== -1;
  }
  return false;
}

let cache = null;
async function frameList(req) {
  if (cache && Date.now() - cache.t < 60000) return cache;
  const readText = async name => {
    try { return fs.readFileSync(path.join(FRAMES, name), 'utf8'); } catch {}
    try { const r = await fetch(`${req.protocol}://${req.get('host')}/frames/${name}`); if (r.ok) return await r.text(); } catch {}
    return null;
  };
  let list = [];
  const j = await readText('list.json');
  if (j) { try { list = JSON.parse(j); } catch {} }
  if (!Array.isArray(list) || !list.length) { const t = await readText('names.txt'); list = t ? t.replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()) : []; }
  list = list.filter(f => typeof f === 'string' && IMG.test(f));
  let levels = {};
  const l = await readText('levels.json');
  if (l) { try { levels = Object.fromEntries(Object.entries(JSON.parse(l)).map(([k, v]) => [k.toLowerCase(), Number(v) || 1])); } catch {} }
  const out = { t: Date.now(), list, levels };
  if (list.length) cache = out;
  return out;
}

// ---- animated or static? (checked from the file itself, remembered after the first check) ----
const kindCache = new Map();   // file name -> true (animated) / false (static)
async function isAnimated(req, file) {   // true / false, or null if the file could not be read
  if (kindCache.has(file)) return kindCache.get(file);
  let buf = null;
  try { buf = fs.readFileSync(path.join(FRAMES, file)); } catch {}
  if (!buf) {
    try {
      const r = await fetch(`${req.protocol}://${req.get('host')}/frames/${encodeURIComponent(file)}`);
      if (r.ok) buf = Buffer.from(await r.arrayBuffer());
    } catch {}
  }
  if (!buf) { console.warn('[frames] could not read', file, '- treated as animated (staff only)'); return null; }
  const a = isAnimatedBuffer(buf);
  kindCache.set(file, a);
  return a;
}
// unknown counts as animated, so a frame we cannot check never slips through
const needsStaff = async (req, file) => (await isAnimated(req, file)) !== false;

// ---- is this person staff? any one of these is enough ----
async function staffOk(db, phone) {
  const p = digits(phone);
  try {
    // 1) the owner number set on this web service
    const owner = digits(process.env.OWNER_NUMBER || process.env.OWNER);
    if (owner && p === owner) { console.log('[staff]', p, 'ok: owner number'); return true; }
    // 2) the role badge (set by the bot's .role and .mods)
    const u = await db.getUser(p);
    const role = String((u && u.role) || '').toLowerCase();
    if (['owner', 'guardian', 'mod'].includes(role)) { console.log('[staff]', p, 'ok: role', role); return true; }
    // 3) the shared staff list in Mongo
    if (typeof db.isStaff === 'function' && await db.isStaff(p)) { console.log('[staff]', p, 'ok: staff list'); return true; }
    // 4) read the staff list straight from Mongo
    const d = await mongoose.connection.collection('bk_meta').findOne({ _id: 'world' });
    if (d && d.data && d.data.staff && d.data.staff[p]) { console.log('[staff]', p, 'ok: bk_meta'); return true; }
    console.log('[staff]', p, 'NOT staff. role in database =', role || '(none)', '| OWNER_NUMBER set =', !!owner);
  } catch (e) { console.error('[staff] check failed:', e.message); }
  return false;
}

// extra fields for /api/dashboard
async function profileExtras(db, req, phone, doc) {
  const bk = doc.bk || {};
  const meta = await db.getProfileMeta(phone);
  const img = k => (meta && meta[k] && meta[k].v ? `/api/profile-img?kind=${k}&v=${meta[k].v}` : null);
  const L = doc.level || 1, X = doc.xp || 0;
  const rank = 1 + await db.User.countDocuments({ jid: { $type: 'string' }, $or: [{ level: { $gt: L } }, { level: L, xp: { $gt: X } }] });
  let guild = null;
  if (bk.guild) { const g = await mongoose.connection.collection('bk_guilds').findOne({ _id: bk.guild }); guild = (g && g.data && g.data.name) || null; }
  const staff = await staffOk(db, phone);
  let frame = meta && meta.frame !== undefined ? meta.frame : (bk.frame || null);
  let frameUrl = null;
  if (frame) {
    const f = (meta && meta.frameFile) || (await frameList(req)).list.find(x => base(x).toLowerCase() === String(frame).toLowerCase());
    if (f) {
      // an animated frame only shows while the person is still staff
      if ((await needsStaff(req, f)) && !staff) frame = null;
      else frameUrl = '/frames/' + encodeURIComponent(f);
    }
  }
  // the name colour is a staff perk: it stops showing if the person is no longer staff
  const nameColor = staff ? await getNameColor(phone) : null;
  const stardust = (bk.stardust || 0) + Object.values(bk.dust || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return {
    cover: img('cover'),                       // null -> page uses the default bg.jpg
    avatar: img('avatar') || img('waAvatar'),  // uploaded one wins, else the WhatsApp photo the bot saved
    frame, frameUrl, nameColor,
    title: bk.title || null, rank, xpNeeded: L * 120,   // L * 120 = core.need() in the bot
    cards: (bk.cards || []).length, guild, stardust,
  };
}

function mountProfile(app, { db, requireSession }) {
  // Defence in depth only (the session cookie is SameSite=Lax, so other sites cannot send it on a POST anyway).
  const sameOrigin = (req, res, next) => {
    const blocked = () => res.status(403).json({ error: 'Blocked.' });
    const site = req.headers['sec-fetch-site'];
    if (site) return site === 'cross-site' ? blocked() : next();
    const o = req.headers.origin;
    if (!o) return next();
    try {
      const h = new URL(o).host.toLowerCase();
      const allowed = [req.get('host'), req.headers['x-forwarded-host'], ...String(process.env.PORTAL_ORIGINS || '').split(',')]
        .map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
      if (allowed.includes(h)) return next();
    } catch {}
    return blocked();
  };
  const rawImg = express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], limit: MAX });

  // GET /api/profile/frames  ->  { static: [...], animated: [...], staff: true/false }   (must stay above the :kind route)
  app.get('/api/profile/frames', requireSession, async (req, res) => {
    try {
      const phone = req.sessionUser.phone;
      const { list, levels } = await frameList(req);
      const out = { static: [], animated: [], staff: await staffOk(db, phone) };
      for (const f of list) {
        const name = base(f).toLowerCase();
        const item = { file: f, name, level: levels[name] || 1, url: '/frames/' + encodeURIComponent(f) };
        (await needsStaff(req, f) ? out.animated : out.static).push(item);
      }
      return res.json(out);
    } catch (e) {
      console.error('[portal frames]', e.message);
      return res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
  });

  // GET /api/profile/color -> { staff, color }      POST /api/profile/color  { color: "#rrggbb" | null }   (staff only)
  // These two must stay above the :kind routes.
  app.get('/api/profile/color', requireSession, async (req, res) => {
    try {
      const phone = req.sessionUser.phone;
      const staff = await staffOk(db, phone);
      const color = staff ? await getNameColor(phone) : null;
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ staff, color });
    } catch (e) {
      console.error('[portal color]', e.message);
      return res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
  });
  app.post('/api/profile/color', requireSession, sameOrigin, express.json({ limit: '1kb' }), async (req, res) => {
    const phone = req.sessionUser.phone;
    try {
      if (!(await staffOk(db, phone))) return res.status(403).json({ error: 'Name colours are for staff only.' });
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      if (b.color === null) { await setNameColor(phone, null); return res.json({ ok: true, color: null }); }
      const color = String(b.color || '').trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(color)) return res.status(400).json({ error: 'Pick a colour like #ff3b6b.' });
      await setNameColor(phone, color);
      return res.json({ ok: true, color });
    } catch (e) {
      console.error('[portal color]', e.message);
      return res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
  });

  // POST /api/profile/cover | avatar  (raw image bytes, max 1 MB)   POST /api/profile/frame  (JSON)
  app.post('/api/profile/:kind', requireSession, sameOrigin, rawImg, async (req, res) => {
    const phone = req.sessionUser.phone, kind = req.params.kind;
    try {
      if (kind === 'cover' || kind === 'avatar') {
        const body = req.body;
        const mime = Buffer.isBuffer(body) ? sniff(body) : null;
        if (!mime) return res.status(400).json({ error: 'Use a PNG, JPEG, WebP or GIF image.' });
        await db.setProfileImage(phone, kind, body, mime);
        const meta = await db.getProfileMeta(phone);
        return res.json({ url: `/api/profile-img?kind=${kind}&v=${meta[kind].v}` });
      }
      if (kind === 'frame') {
        const b = req.body && typeof req.body === 'object' ? req.body : {};
        if (b.frame === null) { await db.setProfileFrame(phone, null, null); return res.json({ ok: true }); }
        const { list, levels } = await frameList(req);
        const file = list.find(f => f === b.file);
        if (!file) return res.status(400).json({ error: 'That frame does not exist.' });
        if ((await needsStaff(req, file)) && !(await staffOk(db, phone))) return res.status(403).json({ error: 'Animated frames are for staff only.' });
        const name = base(file).toLowerCase(), need = levels[name] || 1;
        const u = await db.getUser(phone);
        if (!u) return res.status(404).json({ error: 'Account not found.' });
        if ((u.level || 1) < need) return res.status(403).json({ error: `That frame unlocks at level ${need}.` });
        await db.setProfileFrame(phone, name, file);
        return res.json({ ok: true });
      }
      return res.status(404).json({ error: 'Not found.' });
    } catch (e) {
      console.error('[portal profile]', e.message);
      return res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
  });
  app.use('/api/profile', (err, _req, res, next) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That image is over 1 MB.' });
    next(err);
  });

  // quick check that the routes are mounted: open /api/profile/frame in a browser and you should see {"error":"Use POST."}
  app.get('/api/profile/:kind', (_req, res) => res.status(405).json({ error: 'Use POST.' }));

  // GET /api/profile-img?kind=cover|avatar|waAvatar&v=...   (your own images only)
  app.get('/api/profile-img', requireSession, async (req, res) => {
    try {
      const img = await db.getProfileImage(req.sessionUser.phone, String(req.query.kind || ''));
      if (!img) return res.status(404).end();
      res.setHeader('Content-Type', img.mime);
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');   // ?v= changes on every upload
      res.send(img.buf);
    } catch (e) { console.error('[portal profile-img]', e.message); res.status(500).end(); }
  });
}
module.exports = { mountProfile, profileExtras, frameList };
