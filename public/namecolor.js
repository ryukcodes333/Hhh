// public/namecolor.js - staff name colour picker for the profile page
(function () {
  var h1 = document.getElementById('welcomeName');
  if (!h1) return;

  function paint(color) {
    if (color) {
      h1.style.setProperty('color', color, 'important');
      h1.style.setProperty('-webkit-text-fill-color', color, 'important');
      h1.style.setProperty('background-image', 'none', 'important');
    } else {
      h1.style.removeProperty('color');
      h1.style.removeProperty('-webkit-text-fill-color');
      h1.style.removeProperty('background-image');
    }
  }

  function api(method, body) {
    var opts = { method: method, credentials: 'same-origin' };
    if (body) { opts.headers = { 'Content-Type': 'application/json' }; opts.body = JSON.stringify(body); }
    return fetch('/api/profile/color', opts).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, j: j }; });
    });
  }

  function build(saved) {
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px;font-size:14px';
    var label = document.createElement('span');
    label.textContent = 'Name colour';
    label.style.opacity = '.8';
    var input = document.createElement('input');
    input.type = 'color';
    input.value = saved || '#8ff0a4';
    input.style.cssText = 'width:42px;height:32px;border:0;background:none;padding:0;cursor:pointer';
    var save = document.createElement('button');
    save.type = 'button'; save.className = 'btn sm'; save.textContent = 'Save';
    var reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'btn sm'; reset.textContent = 'Reset';
    var msg = document.createElement('span');
    msg.style.opacity = '.8';

    input.addEventListener('input', function () { paint(input.value); msg.textContent = ''; });
    save.addEventListener('click', function () {
      msg.textContent = 'Saving...';
      api('POST', { color: input.value }).then(function (r) {
        msg.textContent = r.ok ? 'Saved!' : (r.j.error || 'Could not save.');
        if (r.ok) paint(r.j.color);
      }).catch(function () { msg.textContent = 'Could not save.'; });
    });
    reset.addEventListener('click', function () {
      msg.textContent = 'Saving...';
      api('POST', { color: null }).then(function (r) {
        msg.textContent = r.ok ? 'Back to default.' : (r.j.error || 'Could not save.');
        if (r.ok) paint(null);
      }).catch(function () { msg.textContent = 'Could not save.'; });
    });

    box.appendChild(label); box.appendChild(input); box.appendChild(save); box.appendChild(reset); box.appendChild(msg);
    (h1.parentNode || document.body).appendChild(box);
  }

  api('GET').then(function (r) {
    if (!r.ok) return;
    paint(r.j.color);
    if (r.j.staff) build(r.j.color);   // non-staff never see the picker
  }).catch(function () {});
})();
