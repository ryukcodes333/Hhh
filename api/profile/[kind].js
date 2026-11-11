// POST /api/profile/cover | /avatar  -> raw image bytes (max 1 MB), replies { url }
// POST /api/profile/frame            -> JSON { frame, file } or { frame: null }, replies { ok: true }
const { sessionPhone } = require('../../lib/portalSession');
const { frameList, originOf, base } = require('../../lib/profileData');
const db = require('../../lib/db');

const MAX = 1024 * 1024;
const sniff = b => {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
};
const readBody = (req, max) => new Promise((ok, bad) => {
  const chunks = []; let n = 0, big = false;
  req.on('data', c => { n += c.length; if (n > max) big = true; else chunks.push(c); });
  req.on('end', () => (big ? bad(Object.assign(new Error('big'), { big: true })) : ok(Buffer.concat(chunks))));
  req.on('error', bad);
});

module.exports = async (req, res) => {
  const json = (s, o) => res.status(s).json(o);
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  try { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) return json(403, { error: 'Blocked.' }); } catch { return json(403, { error: 'Blocked.' }); }
  const phone = sessionPhone(req);
  if (!phone) return json(401, { error: 'Please sign in again.' });
  const kind = String(req.query.kind || '');
  try {
    if (kind === 'cover' || kind === 'avatar') {
      const body = await readBody(req, MAX);
      const mime = sniff(body);
      if (!mime) return json(400, { error: 'Use a PNG, JPEG, WebP or GIF image.' });
      await db.setProfileImage(phone, kind, body, mime);
      const meta = await db.getProfileMeta(phone);
      return json(200, { url: `/api/profile-img?kind=${kind}&v=${meta[kind].v}` });
    }
    if (kind === 'frame') {
      let b; try { b = JSON.parse((await readBody(req, 4096)).toString() || '{}'); } catch { return json(400, { error: 'Bad request.' }); }
      if (b.frame === null) { await db.setProfileFrame(phone, null, null); return json(200, { ok: true }); }
      const { list, levels } = await frameList(originOf(req));
      const file = list.find(f => f === b.file);
      if (!file) return json(400, { error: 'That frame does not exist.' });
      const name = base(file).toLowerCase(), need = levels[name] || 1;
      const u = await db.getUser(phone);
      if (!u) return json(404, { error: 'Account not found.' });
      if ((u.level || 1) < need) return json(403, { error: `That frame unlocks at level ${need}.` });
      await db.setProfileFrame(phone, name, file);
      return json(200, { ok: true });
    }
    return json(404, { error: 'Not found.' });
  } catch (e) {
    if (e.big) return json(413, { error: 'That image is over 1 MB.' });
    console.error('profile route:', e.message);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
};
// read the raw body ourselves (images are not JSON)
module.exports.config = { api: { bodyParser: false } };
