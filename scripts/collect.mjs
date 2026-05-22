import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { collectTimefolioHoldings } from "../src/collectors/timefolio.mjs";
import { collectKoactHoldings } from "../src/collectors/koact.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const outputDir = path.join(rootDir, "data", "snapshots");
const latestOutput = path.join(rootDir, "data", "latest_collected_holdings.csv");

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

export async function collectAll(options = {}) {
  const sourceCsv = await readFile(options.sourceFile || sourceFile, "utf8");
  const sources = parseCsv(sourceCsv).filter((source) => isEnabled(source));
  const rows = [];
  const errors = [];

  for (const source of sources) {
    try {
      const collected = await collectSource(source);
      rows.push(...collected);
    } catch (error) {
      errors.push({ code: source.code, name: source.name, message: error.message });
    }
  }

  if (!rows.length) {
    throw new Error(`No holdings collected. ${errors.map((error) => `${error.code}: ${error.message}`).join("; ")}`);
  }

  await mkdir(options.outputDir || outputDir, { recursive: true });
  const dates = [...new Set(rows.map((row) => row.date))].sort();
  const snapshotDate = dates[dates.length - 1];
  const snapshotFile = path.join(options.outputDir || outputDir, `holdings_${snapshotDate}.csv`);
  const csv = stringifyCsv(rows, HOLDING_HEADERS);
  await writeFile(snapshotFile, csv, "utf8");
  await writeFile(options.latestOutput || latestOutput, csv, "utf8");

  return {
    snapshotDate,
    snapshotFile,
    latestOutput: options.latestOutput || latestOutput,
    holdingCount: rows.length,
    etfCount: new Set(rows.map((row) => row.etf_code)).size,
    errors
  };
}

async function collectSource(source) {
  if (source.provider === "timefolio") {
    return collectTimefolioHoldings(source);
  }
  if (source.provider === "koact") {
    return collectKoactHoldings(source);
  }
  throw new Error(`Unsupported provider: ${source.provider}`);
}

function isEnabled(source) {
  return ["Y", "y", "1", "true", "TRUE"].includes(String(source.enabled));
}

if (isMainModule()) {
  collectAll()
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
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
