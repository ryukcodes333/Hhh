'use strict';

// Black Knights web portal. Run from the project root with:
// PORTAL_SESSION_SECRET=... node portal/server.js
// Expects the existing root database.js and its MongoDB configuration.
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { isIP } = require('node:net');
const db = require('./db');
const { mountProfile, profileExtras } = require('./profileRoutes');
const { mountLeaderboard } = require('./leaderboardRoutes');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.PORTAL_SESSION_SECRET;
const COOKIE_NAME = 'bk_session';
const SESSION_TTL = 7 * 24 * 60 * 60;

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error('[portal] Set PORTAL_SESSION_SECRET to a random secret of at least 32 characters.');
  if (process.env.NODE_ENV === 'production') process.exit(1); // never sign sessions with a default secret
}
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const normalizePhone = value => String(value || '').replace(/[^0-9]/g, '').replace(/^0(?=\d{7,14}$)/, '234');
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
};
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(`${salt}:${key.toString('hex')}`)));
}
async function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = await hashPassword(password, salt);
  return safeEqual(candidate, stored);
}
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET || 'missing-secret-change-me').update(value).digest('hex');
}
function makeSession(phone) {
  const payload = Buffer.from(JSON.stringify({ phone, exp: Math.floor(Date.now() / 1000) + SESSION_TTL })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readSession(req) {
  const raw = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
  if (!raw) return null;
  const [payload, signature] = raw.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.phone || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}
function setSession(res, phone) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${makeSession(phone)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL}${secure}`);
}
function clearSession(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}
// Behind Render, req.socket.remoteAddress is the proxy (the same for many visitors), so read the forwarded headers.
// CF-Connecting-IP is set by Cloudflare. X-Forwarded-For is only a fallback (a client can add entries to it).
function clientIp(req) {
  const first = v => String(v || '').split(',')[0].trim();
  return [req.headers['cf-connecting-ip'], req.headers['true-client-ip'], req.headers['x-forwarded-for'], req.socket?.remoteAddress]
    .map(first).find(ip => isIP(ip)) || '';
}
function requireSession(req, res, next) {
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.sessionUser = session;
  next();
}
function publicUser(user) {
  return {
    phone: user.phone,
    name: user.name,
    wallet: user.wallet ?? 0,
    bank: user.bank ?? 0,
    gems: user.gems ?? 0,
    xp: user.xp ?? 0,
    level: user.level ?? 1,
    role: user.role || 'member',
    premium: Boolean(user.premium),
    linked: Boolean(user.jid),
    created_at: user.created_at || user.createdAt || null,
  };
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 32);
    const phone = normalizePhone(req.body.phone);
    const password = String(req.body.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'Enter a name with at least 2 characters.' });
    if (!/^\d{8,15}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number with country code.' });
    if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'Password must be 10–128 characters long.' });

    const existing = await db.getUser(phone);
    if (existing?.password) return res.status(409).json({ error: 'A web account already exists for this number. Sign in instead.' });
    // A profile already linked to a WhatsApp account can't be claimed from the website (nobody has proven they own it).
    if (existing?.jid) return res.status(409).json({ error: 'This number is already registered through WhatsApp. Contact an admin to enable web access.' });

    const passwordHash = await hashPassword(password);
    const user = await db.updateUser(phone, { name, password: passwordHash });
    if (!user) return res.status(500).json({ error: 'Could not create your account. Please try again.' });
    if (typeof db.recordUserIp === 'function') await db.recordUserIp(phone, clientIp(req)).catch(() => {});
    setSession(res, phone);
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: 'An account with those details already exists.' });
    console.error('[portal signup]', error.message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const password = String(req.body.password || '');
    if (!/^\d{8,15}$/.test(phone) || !password) return res.status(400).json({ error: 'Enter your phone number and password.' });
    const user = await db.getUser(phone);
    if (!user?.password || !(await verifyPassword(password, user.password))) return res.status(401).json({ error: 'Incorrect phone number or password.' });
    if (user.banned) return res.status(403).json({ error: 'This account is currently restricted.' });
    if (typeof db.recordUserIp === 'function') await db.recordUserIp(phone, clientIp(req)).catch(() => {});
    setSession(res, phone);
    return res.json({ user: publicUser(user) });
  } catch (error) {
    console.error('[portal login]', error.message);
    return res.status(500).json({ error: 'Could not sign you in right now.' });
  }
});

// Forgot password: the code is kept by the website and shown to the player by the bot (.otp) — never sent.
app.post('/api/auth/forgot', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    if (!/^\d{8,15}$/.test(phone)) return res.status(400).json({ error: 'Enter your phone number with country code.' });
    const { token, expiresAt } = await db.createReset(phone);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, token, expiresAt });
  } catch (e) {
    if (e.user) return res.status(400).json({ error: e.message });
    console.error('[portal forgot]', e.message); res.status(500).json({ error: 'Could not start the reset right now.' });
  }
});
app.post('/api/auth/reset', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone), password = String(req.body.password || '');
    if (!/^\d{8,15}$/.test(phone)) return res.status(400).json({ error: 'Enter your phone number with country code.' });
    if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'Password must be 10–128 characters long.' });
    await db.resetPassword(phone, req.body.code, String(req.body.token || ''), await hashPassword(password));
    res.json({ ok: true });
  } catch (e) {
    if (e.user) return res.status(400).json({ error: e.message });
    console.error('[portal reset]', e.message); res.status(500).json({ error: 'Could not reset your password right now.' });
  }
});

app.post('/api/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });
app.get('/api/me', requireSession, async (req, res) => {
  try {
    const user = await db.getUser(req.sessionUser.phone);
    if (!user) { clearSession(res); return res.status(401).json({ error: 'Account not found. Please sign in again.' }); }
    res.json({ user: publicUser(user) });
  } catch (error) {
    console.error('[portal me]', error.message);
    res.status(500).json({ error: 'Could not load your account.' });
  }
});
app.get('/api/dashboard', requireSession, async (req, res) => {
  try {
    const user = await db.getUser(req.sessionUser.phone);
    if (!user) return res.status(404).json({ error: 'Account not found.' });
    // profile extras: cover, avatar, frame, title, rank, cards, guild, stardust (a failure here never breaks the dashboard)
    const extras = await profileExtras(db, req, req.sessionUser.phone, user).catch(e => { console.error('[portal profile]', e.message); return {}; });
    res.json({ user: { ...publicUser(user), ...extras } });
  } catch (error) { res.status(500).json({ error: 'Could not load dashboard.' }); }
});

app.post('/api/battle-token', requireSession, async (req, res) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json({ token: await db.createBattleToken(req.sessionUser.phone) }); }
  catch (error) { console.error('[portal battle-token]', error.message); res.status(500).json({ error: 'Could not prepare your battle pass.' }); }
});

app.post('/api/link-code', requireSession, async (req, res) => {
  try {
    const { code, expiresAt } = await db.createLinkCode(req.sessionUser.phone);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ code, expiresAt });
  } catch (error) {
    const known = /already linked|wait a few|not found/i.test(error.message);
    if (!known) console.error('[portal link-code]', error.message);
    res.status(known ? 400 : 500).json({ error: known ? error.message : 'Could not create a link code right now.' });
  }
});

// ── Eggbound (the game) login ─────────────────────────────────────────────────────────────────────────────────
// 1. the signed-in website user taps "Get my game code"  -> POST /api/game/code   (cookie session) -> { code: "EGG-XXXX-XXXX" }
// 2. the game sends the code                              -> POST /api/game/login  { code }          -> { token, user }
// 3. later the game calls GET /api/game/me or POST /api/game/logout with  Authorization: Bearer <token>
// The game never sees a password and never touches the database.
const gameFails = new Map();   // ip -> { n, reset }  (wrong codes only)
const gameBlocked = ip => { const r = gameFails.get(ip); return !!r && r.reset > Date.now() && r.n >= 10; };
const gameFail = ip => {
  const now = Date.now(); let r = gameFails.get(ip);
  if (!r || r.reset < now) r = { n: 0, reset: now + 10 * 60 * 1000 };
  r.n++; gameFails.set(ip, r);
  if (gameFails.size > 5000) gameFails.clear();
};
const gameUser = user => ({
  phone: user.phone,
  name: String(user.name || 'Player'),
  role: String(user.role || 'member').toLowerCase(),
  eggs: Math.max(0, Math.floor(Number(user.eggs) || 0)),
});
const bearer = req => { const m = /^Bearer ([a-f0-9]{48})$/.exec(String(req.headers.authorization || '')); return m ? m[1] : null; };
async function requireGameToken(req, res, next) {
  try {
    const token = bearer(req);
    const phone = token ? await db.verifyGameToken(token) : null;
    if (!phone) return res.status(401).json({ error: 'Your game login expired. Sign in again.' });
    const user = await db.getUser(phone);
    if (!user || user.banned) return res.status(401).json({ error: 'This account cannot play right now.' });
    req.gameToken = token; req.gameUser = user;
    next();
  } catch (error) { console.error('[portal game auth]', error.message); res.status(500).json({ error: 'Could not check your login.' }); }
}
app.post('/api/game/code', requireSession, async (req, res) => {
  try {
    const user = await db.getUser(req.sessionUser.phone);
    if (!user) { clearSession(res); return res.status(401).json({ error: 'Account not found. Please sign in again.' }); }
    if (user.banned) return res.status(403).json({ error: 'This account is currently restricted.' });
    const { code, expiresAt } = await db.createGameCode(user.phone);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ code, expiresAt, name: user.name });
  } catch (error) { console.error('[portal game code]', error.message); res.status(500).json({ error: 'Could not create a game code right now.' }); }
});
app.post('/api/game/login', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const ip = clientIp(req);
    if (gameBlocked(ip)) return res.status(429).json({ error: 'Too many wrong codes. Wait a few minutes and try again.' });
    const out = await db.exchangeGameCode(req.body && req.body.code);
    if (!out) { gameFail(ip); return res.status(400).json({ error: 'That code is wrong or expired. Get a new one from the website.' }); }
    const user = await db.getUser(out.phone);
    if (!user || user.banned) { await db.revokeGameToken(out.token); return res.status(403).json({ error: 'This account cannot play right now.' }); }
    res.json({ token: out.token, user: gameUser(user) });
  } catch (error) { console.error('[portal game login]', error.message); res.status(500).json({ error: 'Could not sign you in right now.' }); }
});
app.get('/api/game/me', requireGameToken, (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ user: gameUser(req.gameUser) }); });
app.post('/api/game/logout', requireGameToken, async (req, res) => {
  try { await db.revokeGameToken(req.gameToken); res.json({ ok: true }); }
  catch (error) { console.error('[portal game logout]', error.message); res.status(500).json({ error: 'Could not sign you out.' }); }
});

// ── Eggbound online play ──────────────────────────────────────────────────────────────────────────────────────
// Joining a room: the player asks for a short one-time ticket (/api/game/ticket), sends it to the room host, and the host
// (an owner account) trades it for the player's name with /api/game/verify. The player's game token never leaves their device.
// After a match the host posts the banked eggs to /api/game/match. Only an owner's token is accepted there, only for players
// that host verified, once per match id, and with a cap per player.
const GAME_TICKET_TTL = 2 * 60 * 1000, GAME_VERIFIED_TTL = 6 * 3600 * 1000;
const GAME_EGG_CAP = 60, GAME_MATCH_TOTAL_CAP = 600;
const gameTickets = new Map();     // ticket -> { phone, exp }
const gameVerified = new Map();    // owner phone -> Map(player phone -> time verified)
const isOwner = user => String(user.role || '').toLowerCase() === 'owner';
function requireGameOwner(req, res, next) {
  if (!isOwner(req.gameUser)) return res.status(403).json({ error: 'Only the owner can host Eggbound rooms.' });
  next();
}
app.post('/api/game/ticket', requireGameToken, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  for (const [t, r] of gameTickets) if (r.exp < now || r.phone === req.gameUser.phone) gameTickets.delete(t);   // one live ticket per player
  if (gameTickets.size > 5000) gameTickets.clear();
  const ticket = crypto.randomBytes(12).toString('hex');
  gameTickets.set(ticket, { phone: req.gameUser.phone, exp: now + GAME_TICKET_TTL });
  res.json({ ticket });
});
app.post('/api/game/verify', requireGameToken, requireGameOwner, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const ticket = String((req.body && req.body.ticket) || '');
    const rec = /^[a-f0-9]{24}$/.test(ticket) ? gameTickets.get(ticket) : null;
    if (rec) gameTickets.delete(ticket);                       // single use
    if (!rec || rec.exp < Date.now()) return res.status(400).json({ error: 'That join ticket is wrong or expired.' });
    const user = await db.getUser(rec.phone);
    if (!user || user.banned) return res.status(403).json({ error: 'That account cannot play right now.' });
    const owner = req.gameUser.phone, now = Date.now();
    let mine = gameVerified.get(owner);
    if (!mine) { mine = new Map(); gameVerified.set(owner, mine); }
    for (const [p, t] of mine) if (now - t > GAME_VERIFIED_TTL) mine.delete(p);
    mine.set(user.phone, now);
    res.json({ phone: user.phone, name: String(user.name || 'Player'), role: String(user.role || 'member').toLowerCase() });
  } catch (error) { console.error('[portal game verify]', error.message); res.status(500).json({ error: 'Could not check that player.' }); }
});
app.post('/api/game/match', requireGameToken, requireGameOwner, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body || {};
    const matchId = String(body.matchId || '');
    if (!/^[A-Za-z0-9_-]{8,48}$/.test(matchId)) return res.status(400).json({ error: 'Bad match id.' });
    const list = Array.isArray(body.results) ? body.results.slice(0, 30) : [];
    const owner = req.gameUser.phone, now = Date.now();
    const mine = gameVerified.get(owner) || new Map();
    const merged = new Map();
    for (const r of list) {
      const phone = db.num(r && r.phone);
      const n = Math.max(0, Math.min(GAME_EGG_CAP, Math.floor(Number(r && r.eggs) || 0)));
      if (!phone || !n) continue;
      const t = mine.get(phone);
      if (phone !== owner && (!t || now - t > GAME_VERIFIED_TTL)) continue;   // only players this host verified
      merged.set(phone, Math.min(GAME_EGG_CAP, (merged.get(phone) || 0) + n));
    }
    let credits = [...merged].map(([phone, eggs]) => ({ phone, eggs }));
    if (credits.reduce((a, c) => a + c.eggs, 0) > GAME_MATCH_TOTAL_CAP) return res.status(400).json({ error: 'Match total is too high.' });
    const done = credits.length ? await db.creditGameMatch(matchId, owner, credits) : [];
    if (done === null) return res.status(409).json({ error: 'That match was already counted.' });
    res.json({ credited: done });
  } catch (error) { console.error('[portal game match]', error.message); res.status(500).json({ error: 'Could not save the match eggs.' }); }
});

// Battle rooms run inside the bot. If BOT_URL is set, forward /bapi/* to it (so the website and bot share one origin).
if (process.env.BOT_URL) {
  app.use('/bapi', express.raw({ type: '*/*', limit: '4kb' }), async (req, res) => {
    try {
      const r = await fetch(process.env.BOT_URL.replace(/\/$/, '') + '/bapi' + req.url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || 'application/json', cookie: req.headers.cookie || '', authorization: req.headers.authorization || '' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : (req.body && req.body.length ? req.body : undefined) });
      res.status(r.status).type('application/json').send(await r.text());
    } catch { res.status(502).json({ error: 'The battle server is not reachable right now.' }); }
  });
}
// Members-only, read-only guild list for the /guilds page. Only safe fields, never phone numbers. Cached for 60s.
let guildCache = { at: 0, list: null };
app.get('/api/guilds', requireSession, async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, max-age=60');
    if (guildCache.list && Date.now() - guildCache.at < 60000) return res.json({ guilds: guildCache.list });
    await db.connect();
    const docs = await require('mongoose').connection.collection('bk_guilds').find({}).limit(500).toArray();
    const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const list = docs.map(d => {
      const g = d.data || {};
      return {
        name: String(g.name || d._id).slice(0, 40),
        level: num(g.level) || 1,
        xp: num(g.xp),
        members: Array.isArray(g.members) ? g.members.length : num(g.member_count),
        wins: num(g.wins),
        losses: num(g.losses),
      };
    }).sort((a, b) => b.level - a.level || b.xp - a.xp || b.members - a.members);
    guildCache = { at: Date.now(), list };
    res.json({ guilds: list });
  } catch (error) {
    console.error('[portal guilds]', error.message);
    res.status(500).json({ error: 'Could not load guilds.' });
  }
});

// Public Hall of Fame for /creators (names + approved-card counts only)
let creatorCache = { at: 0, list: null };
app.get('/api/creators/top', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'public, max-age=60');
    if (creatorCache.list && Date.now() - creatorCache.at < 60000) return res.json(creatorCache.list);
    const list = (await db.getTopCreators(6)).map(c => ({ name: String(c.name || 'Creator').slice(0, 32), cards: Number(c.cards) || 0 }));
    creatorCache = { at: Date.now(), list };
    res.json(list);
  } catch (error) {
    console.error('[portal creators]', error.message);
    res.status(500).json([]);
  }
});

// Profile: cover / avatar / frame uploads and the user's own saved images (see profileRoutes.js)
mountProfile(app, { db, requireSession });
mountLeaderboard(app, { db, requireSession, sign });

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/dashboard', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/guilds', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'guilds.html')));
app.get('/leaderboard', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'leaderboard.html')));
app.get('/poke-battle', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'poke-battle.html')));
app.get('/eggbound', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'eggbound.html')));
app.get('/signup', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
let relayOn = false, relayError = '';
app.get('/relay', (_req, res) => res.json({ relay: relayOn, error: relayError || undefined }));   // open this in a browser to check the relay is on
app.get('/health', (_req, res) => res.json({ ok: true, service: 'black-knights-portal' }));

if (require.main === module) {
  const server = app.listen(PORT, () => console.log(`[portal] listening on port ${PORT}`));
  try { require('./relay').attach(server, db); relayOn = true; }   // Eggbound room relay (needs `npm i ws`; the portal runs fine without it)
  catch (e) { console.error('[relay] not started:', e.message); relayError = e.message; }
}
module.exports = app;
