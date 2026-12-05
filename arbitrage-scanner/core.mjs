/**
 * Pure, dependency-free Spot arbitrage calculations.
 * This module never connects to an exchange and never places orders.
 */

export function normalizeBook({ exchange, symbol, bids, asks, timestamp = Date.now() }) {
  const levels = (items, side) => {
    if (!Array.isArray(items)) throw new TypeError(`${side} must be an array`);
    return items.map(([price, quantity]) => ({
      price: Number(price),
      quantity: Number(quantity),
    })).filter(x => Number.isFinite(x.price) && x.price > 0 &&
      Number.isFinite(x.quantity) && x.quantity > 0)
      .sort((a, b) => side === "bids" ? b.price - a.price : a.price - b.price);
  };
  return {
    exchange: String(exchange),
    symbol: String(symbol).toUpperCase(),
    timestamp: Number(timestamp),
    bids: levels(bids, "bids"),
    asks: levels(asks, "asks"),
  };
}

function consumeQuote(asks, quoteBudget) {
  let remaining = quoteBudget;
  let base = 0;
  let quote = 0;
  for (const level of asks) {
    if (remaining <= 0) break;
    const availableQuote = level.price * level.quantity;
    const takeQuote = Math.min(remaining, availableQuote);
    const takeBase = takeQuote / level.price;
    base += takeBase;
    quote += takeQuote;
    remaining -= takeQuote;
  }
  return { base, quote, unfilledQuote: Math.max(0, remaining) };
}

function consumeBase(bids, baseAmount) {
  let remaining = baseAmount;
  let quote = 0;
  for (const level of bids) {
    if (remaining <= 0) break;
    const takeBase = Math.min(remaining, level.quantity);
    quote += takeBase * level.price;
    remaining -= takeBase;
  }
  return { quote, unfilledBase: Math.max(0, remaining) };
}

/**
 * Compare buying on buyBook and selling the acquired base asset on sellBook.
 * Fees are taker fees in basis points; pass venue-specific configured values.
 */
export function evaluateRoute({
  buyBook,
  sellBook,
  quoteBudget,
  buyFeeBps,
  sellFeeBps,
  now = Date.now(),
  maxAgeMs = 2500,
  minNetProfitQuote = 0,
}) {
  const reject = reason => ({ eligible: false, reason });
  if (!buyBook || !sellBook || buyBook.symbol !== sellBook.symbol) return reject("SYMBOL_MISMATCH");
  if (buyBook.exchange === sellBook.exchange) return reject("SAME_EXCHANGE");
  if (!(quoteBudget > 0)) return reject("INVALID_BUDGET");
  if (!Number.isFinite(buyFeeBps) || !Number.isFinite(sellFeeBps) || buyFeeBps < 0 || sellFeeBps < 0) return reject("FEE_NOT_CONFIGURED");
  if (!Number.isFinite(buyBook.timestamp) || !Number.isFinite(sellBook.timestamp)) return reject("INVALID_TIMESTAMP");
  if (now - buyBook.timestamp > maxAgeMs || now - sellBook.timestamp > maxAgeMs) return reject("STALE_ORDER_BOOK");
  if (buyBook.timestamp > now + 1000 || sellBook.timestamp > now + 1000) return reject("FUTURE_TIMESTAMP");
  if (!buyBook.asks.length || !sellBook.bids.length) return reject("EMPTY_ORDER_BOOK");

  const purchase = consumeQuote(buyBook.asks, quoteBudget);
  if (purchase.unfilledQuote > Math.max(1e-8, quoteBudget * 1e-8)) return reject("INSUFFICIENT_ASK_DEPTH");
  const sale = consumeBase(sellBook.bids, purchase.base);
  if (sale.unfilledBase > Math.max(1e-12, purchase.base * 1e-8)) return reject("INSUFFICIENT_BID_DEPTH");

  const buyFee = purchase.quote * buyFeeBps / 10000;
  const sellFee = sale.quote * sellFeeBps / 10000;
  const netProfitQuote = sale.quote - sellFee - purchase.quote - buyFee;
  const netReturnPct = (netProfitQuote / (purchase.quote + buyFee)) * 100;
  return {
    eligible: netProfitQuote >= minNetProfitQuote,
    reason: netProfitQuote >= minNetProfitQuote ? "NET_EDGE_MEETS_THRESHOLD" : "EDGE_BELOW_THRESHOLD",
    symbol: buyBook.symbol,
    buyExchange: buyBook.exchange,
    sellExchange: sellBook.exchange,
    baseQuantity: purchase.base,
    buyQuote: purchase.quote,
    sellQuote: sale.quote,
    buyFeeQuote: buyFee,
    sellFeeQuote: sellFee,
    grossSpreadQuote: sale.quote - purchase.quote,
    netProfitQuote,
    netReturnPct,
    buyVwap: purchase.quote / purchase.base,
    sellVwap: sale.quote / purchase.base,
    observedAt: Math.min(buyBook.timestamp, sellBook.timestamp),
  };
}

export function scanRoutes({ books, quoteBudget, feesBpsByExchange, now = Date.now(), maxAgeMs = 2500, minNetProfitQuote = 0 }) {
  const routes = [];
  for (const buyBook of books) {
    for (const sellBook of books) {
      if (buyBook.symbol !== sellBook.symbol || buyBook.exchange === sellBook.exchange) continue;
      const result = evaluateRoute({
        buyBook, sellBook, quoteBudget,
        buyFeeBps: feesBpsByExchange?.[buyBook.exchange],
        sellFeeBps: feesBpsByExchange?.[sellBook.exchange],
        now, maxAgeMs, minNetProfitQuote,
      });
      routes.push(result);
    }
  }
  return routes.filter(x => x.eligible).sort((a, b) => b.netProfitQuote - a.netProfitQuote);
}
