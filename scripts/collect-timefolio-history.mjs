import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { collectTimefolioHoldingsByDate } from "../src/collectors/timefolio.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const outputDir = path.join(rootDir, "data", "snapshots");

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

export async function collectTimefolioHistory(dates, options = {}) {
  const sourceCsv = await readFile(options.sourceFile || sourceFile, "utf8");
  const sources = parseCsv(sourceCsv).filter((source) => source.provider === "timefolio" && isEnabled(source));
  const results = [];

  await mkdir(options.outputDir || outputDir, { recursive: true });

  for (const date of dates) {
    const rows = [];
    const errors = [];
    for (const source of sources) {
      try {
        rows.push(...(await collectTimefolioHoldingsByDate(source, date)));
      } catch (error) {
        errors.push({ code: source.code, name: source.name, message: error.message });
      }
    }

    if (rows.length) {
      const outputFile = path.join(options.outputDir || outputDir, `holdings_${date}.csv`);
      await writeFile(outputFile, stringifyCsv(rows, HOLDING_HEADERS), "utf8");
      results.push({ date, outputFile, etfCount: new Set(rows.map((row) => row.etf_code)).size, holdingCount: rows.length, errors });
    } else {
      results.push({ date, outputFile: null, etfCount: 0, holdingCount: 0, errors });
    }
  }

  return results;
}

if (isMainModule()) {
  const dates = process.argv.slice(2);
  if (!dates.length) {
    console.error("Usage: node scripts/collect-timefolio-history.mjs YYYY-MM-DD [YYYY-MM-DD...]");
    process.exitCode = 1;
  } else {
    collectTimefolioHistory(dates)
      .then((result) => console.log(JSON.stringify(result, null, 2)))
      .catch((error) => {
        console.error(error);
        process.exitCode = 1;
      });
  }
}

function isEnabled(source) {
  return ["Y", "y", "1", "true", "TRUE"].includes(String(source.enabled));
}

function isMainModule() {
  if (typeof process === "undefined" || !process.argv?.[1]) return false;
  return import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, "/")}`).href;
}
