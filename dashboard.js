(() => {
  const $ = id => document.getElementById(id);
  const money = v => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  async function apiJson(r) {
    const raw = await r.text(); let d;
    try { d = JSON.parse(raw); } catch { throw new Error('Could not reach the server. Please refresh and try again.'); }
    if (!r.ok) { const e = new Error(d.error || `Request failed (${r.status}).`); e.status = r.status; throw e; }
    return d;
  }
  /* mobile menu */
  const burger = $('burger'), drawer = $('drawer');
  burger.addEventListener('click', () => { const o = !drawer.classList.contains('open'); drawer.classList.toggle('open', o); burger.setAttribute('aria-expanded', o); document.body.style.overflow = o ? 'hidden' : ''; });
  /* community link from config.js */
  const community = e => { e.preventDefault(); const u = (window.BK || {}).COMMUNITY_URL; if (u) window.open(u, '_blank', 'noopener,noreferrer'); else alert('Community link coming soon.'); };
  ['communityLink', 'communityLink2'].forEach(id => $(id)?.addEventListener('click', community));
  /* sign out */
  async function logout() {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } finally { try { localStorage.removeItem('bk_in'); } catch {} location.href = '/'; }
  }
  $('logout').addEventListener('click', logout); $('logout2').addEventListener('click', logout);

  async function load() {
    try {
      const { user: u } = await apiJson(await fetch('/api/dashboard', { credentials: 'same-origin' }));
      if (!u) throw new Error('The profile server sent the wrong data. Your /api address may be pointing at the bot instead of the website API.');
      try { localStorage.setItem('bk_in', '1'); } catch {}
      const name = u.name || u.phone;
      $('welcomeName').textContent = name;
      $('phoneText').textContent = `+${u.phone}`;
      $('avatar').textContent = name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase() || '🍃';
      $('role').textContent = String(u.role || 'member').toUpperCase();
      $('levelBadge').textContent = `LV ${money(u.level || 1)}`; $('level').textContent = money(u.level || 1);
      $('wallet').textContent = money(u.wallet); $('bank').textContent = money(u.bank); $('gems').textContent = money(u.gems);
      $('total').textContent = money((Number(u.wallet) || 0) + (Number(u.bank) || 0));
      const xp = Math.max(0, Number(u.xp) || 0), pct = xp % 100;
      $('xpPercent').textContent = `${pct}%`; $('track').setAttribute('aria-valuenow', pct);
      requestAnimationFrame(() => { $('xpProgress').style.width = `${pct}%`; });
      $('xpProgressText').textContent = `${money(xp)} XP earned`; $('xpLeft').textContent = `${100 - pct} XP to next level`;

      /* new profile fields: these must come back from /api/dashboard (all optional) */
      const P = window.EdenProfile;
      if (P) {
        P.setStats({ xp: xp, cards: u.cards });
        P.setCover(u.cover); P.setAvatar(u.avatar); P.setFrame(u.frame);
        P.setBio(u.bio); P.setGuild(u.guild);
      }
    } catch (err) {
      if (err.status === 401) { try { localStorage.removeItem('bk_in'); } catch {} location.href = '/login'; return; }
      $('error').textContent = err.message; $('error').hidden = false;
    }
  }
  load();
})();
