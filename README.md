# MEXC Perps Risk Toolkit

A **read-only** risk-management toolkit for MEXC USDT-M perpetual futures.
It never places, modifies, or cancels orders and uses **no trading API keys** —
it only reads MEXC's public contract-detail endpoint for maintenance-margin
tiers.

Stack: Node / Express / MongoDB (Mongoose) / EJS.

## Modules

### 1. Position Sizer
Sizes a position from **risk**, not from leverage. The order is deliberate —
leverage only affects the required margin, never the risk or the size:

```
riskAmount   = balance * riskPct
stopDistance = |entry - stop| / entry
notional     = riskAmount / stopDistance
quantity     = notional / entry
margin       = notional / leverage
```

### 2. Liquidation Calculator
Isolated margin, USDT-M linear contracts only. **Cross margin is rejected**
with an explanation because the closed-form doesn't hold there.

```
long  liq = entry * (1 - 1/L) / (1 - MMR)
short liq = entry * (1 + 1/L) / (1 + MMR)
```

`MMR` (maintenance margin rate) is **tiered by notional** and is **never
hardcoded**. The tier ladder is reconstructed at runtime from MEXC's
`contract/detail` endpoint (`maintenanceMarginRate`, `riskBaseVol`,
`riskIncrVol`, `riskIncrMmr`, `riskLevelLimit`, `contractSize`) and the tier
matching the calculated notional is selected.

**MMR availability degrades in three clearly-distinct ways:**

| Situation | Behaviour |
|-----------|-----------|
| Live fetch (or fresh cache) | Full liquidation + safety verdict |
| Live fails, cache exists | Uses cached MEXC ladder, **labelled with its age** (stale-but-real) |
| Live + cache both unavailable | **Fails loudly** — no liq, no ratio, no verdict |
| Manual MMR override supplied | **ESTIMATE only** — amber, never green, safe/unsafe verdict suppressed |

Tier ladders are cached per-symbol in MongoDB (with an in-memory fallback when
the DB is down). The **position sizer never depends on MEXC or the DB** and
always works.

### 3. Safety Check (the point of the tool)
```
ratio = |entry - liq| / |entry - stop|
```
Displayed most prominently. If `ratio < 3`, a red warning states liquidation
is too close to the stop and advises **reducing leverage or adding margin —
never widening the stop**. A **0.5% buffer** is applied to the liquidation
price (conservatively, toward entry) for fees and funding. The UI states
plainly that **liquidation triggers on MARK price, not last price**.

### 4. Trade Journal
Mongoose model + full CRUD. Fields: date, symbol, side, entry, stop, size,
leverage, exit, pnl, setupName, plannedRR, followedPlan, convictionSource
(`own` / `borrowed` / `social`), emotionalState, notes.

Review endpoint aggregates win rate, avg win, avg loss, expectancy, and
**win rate broken down by conviction source** — to expose whether borrowed or
social ideas underperform your own.

## Running

```bash
npm install
cp .env.example .env      # adjust MONGODB_URI etc.
npm start                 # http://localhost:3000
```

Modules 1–3 run without a database. The journal (module 4) requires MongoDB;
when it's unavailable the calculator keeps working and the journal shows a
clear message.

> **Note on network:** the live tier fetch needs outbound HTTPS to
> `contract.mexc.com`. In restricted environments the fail-loud / cached /
> manual-override paths above apply.

## Market Scanner + Telegram alerts (optional)

The **Scanner** page checks a watchlist for *setups* — conditions that often
precede a move (RSI, breakout, trend cross, volatility squeeze). These are
signals for a human to judge, **not predictions**. Each result deep-links into
the calculator, prefilled, so the trade gets sized properly.

- `GET /api/scan?symbols=BTC_USDT,ETH_USDT&interval=Min15` — scan on demand.
- Signal math (`src/lib/indicators.js`, `src/lib/signals.js`) is pure and
  unit-tested; the scanner reads only public MEXC candles.

### Confidence engine (quality layer)

On top of the 0–100 score, each setup gets a separate **AI Confidence %** — a
transparent, weighted blend (never a mirror of the score) of trend, HTF & BTC
agreement, volume, funding/OI positioning, historical expectancy, volatility,
fakeout resistance, and regime fit, with a **letter grade (A+–D)**. It also
produces an expanded **market regime**, a **fake-breakout probability**, a
**smart entry zone**, **TP1/2/3** with rough probabilities, a **signal-expiry**
estimate, and a **natural-language explanation**. Pure, unit-tested modules
(`confidence.js`, `marketRegime.js`, `fakeout.js`, `tradePlan.js`, `explain.js`),
behind the `CONFIDENCE_ENGINE` flag (on by default; `false` restores the plain
scan). Interactive scans read the historical edge from cache to stay fast; alert
scans compute it fully.

**Telegram bot** turns this into alerts that reach your phone, and solves the
free-tier sleep problem: because Telegram POSTs to the webhook, that request
wakes a sleeping app, so commands work on demand.

Setup (all from a phone):
1. In Telegram, message **@BotFather** → `/newbot` → copy the **bot token**.
2. Set env vars in Render: `TELEGRAM_BOT_TOKEN`, and `APP_BASE_URL`
   (your public URL). Optionally `TELEGRAM_WEBHOOK_SECRET` and `CRON_SECRET`.
3. Register the webhook (open this URL in a browser, filling in your values):
   `https://api.telegram.org/bot<TOKEN>/setWebhook?url=<APP_BASE_URL>/api/telegram/webhook`
   (add `&secret_token=<TELEGRAM_WEBHOOK_SECRET>` if you set one).
4. Message your bot `/help`, `/scan`, or `/price BTC_USDT`. To receive scheduled
   alerts, set `TELEGRAM_CHAT_ID` to your chat id (the webhook logs it; or use
   `/price` then read Render logs).

**Scheduled alerts while you're away:** point a free cron pinger
(e.g. cron-job.org, UptimeRobot) at
`<APP_BASE_URL>/api/telegram/run?token=<CRON_SECRET>` every few minutes. Each
ping wakes the app, scans, and pushes only *new* setups (de-duplicated per
symbol/signal with a cooldown, persisted in Mongo so cold starts don't spam).

The bot is strictly read-only — it never places, modifies, or cancels orders.

### Per-user balances (privacy)

The **web** balance feature is OFF by default (`WEB_ACCOUNT_ENABLED=false`)
because the site has no per-user login — a server key would show the owner's
balance to every visitor. Instead, per-user balances live in the **bot**: each
user connects their own **view-only** MEXC key with `/connect KEY SECRET`, it is
**AES-256 encrypted at rest**, and `/balance` shows only their own wallet. The
bot deletes the message containing the key immediately. Enable with
`USER_KEYS_ENABLED=true` + a strong `ENCRYPTION_KEY`; `/disconnect` removes a
stored key. Only view-only keys should ever be used.

## Deploy from a browser (no terminal — works from mobile)

This is a long-running Express server, so use **Render** (not Vercel, which is
for serverless functions).

1. Push this branch to GitHub (already done if you're reading this there).
2. Go to [render.com](https://render.com) → sign in with GitHub → **New →
   Blueprint** → pick this repo. Render reads `render.yaml`, builds, and starts
   it, then gives you a public URL.
3. The calculator (modules 1–3) works immediately with **live** MEXC data —
   Render's servers can reach `contract.mexc.com`.
4. (Optional, for the journal) create a free **MongoDB Atlas** cluster, copy its
   connection string, and paste it into the Render service's `MONGODB_URI`
   environment variable → redeploy.

**Verify the live MEXC fetch from your phone:** visit
`https://YOUR-APP.onrender.com/api/mexc-check?symbol=BTC_USDT`. It returns the
raw MEXC fields and the reconstructed tier ladder. If any field is `null`, MEXC
renamed it — send that JSON for a one-line parser fix.

## Tests

```bash
npm test
```

Unit tests cover the position-sizing order (and that leverage never changes
risk), the liquidation formulas, the buffered safety ratio, the tier
reconstruction/selection, and the journal review aggregation.

## API

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/calc` | Run modules 1–3 for one input set |
| GET | `/api/journal` | List entries |
| POST | `/api/journal` | Create entry |
| GET | `/api/journal/:id` | Read entry |
| PUT | `/api/journal/:id` | Update entry |
| DELETE | `/api/journal/:id` | Delete entry |
| GET | `/api/journal/review` | Aggregated review |
| GET | `/api/health` | Health + DB state |

*Educational tooling. Not financial advice.*
