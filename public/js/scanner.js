'use strict';

// Market scanner UI. On demand, it asks the server to scan the watchlist and
// renders the setups found. Each result links straight into the calculator,
// prefilled, so you can size the trade properly before taking it.

(function () {
  var btn = document.getElementById('scanBtn');
  if (!btn) return;
  var results = document.getElementById('scanResults');
  var meta = document.getElementById('scanMeta');

  var watchlistEl = document.getElementById('watchlist');
  var targetEl = document.getElementById('scanTarget');

  // Keep the "Scan" dropdown in sync with the watchlist box.
  function refreshTargets() {
    if (!targetEl || !watchlistEl) return;
    var prev = targetEl.value;
    var coins = (watchlistEl.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var opts = '<option value="all">All coins in watchlist</option>';
    coins.forEach(function (c) { opts += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
    targetEl.innerHTML = opts;
    if (prev && (prev === 'all' || coins.indexOf(prev) !== -1)) targetEl.value = prev;
  }
  if (watchlistEl) watchlistEl.addEventListener('input', refreshTargets);

  btn.addEventListener('click', scan);

  function scan() {
    var target = targetEl ? targetEl.value : 'all';
    var symbols = (target && target !== 'all') ? target : (watchlistEl ? watchlistEl.value : '') || '';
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
        quiet.map(function (r) { return esc(disp(r.symbol)); }).join(', ') + ' — no setups.</p></div>';
    }
    results.innerHTML = html;
  }

  function card(r) {
    var side = r.direction === 'bearish' ? 'short' : 'long';
    var link = '/?symbol=' + encodeURIComponent(r.symbol) + '&side=' + side + '&entry=' + r.lastPrice;
    if (r.suggestedStop != null) link += '&stop=' + r.suggestedStop;

    var rows = r.signals.map(function (s) {
      var arrow = s.direction === 'bullish' ? '↑' : s.direction === 'bearish' ? '↓' : '•';
      var cls = s.direction === 'bullish' ? 'pnl-pos' : s.direction === 'bearish' ? 'pnl-neg' : '';
      return '<li><span class="' + cls + '">' + arrow + ' ' + esc(s.label) + '</span> — ' + esc(s.detail) + '</li>';
    }).join('');

    var ctx = r.counterTrend ? '<span class="tag stale">⚠ counter-trend</span>' :
              r.withTrend ? '<span class="tag live">with trend</span>' : '';
    var vol = r.volumeConfirmed ? '<span class="tag live">vol ✔</span>' : '';
    var pos = r.positioning || {};
    var cx = r.context || {};
    var squeeze = pos.squeezeRisk ? '<span class="tag stale">⚠ squeeze risk</span>' : '';
    var mktTag = cx.fightingMarket ? '<span class="tag stale">⚠ vs BTC</span>' : '';
    var htfTag = cx.htfAligned ? '<span class="tag live">HTF ✔</span>'
               : (cx.htfNote && /against/.test(cx.htfNote)) ? '<span class="tag stale">⚠ HTF</span>' : '';
    var stopLine = r.suggestedStop != null
      ? '<div class="hint">Suggested stop ~' + fmtPrice(r.suggestedStop) + ' (1.5× ATR) · regime ' + esc(r.regime) + '</div>'
      : '<div class="hint">regime ' + esc(r.regime) + '</div>';

    var posLine = '';
    if (pos.fundingRate != null) {
      posLine = '<div class="hint">Funding ' + (pos.fundingRate * 100).toFixed(3) + '% (' + esc(pos.fundingState) +
        ' crowded, ' + esc(pos.fundingLevel) + ')' +
        (pos.oiChangePct != null ? ' · OI ' + (pos.oiChangePct >= 0 ? '+' : '') + pos.oiChangePct + '%' : '') + '</div>';
      if (pos.note) posLine += '<div class="hint">' + esc(pos.note) + '</div>';
    }

    var confBlock = '';
    if (r.confidence != null) {
      var gcls = r.grade && r.grade.charAt(0) === 'A' ? 'score-hi' : r.grade === 'B' ? 'score-mid' : 'score-lo';
      confBlock = '<div class="conf-row"><span class="conf ' + scoreCls(r.confidence) + '">' + r.confidence + '%<small> confidence</small></span>' +
        '<span class="grade ' + gcls + '">' + esc(r.grade || '') + '</span></div>';
      if (r.regimeDetail) confBlock += '<div class="hint">Regime: ' + esc(r.regimeDetail.label) +
        (r.fakeout ? ' · Fakeout ' + Math.round(r.fakeout.probability * 100) + '%' : '') + '</div>';
    }
    var planBlock = '';
    if (r.plan && r.plan.entry) {
      planBlock += '<div class="hint">Entry ' + fmtPrice(r.plan.entry.acceptableLow) + '–' + fmtPrice(r.plan.entry.acceptableHigh) + '</div>';
      if (r.plan.takeProfits) planBlock += '<div class="hint">TP ' + r.plan.takeProfits.map(function (t) { return fmtPrice(t.level) + ' (' + t.probability + '%)'; }).join(' / ') + '</div>';
    }
    if (r.expiresInMin) planBlock += '<div class="hint">Signal expires ~' + r.expiresInMin + ' min</div>';
    var st = r.structure || {};
    var stBits = [];
    if (st.volumeProfile) stBits.push('price ' + esc(st.volumeProfile.location) + ' (POC ' + fmtPrice(st.volumeProfile.poc) + ')');
    if (st.fvg && st.fvg.unfilled) stBits.push(st.fvg.unfilled + ' unfilled FVG');
    if (st.session) stBits.push(esc(st.session.name) + ' session');
    if (st.volForecast) stBits.push('exp. move 24h ±' + st.volForecast.m24h + '%');
    if (st.correlationBtc != null && Math.abs(st.correlationBtc) >= 0.8) stBits.push('⚠ ' + st.correlationBtc + ' corr to BTC');
    if (stBits.length) planBlock += '<div class="hint">' + stBits.join(' · ') + '</div>';
    var explainBlock = r.explanation ? '<p class="explain-text">' + esc(r.explanation) + '</p>' : '';

    return '<div class="card">' +
      '<div class="scan-head">' +
        '<h2 style="margin:0;">' + esc(disp(r.symbol)) + '</h2>' +
        '<span class="score ' + scoreCls(r.score) + '">' + r.score + '<small>/100</small></span>' +
      '</div>' +
      '<p class="sub" style="margin:4px 0 8px;">' + fmtPrice(r.lastPrice) + ' · ' + esc(r.direction) +
        ' ' + ctx + ' ' + htfTag + ' ' + mktTag + ' ' + vol + ' ' + squeeze + '</p>' +
      confBlock +
      '<ul class="siglist">' + rows + '</ul>' +
      stopLine +
      contextLine(cx) +
      posLine +
      planBlock +
      explainBlock +
      '<div class="btn-row"><a class="btn" href="' + link + '">Size this trade →</a></div>' +
      '</div>';
  }

  function scoreCls(s) { return s >= 70 ? 'score-hi' : s >= 45 ? 'score-mid' : 'score-lo'; }
  function disp(s) { return String(s).replace(/_/g, '/'); }
  function contextLine(cx) {
    if (!cx || (!cx.btcRegime && !cx.htfRegime)) return '';
    var parts = [];
    if (cx.btcRegime) parts.push('BTC ' + esc(cx.btcRegime));
    if (cx.htfRegime && cx.htfInterval) parts.push(esc(cx.htfInterval) + ' ' + esc(cx.htfRegime));
    return '<div class="hint">Context: ' + parts.join(' · ') + '</div>';
  }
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
  refreshTargets();
  scan();
})();
