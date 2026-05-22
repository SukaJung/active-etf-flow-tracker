import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseCsv } from "./csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const DATA_FILES = {
  etfs: path.join(rootDir, "data", "active_etfs.csv"),
  holdings: path.join(rootDir, "data", "holdings_snapshots.csv"),
  sourceEtfs: path.join(rootDir, "data", "source_etfs.csv"),
  snapshotsDir: path.join(rootDir, "data", "snapshots")
};

export async function loadStore(files = DATA_FILES) {
  const actual = await loadActualSnapshots(files);
  const [etfsCsv, holdingsCsv] = actual || (await Promise.all([
    readFile(files.etfs, "utf8"),
    readFile(files.holdings, "utf8")
  ]));

  const etfs = parseCsv(etfsCsv).map((row) => ({
    code: row.code,
    name: row.name,
    manager: row.manager,
    category: row.category,
    benchmark: row.benchmark,
    active: normalizeBoolean(row.active),
    domesticEquity: normalizeBoolean(row.domestic_equity)
  }));

  const holdings = parseCsv(holdingsCsv).map((row) => ({
    date: row.date,
    etfCode: row.etf_code,
    stockCode: row.stock_code,
    stockName: row.stock_name,
    market: row.market,
    sector: row.sector,
    quantity: toNumber(row.quantity),
    weight: toNumber(row.weight),
    valueKrw: toNumber(row.value_krw)
  }));

  const activeEtfCodes = new Set(etfs.filter((etf) => etf.active).map((etf) => etf.code));
  return {
    sourceType: actual ? "actual_collected_snapshots" : "demo_csv",
    etfs,
    holdings: holdings.filter((holding) => activeEtfCodes.has(holding.etfCode))
  };
}

export function getEtfs(store) {
  const byCode = new Map();
  for (const holding of store.holdings) {
    byCode.set(holding.etfCode, (byCode.get(holding.etfCode) || 0) + holding.valueKrw);
  }

  return store.etfs
    .filter((etf) => etf.active)
    .map((etf) => ({
      ...etf,
      sampledValueKrw: byCode.get(etf.code) || 0
    }))
    .sort((a, b) => b.sampledValueKrw - a.sampledValueKrw);
}

export function getEtfSummaries(store, filters = {}) {
  const dates = getSnapshotDates(store);
  const from = filters.from || dates[0];
  const to = filters.to || dates[dates.length - 1];

  return getEtfs(store).map((etf) => {
    const flow = getEtfFlow(store, etf.code, { from, to });
    const holdingDates = [
      ...new Set(store.holdings.filter((holding) => holding.etfCode === etf.code).map((holding) => holding.date))
    ].sort();
    return {
      ...etf,
      hasHoldings: holdingDates.length > 0,
      holdingDateCount: holdingDates.length,
      firstHoldingDate: holdingDates[0] || "",
      lastHoldingDate: holdingDates[holdingDates.length - 1] || "",
      holdingCount: flow.rows.filter((row) => row.currentWeight > 0).length,
      changedCount: flow.rows.filter((row) => row.status !== "유지").length,
      increasedCount: flow.rows.filter((row) => row.status === "증가" || row.status === "신규").length,
      decreasedCount: flow.rows.filter((row) => row.status === "감소" || row.status === "제외").length,
      netValueDeltaKrw: flow.rows.reduce((sum, row) => sum + row.valueDeltaKrw, 0),
      topIncreased: flow.rows.find((row) => row.valueDeltaKrw > 0)?.stockName || "-"
    };
  });
}

export function getSnapshotDates(store) {
  return [...new Set(store.holdings.map((holding) => holding.date))].sort();
}

export function aggregateFlows(store, filters = {}) {
  const dates = getSnapshotDates(store);
  const from = filters.from || dates[0];
  const to = filters.to || dates[dates.length - 1];
  const limit = Math.min(Number(filters.limit || 50), 200);

  const filteredEtfs = filterEtfs(store.etfs, filters);
  const etfCodes = new Set(filteredEtfs.map((etf) => etf.code));
  const periodHoldings = store.holdings.filter((holding) => etfCodes.has(holding.etfCode));
  const fromByKey = holdingsByKey(periodHoldings.filter((holding) => holding.date === from));
  const toByKey = holdingsByKey(periodHoldings.filter((holding) => holding.date === to));
  const keys = new Set([...fromByKey.keys(), ...toByKey.keys()]);
  const stocks = new Map();

  for (const key of keys) {
    const previous = fromByKey.get(key);
    const current = toByKey.get(key);
    const reference = current || previous;
    if (!reference) continue;

    if (filters.market && reference.market !== filters.market) continue;
    if (filters.sector && reference.sector !== filters.sector) continue;

    const delta = {
      etfCode: reference.etfCode,
      stockCode: reference.stockCode,
      stockName: reference.stockName,
      market: reference.market,
      sector: reference.sector,
      quantityDelta: (current?.quantity || 0) - (previous?.quantity || 0),
      weightDelta: (current?.weight || 0) - (previous?.weight || 0),
      valueDeltaKrw: (current?.valueKrw || 0) - (previous?.valueKrw || 0),
      currentWeight: current?.weight || 0,
      currentValueKrw: current?.valueKrw || 0
    };

    const stock = stocks.get(reference.stockCode) || {
      stockCode: reference.stockCode,
      stockName: reference.stockName,
      market: reference.market,
      sector: reference.sector,
      valueDeltaKrw: 0,
      weightDelta: 0,
      quantityDelta: 0,
      currentValueKrw: 0,
      currentWeight: 0,
      increasedEtfs: 0,
      decreasedEtfs: 0,
      heldEtfs: 0,
      etfChanges: []
    };

    stock.valueDeltaKrw += delta.valueDeltaKrw;
    stock.weightDelta += delta.weightDelta;
    stock.quantityDelta += delta.quantityDelta;
    stock.currentValueKrw += delta.currentValueKrw;
    stock.currentWeight += delta.currentWeight;
    if (delta.valueDeltaKrw > 0) stock.increasedEtfs += 1;
    if (delta.valueDeltaKrw < 0) stock.decreasedEtfs += 1;
    if (delta.currentValueKrw > 0) stock.heldEtfs += 1;
    stock.etfChanges.push(delta);
    stocks.set(reference.stockCode, stock);
  }

  const rows = [...stocks.values()].map((stock) => ({
    ...stock,
    signalScore: scoreStock(stock),
    stance: classifyStance(stock)
  }));

  const sorted = sortRows(rows, filters.sort || "score").slice(0, limit);
  const sectors = [...new Set(store.holdings.map((holding) => holding.sector))].sort();
  const markets = [...new Set(store.holdings.map((holding) => holding.market))].sort();

  return {
    meta: {
      from,
      to,
      etfCount: filteredEtfs.length,
      etfs: filteredEtfs.map((etf) => ({ code: etf.code, name: etf.name, manager: etf.manager })),
      source: store.sourceType === "actual_collected_snapshots" ? "actual collected snapshots" : "demo CSV snapshots",
      disclaimer: "ETF 편입 데이터 기반 탐색 도구이며 투자 추천이 아닙니다."
    },
    filters: { markets, sectors },
    rows: sorted
  };
}

export function getEtfFlow(store, etfCode, filters = {}) {
  const dates = getSnapshotDates(store);
  const from = filters.from || dates[0];
  const to = filters.to || dates[dates.length - 1];
  const etf = store.etfs.find((item) => item.code === etfCode);
  if (!etf) return null;

  const holdings = store.holdings.filter((holding) => holding.etfCode === etfCode);
  const previousByStock = new Map(holdings.filter((holding) => holding.date === from).map((holding) => [holding.stockCode, holding]));
  const currentByStock = new Map(holdings.filter((holding) => holding.date === to).map((holding) => [holding.stockCode, holding]));
  const stockCodes = new Set([...previousByStock.keys(), ...currentByStock.keys()]);

  const rows = [...stockCodes].map((stockCode) => {
    const previous = previousByStock.get(stockCode);
    const current = currentByStock.get(stockCode);
    const reference = current || previous;
    return {
      stockCode,
      stockName: reference.stockName,
      market: reference.market,
      sector: reference.sector,
      previousWeight: previous?.weight || 0,
      currentWeight: current?.weight || 0,
      weightDelta: (current?.weight || 0) - (previous?.weight || 0),
      previousValueKrw: previous?.valueKrw || 0,
      currentValueKrw: current?.valueKrw || 0,
      valueDeltaKrw: (current?.valueKrw || 0) - (previous?.valueKrw || 0),
      quantityDelta: (current?.quantity || 0) - (previous?.quantity || 0),
      status: classifyEtfRow(previous, current)
    };
  });

  return {
    meta: {
      from,
      to,
      etf
    },
    summary: {
      holdingCount: rows.filter((row) => row.currentWeight > 0).length,
      newCount: rows.filter((row) => row.status === "신규").length,
      removedCount: rows.filter((row) => row.status === "제외").length,
      increasedCount: rows.filter((row) => row.status === "증가").length,
      decreasedCount: rows.filter((row) => row.status === "감소").length,
      netValueDeltaKrw: rows.reduce((sum, row) => sum + row.valueDeltaKrw, 0)
    },
    rows: sortEtfRows(rows, filters.sort || "value")
  };
}

export function getStockDetails(store, stockCode, filters = {}) {
  const result = aggregateFlows(store, { ...filters, limit: 200 });
  const stock = result.rows.find((row) => row.stockCode === stockCode);
  if (!stock) return null;
  return {
    meta: result.meta,
    stock: {
      ...stock,
      etfChanges: stock.etfChanges.sort((a, b) => b.valueDeltaKrw - a.valueDeltaKrw)
    }
  };
}

function filterEtfs(etfs, filters) {
  const selectedEtfs = parseList(filters.etfs);
  return etfs.filter((etf) => {
    if (!etf.active) return false;
    if (selectedEtfs.length && !selectedEtfs.includes(etf.code)) return false;
    if (filters.manager && etf.manager !== filters.manager) return false;
    if (filters.category && etf.category !== filters.category) return false;
    if (filters.domesticEquity === "true" && !etf.domesticEquity) return false;
    return true;
  });
}

function holdingsByKey(holdings) {
  const map = new Map();
  for (const holding of holdings) {
    map.set(`${holding.etfCode}:${holding.stockCode}`, holding);
  }
  return map;
}

function scoreStock(stock) {
  const valueScore = stock.valueDeltaKrw / 100_000_000;
  const breadthScore = (stock.increasedEtfs - stock.decreasedEtfs) * 4;
  const weightScore = stock.weightDelta * 1.5;
  const convictionScore = stock.heldEtfs * 1.2;
  return Math.round((valueScore + breadthScore + weightScore + convictionScore) * 10) / 10;
}

function classifyStance(stock) {
  if (stock.valueDeltaKrw > 0 && stock.increasedEtfs >= Math.max(2, stock.decreasedEtfs + 1)) {
    return "순매수 확산";
  }
  if (stock.valueDeltaKrw > 0) return "순매수";
  if (stock.valueDeltaKrw < 0 && stock.decreasedEtfs > stock.increasedEtfs) return "축소 우위";
  return "중립";
}

function classifyEtfRow(previous, current) {
  if (!previous && current) return "신규";
  if (previous && !current) return "제외";
  const weightDelta = (current?.weight || 0) - (previous?.weight || 0);
  const valueDelta = (current?.valueKrw || 0) - (previous?.valueKrw || 0);
  if (weightDelta > 0 || valueDelta > 0) return "증가";
  if (weightDelta < 0 || valueDelta < 0) return "감소";
  return "유지";
}

function sortEtfRows(rows, sort) {
  const comparers = {
    value: (a, b) => b.valueDeltaKrw - a.valueDeltaKrw,
    weight: (a, b) => b.weightDelta - a.weightDelta,
    current: (a, b) => b.currentWeight - a.currentWeight,
    status: (a, b) => statusRank(a.status) - statusRank(b.status)
  };
  return rows.sort(comparers[sort] || comparers.value);
}

function statusRank(status) {
  return { 신규: 0, 증가: 1, 감소: 2, 제외: 3, 유지: 4 }[status] ?? 9;
}

function sortRows(rows, sort) {
  const comparers = {
    score: (a, b) => b.signalScore - a.signalScore,
    value: (a, b) => b.valueDeltaKrw - a.valueDeltaKrw,
    breadth: (a, b) => b.increasedEtfs - b.decreasedEtfs - (a.increasedEtfs - a.decreasedEtfs),
    weight: (a, b) => b.weightDelta - a.weightDelta
  };
  return rows.sort(comparers[sort] || comparers.score);
}

function parseList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeBoolean(value) {
  return ["1", "true", "TRUE", "Y", "y", "yes"].includes(String(value));
}

async function loadActualSnapshots(files) {
  if (!existsSync(files.sourceEtfs) || !existsSync(files.snapshotsDir)) return null;

  const snapshotFiles = (await readdir(files.snapshotsDir))
    .filter((file) => /^holdings_\d{4}-\d{2}-\d{2}\.csv$/.test(file))
    .sort();

  if (!snapshotFiles.length) return null;

  const sourceCsv = await readFile(files.sourceEtfs, "utf8");
  const sourceEtfs = parseCsv(sourceCsv)
    .filter((row) => normalizeBoolean(row.enabled))
    .map((row) => ({
      code: row.code,
      name: row.name,
      manager: row.manager,
      category: row.category,
      benchmark: "",
      active: "Y",
      domestic_equity: row.category.includes("국내") ? "Y" : "N"
    }));

  const holdingsParts = [];
  for (const file of snapshotFiles) {
    const content = await readFile(path.join(files.snapshotsDir, file), "utf8");
    const lines = content.trim().split(/\r?\n/);
    holdingsParts.push(holdingsParts.length ? lines.slice(1).join("\n") : content.trim());
  }

  return [
    csvFromObjects(sourceEtfs, ["code", "name", "manager", "category", "benchmark", "active", "domestic_equity"]),
    holdingsParts.filter(Boolean).join("\n")
  ];
}

function csvFromObjects(rows, headers) {
  return [headers.join(","), ...rows.map((row) => headers.map((header) => row[header] ?? "").join(","))].join("\n");
}

function toNumber(value) {
  const normalized = String(value || "0").replace(/,/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}
