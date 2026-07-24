'use strict';

// Live recompute: debounce input, POST the single shared form to /api/calc,
// render sizer + liquidation + safety together. One calculation, one source
// of truth (the server). All math lives server-side so formulas are never
// duplicated or allowed to drift.

(function () {
  var form = document.getElementById('riskForm');
  if (!form) return;

  var els = {
    formError: document.getElementById('formError'),
    // safety
    safetyCard: document.getElementById('safetyCard'),
    safety: document.getElementById('safety'),
    safetyRatio: document.getElementById('safetyRatio'),
    safetyVerdict: document.getElementById('safetyVerdict'),
    safetyExplain: document.getElementById('safetyExplain'),
    safetyWarning: document.getElementById('safetyWarning'),
    safetyNotice: document.getElementById('safetyNotice'),
    safetyTag: document.getElementById('safetyTag'),
    markNote: document.getElementById('markNote'),
    // liq
    liqTag: document.getElementById('liqTag'),
    liqUnavailable: document.getElementById('liqUnavailable'),
    liqMetrics: document.getElementById('liqMetrics'),
    liqPrice: document.getElementById('liqPrice'),
    liqBuffered: document.getElementById('liqBuffered'),
    liqMmr: document.getElementById('liqMmr'),
    liqTier: document.getElementById('liqTier'),
    // sizer
    pRisk: document.getElementById('pRisk'),
    pStopDist: document.getElementById('pStopDist'),
    pNotional: document.getElementById('pNotional'),
    pQty: document.getElementById('pQty'),
    pMargin: document.getElementById('pMargin'),
    pLev: document.getElementById('pLev'),
  };

  var timer = null;
  var seq = 0;

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  }

  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);

  function run() {
    var data = Object.fromEntries(new FormData(form).entries());
    var mySeq = ++seq;
    fetch('/api/calc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (res) {
        if (mySeq !== seq) return; // a newer request superseded this one
        if (!res.body.ok) { showError(res.body.error, res.body.details); return; }
        clearError();
        render(res.body.result);
      })
      .catch(function () {
        if (mySeq !== seq) return;
        showError('Network error while calculating.');
      });
  }

  var lastResult = null;

  function render(r) {
    lastResult = r;
    renderSizer(r.sizer, r.input);
    renderLiquidation(r.liquidation);
    renderSafety(r);
    els.markNote.textContent = r.notes.markPriceWarning;
  }

  function renderSizer(s, input) {
    els.pRisk.innerHTML = usd(s.riskAmount);
    els.pStopDist.textContent = pct(s.stopDistance);
    els.pNotional.innerHTML = usd(s.notional);
    els.pQty.textContent = num(s.quantity, 6);
    els.pMargin.innerHTML = usd(s.margin);
    els.pLev.textContent = input.leverage + '×';
  }
  function usd(n) { return money(n) + ' <small>USDT</small>'; }

  function renderLiquidation(liq) {
    if (liq.available) {
      show(els.liqMetrics); hide(els.liqUnavailable);
      els.liqPrice.innerHTML = usd(liq.price);
      els.liqBuffered.innerHTML = usd(liq.bufferedPrice);
      els.liqMmr.textContent = pct(liq.mmr, 3);
      els.liqTier.textContent = tierLabel(liq);
      els.liqTag.innerHTML = liqTag(liq);
    } else {
      hide(els.liqMetrics); show(els.liqUnavailable);
      els.liqUnavailable.textContent = liq.message || 'Liquidation unavailable.';
      els.liqTag.innerHTML = liq.status === 'cross-unsupported'
        ? '<span class="tag">cross</span>'
        : '<span class="tag stale">unavailable</span>';
    }
  }

  function renderSafety(r) {
    var s = r.safety;
    var liq = r.liquidation;

    // Reset classes/messages.
    els.safety.className = 'safety';
    hide(els.safetyWarning); hide(els.safetyNotice);
    els.safetyTag.innerHTML = '';

    if (!s.available) {
      els.safetyRatio.textContent = '—';
      els.safetyVerdict.textContent = liq.status === 'cross-unsupported'
        ? 'Cross margin — not evaluated'
        : 'Liquidation data needed';
      els.safetyExplain.textContent = s.message || '';
      return;
    }

    var ratioText = s.ratio.toFixed(2);

    if (s.verdictSuppressed) {
      // Manual estimate: amber, no safe/unsafe verdict, ratio marked estimated.
      els.safety.classList.add('estimate');
      els.safetyRatio.innerHTML = '~' + ratioText + ' <small>(estimated)</small>';
      els.safetyVerdict.textContent = 'ESTIMATE — verdict withheld';
      els.safetyExplain.textContent = s.message || '';
      els.safetyTag.innerHTML = '<span class="tag est">estimate</span>';
      show(els.safetyNotice);
      els.safetyNotice.textContent = liq.message || 'MMR entered manually — not from MEXC.';
      return;
    }

    els.safetyRatio.innerHTML = ratioText + ' <small>×</small>';
    els.safetyExplain.textContent =
      'Liquidation is ' + ratioText + '× as far from entry as your stop (after a 0.5% fee/funding buffer). Aim for ≥ ' + s.threshold + '×.';

    if (s.safe) {
      els.safety.classList.add('safe');
      els.safetyVerdict.textContent = 'SAFE — liquidation is comfortably beyond the stop';
    } else {
      els.safety.classList.add('unsafe');
      els.safetyVerdict.textContent = 'TOO CLOSE — liquidation sits near your stop';
      show(els.safetyWarning);
      els.safetyWarning.innerHTML =
        '<strong>Liquidation is too close to your stop.</strong> Reduce leverage or add margin. ' +
        'Do <em>not</em> widen your stop — that just moves the stop toward liquidation while increasing your loss.';
    }

    // Stale-cache note (real data, just old): informational amber, verdict stands.
    if (liq.tierStatus === 'stale' && liq.message) {
      show(els.safetyNotice);
      els.safetyNotice.textContent = liq.message;
    }
  }

  // --- helpers ---
  function liqTag(liq) {
    if (liq.estimate) return '<span class="tag est">estimate</span>';
    if (liq.tierStatus === 'live') return '<span class="tag live">live MEXC</span>';
    if (liq.tierStatus === 'stale') return '<span class="tag stale">cached (stale)</span>';
    if (liq.tierStatus === 'cached-fresh') return '<span class="tag">cached</span>';
    return '';
  }
  function tierLabel(liq) {
    if (!liq.tier) return '—';
    var base = 'Tier ' + liq.tier.level + (liq.tier.tiered ? '' : ' (flat MMR)');
    if (liq.tier.beyondMaxTier) base += ' — above max tier';
    return base;
  }

  function money(n) {
    if (n == null || !isFinite(n)) return '—';
    var abs = Math.abs(n);
    var dp = abs >= 1000 ? 2 : abs >= 1 ? 2 : 6;
    return n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function num(n, dp) {
    if (n == null || !isFinite(n)) return '—';
    return n.toLocaleString(undefined, { maximumFractionDigits: dp || 4 });
  }
  function pct(n, dp) {
    if (n == null || !isFinite(n)) return '—';
    return (n * 100).toFixed(dp == null ? 2 : dp) + '%';
  }

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function showError(msg, details) {
    els.formError.classList.remove('hidden');
    els.formError.textContent = (details && details.length ? details.join('; ') : msg) || 'Invalid input.';
  }
  function clearError() { els.formError.classList.add('hidden'); }

  // --- Optional MEXC account connection (read-only) ---
  var balanceBtn = document.getElementById('useMexcBalance');
  var balanceMsg = document.getElementById('balanceMsg');

  function initAccount() {
    if (!balanceBtn) return;
    fetch('/api/account/status')
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.configured) balanceBtn.classList.remove('hidden'); })
      .catch(function () { /* account features simply stay hidden */ });
  }

  if (balanceBtn) {
    balanceBtn.addEventListener('click', function () {
      balanceMsg.textContent = 'Fetching balance from MEXC…';
      fetch('/api/account/balance')
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
        .then(function (res) {
          if (!res.body.ok) { balanceMsg.textContent = '⚠ ' + res.body.error; return; }
          var b = res.body.balance;
          var val = b.availableBalance != null ? b.availableBalance : b.equity;
          if (val == null) { balanceMsg.textContent = '⚠ No usable USDT balance returned.'; return; }
          document.getElementById('balance').value = val;
          balanceMsg.textContent = 'Loaded available USDT balance (' + val + ').';
          schedule();
        })
        .catch(function () { balanceMsg.textContent = '⚠ Network error fetching balance.'; });
    });
  }

  // --- Live price (public MEXC ticker) ---
  var symbolEl = document.getElementById('symbol');
  var livePriceEl = document.getElementById('livePrice');
  var useLiveBtn = document.getElementById('useLivePrice');
  var latestLive = null; // { lastPrice, markPrice }
  var priceTimer = null;
  var priceSeq = 0;

  function fetchPrice() {
    if (!symbolEl || !livePriceEl) return;
    var sym = (symbolEl.value || '').trim().toUpperCase();
    if (!sym) { livePriceEl.textContent = ''; useLiveBtn.classList.add('hidden'); return; }
    var mySeq = ++priceSeq;
    livePriceEl.className = 'live-muted';
    livePriceEl.textContent = 'Fetching live price…';
    fetch('/api/price?symbol=' + encodeURIComponent(sym))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (mySeq !== priceSeq) return;
        if (!j.ok || j.lastPrice == null) {
          latestLive = null;
          livePriceEl.className = 'live-muted';
          livePriceEl.textContent = 'No live price for ' + sym;
          useLiveBtn.classList.add('hidden');
          return;
        }
        latestLive = { lastPrice: j.lastPrice, markPrice: j.markPrice };
        var markTxt = j.markPrice != null ? '  ·  mark ' + fmtPrice(j.markPrice) : '';
        livePriceEl.className = 'live-price';
        livePriceEl.innerHTML = 'Live ' + fmtPrice(j.lastPrice) + '<span class="live-mark">' + markTxt + '</span>';
        useLiveBtn.classList.remove('hidden');
      })
      .catch(function () {
        if (mySeq !== priceSeq) return;
        livePriceEl.className = 'live-muted';
        livePriceEl.textContent = 'Live price unavailable';
        useLiveBtn.classList.add('hidden');
      });
  }

  function schedulePrice() { clearTimeout(priceTimer); priceTimer = setTimeout(fetchPrice, 400); }

  if (symbolEl) symbolEl.addEventListener('input', schedulePrice);
  if (useLiveBtn) {
    useLiveBtn.addEventListener('click', function () {
      if (!latestLive) return;
      var p = latestLive.lastPrice != null ? latestLive.lastPrice : latestLive.markPrice;
      document.getElementById('entry').value = p;
      schedule();
    });
  }

  // Quick-pick chips.
  var chips = document.querySelectorAll('#symbolChips .chip');
  chips.forEach(function (c) {
    c.addEventListener('click', function () {
      symbolEl.value = c.getAttribute('data-sym');
      chips.forEach(function (x) { x.classList.remove('active'); });
      c.classList.add('active');
      fetchPrice();
      schedule();
    });
  });

  // Refresh the live price periodically so it stays current.
  setInterval(fetchPrice, 20000);

  function fmtPrice(n) {
    if (n == null || !isFinite(n)) return '—';
    var abs = Math.abs(n);
    var dp = abs >= 1000 ? 2 : abs >= 1 ? 3 : 6;
    return '$' + n.toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  // --- "Log this as a trade" -> prefill the journal form ---
  var logBtn = document.getElementById('logTradeBtn');
  if (logBtn) {
    logBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      var f = Object.fromEntries(new FormData(form).entries());
      var q = new URLSearchParams();
      q.set('symbol', f.symbol || '');
      q.set('side', f.side || 'long');
      if (f.entry) q.set('entry', f.entry);
      if (f.stop) q.set('stop', f.stop);
      if (f.leverage) q.set('leverage', f.leverage);
      // size = computed quantity from the latest calculation, if available
      if (lastResult && lastResult.sizer && isFinite(lastResult.sizer.quantity)) {
        q.set('size', lastResult.sizer.quantity);
      }
      window.location.href = '/journal/new?' + q.toString();
    });
  }

  // Initial compute on load.
  initAccount();
  fetchPrice();
  run();
})();
