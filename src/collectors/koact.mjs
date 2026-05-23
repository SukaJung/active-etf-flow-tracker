const KOACT_BASE_URL = "https://www.samsungactive.co.kr";

export async function discoverKoactSources(options = {}) {
  const list = options.list || (await fetchKoactList());
  return list
    .map((item) => ({
      code: item.stkTicker,
      name: item.fNm,
      manager: "Samsung Active",
      category: inferKoactCategory(item),
      provider: "koact",
      url: `${KOACT_BASE_URL}/etf/view.do?id=${item.fId}`,
      enabled: "Y",
      fId: item.fId
    }))
    .filter((source) => source.code && source.fId)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export async function collectKoactHoldings(source, options = {}) {
  const date = options.date || todayKst();
  return collectKoactHoldingsByDate(source, date, options);
}

export async function collectKoactHoldingsByDate(source, date, options = {}) {
  const fId = options.fId || getKoactId(source);
  if (!fId) throw new Error(`Missing KoAct fId for ${source.code} ${source.name}`);

  const url = koactPdfUrl(source, date, { fId });
  const json = options.json || (await fetchJson(url));
  const pdf = json.pdf || json;
  const rows = Array.isArray(pdf.list) ? pdf.list : [];
  const snapshotDate = formatApiDate(pdf.gijunYMD) || date;

  if (!rows.length) {
    throw new Error(`No KoAct holdings parsed for ${source.code} ${source.name} ${date}`);
  }

  return rows.map((row) => {
    const stockCode = normalizeStockCode(row.itmNo, row.secNm);
    return {
      date: snapshotDate,
      etf_code: source.code,
      stock_code: stockCode,
      stock_name: stockCode === "CASH" ? "원화예금" : cleanText(row.secNm),
      market: inferMarket(stockCode, source.name),
      sector: "",
      quantity: toPlainNumber(row.applyQ),
      weight: toPlainNumber(row.ratio),
      value_krw: toPlainNumber(row.evalA),
      source_url: url,
      collected_at: new Date().toISOString()
    };
  });
}

export function koactPdfUrl(source, date, options = {}) {
  const fId = options.fId || getKoactId(source);
  if (!fId) throw new Error(`Missing KoAct fId for ${source.code} ${source.name}`);
  return `${KOACT_BASE_URL}/api/v1/product/etf-pdf/${fId}.do?gijunYMD=${date.replaceAll("-", "")}`;
}

export function getKoactId(source) {
  if (source.fId) return source.fId;
  try {
    return new URL(source.url).searchParams.get("id") || "";
  } catch {
    return "";
  }
}

async function fetchKoactList() {
  const etfs = [];
  for (let pageNo = 1; pageNo <= 10; pageNo += 1) {
    const url = `${KOACT_BASE_URL}/api/v1/product/etf.do?graphTerm=week&sort=DESC&orderType=YIELD_WEEK&pageNo=${pageNo}`;
    const data = await fetchJson(url);
    etfs.push(...(data.etfs || []));
    if (etfs.length >= Number(data.totalCnt || 0)) break;
  }
  return etfs;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 fund-analysis collector",
      accept: "application/json,text/plain,*/*"
    }
  });
  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} for ${url}`);
  }
  return response.json();
}

function inferKoactCategory(item) {
  const name = item.fNm || "";
  if (/코스닥/.test(name)) return "코스닥";
  if (/코스피/.test(name)) return "코스피";
  if (/나스닥/.test(name)) return /채권|혼합/.test(name) ? "나스닥/채권혼합" : "나스닥";
  if (/S&P|에스앤피/.test(name)) return "S&P500";
  if (/차이나|중국/.test(name)) return "중국";
  if (/미국/.test(name)) return "미국 테마";
  if (/글로벌/.test(name)) return "글로벌 테마";
  if (/K수출|K컬처|K반도체|수소|바이오|핵심기업/.test(name)) return "국내 테마";
  return item.typeLnm || item.typeNm || "기타";
}

function normalizeStockCode(code, name) {
  const text = cleanText(name);
  if (code === "KRD010010001" || /예금|현금|원화/.test(text)) return "CASH";
  return cleanText(code);
}

function inferMarket(stockCode, etfName = "") {
  if (stockCode === "CASH") return "CASH";
  if (/^\d{6}$/.test(stockCode)) return "KR";
  if (/코스닥|코스피|K수출|K컬처|K반도체|수소전력/.test(etfName)) return "KR";
  return "GLOBAL";
}

function formatApiDate(value) {
  const text = String(value || "");
  const match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
}

function toPlainNumber(value) {
  const number = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(number) ? number : 0;
}

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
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
