// lib/frameKind.js - tells static frames from animated ones, and blocks animated frames for non-staff
'use strict';
const fs = require('fs');
const path = require('path');
const db = require('./db');

const EXT = ['.png', '.gif', '.webp'];

// true if the image bytes are an animation (APNG, animated GIF, animated WebP)
function isAnimatedBuffer(buf) {
  if (!buf || buf.length < 16) return false;
  const head = buf.slice(0, 12);
  if (head[0] === 0x89 && head.toString('ascii', 1, 4) === 'PNG') {      // PNG: animated if it has an acTL block before the picture data
    const actl = buf.indexOf('acTL');
    const idat = buf.indexOf('IDAT');
    return actl !== -1 && (idat === -1 || actl < idat);
  }
  if (head.toString('ascii', 0, 3) === 'GIF') {                           // GIF: animated if it has more than one frame
    let n = 0, i = 0;
    const gce = Buffer.from([0x21, 0xF9, 0x04]);
    while ((i = buf.indexOf(gce, i)) !== -1) { n++; i += 3; if (n > 1) return true; }
    return false;
  }
  if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') {   // WebP
    return buf.indexOf('ANIM') !== -1 || buf.indexOf('ANMF') !== -1;
  }
  return false;
}

function isAnimatedFile(file) {
  try { return isAnimatedBuffer(fs.readFileSync(file)); } catch { return false; }
}

// -> { static: ['Gold.png', ...], animated: ['Wings.gif', ...] }
function listFrames(dir) {
  const out = { static: [], animated: [] };
  let files = [];
  try { files = fs.readdirSync(dir); } catch { return out; }
  for (const f of files.sort()) {
    if (!EXT.includes(path.extname(f).toLowerCase())) continue;
    (isAnimatedFile(path.join(dir, f)) ? out.animated : out.static).push(f);
  }
  return out;
}

// can this person use this frame? animated ones are for owner / guardian / mod only
async function canEquip(phone, framePath) {
  if (!isAnimatedFile(framePath)) return true;
  return db.isStaff(phone);
}

module.exports = { isAnimatedBuffer, isAnimatedFile, listFrames, canEquip };
