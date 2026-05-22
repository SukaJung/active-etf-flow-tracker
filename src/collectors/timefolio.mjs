const STOCK_ROW_PATTERN = /(\d{6}|현금)\s+(.+?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
const STOCK_TR_PATTERN = /<tr>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/gi;
const TIME_BASE_URL = "https://timeetf.co.kr";

import { parseXlsxRows } from "../xlsx.mjs";

export async function collectTimefolioHoldings(source, options = {}) {
  const html = options.html || (await fetchText(source.url));
  const text = htmlToText(html);
  const date = extractDate(text) || options.date || todayKst();
  const rows = parseHoldingRowsFromHtml(html).map((row) => ({
    date,
    etf_code: source.code,
    stock_code: row.stockCode,
    stock_name: row.stockName,
    market: row.stockCode === "CASH" ? "CASH" : inferMarket(row.stockCode),
    sector: "",
    quantity: row.quantity,
    weight: row.weight,
    value_krw: row.valueKrw,
    source_url: source.url,
    collected_at: new Date().toISOString()
  }));

  if (!rows.length) {
    const tableText = text.split("종목코드 종목명 수량 평가금액(원) 비중(%)").pop() || text;
    const holdingsText = tableText.split("수익률")[0] || tableText;
    for (const match of holdingsText.matchAll(STOCK_ROW_PATTERN)) {
      const stockCode = match[1] === "현금" ? "CASH" : match[1];
      const stockName = match[1] === "현금" ? "현금" : cleanStockName(match[2]);
      rows.push({
        date,
        etf_code: source.code,
        stock_code: stockCode,
        stock_name: stockName,
        market: stockCode === "CASH" ? "CASH" : inferMarket(stockCode),
        sector: "",
        quantity: toPlainNumber(match[3]),
        weight: toPlainNumber(match[5]),
        value_krw: toPlainNumber(match[4]),
        source_url: source.url,
        collected_at: new Date().toISOString()
      });
    }
  }

  if (!rows.length) {
    throw new Error(`No holdings parsed for ${source.code} ${source.name}`);
  }

  return rows;
}

export async function collectTimefolioHoldingsByDate(source, date, options = {}) {
  const xlsxBuffer = options.xlsxBuffer || (await fetchBuffer(timefolioExcelUrl(source, date)));
  return rowsFromXlsx(xlsxBuffer).map((row) => ({
    date,
    etf_code: source.code,
    stock_code: row.stockCode,
    stock_name: row.stockName,
    market: row.stockCode === "CASH" ? "CASH" : inferMarket(row.stockCode),
    sector: "",
    quantity: row.quantity,
    weight: row.weight,
    value_krw: row.valueKrw,
    source_url: timefolioExcelUrl(source, date),
    collected_at: new Date().toISOString()
  }));
}

export async function discoverTimefolioSources(options = {}) {
  const lineupHtml = options.lineupHtml || (await fetchText(`${TIME_BASE_URL}/m11.php`));
  const urls = extractLineupUrls(lineupHtml);
  const sources = [];

  for (const url of urls) {
    const detailHtml = options.detailHtmlByUrl?.[url] || (await fetchText(url));
    const detail = extractEtfDetail(detailHtml, url);
    sources.push(detail);
  }

  return sources.sort((a, b) => a.code.localeCompare(b.code));
}

export function extractLineupUrls(html) {
  const urls = new Set();
  for (const match of html.matchAll(/href=["']\.?\/?m11_view\.php\?idx=(\d+)["']/g)) {
    urls.add(`${TIME_BASE_URL}/m11_view.php?idx=${match[1]}`);
  }
  return [...urls];
}

export function extractEtfDetail(html, url) {
  const text = htmlToText(html);
  const idx = new URL(url).searchParams.get("idx") || "";
  const code = extractCode(html, text);
  const name = extractName(html, text, code);
  const category = inferEtfCategory(name);

  if (!code || !name) {
    throw new Error(`Could not extract TIME ETF detail from ${url}`);
  }

  return {
    code,
    name,
    manager: "TIMEFOLIO",
    category,
    provider: "timefolio",
    url,
    enabled: "Y",
    idx
  };
}

function inferEtfCategory(name) {
  if (/코스닥/.test(name)) return "코스닥";
  if (/코스피/.test(name)) return "코스피";
  if (/나스닥/.test(name)) return /채권혼합/.test(name) ? "나스닥/채권혼합" : "나스닥";
  if (/S&P500/.test(name)) return "S&P500";
  if (/다우존스/.test(name)) return "다우존스";
  if (/차이나/.test(name)) return "중국";
  if (/Korea|코리아|밸류업|플러스배당/.test(name)) return "코스피/스타일";
  if (/^TIME K/.test(name)) return "국내 테마";
  if (/글로벌/.test(name)) return "글로벌 테마";
  if (/미국/.test(name)) return "미국";
  return "기타";
}

function parseHoldingRowsFromHtml(html) {
  const section = html.split('id="constituentItems"').pop()?.split('id="rateOfReturn"')[0] || html;
  const rows = [];
  for (const match of section.matchAll(STOCK_TR_PATTERN)) {
    const cells = match.slice(1).map((cell) => cleanCell(cell));
    if (cells[0] === "종목코드" || !cells[0]) continue;
    rows.push({
      stockCode: cells[0] === "현금" ? "CASH" : cells[0],
      stockName: cleanStockName(cells[1]),
      quantity: toPlainNumber(cells[2]),
      valueKrw: toPlainNumber(cells[3]),
      weight: toPlainNumber(cells[4])
    });
  }
  return rows;
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 fund-analysis collector",
      accept: "text/html,application/xhtml+xml"
    }
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return response.text();
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 fund-analysis collector",
      accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*"
    }
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function timefolioExcelUrl(source, date) {
  const idx = new URL(source.url).searchParams.get("idx");
  return `${TIME_BASE_URL}/pdf_excel.php?idx=${idx}&pdfDate=${date}`;
}

function rowsFromXlsx(buffer) {
  const rows = parseXlsxRows(buffer);
  const bodyRows = rows.slice(1).filter((row) => row.some(Boolean));
  return bodyRows.map((row) => ({
    stockCode: isCashRow(row) ? "CASH" : String(row[0]).trim(),
    stockName: isCashRow(row) ? "현금" : cleanStockName(row[1]),
    quantity: isCashRow(row) ? 0 : toPlainNumber(row[2]),
    valueKrw: toPlainNumber(row[3]),
    weight: toPlainNumber(row[4])
  }));
}

function isCashRow(row) {
  return row[0] === "현금" || row[1] === "현금" || !row[1];
}

function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(tr|div|p|li|h\d|section|table)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#40;/g, "(")
    .replace(/&#41;/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCode(html, text) {
  const htmlMatch = html.match(/<div class="prdNum">\s*<span>([^<]+)<\/span>/i);
  if (htmlMatch) return htmlMatch[1].trim();
  const match = text.match(/\b([0-9A-Z]{6})\b/);
  return match?.[1] || "";
}

function extractName(html, text, code) {
  const htmlMatch = html.match(/<div class="prdName">\s*([\s\S]*?)\s*<\/div>/i);
  if (htmlMatch) {
    const name = cleanCell(htmlMatch[1]);
    if (name) return name.replace(/\s+/g, " ");
  }

  const titleMatch = text.match(/TIME\s+(.+?)\(\d{6}\)/);
  if (titleMatch) return `TIME ${titleMatch[1].trim()}`.replace(/\s+/g, " ");

  const beforeCode = text.split(code)[0] || "";
  const match = beforeCode.match(/TIME\s+(.+?)\s*$/);
  const suffix = match?.[1]?.trim();
  if (suffix) return `TIME ${suffix}`.replace(/\s+/g, " ");

  return "";
}

function cleanCell(html) {
  return htmlToText(html).replace(/\s+/g, " ").trim();
}

function extractDate(text) {
  const match = text.match(/(\d{4})[.-](\d{2})[.-](\d{2})\s*기준/);
  if (!match) return "";
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function cleanStockName(value) {
  return value.replace(/\s+/g, " ").trim();
}

function inferMarket(stockCode) {
  if (/^\d{6}$/.test(stockCode)) return "KR";
  return "GLOBAL";
}

function toPlainNumber(value) {
  const number = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(number) ? number : 0;
}

function todayKst() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(new Date());
}
