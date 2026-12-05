# Arbitrage Scanner — isolated preview

## Scope and safety

- Seven user-selected venues: Binance, OKX, Bitget, Bybit, Gate.io, KuCoin, MEXC.
- Phase 1 is Spot cross-exchange monitoring and paper simulation only.
- Public market data only. No API keys, account login, private endpoints, order placement, transfer, withdrawal, leverage, or production changes.
- The first code module is a pure calculation engine. It does not yet fetch exchange data or run continuously.
- This branch is isolated from `main`; do not merge or deploy until adapters, tests, preview checks, and rollback review pass.

## Correct arbitrage comparison

Buy using the best executable asks at venue A and sell using the best executable bids at venue B, for the same normalized base/quote market and the same acquired base quantity. Walk multiple order-book levels to estimate VWAP and reject insufficient depth.

Net PnL = sell proceeds - sell taker fee - buy cost - buy taker fee.

Do not count a route unless:
1. Both order books are fresh and timestamps are close.
2. The exact same asset and quote currency are supported at both venues.
3. Both sides have enough visible depth for the requested notional.
4. Venue-specific taker fees are configured from the user's actual fee tier; unknown fees mean NO_TRADE.
5. Inventory is already available on both venues. Transfers are excluded from the fast route and transfer costs/settlement delays are not assumed away.

## Implementation stages

1. **Calculation core (this branch):** normalize order books, depth-aware VWAP, fees, stale-data rejection, route ranking.
2. **Public adapters:** implement and contract-test each venue's public Spot order-book endpoint; normalize symbol formats such as BTCUSDT, BTC-USDT, BTC_USDT.
3. **Scanner:** bounded concurrency, per-venue rate limits, retries with jitter, timeout, circuit breaker, UTC timestamps and source-health status.
4. **Paper ledger:** separate balances per venue; simulate both legs, fees, partial fills, latency, slippage and inventory constraints; never send orders.
5. **Dashboard/alerts:** show gross spread and net spread separately, age, depth, fee assumptions and rejection reasons. No outbound alert until a destination is explicitly configured.
6. **Preview validation:** targeted tests for adapters, route maths, stale data, rate limits, partial fills and no-secret/no-order guarantees.

## Conservative initial defaults

- Quote currency: USDT only.
- Watchlist: BTC, ETH, SOL, BNB, XRP, DOGE, ADA, LTC, TRX (only when the exact spot pair exists at both venues).
- Paper notional per route: 100 USDT (configurable).
- Max book age: 2.5 seconds; reject if either side is stale.
- Minimum net edge: configurable and must exceed fees plus a safety buffer; no assumed fee tier.
- No auto leverage, no futures in phase 1, no real orders.

## Current status

The pure calculation engine and basic unit tests are included. Exchange adapters, live polling, dashboard integration, paper ledger, and deployment are not complete. No production resources were modified.
