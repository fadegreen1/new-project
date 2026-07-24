'use strict';

// Journal create/edit/delete via the read-only-safe CRUD API. These endpoints
// touch only the local journal database — never MEXC, never any exchange order.

(function () {
  var form = document.getElementById('journalForm');
  if (!form) return;
  var id = window.__ENTRY_ID__;
  var errBox = document.getElementById('jError');

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var data = Object.fromEntries(new FormData(form).entries());
    var url = id ? '/api/journal/' + id : '/api/journal';
    var method = id ? 'PUT' : 'POST';
    send(url, method, data);
  });

  var del = document.getElementById('deleteBtn');
  if (del) {
    del.addEventListener('click', function () {
      if (!confirm('Delete this trade?')) return;
      send('/api/journal/' + id, 'DELETE', null);
    });
  }

  function send(url, method, data) {
    var opts = { method: method, headers: { 'Content-Type': 'application/json' } };
    if (data) opts.body = JSON.stringify(data);
    fetch(url, opts)
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (res) {
        if (res.body.ok) { window.location.href = '/journal'; }
        else { showError(res.body.error || 'Request failed.'); }
      })
      .catch(function () { showError('Network error.'); });
  }

  function showError(msg) {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  }

  // Live PnL preview: when the trade is closed (exit filled) and PnL is left
  // blank, show what we'll compute so the user sees it before saving.
  var pnlHint = document.getElementById('pnlHint');
  function num(id) {
    var v = document.getElementById(id).value;
    return v === '' ? null : Number(v);
  }
  function updatePnlPreview() {
    if (!pnlHint) return;
    var pnlField = document.getElementById('pnl').value;
    if (pnlField !== '') { pnlHint.textContent = 'Using the value you typed.'; return; }
    var entry = num('entry'), exit = num('exit'), size = num('size');
    var side = document.getElementById('side').value;
    if (![entry, exit, size].every(function (x) { return x != null && isFinite(x); })) {
      pnlHint.textContent = 'Leave blank — we calculate it from entry, exit & size.';
      return;
    }
    var pnl = side === 'long' ? (exit - entry) * size : (entry - exit) * size;
    var sign = pnl >= 0 ? '+' : '';
    pnlHint.innerHTML = 'Will be saved as <strong>' + sign + pnl.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
      ' USDT</strong> (leave blank to use this).';
  }
  ['entry', 'exit', 'size', 'pnl', 'side'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) { el.addEventListener('input', updatePnlPreview); el.addEventListener('change', updatePnlPreview); }
  });
  updatePnlPreview();
})();
