'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Black Knights — shared data layer (MongoDB).
// Used by BOTH the WhatsApp bot and the web portal. Keep this file identical in
// both projects. It needs only `mongoose` (and optionally `dotenv`).
//
// users collection (compatible with the portal):
//   phone     unique   web/primary key (digits, country code, no +)
//   password  scrypt hash set by the website (never touched by the bot)
//   jid       unique   "<phone>@s.whatsapp.net" — set ONLY by the OTP link flow.
//                      This is the registration check: no jid = not registered.
//   lid       alias    the account's WhatsApp LID, learned so group mentions /
//                      LID-only messages can be matched. NEVER counts as registration.
//   bk        bot game state (wallet, inventory, cards …); mirrored wallet/bank/xp/level
//
// Bot: `await init()` once, then use db / user / group / save like before.
// Portal: just use getUser / createUser / updateUser / recordUserIp (lazy connect).
// ─────────────────────────────────────────────────────────────────────────────
try { require('dotenv').config(); } catch {}
const crypto = require('crypto');
const mongoose = require('mongoose');

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI || '';

// ── id helpers ───────────────────────────────────────────────────────────────
const num = j => String(j || '').split('@')[0].split(':')[0];
const cleanPhone = num;
const toJid = p => `${num(p)}@s.whatsapp.net`;
const PHONE_RE = /^\d{8,15}$/;

class NotRegistered extends Error {
  constructor(who) { super('not registered'); this.name = 'NotRegistered'; this.who = who; }
}

// ── connection ───────────────────────────────────────────────────────────────
let connecting = null;
function connect() {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!connecting) {
    if (!MONGO_URI) return Promise.reject(new Error('MONGO_URI is not set. Put your MongoDB connection string in .env / the host environment.'));
    connecting = (async () => {
      await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 15000 });
      await prepareIndexes();
      console.log('✅ MongoDB connected');
    })().catch(e => { connecting = null; throw e; });
  }
  return connecting;
}

// ── schemas ──────────────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema({
  phone:      { type: String, unique: true, sparse: true },
  name:       { type: String, default: 'Unknown' },
  password:   { type: String, default: null },
  jid:        { type: String, unique: true, sparse: true },
  lid:        { type: String, unique: true, sparse: true },
  wallet:     { type: Number, default: 0 },
  bank:       { type: Number, default: 0 },
  xp:         { type: Number, default: 0 },
  level:      { type: Number, default: 1 },
  banned:     { type: Boolean, default: false },
  role:       { type: String, default: 'member' },
  premium:    { type: Boolean, default: false },
  reg_ip:     { type: String, default: null },
  ip_history: { type: [{ ip: String, seenAt: { type: Date, default: Date.now } }], default: [] },
  created_at: { type: Date, default: Date.now },
  bk:         { type: mongoose.Schema.Types.Mixed, default: null },
}, { strict: false, collection: 'users' });
const User = mongoose.models.User || mongoose.model('User', userSchema);

const otpSchema = new mongoose.Schema({
  ids:       { type: [String], index: true },   // every identity the requester messaged from (phone jid and/or lid)
  phone:     { type: String, required: true },
  jid:       { type: String, required: true },  // jid that will be linked: <phone>@s.whatsapp.net
  lid:       { type: String, default: null },   // requester's lid, if known
  otpHash:   { type: String, required: true },
  attempts:  { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
}, { collection: 'bk_link_otps' });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const LinkOtp = mongoose.models.BkLinkOtp || mongoose.model('BkLinkOtp', otpSchema);

async function prepareIndexes() {
  try {
    // older schemas created non-sparse unique indexes; missing fields then collide as null
    const col = User.collection;
    const idx = await col.indexes();
    for (const name of ['jid_1', 'lid_1', 'phone_1', 'userId_1']) {
      const i = idx.find(x => x.name === name);
      if (i && (name === 'userId_1' || !i.sparse)) { await col.dropIndex(name); console.log(`🗑️  dropped stale ${name} index`); }
    }
    await User.createIndexes();
    await LinkOtp.createIndexes();
  } catch (e) { console.warn('⚠️  index setup:', e.message); }
}

// ── bot game state (in-memory cache, persisted to Mongo) ─────────────────────
const db = { users: {}, groups: {}, guilds: {}, world: {}, lottery: { pot: 0, tickets: [], drawAt: 0 } };
const snapUsers = new Map(), snapGroups = new Map(), snapGuilds = new Map(), snapMeta = new Map();
const jidMap = new Map();   // "<n>@s.whatsapp.net" -> phone
const lidMap = new Map();   // lid number -> phone
const checked = new Map();  // phone -> last time registration was verified against Mongo
const negative = new Map(); // lookup key -> expiry (recently-unregistered senders)
let initialised = false;

const clone = o => JSON.parse(JSON.stringify(o));
const newUser = () => ({
  name: 'Hunter', wallet: 1000, bank: 0, loan: 0, xp: 0, level: 1, hp: 100, maxhp: 100, rep: 0,
  inv: {}, cds: {}, ach: [], titles: [], title: null, chests: 0, guard: false,
  skills: { combat: 1, stealth: 1, tracking: 1, negotiation: 1, speed: 1 }, skillxp: {},
  stats: { msgs: 0, wins: 0, contracts: 0, casino: 0, heists: 0, robs: 0 },
  contract: null, loc: 'guild hall', stardust: 0, cards: [], deck: [], guild: null,
  rpg: null, pokes: [], created: Date.now(),
});
const bkOf = u => { const { id, phone, jid, lid, ...bk } = u; return bk; };

function index(phone, jid, lid) {
  if (jid) jidMap.set(jid, phone);
  if (lid) lidMap.set(num(lid), phone);
}
function evict(phone) {
  const u = db.users[phone];
  if (u) { jidMap.delete(u.jid); if (u.lid) lidMap.delete(num(u.lid)); }
  delete db.users[phone]; snapUsers.delete(phone); checked.delete(phone);
}
function loadDoc(doc) {
  const u = Object.assign(newUser(), clone(doc.bk || {}));
  for (const [k, v] of Object.entries(newUser())) if (!(k in u)) u[k] = clone(v);
  u.id = u.phone = doc.phone; u.jid = doc.jid; u.lid = doc.lid || null;
  if (!doc.bk?.name && doc.name && doc.name !== 'Unknown') u.name = doc.name;
  db.users[doc.phone] = u;
  snapUsers.set(doc.phone, JSON.stringify(bkOf(u)));
  index(doc.phone, doc.jid, doc.lid);
  checked.set(doc.phone, Date.now());
  return u;
}

async function init() {
  await connect();
  const users = await User.collection.find({ jid: { $type: 'string' } }).toArray();
  for (const d of users) loadDoc(d);
  for (const [name, target, snap] of [['bk_groups', db.groups, snapGroups], ['bk_guilds', db.guilds, snapGuilds]]) {
    for (const d of await mongoose.connection.collection(name).find({}).toArray()) { target[d._id] = d.data; snap.set(d._id, JSON.stringify(d.data)); }
  }
  for (const d of await mongoose.connection.collection('bk_meta').find({}).toArray()) {
    if (d._id === 'world' || d._id === 'lottery') { db[d._id] = d.data; snapMeta.set(d._id, JSON.stringify(d.data)); }
  }
  initialised = true;
  setInterval(() => flush(), 30000).unref();
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => flush().finally(() => process.exit(0)));
  console.log(`🗄️  loaded ${users.length} registered users, ${Object.keys(db.groups).length} groups, ${Object.keys(db.guilds).length} guilds`);
}

async function syncMap(colName, obj, snap) {
  const col = mongoose.connection.collection(colName);
  const ops = [], done = [];
  for (const [k, v] of Object.entries(obj)) {
    const s = JSON.stringify(v);
    if (snap.get(k) === s) continue;
    ops.push({ replaceOne: { filter: { _id: k }, replacement: { _id: k, data: v }, upsert: true } });
    done.push([k, s]);
  }
  const gone = [...snap.keys()].filter(k => !(k in obj));
  for (const k of gone) ops.push({ deleteOne: { filter: { _id: k } } });
  if (!ops.length) return;
  await col.bulkWrite(ops, { ordered: false });
  for (const [k, s] of done) snap.set(k, s);
  for (const k of gone) snap.delete(k);
}

async function flushOnce() {
  const ops = [], done = [];
  for (const [phone, u] of Object.entries(db.users)) {
    const bk = bkOf(u), s = JSON.stringify(bk);
    if (snapUsers.get(phone) === s) continue;
    ops.push({ updateOne: { filter: { phone }, update: { $set: { bk, wallet: u.wallet, bank: u.bank, xp: u.xp, level: u.level } } } });
    done.push([phone, s]);
  }
  if (ops.length) {
    await User.collection.bulkWrite(ops, { ordered: false });
    for (const [p, s] of done) snapUsers.set(p, s);
  }
  await syncMap('bk_groups', db.groups, snapGroups);
  await syncMap('bk_guilds', db.guilds, snapGuilds);
  await syncMap('bk_meta', { world: db.world, lottery: db.lottery }, snapMeta);
}

let flushing = null, again = false, timer = null;
function flush() {
  if (!initialised) return Promise.resolve();
  if (flushing) { again = true; return flushing; }
  flushing = (async () => {
    try { do { again = false; await flushOnce(); } while (again); }
    catch (e) { console.error('db save failed:', e.message); }
    finally { flushing = null; }
  })();
  return flushing;
}
function save() { clearTimeout(timer); timer = setTimeout(flush, 3000); }

// ── identity resolution: WhatsApp id -> registered user (jid-based; LID is only an alias) ──
const TTL = 30000, NEG_TTL = 20000;
function split(ids) {
  const pj = new Set(), ls = new Set();
  for (const raw of [].concat(ids)) {
    if (!raw) continue;
    const s = String(raw), n = num(s);
    if (!n) continue;
    if (s.endsWith('@lid')) ls.add(n);
    else if (!s.includes('@') || s.endsWith('@s.whatsapp.net')) pj.add(toJid(n));
  }
  return { pj: [...pj], ls: [...ls] };
}

// cache-only lookup (sync, no Mongo)
function peek(ids) {
  const { pj, ls } = split(ids);
  for (const j of pj) { const p = jidMap.get(j); if (p && db.users[p]) return db.users[p]; }
  for (const l of ls) { const p = lidMap.get(l); if (p && db.users[p]) return db.users[p]; }
  return null;
}

// authoritative lookup (cache + periodic Mongo verification). Returns the user or null.
async function resolve(ids) {
  const { pj, ls } = split(ids);
  if (!pj.length && !ls.length) return null;
  const now = Date.now();
  const hit = peek(ids);
  if (hit && now - (checked.get(hit.id) || 0) < TTL) {
    await learnLid(hit, pj, ls);
    return hit;
  }
  const nkey = [...pj, ...ls].join('|');
  if (!hit && (negative.get(nkey) || 0) > now) return null;

  await connect();
  let doc = pj.length ? await User.findOne({ jid: { $in: pj } }).lean() : null;
  if (!doc && ls.length) doc = await User.findOne({ lid: { $in: ls.map(l => l + '@lid') } }).lean();
  if (!doc || !doc.jid) {
    if (hit) evict(hit.id);
    negative.set(nkey, now + NEG_TTL);
    return null;
  }
  let u = db.users[doc.phone];
  if (!u) u = loadDoc(doc);
  else { u.jid = doc.jid; u.lid = doc.lid || null; index(doc.phone, doc.jid, doc.lid); checked.set(doc.phone, now); }

  await learnLid(u, pj, ls, doc);
  return u;
}

// Learn the LID alias when WhatsApp showed us both identities of the same sender.
// (The phone JID is what proves registration; the LID only lets us recognise that person again.)
async function learnLid(u, pj, ls, doc) {
  if (!ls.length || !u.jid || !pj.includes(u.jid) || u.lid === ls[0] + '@lid') return;
  const lid = ls[0] + '@lid';
  try {
    await User.updateOne({ phone: u.phone }, { $set: { lid } });
    u.lid = lid; index(u.phone, null, lid);
  } catch { /* that LID is already held by another account */ }
}

// sync accessors used by commands (the handler pre-resolves everyone involved)
function user(jid) {
  const u = peek(jid);
  if (!u) throw new NotRegistered(jid);
  return u;
}
function group(jid) {
  let g = db.groups[jid];
  if (!g) g = db.groups[jid] = {};
  const d = { antilink: false, antispam: false, welcome: false, goodbye: false, nsfw: false, warns: {}, muted: [], msgs: {} };
  for (const [k, v] of Object.entries(d)) if (!(k in g)) g[k] = v;
  return g;
}

// ── registration: .reg -> OTP -> .link ───────────────────────────────────────
const OTP_TTL_MS = 5 * 60 * 1000, REQ_COOLDOWN_MS = 60 * 1000, MAX_ATTEMPTS = 5;
const hashOtp = (code, phone) => crypto.createHash('sha256').update(`${phone}:${code}`).digest('hex');
const uniq = a => [...new Set(a.filter(Boolean))];

// ids: every identity of the requester (phone jid and/or lid). Returns { otp, jid, phone }.
// The caller must DELIVER the otp to `jid` (the phone's own WhatsApp) — never print it in chat —
// so only the real owner of that number can complete the link.
async function requestLink(ids, rawPhone) {
  const phone = String(rawPhone || '').replace(/[\s+\-()]/g, '');
  if (!PHONE_RE.test(phone) || phone.startsWith('0')) throw new Error('Invalid number. Use digits only with the country code, e.g. .reg 2348012345678');
  const { pj, ls } = split(ids);
  const jid = toJid(phone);
  if (pj.length && !pj.includes(jid)) throw new Error('That number is not the WhatsApp account you are messaging from. Use your own number.');
  await connect();
  const main = await User.findOne({ phone }).lean();
  if (main?.jid && main.jid !== jid) throw new Error('That number is already linked to a different WhatsApp account.');

  const mine = uniq([...pj, ...ls.map(l => l + '@lid')]);
  const recent = await LinkOtp.findOne({ $or: [{ ids: { $in: mine } }, { phone }], createdAt: { $gt: new Date(Date.now() - REQ_COOLDOWN_MS) } }).lean();
  if (recent) throw new Error(`Please wait ${Math.ceil((new Date(recent.createdAt).getTime() + REQ_COOLDOWN_MS - Date.now()) / 1000)}s before requesting another code.`);

  const otp = String(crypto.randomInt(100000, 1000000));
  await LinkOtp.deleteMany({ $or: [{ ids: { $in: mine } }, { phone }] });
  await LinkOtp.create({ ids: mine, phone, jid, lid: ls[0] ? ls[0] + '@lid' : null, otpHash: hashOtp(otp, phone), expiresAt: new Date(Date.now() + OTP_TTL_MS) });
  return { otp, jid, phone };
}

async function verifyAndLink(ids, code, pushName) {
  const { pj, ls } = split(ids);
  const mine = uniq([...pj, ...ls.map(l => l + '@lid')]);
  await connect();
  const rec = await LinkOtp.findOne({ ids: { $in: mine } });
  if (!rec) throw new Error('No pending link request. Use .reg <number> first.');
  if (new Date(rec.expiresAt).getTime() < Date.now()) { await rec.deleteOne(); throw new Error('That code expired. Use .reg <number> to get a new one.'); }
  if (rec.attempts >= MAX_ATTEMPTS) { await rec.deleteOne(); throw new Error('Too many wrong tries. Use .reg <number> to start again.'); }
  const given = hashOtp(String(code || '').trim(), rec.phone);
  const ok = given.length === rec.otpHash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(rec.otpHash));
  if (!ok) { rec.attempts++; await rec.save(); throw new Error(`Incorrect code. ${MAX_ATTEMPTS - rec.attempts} tries left.`); }
  await rec.deleteOne();
  return linkJid({ phone: rec.phone, jid: rec.jid, lid: rec.lid, name: pushName });
}

// Attach `jid` (+ lid alias) to the main record for `phone`, merging any duplicate bot account.
async function linkJid({ phone, jid, lid, name }) {
  await connect();
  phone = num(phone); jid = toJid(jid);
  if (initialised) await flush();   // persist cached progress before reading/merging

  let main = await User.findOne({ phone }).lean();
  if (main?.jid && main.jid !== jid) throw new Error('That number is already linked to a different WhatsApp account.');

  const or = [{ jid }]; if (lid) or.push({ lid });
  const dups = await User.find({ $or: or, ...(main ? { _id: { $ne: main._id } } : {}) }).lean();
  const web = dups.find(d => d.password);
  if (web) throw new Error(`This WhatsApp is already linked to another website account (+${web.phone}). Contact the admins.`);

  if (dups.length) await User.collection.updateMany({ _id: { $in: dups.map(d => d._id) } }, { $unset: { jid: '', lid: '' } });
  if (!main) main = (await User.create({ phone, name: name || phone })).toObject();

  let bk = main.bk;
  for (const d of dups) bk = mergeBk(bk, d.bk);
  const set = { jid }; if (lid) set.lid = lid; if (dups.length) set.bk = bk;
  await User.collection.updateOne({ _id: main._id }, { $set: set });
  if (dups.length) await User.collection.deleteMany({ _id: { $in: dups.map(d => d._id) } });

  if (initialised) {
    for (const d of dups) { evict(d.phone); remapGuilds(d.phone, phone); }
    evict(phone);
    const fresh = await User.findOne({ phone }).lean();
    loadDoc(fresh);
    if (name && !fresh.bk?.name) db.users[phone].name = name;
    negative.clear();
    save();
  }
  return { user: db.users[phone] || null, merged: dups.length };
}

// Keep the better account stats; migrate cards / pokémon / inventory from the duplicate.
function mergeBk(mainBk, dupBk) {
  const A = Object.assign(newUser(), clone(mainBk || {})), B = Object.assign(newUser(), clone(dupBk || {}));
  const out = A;
  if (B.level > A.level || (B.level === A.level && B.xp > A.xp)) { for (const k of ['level', 'xp', 'hp', 'maxhp']) out[k] = B[k]; }
  for (const k of ['wallet', 'bank', 'rep', 'chests', 'stardust']) out[k] = Math.max(A[k] || 0, B[k] || 0);
  out.loan = (A.loan || 0) + (B.loan || 0);
  for (const k of ['skills', 'skillxp', 'stats', 'cds']) { out[k] = { ...A[k] }; for (const [s, v] of Object.entries(B[k] || {})) out[k][s] = Math.max(out[k][s] || 0, v || 0); }
  out.inv = { ...A.inv }; for (const [k, v] of Object.entries(B.inv || {})) out.inv[k] = (out.inv[k] || 0) + v;
  out.ach = uniq([...A.ach, ...B.ach]); out.titles = uniq([...A.titles, ...B.titles]);
  out.title = A.title || B.title;
  const have = new Set(A.cards.map(c => c.uid));
  out.cards = [...A.cards, ...B.cards.filter(c => !have.has(c.uid))];
  const uids = new Set(out.cards.map(c => c.uid));
  out.deck = uniq([...A.deck, ...B.deck]).filter(id => uids.has(id)).slice(0, 5);
  const ph = new Set(A.pokes.map(p => p.uid || p.id).filter(Boolean));
  out.pokes = [...A.pokes, ...B.pokes.filter(p => !ph.has(p.uid || p.id))];
  for (const k of ['guild', 'rpg', 'contract']) out[k] = A[k] || B[k];
  if (A.name === 'Hunter' && B.name) out.name = B.name;
  out.created = Math.min(A.created || Date.now(), B.created || Date.now());
  return out;
}
function remapGuilds(from, to) {
  for (const g of Object.values(db.guilds)) {
    if (g.owner === from) g.owner = to;
    if (Array.isArray(g.members) && g.members.includes(from)) g.members = uniq(g.members.map(m => (m === from ? to : m)));
  }
}

// ── portal-facing helpers (same names / behaviour the website already uses) ──
async function getUser(phone) { await connect(); return User.findOne({ phone: num(phone) }).lean(); }
async function createUser(phone, name) {
  await connect(); phone = num(phone);
  try { return (await User.create({ phone, name: name || phone })).toObject(); }
  catch (e) { if (e.code === 11000) return getUser(phone); throw e; }
}
async function updateUser(phone, updates) {
  await connect(); phone = num(phone);
  const defaults = { phone, name: phone, created_at: new Date() };
  const setOnInsert = {};
  for (const k of Object.keys(defaults)) if (!(k in updates)) setOnInsert[k] = defaults[k];
  return User.findOneAndUpdate({ phone }, { $set: updates, $setOnInsert: setOnInsert }, { new: true, upsert: true }).lean();
}
async function recordUserIp(phone, ip) {
  await connect(); phone = num(phone);
  if (!ip) return;
  await User.updateOne({ phone }, { $push: { ip_history: { $each: [{ ip, seenAt: new Date() }], $slice: -50 } } });
  await User.updateOne({ phone, reg_ip: null }, { $set: { reg_ip: ip } });
}

module.exports = {
  db, user, group, save, flush, num, init, connect,
  NotRegistered, resolve, peek, requestLink, verifyAndLink, linkJid, mergeBk,
  getUser, createUser, updateUser, recordUserIp,
  cleanPhone, toJid, User, LinkOtp,
};
