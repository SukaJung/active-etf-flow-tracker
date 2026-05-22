import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { discoverKoactSources } from "../src/collectors/koact.mjs";
import { parseCsv, stringifyCsv } from "../src/csv.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const sourceFile = path.join(rootDir, "data", "source_etfs.csv");
const listFiles = [
  path.join(rootDir, "data", "raw", "koact_list_api.json"),
  path.join(rootDir, "data", "raw", "koact_list_api_p2.json")
];

const headers = ["code", "name", "manager", "category", "provider", "url", "enabled"];

export async function discoverAndMergeKoact(options = {}) {
  const list = options.list || (await readLocalList());
  const koactSources = await discoverKoactSources({ list });
  const existing = parseCsv(await readFile(options.sourceFile || sourceFile, "utf8"));
  const merged = new Map(existing.map((source) => [source.code, source]));

  for (const source of koactSources) {
    merged.set(source.code, pickHeaders(source));
  }

  const rows = [...merged.values()].sort((a, b) => {
    const providerSort = String(a.provider).localeCompare(String(b.provider));
    return providerSort || String(a.code).localeCompare(String(b.code));
  });
  await writeFile(options.sourceFile || sourceFile, stringifyCsv(rows, headers), "utf8");
  return { count: koactSources.length, total: rows.length, koactSources };
}

async function readLocalList() {
  const lists = await Promise.all(
    listFiles.map(async (file) => JSON.parse(await readFile(file, "utf8")).etfs || [])
  );
  return lists.flat();
}

function pickHeaders(source) {
  return Object.fromEntries(headers.map((header) => [header, source[header] ?? ""]));
}

if (isMainModule()) {
  discoverAndMergeKoact()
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
