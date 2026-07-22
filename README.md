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
