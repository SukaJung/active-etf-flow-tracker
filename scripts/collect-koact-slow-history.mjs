import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { collectKoactHoldingsByDate, getKoactId, koactPdfUrl } from "../src/collectors/koact.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const snapshotDir = path.join(rootDir, "data", "snapshots");
const rawDir = path.join(rootDir, "data", "raw", "koact_pdf_slow");
const progressFile = path.join(rootDir, "data", "raw", "koact_pdf_slow_progress.jsonl");

const HOLDING_HEADERS = [
  "date",
  "etf_code",
  "stock_code",
  "stock_name",
  "market",
  "sector",
  "quantity",
  "weight",
  "value_krw",
  "source_url",
  "collected_at"
];

export async function collectKoactSlowHistory(options = {}) {
  const delayMs = Number(options.delayMs ?? getArgNumber("--delay-ms", 120000));
  const retryDelayMs = Number(options.retryDelayMs ?? getArgNumber("--retry-delay-ms", 600000));
  const maxRequests = Number(options.maxRequests ?? getArgNumber("--max-requests", 0));
  const sources = await getKoactSources(options);
  const dates = options.dates || (await getDates(options));
  const tasks = buildTasks(sources, dates, options);
  const results = [];

  await mkdir(rawDir, { recursive: true });
  let requestCount = 0;

  for (const task of tasks) {
    if (maxRequests && requestCount >= maxRequests) break;
    const rawFile = rawPath(task.source, task.date);
    const snapshotAlreadyHasRows = await snapshotHasEtfRows(task.source.code, task.date);
    if (!options.force && snapshotAlreadyHasRows) {
      results.push({ ...taskSummary(task), status: "skip_snapshot" });
      continue;
    }

    try {
      const json = existsSync(rawFile) && !options.force
        ? JSON.parse(await readFile(rawFile, "utf8"))
        : await fetchKoactJson(task.source, task.date);

      requestCount += existsSync(rawFile) && !options.force ? 0 : 1;
      await writeFile(rawFile, JSON.stringify(json, null, 2), "utf8");

      const rows = await collectKoactHoldingsByDate(task.source, task.date, { json });
      await mergeRowsIntoSnapshot(task.date, task.source.code, rows);
      const result = { ...taskSummary(task), status: "ok", rows: rows.length };
      results.push(result);
      await appendProgress(result);
      await sleep(delayMs);
    } catch (error) {
      const result = { ...taskSummary(task), status: "fail", message: error.message };
      results.push(result);
      await appendProgress(result);
      await sleep(retryDelayMs);
    }
  }

  return summarize(results);
}

async function fetchKoactJson(source, date) {
  const response = await fetch(koactPdfUrl(source, date), {
    headers: {
      "user-agent": "Mozilla/5.0 fund-analysis slow collector",
      accept: "application/json,text/plain,*/*",
      referer: source.url || "https://www.samsungactive.co.kr/etf/list.do"
    }
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status}: ${text.slice(0, 120)}`);
  }
  if (/cloudflare|Just a moment|보안 확인|Enable JavaScript/i.test(text)) {
    throw new Error("Cloudflare challenge page returned");
  }
  const json = JSON.parse(text);
  if (!json.pdf?.list?.length) {
    throw new Error(`No holdings in response for ${source.code} ${date}`);
  }
  return json;
}

async function getKoactSources(options) {
  const csv = await readFile(options.sourceFile || sourceFile, "utf8");
  return parseCsv(csv)
    .filter((source) => source.provider === "koact" && isEnabled(source))
    .filter((source) => !options.codes?.length || options.codes.includes(source.code))
    .map((source) => ({ ...source, fId: getKoactId(source) }));
}

async function getDates(options) {
  if (options.from || options.to) {
    const all = await listSnapshotDates();
    return all.filter((date) => (!options.from || date >= options.from) && (!options.to || date <= options.to));
  }
  const from = getArgValue("--from");
  const to = getArgValue("--to");
  if (from || to) {
    const all = await listSnapshotDates();
    return all.filter((date) => (!from || date >= from) && (!to || date <= to));
  }
  return listSnapshotDates();
}

function buildTasks(sources, dates, options) {
  const newestFirst = options.newestFirst ?? !hasArg("--oldest-first");
  const orderedDates = [...dates].sort();
  if (newestFirst) orderedDates.reverse();
  return orderedDates.flatMap((date) => sources.map((source) => ({ date, source })));
}

async function mergeRowsIntoSnapshot(date, etfCode, rows) {
  const file = path.join(snapshotDir, `holdings_${date}.csv`);
  const existing = existsSync(file) ? parseCsv(await readFile(file, "utf8")) : [];
  const kept = existing.filter((row) => row.etf_code !== etfCode);
  await writeFile(file, stringifyCsv([...kept, ...rows], HOLDING_HEADERS), "utf8");
}

async function snapshotHasEtfRows(etfCode, date) {
  const file = path.join(snapshotDir, `holdings_${date}.csv`);
  if (!existsSync(file)) return false;
  const csv = await readFile(file, "utf8");
  return csv.includes(`,${etfCode},`);
}

async function listSnapshotDates() {
  return (await readdir(snapshotDir))
    .map((file) => file.match(/^holdings_(\d{4}-\d{2}-\d{2})\.csv$/)?.[1])
    .filter(Boolean)
    .sort();
}

function rawPath(source, date) {
  return path.join(rawDir, `${source.code}_${date}.json`);
}

function taskSummary(task) {
  return {
    at: new Date().toISOString(),
    date: task.date,
    code: task.source.code,
    name: task.source.name
  };
}

async function appendProgress(result) {
  await writeFile(progressFile, `${JSON.stringify(result)}\n`, { flag: "a" });
}

function summarize(results) {
  return {
    total: results.length,
    ok: results.filter((result) => result.status === "ok").length,
    fail: results.filter((result) => result.status === "fail").length,
    skipped: results.filter((result) => result.status.startsWith("skip")).length,
    results
  };
}

function isEnabled(source) {
  return ["Y", "y", "1", "true", "TRUE"].includes(String(source.enabled));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getArgValue(name) {
  if (typeof process === "undefined") return "";
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || "" : "";
}

function getArgNumber(name, fallback) {
  const value = Number(getArgValue(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function hasArg(name) {
  return typeof process !== "undefined" && process.argv.includes(name);
}

if (isMainModule()) {
  collectKoactSlowHistory({
    from: getArgValue("--from"),
    to: getArgValue("--to"),
    codes: getArgValue("--codes").split(",").map((code) => code.trim()).filter(Boolean),
    force: hasArg("--force")
  })
    .then((result) => {
      console.log(JSON.stringify({ ...result, results: result.results.slice(-20) }, null, 2));
    })
    .catch((error) => {
      console.error(error);
      if (typeof process !== "undefined") process.exitCode = 1;
    });
}

function isMainModule() {
  if (typeof process === "undefined" || !process.argv?.[1]) return false;
  return import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, "/")}`).href;
}
