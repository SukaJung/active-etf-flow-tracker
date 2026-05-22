const KRX_OPEN_API_BASE_URL = "https://data-dbg.krx.co.kr";
const KRX_MDC_BASE_URL = "https://data.krx.co.kr";
const SAMPLE_AUTH_KEY = "74D1B99DFBF345BBA3FB4476510A4BED4C78D13A";

export async function fetchKrxEtfDailyTrading(date, options = {}) {
  const basDd = normalizeDate(date);
  const env = getEnv();
  const authKey = options.authKey || env.KRX_OPEN_API_KEY || (options.sample ? SAMPLE_AUTH_KEY : "");
  if (!authKey) {
    throw new Error("KRX_OPEN_API_KEY is required for KRX Open API calls");
  }

  const baseUrl = options.baseUrl || KRX_OPEN_API_BASE_URL;
  const path = options.sample ? "/svc/sample/apis/etp/etf_bydd_trd" : "/svc/apis/etp/etf_bydd_trd";
  const url = `${baseUrl}${path}?basDd=${encodeURIComponent(basDd)}`;
  const data = await fetchJson(url, {
    headers: {
      AUTH_KEY: authKey,
      accept: "application/json"
    }
  });

  return (data.OutBlock_1 || []).map((row) => ({
    date: formatDate(row.BAS_DD),
    code: row.ISU_CD,
    name: row.ISU_NM,
    close: toNumber(row.TDD_CLSPRC),
    nav: toNumber(row.NAV),
    volume: toNumber(row.ACC_TRDVOL),
    tradeValueKrw: toNumber(row.ACC_TRDVAL),
    marketCapKrw: toNumber(row.MKTCAP),
    netAssetKrw: toNumber(row.INVSTASST_NETASST_TOTAMT),
    listedShares: toNumber(row.LIST_SHRS),
    indexName: row.IDX_IND_NM || ""
  }));
}

export async function fetchKrxMdcJson(bld, body = {}, options = {}) {
  const env = getEnv();
  const cookie = options.cookie || env.KRX_MDC_COOKIE || "";
  if (!cookie) {
    throw new Error("KRX_MDC_COOKIE is required for KRX Data System PDF/holdings calls");
  }

  const params = new URLSearchParams({ ...body, csvxls_isNo: body.csvxls_isNo ?? "false" });
  const url = `${KRX_MDC_BASE_URL}/comm/bldAttendant/getJsonData.cmd?bld=${encodeURIComponent(bld)}`;
  return fetchJson(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      cookie,
      referer: `${KRX_MDC_BASE_URL}/contents/MDC/MDI/mdiLoader/index.cmd`,
      "user-agent": "Mozilla/5.0 fund-analysis collector",
      accept: "application/json,text/javascript,*/*"
    },
    body: params
  });
}

export async function fetchKrxActiveEtfAssetStatus(source, options = {}) {
  const fullCode = options.fullCode || source.full_code || source.fullCode || source.code;
  const [maturity, credit] = await Promise.all([
    fetchKrxMdcJson("dbms/MDC/STAT/standard/MDCSTAT05801", {
      locale: "ko_KR",
      isuCd: fullCode,
      startYear: options.year,
      startMonth: options.month,
      share: "1",
      money: "1"
    }, options),
    fetchKrxMdcJson("dbms/MDC/STAT/standard/MDCSTAT05802", {
      locale: "ko_KR",
      isuCd: fullCode,
      startYear: options.year,
      startMonth: options.month,
      share: "1",
      money: "1"
    }, options)
  ]);

  return {
    source,
    maturity: maturity.output || [],
    credit: credit.output || []
  };
}

export function classifyKrxEtf(row) {
  const text = `${row.name || row.ISU_NM || ""} ${row.indexName || row.IDX_IND_NM || ""}`;
  if (/코스닥/.test(text)) return "코스닥";
  if (/코스피/.test(text)) return "코스피";
  if (/나스닥/.test(text)) return /채권|혼합/.test(text) ? "나스닥/채권혼합" : "나스닥";
  if (/S&P|에스앤피/.test(text)) return "S&P500";
  if (/다우/.test(text)) return "다우존스";
  if (/차이나|중국/.test(text)) return "중국";
  if (/미국/.test(text)) return "미국";
  if (/글로벌/.test(text)) return "글로벌";
  return "기타";
}

function normalizeDate(date) {
  return String(date).replaceAll("-", "");
}

function formatDate(value) {
  const text = String(value || "");
  const match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : text;
}

function toNumber(value) {
  const number = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(number) ? number : 0;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`KRX request failed ${response.status}: ${text.slice(0, 160)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`KRX response was not JSON: ${text.slice(0, 160)}`);
  }
}

function getEnv() {
  return typeof process === "undefined" ? {} : process.env || {};
}
