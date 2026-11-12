(() => {
  const $ = (s, r = document) => r.querySelector(s);

  /* ---- endpoints: change here if your server uses other paths ---- */
  const API = {
    upload: kind => `/api/profile/${kind}`,   // POST the raw image bytes (cover | avatar) -> { url }
    equip: '/api/profile/frame',              // POST { frame: "<name>", file: "<file name>" } or { frame: null } -> { ok: true }
  };
  const FRAMES_DIR = '/frames/';              // public/frames: list.json (or names.txt), optional levels.json { "name": level }
  const DEFAULT_COVER = '/assets/bg.jpg';     // same image the bot uses by default
  const MAX_BYTES = 1024 * 1024;              // 1 MB limit for cover and avatar
  const PAGE = 24;

  let level = 1, frameName = null;
  let all = [], levels = {}, shown = [], limit = PAGE, loaded = false;
  const IMG = /\.(png|webp|jpe?g|gif|avif|svg)$/i;
  const base = f => String(f).replace(/\.[^.]+$/, '');
  const pretty = f => base(f).replace(/[_-]+/g, ' ').trim();
  const fUrl = f => FRAMES_DIR + encodeURIComponent(f);
  const needs = f => Number(levels[base(f).toLowerCase()]) || 1;

  function showError(msg) { const e = $('#error'); e.textContent = msg || ''; e.hidden = !msg; }

  window.EdenProfile = {
    setCover(url)  { $('#cover').style.backgroundImage = `url("${url || DEFAULT_COVER}")`; },
    setAvatar(url) { const a = $('#avatar'); if (url) { a.textContent = ''; a.style.backgroundImage = `url("${url}")`; } },
    setFrame(v) {                              // a frame URL, a file name (gold.png) or a bare name (gold)
      const f = $('#frameImg'); f.onerror = null;
      if (!v) { frameName = null; f.hidden = true; return; }
      const s = String(v), tail = s.split('/').pop();
      frameName = base(decodeURIComponent(tail)).toLowerCase();
      f.hidden = false;
      if (s.includes('/')) f.src = s;
      else if (IMG.test(s)) f.src = fUrl(s);
      else { f.onerror = () => { f.onerror = null; f.src = fUrl(s + '.apng'); }; f.src = fUrl(s + '.png'); }
    },
    setBio(text)   { $('#bio').textContent = text || ''; },
    setGuild(name) { $('#guildName').textContent = name || 'Lone Wolf'; $('#guildLabel').textContent = name ? 'Affiliation' : 'No Affiliation'; },
    setLevel(n)    { level = Number(n) || 1; },
    setStats(s)    { for (const k of ['xp', 'cards']) if (s[k] != null) $('#' + k).textContent = Number(s[k]).toLocaleString(); },
  };

  /* ---- cover / avatar upload ---- */
  const picker = $('#picker');
  let kind = null, btn = null;
  document.querySelectorAll('[data-upload]').forEach(b => b.addEventListener('click', () => { kind = b.dataset.upload; btn = b; picker.value = ''; picker.click(); }));
  picker.addEventListener('change', async () => {
    const file = picker.files[0]; if (!file || !kind) return;
    showError('');
    if (file.size > MAX_BYTES) return showError(`${kind === 'cover' ? 'Cover' : 'Avatar'} must be under 1 MB. This one is ${(file.size / 1048576).toFixed(1)} MB.`);
    btn.disabled = true;
    try {
      const r = await fetch(API.upload(kind), { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' }, credentials: 'same-origin' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.error || `Upload failed (server answered ${r.status}).`);
      (kind === 'cover' ? EdenProfile.setCover : EdenProfile.setAvatar)(d.url);
    } catch (e) { showError(e.message || 'Upload failed. Try again.'); }
    btn.disabled = false;
  });

  /* ---- frame picker (search + show more, like the /avatars gallery) ---- */
  const modal = $('#frameModal'), list = $('#frameList'), note = $('#frameNote'), opener = $('#frameBtn'), search = $('#frameSearch'), more = $('#frameMore');
  const close = () => { modal.hidden = true; opener.focus(); };
  $('#frameClose').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });

  const getJson = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); });
  async function loadList() {
    let l;
    try { l = await getJson(FRAMES_DIR + 'list.json'); if (!Array.isArray(l) || !l.length) throw 0; }
    catch {
      const t = await fetch(FRAMES_DIR + 'names.txt', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.text(); });
      l = t.replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()).filter(x => IMG.test(x))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    }
    all = l.filter(f => typeof f === 'string' && IMG.test(f));
    try { const lv = await getJson(FRAMES_DIR + 'levels.json'); levels = Object.fromEntries(Object.entries(lv).map(([k, v]) => [k.toLowerCase(), v])); } catch { levels = {}; }
    loaded = true;
  }

  function card(label, file, sub, disabled) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pf-fc' + ((file ? base(file).toLowerCase() : null) === frameName ? ' on' : ''); b.disabled = !!disabled;
    const a = document.createElement('div'); a.className = 'pf-fa';
    a.style.backgroundImage = $('#avatar').style.backgroundImage;
    if (!a.style.backgroundImage) a.textContent = $('#avatar').textContent;
    if (file) { const i = document.createElement('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.src = fUrl(file); a.append(i); }
    const t = document.createElement('span'); t.textContent = label; t.title = label;
    b.append(a, t);
    if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
    b.addEventListener('click', () => equip(file));
    return b;
  }

  function render() {
    list.textContent = '';
    if (!search.value.trim()) list.append(card('None', null, frameName ? '' : 'Equipped'));
    for (const f of shown.slice(0, limit)) {
      const lock = level < needs(f);
      list.append(card(pretty(f), f, lock ? `Level ${needs(f)}` : base(f).toLowerCase() === frameName ? 'Equipped' : '', lock));
    }
    more.hidden = shown.length <= limit;
    note.textContent = shown.length ? '' : (all.length ? 'No frames match your search.' : 'No frames are installed yet.');
  }
  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    shown = q ? all.filter(f => pretty(f).toLowerCase().includes(q)) : all.slice();
    limit = PAGE; render();
  }
  search.addEventListener('input', applyFilter);
  more.addEventListener('click', () => { limit += PAGE; render(); });

  async function equip(file) {
    note.textContent = 'Saving…';
    try {
      const r = await fetch(API.equip, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(file ? { frame: base(file), file } : { frame: null }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Could not save your frame (server answered ${r.status}).`);
      EdenProfile.setFrame(file ? fUrl(file) : null);
      close();
    } catch (e) { note.textContent = e.message || 'Could not save your frame. Try again.'; }
  }

  opener.addEventListener('click', async () => {
    modal.hidden = false; search.value = ''; list.textContent = ''; more.hidden = true;
    note.textContent = 'Loading frames…'; search.focus();
    try { if (!loaded) await loadList(); applyFilter(); }
    catch { note.textContent = 'Could not load frames. Close this and try again.'; }
  });
})();
