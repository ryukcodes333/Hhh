'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Black Knights — shared data layer (MongoDB).
// Used by BOTH the WhatsApp bot and the web portal. Keep this file identical in
// both projects. It needs only `mongoose` (and optionally `dotenv`).
//
// users collection (compatible with the portal):
//   phone     unique   web/primary key (digits, country code, no +)
//   password  scrypt hash set by the website (never touched by the bot)
//   jid       unique   "<phone>@s.whatsapp.net" — set ONLY by the link-code flow.
//                      This is the registration check: no jid = not registered.
//   lid       alias    the account's WhatsApp LID, learned so group mentions /
//                      LID-only messages can be matched. NEVER counts as registration.
//   bk        bot game state (wallet, inventory, cards …); mirrored wallet/bank/xp/level
//
// bk_profile collection: frame / cover / avatar / WhatsApp photo per phone (set on the website or with .setframe).
//
// Bot: `await init()` once, then use db / user / group / save like before.
// Portal: getUser / createUser / updateUser / recordUserIp / createLinkCode (lazy connect).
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

// one-time link codes created on the website dashboard (never sent over WhatsApp)
const otpSchema = new mongoose.Schema({
  phone:     { type: String, required: true, index: true },
  jid:       { type: String, required: true },                 // jid that will be linked: <phone>@s.whatsapp.net
  codeHash:  { type: String, required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
}, { collection: 'bk_link_codes' });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const LinkOtp = mongoose.models.BkLinkCode || mongoose.model('BkLinkCode', otpSchema);

// short-lived tokens that let the logged-in website user talk to the bot's battle API.
// The website API creates one (it already knows who is logged in); the bot looks it up. Both share this Mongo.
const btSchema = new mongoose.Schema({
  hash: { type: String, required: true, index: true }, phone: { type: String, required: true }, expiresAt: { type: Date, required: true },
}, { collection: 'bk_battle_tokens' });
btSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const BattleToken = mongoose.models.BkBattleToken || mongoose.model('BkBattleToken', btSchema);
const sha = v => crypto.createHash('sha256').update(String(v)).digest('hex');
async function createBattleToken(phone) {
  await connect();
  const token = crypto.randomBytes(24).toString('hex');
  await BattleToken.create({ hash: sha(token), phone: num(phone), expiresAt: new Date(Date.now() + 12 * 3600 * 1000) });
  return token;
}
async function verifyBattleToken(token) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ''))) return null;
  await connect();
  const r = await BattleToken.findOne({ hash: sha(token) }).lean();
  return r && new Date(r.expiresAt).getTime() > Date.now() ? r.phone : null;
}

// ── forgot password: the website makes a code and keeps it; the player reads it in WhatsApp with .otp ──
// Nothing is ever sent to the player. The browser that tapped "Get code" also gets a secret token, and the
// reset only works with code AND token — so a code shown in a group chat is useless to anyone else.
const resetSchema = new mongoose.Schema({
  phone: { type: String, required: true, index: true }, code: { type: String, required: true }, tokenHash: { type: String, required: true },
  tries: { type: Number, default: 0 }, createdAt: { type: Date, default: Date.now }, expiresAt: { type: Date, required: true },
}, { collection: 'bk_reset_codes' });
resetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const ResetCode = mongoose.models.BkResetCode || mongoose.model('BkResetCode', resetSchema);
const userErr = m => Object.assign(new Error(m), { user: true });
const RESET_TTL = 10 * 60 * 1000;

async function createReset(rawPhone) {
  await connect();
  const phone = num(rawPhone);
  const u = await User.findOne({ phone }).lean();
  if (!u || !u.password) throw userErr('No website account exists for that number. Create an account first.');
  if (!u.jid) throw userErr('That number is not linked to the bot yet, so the bot cannot show you a code. Send any command (like .menu) to the bot from that number first, then try again.');
  const recent = await ResetCode.findOne({ phone }).lean();
  if (recent && Date.now() - new Date(recent.createdAt).getTime() < 20000) throw userErr('Please wait a few seconds before asking for a new code.');
  await ResetCode.deleteMany({ phone });
  const code = String(crypto.randomInt(100000, 1000000)), token = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_TTL);
  await ResetCode.create({ phone, code, tokenHash: sha(token), expiresAt });
  return { token, expiresAt };
}
// BOT: `.otp`
async function getResetCodeFor(rawPhone) {
  await connect();
  const r = await ResetCode.findOne({ phone: num(rawPhone) }).lean();
  return r && new Date(r.expiresAt).getTime() > Date.now() ? { code: r.code, expiresAt: r.expiresAt } : null;
}
async function resetPassword(rawPhone, code, token, passwordHash) {
  await connect();
  const phone = num(rawPhone), r = await ResetCode.findOne({ phone });
  if (!r || new Date(r.expiresAt).getTime() < Date.now()) throw userErr('That code expired or was never requested. Tap Get code again.');
  if (r.tries >= 5) { await r.deleteOne(); throw userErr('Too many wrong attempts. Tap Get code for a new one.'); }
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  if (!same(sha(token || ''), r.tokenHash)) { r.tries++; await r.save(); throw userErr('This reset was not started from this browser. Tap Get code on this page.'); }
  if (!same(String(code || '').replace(/\D/g, ''), r.code)) { r.tries++; await r.save(); throw userErr('That code is wrong. Check the code the bot sent.'); }
  await User.updateOne({ phone }, { $set: { password: passwordHash } });
  await ResetCode.deleteMany({ phone });
  return true;
}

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
  name: 'Hunter', wallet: 50000, bank: 0, loan: 0, xp: 0, level: 1, hp: 100, maxhp: 100, rep: 0,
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

// ── registration: website "Get link code" -> .link <code> in WhatsApp ───────
// The code is shown on the website dashboard to a signed-in user, so only the owner of that
// website account can ever have it. It is never sent through WhatsApp.
const CODE_TTL_MS = 5 * 60 * 1000, MAX_ATTEMPTS = 5, LOCK_MS = 10 * 60 * 1000;
const hashCode = code => crypto.createHash('sha256').update(String(code)).digest('hex');
const uniq = a => [...new Set(a.filter(Boolean))];

// PORTAL: create a one-time 8-digit code for the signed-in website account.
async function createLinkCode(rawPhone) {
  await connect();
  const phone = num(rawPhone);
  const u = await User.findOne({ phone }).lean();
  if (!u) throw new Error('Account not found.');
  if (u.jid) throw new Error('Your WhatsApp is already linked.');
  const recent = await LinkOtp.findOne({ phone }).lean();
  if (recent && Date.now() - new Date(recent.createdAt).getTime() < 5000) throw new Error('Please wait a few seconds before asking for a new code.');
  await LinkOtp.deleteMany({ phone });
  let code, tries = 0;
  do { code = String(crypto.randomInt(10000000, 100000000)); }
  while (await LinkOtp.findOne({ codeHash: hashCode(code) }).lean() && ++tries < 10);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await LinkOtp.create({ phone, jid: toJid(phone), codeHash: hashCode(code), expiresAt });
  return { code, expiresAt };
}

// BOT: silent registration. A person who signed up on the website (phone + password, no WhatsApp linked yet)
// is linked the first time that same phone number messages the bot. Only a real phone JID counts —
// a LID alone is never enough. Nothing is ever sent from the website; the bot just replies in the chat.
const autoNeg = new Map(); // phone -> don't re-query Mongo until then
async function autoLink(ids, pushName) {
  const { pj, ls } = split(ids);
  for (const j of pj) {
    const phone = num(j), now = Date.now();
    if ((autoNeg.get(phone) || 0) > now) continue;
    await connect();
    const doc = await User.findOne({ phone, password: { $type: 'string' }, $or: [{ jid: null }, { jid: { $exists: false } }] }).lean();
    if (!doc) { autoNeg.set(phone, now + 15000); if (autoNeg.size > 5000) autoNeg.clear(); continue; }
    await LinkOtp.deleteMany({ phone });
    const r = await linkJid({ phone, jid: j, lid: ls[0] ? ls[0] + '@lid' : null, name: doc.name || pushName });
    return r.user ? { user: r.user, web: doc.name || phone, merged: r.merged } : null;
  }
  return null;
}

// BOT: `.unlink` — undo a (wrong) link: drops the WhatsApp ids and the web password. Game data is kept.
async function unlinkWeb(phone) {
  await connect(); phone = num(phone);
  if (initialised) await flush();
  await User.collection.updateOne({ phone }, { $unset: { password: '', jid: '', lid: '' } });
  await LinkOtp.deleteMany({ phone });
  if (initialised) { evict(phone); negative.clear(); }
  autoNeg.delete(phone);
}

// BOT (owner): `.remove <number>` — wipe a user COMPLETELY: the whole account (web password, jid, lid,
// game data) is deleted, plus their link codes, battle tokens and traces in groups/guilds. They must sign up on the web again.
// Works by phone number only; the user does not need to be registered. Returns true if anything was deleted.
async function wipeUser(rawPhone) {
  await connect();
  const phone = num(rawPhone);
  if (!PHONE_RE.test(phone)) throw new Error('Invalid phone number.');
  if (initialised) await flush();   // never let a pending save re-create the record

  const doc = await User.collection.findOne({ $or: [{ phone }, { jid: toJid(phone) }] });
  let found = false;
  if (doc) {
    await User.collection.deleteMany({ _id: doc._id });
    found = true;
  }
  const otp = await LinkOtp.deleteMany({ phone });
  if (otp.deletedCount) found = true;
  await BattleToken.deleteMany({ phone });
  await ResetCode.deleteMany({ phone });
  await Profile.deleteOne({ _id: phone });

  if (initialised) {
    if (db.users[phone]) found = true;
    evict(phone);
    for (const g of Object.values(db.groups)) {
      if (g.warns) delete g.warns[phone];
      if (g.msgs) delete g.msgs[phone];
      if (Array.isArray(g.muted)) g.muted = g.muted.filter(x => x !== phone);
    }
    for (const g of Object.values(db.guilds)) {
      if (Array.isArray(g.members)) g.members = g.members.filter(m => m !== phone);
    }
    negative.clear();
    save();
  }
  autoNeg.delete(phone);
  return found;
}

// BOT: `.link <code>` — ids are every identity WhatsApp gave us for the sender (phone jid and/or lid).
const fails = new Map(); // sender -> { n, until }
async function linkWithCode(ids, rawCode, pushName) {
  const { pj, ls } = split(ids);
  if (!pj.length && !ls.length) throw new Error('I could not identify your WhatsApp account. Try again.');
  const key = [...pj, ...ls].join('|');
  const f = fails.get(key);
  if (f && f.until > Date.now()) throw new Error(`Too many wrong codes. Try again in ${Math.ceil((f.until - Date.now()) / 60000)} min.`);
  const bad = msg => {
    const x = fails.get(key) || { n: 0, until: 0 };
    if (++x.n >= MAX_ATTEMPTS) { x.n = 0; x.until = Date.now() + LOCK_MS; }
    fails.set(key, x);
    return new Error(msg);
  };
  const code = String(rawCode || '').replace(/\D/g, '');
  if (code.length !== 8) throw new Error('Link codes are 8 digits. Get yours from the website dashboard → "Get link code".');
  await connect();
  const rec = await LinkOtp.findOne({ codeHash: hashCode(code) });
  if (!rec || new Date(rec.expiresAt).getTime() < Date.now()) {
    if (rec) await rec.deleteOne();
    throw bad('That code is invalid or expired. Get a new one from the website dashboard.');
  }
  // if WhatsApp told us the sender's real number it must be the account's number
  if (pj.length && !pj.includes(rec.jid)) throw bad('That code belongs to a different WhatsApp number than the one you are messaging from.');
  await rec.deleteOne();
  fails.delete(key);
  return linkJid({ phone: rec.phone, jid: rec.jid, lid: ls[0] ? ls[0] + '@lid' : null, name: pushName });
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

// ── profile extras: frame, cover, avatar, WhatsApp photo ─────────────────────
// Own collection so the bot's `bk` saves can never overwrite what the website set.
const imgField = { data: Buffer, mime: String, v: Number };
const profileSchema = new mongoose.Schema({
  _id: String,                       // phone
  frame: String,                     // frame name, lowercase. null = no frame. missing = fall back to old bk.frame
  nameColor: String,                 // staff perk: name colour like "#ff3b6b" (null = default)
  frameFile: String,                 // file name on the website, e.g. "Gold_Wings.png" (optional)
  cover: imgField,                   // custom cover (max 1 MB, set on the website)
  avatar: imgField,                  // custom avatar (max 1 MB, set on the website)
  waAvatar: { data: Buffer, mime: String, v: Number, at: Number },   // WhatsApp photo, saved by the bot
  updatedAt: Number,                 // bumped on every change; the bot's card warmer watches it
}, { collection: 'bk_profile', versionKey: false });
const Profile = mongoose.models.BkProfile || mongoose.model('BkProfile', profileSchema);
const IMG_KINDS = ['cover', 'avatar', 'waAvatar'];

async function getProfileMeta(phone) {            // everything except the image bytes
  await connect();
  return Profile.findById(num(phone)).select('-cover.data -avatar.data -waAvatar.data').lean();
}
async function getProfileImage(phone, kind) {     // -> { buf, mime } | null
  if (!IMG_KINDS.includes(kind)) return null;
  await connect();
  const p = await Profile.findById(num(phone)).select(kind);
  const i = p && p[kind];
  return i && i.data && i.data.length ? { buf: Buffer.from(i.data), mime: i.mime || 'image/jpeg' } : null;
}
async function setProfileImage(phone, kind, buf, mime, extra = {}) {
  if (!IMG_KINDS.includes(kind)) throw new Error('bad image kind');
  await connect();
  await Profile.updateOne({ _id: num(phone) }, { $set: { [kind]: { data: buf, mime, v: Date.now(), ...extra }, updatedAt: Date.now() } }, { upsert: true });
}
async function setProfileFrame(phone, frame, file) {
  await connect();
  await Profile.updateOne({ _id: num(phone) }, { $set: { frame: frame || null, frameFile: file || null, updatedAt: Date.now() } }, { upsert: true });
}
// BOT: what the profile card needs. frame === undefined means "never set here, use u.frame".
// avatar = the uploaded one, else the saved WhatsApp photo (so the bot needs no WhatsApp call at all)
// nameColor = the staff name colour saved on the website; role = the account role (the website treats
// owner / guardian / mod as staff, so the bot needs it to make the same decision)
async function getProfileForCard(phone) {
  await connect();
  const p = await Profile.findById(num(phone));
  const buf = k => (p && p[k] && p[k].data && p[k].data.length ? Buffer.from(p[k].data) : null);
  const ud = await User.collection.findOne({ phone: num(phone) }, { projection: { role: 1 } });
  return {
    frame: p ? p.frame : undefined,
    avatar: buf('avatar') || buf('waAvatar'),
    cover: buf('cover'),
    nameColor: p && typeof p.nameColor === 'string' ? p.nameColor : null,
    role: String((ud && ud.role) || '').toLowerCase(),
  };
}
// BOT card warmer: which profiles changed since `ts`
async function getProfilesChangedSince(ts) {
  await connect();
  return Profile.find({ updatedAt: { $gt: ts } }).select('_id updatedAt').lean();
}

// ── creator program: approved cards per creator (Hall of Fame on /creators) ───
// One row per approved creator card. Add one when you approve a card:
//   await addCreatorCard(phone, { card: 'Nova Reaver', tier: '3', img: 'https://…', creator: 'Nova' })
const creatorCardSchema = new mongoose.Schema({
  phone:   { type: String, index: true },   // creator's phone (same key as users)
  creator: String,                          // display name (optional, falls back to users.name)
  card:    String,
  tier:    String,
  img:     String,
  at:      { type: Date, default: Date.now },
}, { collection: 'bk_creator_cards', versionKey: false });
const CreatorCard = mongoose.models.BkCreatorCard || mongoose.model('BkCreatorCard', creatorCardSchema);

async function addCreatorCard(phone, { card, tier, img, creator } = {}) {
  await connect();
  return CreatorCard.create({ phone: num(phone), card, tier: tier == null ? undefined : String(tier), img, creator });
}
// -> [{ name, cards }] sorted by approved cards (public data only: name + count)
async function getTopCreators(limit = 6) {
  await connect();
  const rows = await CreatorCard.aggregate([
    { $group: { _id: '$phone', cards: { $sum: 1 }, creator: { $last: '$creator' } } },
    { $sort: { cards: -1 } },
    { $limit: Math.max(1, Math.min(20, +limit || 6)) },
    { $lookup: { from: 'users', localField: '_id', foreignField: 'phone', as: 'u' } },
  ]);
  return rows.map(r => ({ name: r.creator || (r.u[0] && r.u[0].name) || 'Creator', cards: r.cards }));
}

module.exports = {
  db, user, group, save, flush, num, init, connect,
  NotRegistered, resolve, peek, createLinkCode, createBattleToken, verifyBattleToken, createReset, getResetCodeFor, resetPassword, linkWithCode, autoLink, unlinkWeb, wipeUser, linkJid, mergeBk,
  getUser, createUser, updateUser, recordUserIp,
  cleanPhone, toJid, User, LinkOtp,
  addCreatorCard, getTopCreators,
  Profile, getProfileMeta, getProfileImage, setProfileImage, setProfileFrame, getProfileForCard, getProfilesChangedSince,
};
