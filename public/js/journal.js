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
})();
