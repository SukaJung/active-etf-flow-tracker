import { readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { collectKoactHoldingsByDate } from "../src/collectors/koact.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const rawDir = path.join(rootDir, "data", "raw", "koact_pdf_slow");
const snapshotDir = path.join(rootDir, "data", "snapshots");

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

export async function importKoactSlowRaw(options = {}) {
  const sources = new Map(
    parseCsv(await readFile(options.sourceFile || sourceFile, "utf8"))
      .filter((source) => source.provider === "koact")
      .map((source) => [source.code, source])
  );
  const files = (await readdir(rawDir)).filter((file) => /^.+_\d{4}-\d{2}-\d{2}\.json$/.test(file)).sort();
  const results = [];

  for (const file of files) {
    const match = file.match(/^(.+)_(\d{4}-\d{2}-\d{2})\.json$/);
    const source = sources.get(match[1]);
    if (!source) continue;

    try {
      const json = JSON.parse(await readFile(path.join(rawDir, file), "utf8"));
      const rows = await collectKoactHoldingsByDate(source, match[2], { json });
      await mergeRows(match[2], source.code, rows);
      results.push({ file, code: source.code, date: match[2], rows: rows.length, ok: true });
    } catch (error) {
      results.push({ file, code: source.code, date: match[2], rows: 0, ok: false, message: error.message });
    }
  }

  return {
    total: results.length,
    ok: results.filter((result) => result.ok).length,
    fail: results.filter((result) => !result.ok).length,
    results
  };
}

async function mergeRows(date, etfCode, rows) {
  const file = path.join(snapshotDir, `holdings_${date}.csv`);
  const existing = existsSync(file) ? parseCsv(await readFile(file, "utf8")) : [];
  const kept = existing.filter((row) => row.etf_code !== etfCode);
  await writeFile(file, stringifyCsv([...kept, ...rows], HOLDING_HEADERS), "utf8");
}

if (isMainModule()) {
  importKoactSlowRaw()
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
