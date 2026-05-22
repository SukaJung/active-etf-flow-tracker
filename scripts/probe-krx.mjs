import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fetchKrxEtfDailyTrading } from "../src/collectors/krx.mjs";
import { stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outputDir = path.join(rootDir, "data", "krx");
const headers = [
  "date",
  "code",
  "name",
  "close",
  "nav",
  "volume",
  "tradeValueKrw",
  "marketCapKrw",
  "netAssetKrw",
  "listedShares",
  "indexName"
];

export async function probeKrx(date, options = {}) {
  const rows = await fetchKrxEtfDailyTrading(date, options);
  await mkdir(outputDir, { recursive: true });
  const outFile = path.join(outputDir, `etf_daily_${String(date).replaceAll("-", "")}.csv`);
  await writeFile(outFile, stringifyCsv(rows, headers), "utf8");
  return { outFile, count: rows.length, first: rows.slice(0, 5) };
}

if (isMainModule()) {
  const date = process.argv[2] || "20200414";
  const sample = process.argv.includes("--sample");
  probeKrx(date, { sample })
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
