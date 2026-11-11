// Run this in your website folder after adding/removing frames:   node make-frames-list.js
// It reads public/frames/ and writes public/frames/list.json (the avatars page reads that list).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'public', 'frames');
if (!fs.existsSync(dir)) { console.error('Folder not found: public/frames  (create it and put your frame images inside)'); process.exit(1); }
const ok = /\.(png|webp|jpe?g|gif|avif|svg)$/i;
const files = fs.readdirSync(dir).filter(f => ok.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify(files));
console.log(`Done: ${files.length} frames listed in public/frames/list.json`);
