import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { aggregateFlows, loadStore } from "../src/flowEngine.mjs";
import { getEtfFlow } from "../src/flowEngine.mjs";

const demoFiles = {
  etfs: fileURLToPath(new URL("../data/active_etfs.csv", import.meta.url)),
  holdings: fileURLToPath(new URL("../data/holdings_snapshots.csv", import.meta.url))
};

test("aggregates active ETF holding changes by stock", async () => {
  const store = await loadStore(demoFiles);
  const result = aggregateFlows(store, {
    from: "2026-05-15",
    to: "2026-05-22",
    market: "KOSPI"
  });

  const samsung = result.rows.find((row) => row.stockCode === "005930");
  assert.ok(samsung);
  assert.equal(samsung.stockName, "삼성전자");
  assert.equal(samsung.increasedEtfs, 2);
  assert.equal(samsung.valueDeltaKrw, 220000000);
});

test("can filter domestic market rows and rank by score", async () => {
  const store = await loadStore(demoFiles);
  const result = aggregateFlows(store, {
    from: "2026-05-15",
    to: "2026-05-22",
    sector: "전력기기",
    sort: "score"
  });

  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].stockCode, "010120");
  assert.equal(result.rows[0].stance, "순매수");
});

test("returns one ETF's holding changes", async () => {
  const store = await loadStore(demoFiles);
  const flow = getEtfFlow(store, "441800", {
    from: "2026-05-15",
    to: "2026-05-22"
  });

  assert.equal(flow.meta.etf.name, "TIME Korea플러스배당액티브");
  assert.equal(flow.summary.holdingCount, 4);
  assert.equal(flow.rows.find((row) => row.stockCode === "000660").status, "증가");
});

test("aggregates a selected ETF bundle only", async () => {
  const store = await loadStore(demoFiles);
  const result = aggregateFlows(store, {
    from: "2026-05-15",
    to: "2026-05-22",
    etfs: "441800,407170",
    sort: "value"
  });

  assert.equal(result.meta.etfCount, 2);
  assert.equal(result.rows[0].stockCode, "196170");
  assert.equal(result.rows.some((row) => row.stockCode === "010120"), false);
});
