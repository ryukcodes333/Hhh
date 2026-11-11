// GET /api/profile-img?kind=cover|avatar|waAvatar&v=<version>  (your own images only)
const { sessionPhone } = require('../lib/portalSession');
const db = require('../lib/db');

module.exports = async (req, res) => {
  const phone = sessionPhone(req);
  if (!phone) return res.status(401).end();
  try {
    const img = await db.getProfileImage(phone, String(req.query.kind || ''));
    if (!img) return res.status(404).end();
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');   // the ?v= changes on every upload
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(img.buf);
  } catch (e) { console.error('profile-img:', e.message); res.status(500).end(); }
};
