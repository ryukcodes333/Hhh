(() => {
  const $ = id => document.getElementById(id);
  const money = value => Number(value || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 });
  async function apiJson(response) {
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); }
    catch {
      if (raw.trim().startsWith('<') || /^The page/i.test(raw.trim())) {
        throw new Error('The portal API is unavailable on this host. Serve the website through portal/server.js, not as a static-only site.');
      }
      throw new Error('The server returned an unreadable response. Please refresh and try again.');
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  async function load() {
    $('error').hidden = true; $('refresh').disabled = true; $('refresh').textContent = 'LOADING…';
    try {
      const data = await apiJson(await fetch('/api/dashboard', { credentials: 'same-origin' }));
      const u = data.user;
      $('welcomeName').textContent = u.name || u.phone;
      $('phoneText').textContent = `+${u.phone}`;
      $('avatar').textContent = (u.name || 'BK').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
      $('role').textContent = String(u.role || 'member').toUpperCase();
      $('wallet').textContent = money(u.wallet); $('bank').textContent = money(u.bank); $('level').textContent = money(u.level); $('xp').textContent = money(u.xp);
      $('linkTitle').textContent = u.linked ? 'WhatsApp connected' : 'Connect your WhatsApp';
      $('linkDescription').textContent = u.linked ? 'Your bot profile is linked to this account.' : 'Link the WhatsApp account you use with the bot to connect your bot profile.';
      $('linkStatus').textContent = u.linked ? 'CONNECTED' : 'NOT LINKED';
      $('linkStatus').classList.toggle('online', u.linked);
    } catch (err) {
      if (err.message.includes('sign in') || err.message.includes('Please sign in')) { location.href = '/login'; return; }
      $('error').textContent = err.message; $('error').hidden = false;
    } finally { $('refresh').disabled = false; $('refresh').textContent = 'REFRESH ACCOUNT ↻'; }
  }
  $('refresh').addEventListener('click', load);
  $('logout').addEventListener('click', async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
    finally { location.href = '/login'; }
  });
  load();
})();
