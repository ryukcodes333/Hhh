// Reads the website login cookie (bk_session). Same format the bot checks:
// base64url(JSON { phone, exp }) + "." + hmac-sha256-hex, signed with PORTAL_SESSION_SECRET.
// If your website already has a helper that returns the logged-in phone, use that instead.
const crypto = require('crypto');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function sessionPhone(req) {
  const secret = process.env.PORTAL_SESSION_SECRET;
  if (!secret || secret.length < 32) return null;
  const raw = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('bk_session='));
  if (!raw) return null;
  const [payload, sig] = raw.slice('bk_session='.length).split('.');
  if (!payload || !sig) return null;
  if (!eq(sig, crypto.createHmac('sha256', secret).update(payload).digest('hex'))) return null;
  try {
    const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return d.phone && d.exp >= Math.floor(Date.now() / 1000) ? String(d.phone) : null;
  } catch { return null; }
}
module.exports = { sessionPhone };
