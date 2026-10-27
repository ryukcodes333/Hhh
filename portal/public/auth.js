(() => {
  const $ = id => document.getElementById(id);
  let mode = location.pathname === '/login' ? 'login' : 'signup';
  const form = $('authForm');
  function setMode(next) {
    mode = next;
    $('signupTab').classList.toggle('active', mode === 'signup');
    $('loginTab').classList.toggle('active', mode === 'login');
    $('nameLabel').hidden = mode === 'login'; $('name').hidden = mode === 'login'; $('name').required = mode === 'signup';
    $('heading').innerHTML = mode === 'signup' ? 'Create your account<span>.</span>' : 'Welcome back<span>.</span>';
    $('subheading').textContent = mode === 'signup' ? 'One account for your Black Knights experience.' : 'Sign in to access your member dashboard.';
    $('password').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    $('password').placeholder = mode === 'signup' ? 'At least 10 characters' : 'Your password';
    $('submit').innerHTML = mode === 'signup' ? 'Create account <span>↗</span>' : 'Sign in <span>↗</span>';
    $('error').hidden = true; $('success').hidden = true;
  }
  $('signupTab').addEventListener('click', () => setMode('signup'));
  $('loginTab').addEventListener('click', () => setMode('login'));
  form.addEventListener('submit', async event => {
    event.preventDefault(); $('error').hidden = true; $('success').hidden = true;
    const button = $('submit'); button.disabled = true; button.textContent = 'Please wait…';
    try {
      const response = await fetch(`/api/auth/${mode}`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({name:$('name').value, phone:$('phone').value, password:$('password').value}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed.');
      location.href = '/dashboard';
    } catch (err) { $('error').textContent = err.message; $('error').hidden = false; }
    finally { button.disabled = false; button.innerHTML = mode === 'signup' ? 'Create account <span>↗</span>' : 'Sign in <span>↗</span>'; }
  });
  fetch('/api/me').then(r => { if (r.ok) location.href = '/dashboard'; }).catch(() => {});
  setMode(mode);
})();
