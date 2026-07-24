'use strict';

// Market scanner UI. On demand, it asks the server to scan the watchlist and
// renders the setups found. Each result links straight into the calculator,
// prefilled, so you can size the trade properly before taking it.

(function () {
  var btn = document.getElementById('scanBtn');
  if (!btn) return;
  var results = document.getElementById('scanResults');
  var meta = document.getElementById('scanMeta');

  btn.addEventListener('click', scan);

  function scan() {
    var symbols = document.getElementById('watchlist').value || '';
    var interval = document.getElementById('interval').value;
    btn.disabled = true;
    meta.textContent = 'Scanning…';
    results.innerHTML = '';
    fetch('/api/scan?symbols=' + encodeURIComponent(symbols) + '&interval=' + encodeURIComponent(interval))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false;
        if (!j.ok) { meta.textContent = '⚠ ' + (j.error || 'Scan failed.'); return; }
        render(j);
      })
      .catch(function () { btn.disabled = false; meta.textContent = '⚠ Network error while scanning.'; });
  }

  function render(j) {
    var withSignals = j.results.filter(function (r) { return r.count > 0; });
    var quiet = j.results.filter(function (r) { return r.count === 0; });
    meta.textContent = 'Scanned ' + j.results.length + ' symbol(s) at ' +
      new Date(j.scannedAt).toLocaleTimeString() + ' · ' + withSignals.length + ' with setups' +
      (j.errors && j.errors.length ? ' · ' + j.errors.length + ' failed' : '');

    var html = '';
    if (!withSignals.length) {
      html += '<div class="card"><p class="sub" style="margin:0;">No setups on the watchlist right now. Try another timeframe or check back later.</p></div>';
    }
    withSignals.forEach(function (r) {
      html += card(r);
    });
    if (quiet.length) {
      html += '<div class="card"><h2>Quiet</h2><p class="sub" style="margin:0;">' +
        quiet.map(function (r) { return esc(r.symbol); }).join(', ') + ' — no setups.</p></div>';
    }
    results.innerHTML = html;
  }

  function card(r) {
    var biasClass = r.bias === 'bullish' ? 'safe' : r.bias === 'bearish' ? 'unsafe' : 'estimate';
    var side = r.bias === 'bearish' ? 'short' : 'long';
    var link = '/?symbol=' + encodeURIComponent(r.symbol) + '&side=' + side;
    var rows = r.signals.map(function (s) {
      var arrow = s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•';
      var cls = s.direction === 'bullish' ? 'pnl-pos' : s.direction === 'bearish' ? 'pnl-neg' : '';
      return '<li><span class="' + cls + '">' + arrow + ' ' + esc(s.label) + '</span> — ' + esc(s.detail) + '</li>';
    }).join('');
    return '<div class="card">' +
      '<h2>' + esc(r.symbol) + ' <span class="tag ' + tagCls(r.bias) + '">' + esc(r.bias) + '</span></h2>' +
      '<p class="sub" style="margin:0 0 8px;">Price ' + fmtPrice(r.lastPrice) + ' · ' + esc(r.interval) + '</p>' +
      '<ul class="siglist">' + rows + '</ul>' +
      '<div class="btn-row"><a class="btn" href="' + link + '">Size this trade →</a></div>' +
      '</div>';
  }

  function tagCls(bias) { return bias === 'bullish' ? 'live' : (bias === 'bearish' || bias === 'mixed') ? 'stale' : ''; }
  function fmtPrice(n) {
    if (n == null || !isFinite(n)) return '—';
    var abs = Math.abs(n), dp = abs >= 1000 ? 2 : abs >= 1 ? 3 : 6;
    return '$' + n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Auto-run one scan on page load.
  scan();
})();
