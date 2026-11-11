(() => {
  const $ = (s, r = document) => r.querySelector(s);

  /* ---- endpoints: change here if your server uses other paths ---- */
  const API = {
    upload: kind => `/api/profile/${kind}`,   // POST multipart "file" (cover | avatar) -> { url }
    frames: '/api/frames',                    // GET -> { frames: [{ name, level, url? }] }
    equip: '/api/profile/frame',              // POST { frame: name | null } -> { ok: true }
  };
  const DEFAULT_COVER = '/assets/bg.jpg';     // same image the bot uses by default
  const MAX_BYTES = 1024 * 1024;              // 1 MB limit for cover and avatar

  let level = 1, frameName = null;
  const frameUrl = n => `/assets/frames/${n}.png`;
  const nameOf = v => String(v).split('/').pop().replace(/\.\w+$/, '');

  function showError(msg) { const e = $('#error'); e.textContent = msg || ''; e.hidden = !msg; }

  window.EdenProfile = {
    setCover(url)  { $('#cover').style.backgroundImage = `url("${url || DEFAULT_COVER}")`; },
    setAvatar(url) { const a = $('#avatar'); if (url) { a.textContent = ''; a.style.backgroundImage = `url("${url}")`; } },
    setFrame(v) {                              // accepts a frame name or a URL
      const f = $('#frameImg');
      frameName = v ? nameOf(v) : null;
      f.hidden = !v; f.onerror = null;
      if (!v) return;
      const isUrl = /[\/.]/.test(v);
      f.onerror = () => { f.onerror = null; f.src = `/assets/frames/${frameName}.apng`; };
      f.src = isUrl ? v : frameUrl(v);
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
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch(API.upload(kind), { method: 'POST', body: fd, credentials: 'same-origin' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.error);
      (kind === 'cover' ? EdenProfile.setCover : EdenProfile.setAvatar)(d.url);
    } catch (e) { showError(e.message || 'Upload failed. Try again.'); }
    btn.disabled = false;
  });

  /* ---- frame picker ---- */
  const modal = $('#frameModal'), list = $('#frameList'), note = $('#frameNote'), opener = $('#frameBtn');
  const close = () => { modal.hidden = true; opener.focus(); };
  $('#frameClose').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });

  function card(label, name, src, sub, disabled) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pf-fc' + (frameName === name ? ' on' : ''); b.disabled = !!disabled;
    const a = document.createElement('div'); a.className = 'pf-fa';
    a.style.backgroundImage = $('#avatar').style.backgroundImage;
    if (!a.style.backgroundImage) a.textContent = $('#avatar').textContent;
    if (src) { const i = document.createElement('img'); i.alt = ''; i.src = src; a.append(i); }
    const t = document.createElement('span'); t.textContent = label;
    b.append(a, t);
    if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
    b.addEventListener('click', () => equip(name));
    return b;
  }

  async function equip(name) {
    note.textContent = 'Saving…';
    try {
      const r = await fetch(API.equip, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame: name }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error);
      EdenProfile.setFrame(name);
      close();
    } catch (e) { note.textContent = e.message || 'Could not save your frame. Try again.'; }
  }

  opener.addEventListener('click', async () => {
    modal.hidden = false; list.textContent = ''; note.textContent = 'Loading frames…';
    $('#frameClose').focus();
    try {
      const r = await fetch(API.frames, { credentials: 'same-origin' });
      const d = await r.json();
      if (!r.ok) throw new Error();
      list.append(card('None', null, '', frameName ? '' : 'Equipped'));
      for (const f of d.frames || []) {
        const locked = level < (f.level || 1);
        list.append(card(f.name, f.name, f.url || frameUrl(f.name), locked ? `Level ${f.level}` : frameName === f.name ? 'Equipped' : '', locked));
      }
      note.textContent = (d.frames || []).length ? '' : 'No frames are installed yet.';
    } catch { note.textContent = 'Could not load frames. Close this and try again.'; }
  });
})();
