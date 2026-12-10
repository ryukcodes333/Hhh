'use strict';
// Eden leaderboard API (members-only, read-only).
//   GET /api/leaderboard             -> top 100 per board: xp, coins, cards, pokemon
//   GET /api/leaderboard/player/:id  -> one player's public profile + ranks
// Never returns phone numbers. Player ids are a signed hash of the phone, so they cannot be reversed.
// Everything is cached for 60 seconds so the page never hammers MongoDB.
const mongoose = require('mongoose');

const CACHE_MS = 60 * 1000;
const TOP = 100;
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const STAFF = new Set(['owner', 'guardian', 'mod']);
// what each board sorts by
const BOARDS = {
  xp: p => p.xp,
  coins: p => p.coins,
  cards: p => p.cards,
  pokemon: p => p.pokemon,
};

// rows = plain objects from the users collection. makeId turns a phone into a safe public id.
function buildBoards(rows, makeId) {
  const players = rows.map(r => {
    const role = String(r.role || '').toLowerCase();
    return {
      id: makeId(String(r.phone)),
      name: String(r.bkName || r.name || 'Hunter').slice(0, 32),
      level: Math.max(1, num(r.level)),
      xp: num(r.xp),
      wallet: num(r.wallet),
      bank: num(r.bank),
      coins: num(r.wallet) + num(r.bank),
      cards: num(r.cards),
      pokemon: num(r.pokes),
      wins: num(r.wins),
      title: typeof r.title === 'string' ? r.title.slice(0, 32) : '',
      role: STAFF.has(role) ? role : '',
      premium: Boolean(r.premium),
    };
  });
  const ranks = {};
  const boards = {};
  for (const key of Object.keys(BOARDS)) {
    const get = BOARDS[key];
    const sorted = players.slice().sort((a, b) => get(b) - get(a) || a.name.localeCompare(b.name));
    sorted.forEach((p, i) => { if (!ranks[p.id]) ranks[p.id] = {}; ranks[p.id][key] = i + 1; });
    boards[key] = sorted.filter(p => get(p) > 0).slice(0, TOP).map(p => ({
      id: p.id, name: p.name, level: p.level, value: get(p), title: p.title, role: p.role,
    }));
  }
  const byId = new Map(players.map(p => [p.id, p]));
  return { boards, ranks, byId, total: players.length };
}

function mountLeaderboard(app, { db, requireSession, sign }) {
  const makeId = phone => sign('lb:' + phone).slice(0, 16);
  let cache = { at: 0, data: null };

  async function load() {
    if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
    await db.connect();
    const asCount = f => ({ $cond: [{ $isArray: f }, { $size: f }, 0] });
    const rows = await mongoose.connection.collection('users').aggregate([
      { $match: { jid: { $type: 'string' }, banned: { $ne: true } } },
      { $project: {
        _id: 0, phone: 1, name: 1, xp: 1, level: 1, wallet: 1, bank: 1, role: 1, premium: 1,
        bkName: '$bk.name', title: '$bk.title', wins: '$bk.stats.wins',
        cards: asCount('$bk.cards'), pokes: asCount('$bk.pokes'),
      } },
      { $limit: 5000 },
    ]).toArray();
    const data = buildBoards(rows, makeId);
    cache = { at: Date.now(), data };
    return data;
  }

  app.get('/api/leaderboard', requireSession, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'private, max-age=60');
      const d = await load();
      res.json({ boards: d.boards, total: d.total, me: makeId(String(req.sessionUser.phone)), updated: cache.at });
    } catch (error) {
      console.error('[portal leaderboard]', error.message);
      res.status(500).json({ error: 'Could not load the leaderboard.' });
    }
  });

  app.get('/api/leaderboard/player/:id', requireSession, async (req, res) => {
    try {
      const id = String(req.params.id || '');
      if (!/^[a-f0-9]{16}$/.test(id)) return res.status(400).json({ error: 'Bad player id.' });
      res.setHeader('Cache-Control', 'private, max-age=60');
      const d = await load();
      const p = d.byId.get(id);
      if (!p) return res.status(404).json({ error: 'Player not found.' });
      res.json({ player: { ...p, ranks: d.ranks[id], total: d.total } });
    } catch (error) {
      console.error('[portal leaderboard player]', error.message);
      res.status(500).json({ error: 'Could not load that profile.' });
    }
  });
}

module.exports = { mountLeaderboard, buildBoards };
