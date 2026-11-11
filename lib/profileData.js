// Extra profile fields for the dashboard. Needs the shared db.js (with the profile snippet pasted in) at ./db.js.
//
// In your existing /api/dashboard function, after you load the user doc (`doc`, from getUser(phone)):
//   const { profileExtras } = require('../lib/profileData');
//   res.json({ user: { ...yourExistingFields, ...(await profileExtras(req, phone, doc)) } });
const mongoose = require('mongoose');
const db = require('./db');

const IMG = /\.(png|webp|jpe?g|gif|avif|svg)$/i;
const base = f => String(f).replace(/\.[^.]+$/, '');
const originOf = req => `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers['x-forwarded-host'] || req.headers.host}`;

// public/frames/list.json (or names.txt) + optional levels.json, same files the /avatars gallery reads
let cache = null;
async function frameList(origin) {
  if (cache && Date.now() - cache.t < 5 * 60 * 1000) return cache;
  const get = async p => { const r = await fetch(`${origin}/frames/${p}`); if (!r.ok) throw new Error(p); return r; };
  let list = [];
  try { list = await (await get('list.json')).json(); }
  catch { try { list = (await (await get('names.txt')).text()).split(/\r?\n/).map(x => x.trim()); } catch {} }
  list = (Array.isArray(list) ? list : []).filter(f => typeof f === 'string' && IMG.test(f));
  let levels = {};
  try { levels = Object.fromEntries(Object.entries(await (await get('levels.json')).json()).map(([k, v]) => [k.toLowerCase(), Number(v) || 1])); } catch {}
  return (cache = { t: Date.now(), list, levels });
}

async function profileExtras(req, phone, doc) {
  const bk = doc.bk || {};
  const meta = await db.getProfileMeta(phone);
  const img = k => (meta && meta[k] && meta[k].v ? `/api/profile-img?kind=${k}&v=${meta[k].v}` : null);
  const L = doc.level || 1, X = doc.xp || 0;
  // same ordering as the bot's leaderboard: level, then xp, among registered (linked) players
  const rank = 1 + await db.User.countDocuments({ jid: { $type: 'string' }, $or: [{ level: { $gt: L } }, { level: L, xp: { $gt: X } }] });
  let guild = null;
  if (bk.guild) { const g = await mongoose.connection.collection('bk_guilds').findOne({ _id: bk.guild }); guild = (g && g.data && g.data.name) || null; }
  const frame = meta && meta.frame !== undefined ? meta.frame : (bk.frame || null);
  let frameUrl = null;
  if (frame) {
    const f = (meta && meta.frameFile) || (await frameList(originOf(req))).list.find(x => base(x).toLowerCase() === String(frame).toLowerCase());
    if (f) frameUrl = '/frames/' + encodeURIComponent(f);
  }
  const stardust = (bk.stardust || 0) + Object.values(bk.dust || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return {
    cover: img('cover'),                       // null -> page uses the default bg.jpg
    avatar: img('avatar') || img('waAvatar'),  // uploaded one wins, else the WhatsApp photo the bot saved
    frame, frameUrl,
    title: bk.title || null, rank, xpNeeded: L * 120,   // L * 120 is core.need() in the bot
    cards: (bk.cards || []).length, guild, stardust,
  };
}
module.exports = { frameList, originOf, profileExtras, base };
