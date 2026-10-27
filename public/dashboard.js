(() => {
  const $ = id => document.getElementById(id);
  const money = value => Number(value || 0).toLocaleString('en-NG', {maximumFractionDigits:0});
  async function load() {
    $('error').hidden = true; $('refresh').disabled = true; $('refresh').textContent = 'Refreshing…';
    try {
      const response = await fetch('/api/dashboard');
      const data = await response.json();
      if (response.status === 401) { location.href = '/login'; return; }
      if (!response.ok) throw new Error(data.error || 'Unable to load account.');
      const u = data.user;
      $('welcomeName').textContent = u.name || u.phone;
      $('phoneText').textContent = `+${u.phone}`;
      $('avatar').textContent = (u.name || 'BK').trim().split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase();
      $('role').textContent = String(u.role || 'member').toUpperCase();
      $('wallet').textContent = money(u.wallet); $('bank').textContent = money(u.bank); $('level').textContent = money(u.level); $('xp').textContent = money(u.xp);
      $('linkTitle').textContent = u.linked ? 'WhatsApp connected' : 'Connect your WhatsApp';
      $('linkDescription').textContent = u.linked ? 'Your bot profile is linked to this account.' : 'Link the WhatsApp account you use with the bot to connect your bot profile.';
      $('linkStatus').textContent = u.linked ? 'CONNECTED' : 'NOT LINKED';
      $('linkStatus').classList.toggle('online', u.linked);
    } catch (err) { $('error').textContent = err.message; $('error').hidden = false; }
    finally { $('refresh').disabled = false; $('refresh').textContent = 'Refresh account data ↻'; }
  }
  $('refresh').addEventListener('click', load);
  $('logout').addEventListener('click', async () => { await fetch('/api/auth/logout', {method:'POST'}); location.href = '/login'; });
  load();
})();
