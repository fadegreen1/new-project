'use strict';

// Backtest UI: run the walk-forward backtest and render the summary, the
// score-band breakdown (the key check), and per-signal results.

(function () {
  var btn = document.getElementById('runBtn');
  if (!btn) return;
  var results = document.getElementById('btResults');
  var meta = document.getElementById('btMeta');

  btn.addEventListener('click', run);

  function run() {
    var q = new URLSearchParams({
      symbol: document.getElementById('symbol').value || 'BTC/USDT',
      interval: document.getElementById('interval').value,
      rr: document.getElementById('rr').value || '1.5',
      minScore: document.getElementById('minScore').value || '0',
    });
    btn.disabled = true;
    meta.textContent = 'Running… (replaying candles bar by bar)';
    results.innerHTML = '';
    fetch('/api/backtest?' + q.toString())
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false;
        if (!j.ok) { meta.textContent = '⚠ ' + (j.error || 'Backtest failed.'); return; }
        render(j);
      })
      .catch(function () { btn.disabled = false; meta.textContent = '⚠ Network error.'; });
  }

  function render(j) {
    meta.textContent = String(j.symbol).replace(/_/g, '/') + ' · ' + j.interval + ' · ' + j.bars + ' candles' +
      (j.note ? ' · ' + j.note : '');
    var s = j.summary;
    var html = '';

    html += '<div class="card"><h2>Overall</h2>' + statGrid([
      ['Trades', s.count],
      ['Win rate', pct(s.winRate)],
      ['Expectancy', rfmt(s.avgR) + ' <small>R/trade</small>', cls(s.avgR)],
      ['Total', rfmt(s.totalR) + ' <small>R</small>', cls(s.totalR)],
      ['Wins / Losses', s.wins + ' / ' + s.losses],
      ['Avg hold', s.avgHoldBars == null ? '—' : s.avgHoldBars + ' <small>bars</small>']
    ]) + '</div>';

    html += '<div class="card"><h2>By score band <span class="opt">(does a higher score do better?)</span></h2>' +
      bandTable(j.byScoreBand) + '</div>';

    html += '<div class="card"><h2>By signal</h2>' + signalTable(j.bySignal) + '</div>';

    if (j.monteCarlo) {
      var m = j.monteCarlo;
      html += '<div class="card"><h2>Monte Carlo <span class="opt">(' + m.sims + ' resamples)</span></h2>' + statGrid([
        ['Robustness', m.robustnessPct + '%', m.robustnessPct >= 60 ? 'pnl-pos' : 'pnl-neg'],
        ['Expectancy (mean)', rfmt(m.expectancyMean) + ' <small>R</small>', cls(m.expectancyMean)],
        ['90% band', rfmt(m.expectancyP5) + ' to ' + rfmt(m.expectancyP95) + ' <small>R</small>'],
        ['Worst drawdown', '-' + m.worstDrawdownR + ' <small>R</small>', 'pnl-neg']
      ]) + '<p class="hint" style="margin-top:8px;">Robustness = share of resampled runs that ended positive. A wide or below-zero band means the edge is fragile.</p></div>';
    }

    results.innerHTML = html;
  }

  function statGrid(rows) {
    return '<div class="metrics">' + rows.map(function (r) {
      return '<div class="metric"><div class="k">' + r[0] + '</div><div class="v ' + (r[2] || '') + '">' + r[1] + '</div></div>';
    }).join('') + '</div>';
  }

  function bandTable(bands) {
    var headers = ['Band', 'Trades', 'Win rate', 'Avg R', 'Total R'];
    var order = ['high (70-100)', 'mid (45-69)', 'low (0-44)'];
    var rows = order.map(function (k) {
      var a = bands[k] || { count: 0 };
      return row([k, a.count, pct(a.winRate), rfmt(a.avgR), rfmt(a.totalR)], cls(a.avgR), headers);
    }).join('');
    return table(headers, rows);
  }

  function signalTable(bySignal) {
    var headers = ['Signal', 'Trades', 'Win rate', 'Avg R', 'Total R'];
    var keys = Object.keys(bySignal).sort(function (a, b) { return (bySignal[b].avgR || -9) - (bySignal[a].avgR || -9); });
    if (!keys.length) return '<p class="sub" style="margin:0;">No signals fired.</p>';
    var rows = keys.map(function (k) {
      var a = bySignal[k];
      return row([k.replace(/_/g, ' '), a.count, pct(a.winRate), rfmt(a.avgR), rfmt(a.totalR)], cls(a.avgR), headers);
    }).join('');
    return table(headers, rows);
  }

  function table(headers, rows) {
    return '<div class="table-wrap"><table class="rtable"><thead><tr>' +
      headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function row(cells, avgCls, labels) {
    return '<tr>' + cells.map(function (c, idx) {
      var extra = (idx === 3) ? ' class="' + avgCls + '"' : '';
      return '<td data-label="' + labels[idx] + '"' + extra + '>' + c + '</td>';
    }).join('') + '</tr>';
  }

  function pct(v) { return v == null ? '—' : Math.round(v * 100) + '%'; }
  function rfmt(v) { return v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2); }
  function cls(v) { return v == null ? '' : v >= 0 ? 'pnl-pos' : 'pnl-neg'; }
})();
