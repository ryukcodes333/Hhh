'use strict';

// Eggbound relay: lets people join a room with a short code, no port forwarding, no VPN.
// The owner's game opens ONE outgoing WebSocket here (role=host, with the owner's game token). Players open one
// (role=client, with the room code). This server only passes bytes between them; the game logic stays on the host.
//
//   wss://<your-render-url>/relay?role=host&token=<game token>   -> {"t":"room","code":"K7Q2M"}
//   wss://<your-render-url>/relay?role=client&code=K7Q2M         -> {"t":"welcome","id":N}
//
// Binary frames (int32 little-endian header):
//   host -> server : [target][bytes]   target 0 = every client, >0 = that client, <0 = every client except -target
//   server -> host : [from][bytes]     from = the client's id
//   client -> server / server -> client : just [bytes]
// Text frames (JSON): room / join / leave / welcome / error (server -> peers), kick (host -> server).
//
// Needs the `ws` package:  npm i ws   (the portal still starts without it, only the relay is off)

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // same letters as the game's room codes (no 0/O/1/I)
const CODE_LEN = 5;
const MAX_CLIENTS = 24;                    // 25 people in a room including the host
const MAX_FRAME = 64 * 1024;
const MAX_MSGS_PER_SEC = 600;              // per socket, a runaway client gets cut off

function attach(server, db) {
  const { WebSocketServer } = require('ws');
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  const rooms = new Map();                 // code -> { code, host, phone, clients: Map(id -> ws), next }

  const newCode = () => {
    for (let t = 0; t < 50; t++) {
      let c = '';
      for (let i = 0; i < CODE_LEN; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
    return null;
  };
  const sendJson = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const fail = (ws, code, message) => { sendJson(ws, { t: 'error', m: message }); ws.close(code, message.slice(0, 100)); };
  const frame = (id, payload) => { const h = Buffer.alloc(4); h.writeInt32LE(id, 0); return Buffer.concat([h, payload]); };

  function closeRoom(room, why) {
    if (rooms.get(room.code) === room) rooms.delete(room.code);
    for (const c of room.clients.values()) { try { c.close(4010, why); } catch { /* already closed */ } }
    room.clients.clear();
  }

  function guard(ws) {                      // flood protection + heartbeat bookkeeping
    ws.count = 0; ws.windowStart = Date.now();
    return () => {
      const now = Date.now();
      if (now - ws.windowStart > 1000) { ws.windowStart = now; ws.count = 0; }
      if (++ws.count > MAX_MSGS_PER_SEC) { ws.close(4008, 'Too many messages'); return false; }
      ws.alive = true;
      return true;
    };
  }

  async function onHost(ws, token) {
    let phone = null, user = null;
    try {
      phone = /^[a-f0-9]{48}$/.test(token) ? await db.verifyGameToken(token) : null;
      user = phone ? await db.getUser(phone) : null;
    } catch (e) { console.error('[relay] auth:', e.message); return fail(ws, 1011, 'Could not check your login.'); }
    if (!user || user.banned) return fail(ws, 4001, 'Your game login expired. Sign in again.');
    if (String(user.role || '').toLowerCase() !== 'owner') return fail(ws, 4003, 'Only the owner can host Eggbound rooms.');
    if (ws.readyState !== 1) return;        // they gave up while we were checking
    for (const r of rooms.values()) if (r.phone === phone) closeRoom(r, 'Replaced by a newer room');   // one room per owner
    const code = newCode();
    if (!code) return fail(ws, 1013, 'No free room codes right now.');
    const room = { code, host: ws, phone, clients: new Map(), next: 2 };
    rooms.set(code, room);
    ws.room = room;
    const ok = guard(ws);
    ws.on('message', (data, isBinary) => {
      if (!ok()) return;
      if (isBinary) {
        if (data.length < 4) return;
        const target = data.readInt32LE(0), body = data.subarray(4);
        if (target > 0) { const c = room.clients.get(target); if (c && c.readyState === 1) c.send(body, { binary: true }); }
        else for (const [id, c] of room.clients) if (id !== -target && c.readyState === 1) c.send(body, { binary: true });
        return;
      }
      let m; try { m = JSON.parse(String(data)); } catch { return; }
      if (m && m.t === 'kick') { const c = room.clients.get(Number(m.id)); if (c) c.close(4011, 'The host removed you'); }
    });
    ws.on('close', () => closeRoom(room, 'The host left'));
    sendJson(ws, { t: 'room', code });
    console.log(`[relay] room ${code} opened (${rooms.size} open)`);
  }

  function onClient(ws, codeRaw) {
    const code = String(codeRaw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let room = rooms.get(code);
    if (code === 'PLAY') {                  // "Play Now": the newest open room
      room = null;
      for (const r of rooms.values()) if (r.host.readyState === 1) room = r;
      if (!room) return fail(ws, 4004, 'No room is open right now. Ask the owner to open one.');
    }
    if (!room || room.host.readyState !== 1) return fail(ws, 4004, 'Room not found. Check the code.');
    if (room.clients.size >= MAX_CLIENTS) return fail(ws, 4005, 'The room is full.');
    const id = room.next++;
    room.clients.set(id, ws);
    const ok = guard(ws);
    ws.on('message', (data, isBinary) => {
      if (!ok() || !isBinary || data.length === 0) return;
      if (room.host.readyState === 1) room.host.send(frame(id, data), { binary: true });
    });
    ws.on('close', () => {
      if (room.clients.get(id) === ws) room.clients.delete(id);
      sendJson(room.host, { t: 'leave', id });
    });
    sendJson(ws, { t: 'welcome', id });
    sendJson(room.host, { t: 'join', id });
  }

  wss.on('connection', (ws, req) => {
    ws.on('error', () => {});
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    let q; try { q = new URL(req.url, 'http://x').searchParams; } catch { return ws.close(1008, 'Bad request'); }
    const role = q.get('role');
    if (role === 'host') onHost(ws, String(q.get('token') || ''));
    else if (role === 'client') onClient(ws, q.get('code'));
    else ws.close(1008, 'Bad request');
  });

  server.on('upgrade', (req, socket, head) => {
    const path = String(req.url || '').split('?')[0];
    if (path !== '/relay') return;          // leave every other upgrade alone
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  setInterval(() => {                       // heartbeat: keeps Render's proxy from closing quiet sockets, drops dead ones
    for (const ws of wss.clients) {
      if (ws.alive === false) { ws.terminate(); continue; }
      ws.alive = false;
      try { ws.ping(); } catch { /* closing */ }
    }
  }, 20 * 1000).unref();

  console.log('[relay] ready on /relay');
  return { rooms };
}

module.exports = { attach };
