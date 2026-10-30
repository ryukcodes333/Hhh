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
  let countdown = null, poll = null;
  function stopTimers() { clearInterval(countdown); clearInterval(poll); countdown = poll = null; }
  function setLinked(linked) {
    $('getCode').hidden = linked;
    if (linked) {
      stopTimers(); $('codeBox').hidden = true;
      $('nextTitle').textContent = "You're all set.";
      $('nextText').textContent = 'Your WhatsApp is connected. Send .menu to the bot to get started.';
    }
  }
  async function getCode() {
    $('error').hidden = true; $('getCode').disabled = true;
    try {
      const data = await apiJson(await fetch('/api/link-code', { method: 'POST', credentials: 'same-origin' }));
      const end = new Date(data.expiresAt).getTime();
      $('codeValue').textContent = data.code.replace(/(\d{4})(\d{4})/, '$1 $2');
      $('codeBox').hidden = false;
      stopTimers();
      const tick = () => {
        const left = Math.max(0, Math.round((end - Date.now()) / 1000));
        $('codeHint').textContent = left ? `Send  .link ${data.code}  to the bot in WhatsApp — expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'This code expired. Tap Get link code for a new one.';
        if (!left) stopTimers();
      };
      tick(); countdown = setInterval(tick, 1000);
      poll = setInterval(() => load(true), 4000);   // flips to "connected" as soon as the bot links you
    } catch (err) { $('error').textContent = err.message; $('error').hidden = false; }
    finally { $('getCode').disabled = false; }
  }
  async function load(silent) {
    if (!silent) { $('error').hidden = true; $('refresh').disabled = true; $('refresh').textContent = 'LOADING…'; }
    try {
      const data = await apiJson(await fetch('/api/dashboard', { credentials: 'same-origin' }));
      const u = data.user;
      $('welcomeName').textContent = u.name || u.phone;
      $('phoneText').textContent = `+${u.phone}`;
      $('avatar').textContent = (u.name || 'BK').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
      $('role').textContent = String(u.role || 'member').toUpperCase();
      $('wallet').textContent = money(u.wallet); $('bank').textContent = money(u.bank); $('level').textContent = money(u.level); $('xp').textContent = money(u.xp);
      $('levelBadge').textContent = money(u.level || 1);
      const xpValue = Math.max(0, Number(u.xp) || 0);
      const xpPercent = xpValue % 100;
      $('xpPercent').textContent = `${xpPercent}%`;
      $('xpProgress').style.width = `${xpPercent}%`;
      $('xpProgressText').textContent = `${money(xpValue)} XP EARNED`;
      $('linkTitle').textContent = u.linked ? 'WhatsApp connected' : 'Connect your WhatsApp';
      $('linkDescription').textContent = u.linked ? 'Your bot profile is linked to this account.' : 'Send any command to the bot from the number you signed up with and it links automatically. Not working? Tap Get link code.';
      $('linkStatus').textContent = u.linked ? 'CONNECTED' : 'NOT LINKED';
      $('linkStatus').classList.toggle('online', u.linked);
      setLinked(u.linked);
    } catch (err) {
      if (err.message.includes('sign in') || err.message.includes('Please sign in')) { location.href = '/login'; return; }
      if (!silent) { $('error').textContent = err.message; $('error').hidden = false; }
    } finally { $('refresh').disabled = false; $('refresh').textContent = 'REFRESH ACCOUNT ↻'; }
  }
  $('refresh').addEventListener('click', () => load());
  $('getCode').addEventListener('click', getCode);
  $('logout').addEventListener('click', async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
    finally { location.href = '/login'; }
  });
  load();
})();
