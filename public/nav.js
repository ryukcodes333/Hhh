(() => {
  const $ = id => document.getElementById(id);
  const burger = $('burger'), drawer = $('drawer');
  if (burger && drawer) {
    const set = o => { drawer.classList.toggle('open', o); burger.setAttribute('aria-expanded', o); document.body.style.overflow = o ? 'hidden' : ''; };
    burger.addEventListener('click', () => set(!drawer.classList.contains('open')));
    drawer.querySelectorAll('a').forEach(a => a.addEventListener('click', () => set(false)));
    matchMedia('(min-width:861px)').addEventListener('change', e => { if (e.matches) set(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  }
  const show = user => {
    document.querySelectorAll('[data-authonly]').forEach(e => { e.hidden = false; });
    $('loginLink').hidden = true; $('signupLink').hidden = true; $('profileBtn').hidden = false;
    $('profileInitial').textContent = ((user && (user.name || user.phone)) || 'B').trim()[0].toUpperCase();
    $('drawerGuest').hidden = true; $('drawerProfile').hidden = false;
  };
  try { if (localStorage.getItem('bk_in')) show(null); } catch {}
  fetch('/api/me', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : (r.status === 401 ? false : null)).then(d => {
    if (d && d.user) { show(d.user); try { localStorage.setItem('bk_in', '1'); } catch {} }
    else if (d === false) { try { localStorage.removeItem('bk_in'); } catch {} document.querySelectorAll('[data-authonly]').forEach(e => { e.hidden = true; }); $('loginLink').hidden = false; $('signupLink').hidden = false; $('profileBtn').hidden = true; $('drawerGuest').hidden = false; $('drawerProfile').hidden = true; }
  }).catch(() => {});
})();
