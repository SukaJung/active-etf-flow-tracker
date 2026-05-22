import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fetchKrxEtfPdfHoldings, findKrxFullCode } from "../src/collectors/krx.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const snapshotDir = path.join(rootDir, "data", "snapshots");
const fullCodeFile = path.join(rootDir, "data", "krx_etf_codes.csv");
const rawDir = path.join(rootDir, "data", "raw", "krx_pdf");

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

const CODE_HEADERS = ["code", "full_code", "name", "provider"];

export async function collectKrxPdfHistory(options = {}) {
  const provider = options.provider || "koact";
  const cookie = options.cookie || getEnv().KRX_MDC_COOKIE || "";
  if (!cookie) {
    throw new Error("KRX_MDC_COOKIE is required. Log in to KRX Data System and pass the session cookie.");
  }

  const sources = parseCsv(await readFile(options.sourceFile || sourceFile, "utf8"))
    .filter((source) => isEnabled(source) && (!provider || source.provider === provider));
  const fullCodeMap = await loadOrBuildFullCodeMap(sources);
  const dates = options.dates || (await listSnapshotDates(options.snapshotDir || snapshotDir));
  const results = [];

  await mkdir(rawDir, { recursive: true });
  for (const date of dates) {
    const snapshotFile = path.join(options.snapshotDir || snapshotDir, `holdings_${date}.csv`);
    const existing = existsSync(snapshotFile) ? parseCsv(await readFile(snapshotFile, "utf8")) : [];
    const kept = existing.filter((row) => !sources.some((source) => source.code === row.etf_code));
    const collected = [];

    for (const source of sources) {
      try {
        const rows = await fetchKrxEtfPdfHoldings(source, date, {
          cookie,
          fullCode: fullCodeMap.get(source.code)
        });
        collected.push(...rows);
        await writeFile(
          path.join(rawDir, `${source.code}_${date}.json`),
          JSON.stringify(rows, null, 2),
          "utf8"
        );
        results.push({ date, code: source.code, rows: rows.length, ok: true });
      } catch (error) {
        results.push({ date, code: source.code, rows: 0, ok: false, message: error.message });
      }
    }

    if (collected.length) {
      await writeFile(snapshotFile, stringifyCsv([...kept, ...collected], HOLDING_HEADERS), "utf8");
    }
  }

  return {
    provider,
    dates: dates.length,
    sources: sources.length,
    ok: results.filter((result) => result.ok).length,
    fail: results.filter((result) => !result.ok).length,
    results
  };
}

async function loadOrBuildFullCodeMap(sources) {
  const rows = existsSync(fullCodeFile) ? parseCsv(await readFile(fullCodeFile, "utf8")) : [];
  const byCode = new Map(rows.map((row) => [row.code, row.full_code]));
  const missing = sources.filter((source) => !byCode.get(source.code));

  for (const source of missing) {
    const fullCode = await findKrxFullCode(source.code);
    if (fullCode) {
      rows.push({ code: source.code, full_code: fullCode, name: source.name, provider: source.provider });
      byCode.set(source.code, fullCode);
    }
  }

  await writeFile(fullCodeFile, stringifyCsv(rows.sort((a, b) => a.code.localeCompare(b.code)), CODE_HEADERS), "utf8");
  return byCode;
}

async function listSnapshotDates(dir) {
  return (await readdir(dir))
    .map((file) => file.match(/^holdings_(\d{4}-\d{2}-\d{2})\.csv$/)?.[1])
    .filter(Boolean)
    .sort();
}

function isEnabled(source) {
  return ["Y", "y", "1", "true", "TRUE"].includes(String(source.enabled));
}

function getEnv() {
  return typeof process === "undefined" ? {} : process.env || {};
}

if (isMainModule()) {
  collectKrxPdfHistory()
    .then((result) => {
      console.log(JSON.stringify({ ...result, results: result.results.slice(0, 20) }, null, 2));
    })
    .catch((error) => {
      console.error(error);
      if (typeof process !== "undefined") process.exitCode = 1;
    });
}

function isMainModule() {
  if (typeof process === "undefined" || !process.argv?.[1]) return false;
  return import.meta.url === pathToFileUrl(process.argv[1]);
}

function pathToFileUrl(filePath) {
  return new URL(`file://${path.resolve(filePath).replace(/\\/g, "/")}`).href;
}
