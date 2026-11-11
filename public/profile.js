(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // Tabs (#overview, #deck, #inventory, #party, #achievements)
  function showTab(name) {
    if (!$('#tab-' + name)) name = 'overview';
    $$('.pf-tab').forEach(t => { const on = t.dataset.tab === name; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
    $$('.pf-panel').forEach(p => p.classList.toggle('on', p.id === 'tab-' + name));
  }
  $$('.pf-tab').forEach(t => t.addEventListener('click', () => { history.replaceState(null, '', '#' + t.dataset.tab); showTab(t.dataset.tab); }));
  showTab(location.hash.slice(1));

  // Public setters other scripts (dashboard.js) can call after loading the profile
  window.EdenProfile = {
    setCover(url)  { $('#cover').style.backgroundImage = url ? `url("${url}")` : ''; },
    setAvatar(url) { const a = $('#avatar'); if (url) { a.textContent = ''; a.style.backgroundImage = `url("${url}")`; } },
    setFrame(url)  { const f = $('#frameImg'); f.hidden = !url; if (url) f.src = url; },
    setBio(text)   { $('#bio').textContent = text || ''; },
    setGuild(name) { $('#guildName').textContent = name || 'Lone Wolf'; $('#guildLabel').textContent = name ? 'Affiliation' : 'No Affiliation'; },
    setStats(s)    { for (const k of ['xp', 'cards']) if (s[k] != null) $('#' + k).textContent = Number(s[k]).toLocaleString(); },
  };

  // Upload buttons. ASSUMPTION: your API accepts POST /api/profile/<cover|avatar|frame> with a multipart "file" field
  // and replies { url }. Change UPLOAD_URL / auth to match your backend.
  const UPLOAD_URL = kind => `/api/profile/${kind}`;
  const picker = $('#picker');
  let kind = null, btn = null;
  $$('[data-upload]').forEach(b => b.addEventListener('click', () => { kind = b.dataset.upload; btn = b; picker.value = ''; picker.click(); }));
  picker.addEventListener('change', async () => {
    const file = picker.files[0]; if (!file || !kind) return;
    const err = $('#error'); err.hidden = true;
    if (file.size > 5 * 1024 * 1024) { err.textContent = 'Image is too large. Use one under 5 MB.'; err.hidden = false; return; }
    btn.disabled = true;
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch(UPLOAD_URL(kind), { method: 'POST', body: fd, credentials: 'include' });
      if (!r.ok) throw new Error();
      const { url } = await r.json();
      ({ cover: EdenProfile.setCover, avatar: EdenProfile.setAvatar, frame: EdenProfile.setFrame })[kind](url);
    } catch { err.textContent = 'Upload failed. Try again.'; err.hidden = false; }
    btn.disabled = false;
  });
})();
