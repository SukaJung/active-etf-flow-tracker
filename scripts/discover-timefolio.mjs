import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { discoverTimefolioSources } from "../src/collectors/timefolio.mjs";
import { stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outputFile = path.join(rootDir, "data", "source_etfs.csv");

const SOURCE_HEADERS = ["code", "name", "manager", "category", "provider", "url", "enabled"];

export async function discoverAndWrite(options = {}) {
  const sources = await discoverTimefolioSources(options);
  await writeFile(options.outputFile || outputFile, stringifyCsv(sources, SOURCE_HEADERS), "utf8");
  return { count: sources.length, outputFile: options.outputFile || outputFile, sources };
}

if (isMainModule()) {
  const lineupHtml = process.argv[2] ? await readFile(process.argv[2], "utf8") : undefined;
  discoverAndWrite({ lineupHtml })
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

function isMainModule() {
  if (typeof process === "undefined" || !process.argv?.[1]) return false;
  return import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, "/")}`).href;
}
