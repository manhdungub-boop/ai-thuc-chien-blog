import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBook, evaluateRoute, scanRoutes } from "./core.mjs";

const now = 1_800_000_000_000;
const book = (exchange, bids, asks, timestamp = now) =>
  normalizeBook({ exchange, symbol: "BTC/USDT", bids, asks, timestamp });

test("calculates depth-aware net profit after both taker fees", () => {
  const buy = book("A", [["99", "10"]], [["100", "2"]]);
  const sell = book("B", [["102", "1"], ["101", "1"]], [["103", "2"]]);
  const result = evaluateRoute({
    buyBook: buy, sellBook: sell, quoteBudget: 100,
    buyFeeBps: 10, sellFeeBps: 10, now,
  });
  assert.equal(result.eligible, true);
  assert.equal(result.baseQuantity, 1);
  assert.equal(result.buyQuote, 100);
  assert.equal(result.sellQuote, 102);
  assert.ok(Math.abs(result.netProfitQuote - 1.798) < 1e-10);
});

test("rejects stale books", () => {
  const result = evaluateRoute({
    buyBook: book("A", [["99", "2"]], [["100", "2"]], now - 5000),
    sellBook: book("B", [["102", "2"]], [["103", "2"]]),
    quoteBudget: 100, buyFeeBps: 10, sellFeeBps: 10, now,
  });
  assert.equal(result.reason, "STALE_ORDER_BOOK");
});

test("rejects unknown fee tier", () => {
  const result = evaluateRoute({
    buyBook: book("A", [["99", "2"]], [["100", "2"]]),
    sellBook: book("B", [["102", "2"]], [["103", "2"]]),
    quoteBudget: 100, buyFeeBps: undefined, sellFeeBps: 10, now,
  });
  assert.equal(result.reason, "FEE_NOT_CONFIGURED");
});

test("rejects insufficient visible sell depth", () => {
  const result = evaluateRoute({
    buyBook: book("A", [["99", "2"]], [["100", "2"]]),
    sellBook: book("B", [["102", "0.5"]], [["103", "2"]]),
    quoteBudget: 100, buyFeeBps: 10, sellFeeBps: 10, now,
  });
  assert.equal(result.reason, "INSUFFICIENT_BID_DEPTH");
});

test("ranks eligible routes by net profit", () => {
  const books = [
    book("A", [["99", "5"]], [["100", "2"]]),
    book("B", [["102", "5"]], [["103", "2"]]),
    book("C", [["104", "5"]], [["105", "2"]]),
  ];
  const routes = scanRoutes({
    books, quoteBudget: 100,
    feesBpsByExchange: { A: 10, B: 10, C: 10 }, now,
  });
  assert.ok(routes.length > 0);
  assert.ok(routes.every(x => x.eligible));
  assert.ok(routes[0].netProfitQuote >= routes.at(-1).netProfitQuote);
});

test("rejects invalid timestamps", () => {
  const invalid = { ...book("A", [["99", "2"]], [["100", "2"]]), timestamp: Number.NaN };
  const result = evaluateRoute({
    buyBook: invalid,
    sellBook: book("B", [["102", "2"]], [["103", "2"]]),
    quoteBudget: 100, buyFeeBps: 10, sellFeeBps: 10, now,
  });
  assert.equal(result.reason, "INVALID_TIMESTAMP");
});

test("rejects negative fee configuration", () => {
  const result = evaluateRoute({
    buyBook: book("A", [["99", "2"]], [["100", "2"]]),
    sellBook: book("B", [["102", "2"]], [["103", "2"]]),
    quoteBudget: 100, buyFeeBps: -1, sellFeeBps: 10, now,
  });
  assert.equal(result.reason, "FEE_NOT_CONFIGURED");
});
