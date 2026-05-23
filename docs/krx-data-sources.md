# KRX Data Sources

## What Works Without A Login

KRX Open API exposes `ETF 일별매매정보` as API ID `etf_bydd_trd`.

- Endpoint: `https://data-dbg.krx.co.kr/svc/apis/etp/etf_bydd_trd?basDd=YYYYMMDD`
- Header: `AUTH_KEY: <KRX_OPEN_API_KEY>`
- Fields include ETF code, name, close, NAV, volume, trading value, market cap, net assets, listed shares, and index name.
- This is useful for ETF universe discovery, liquidity filters, NAV checks, and ETF-level validation.

The public documentation page also exposes a sample endpoint and sample key. That sample only returns sample-era dates, so production collection needs a real KRX Open API key.

## What Needs A Login Session

The KRX Data System menu contains:

- `PDF(Portfolio Deposit File)`: `MDC0201030108`
- `액티브ETF 편입자산현황`: `MDC020103010903`

The ETF PDF page itself is `MDCSTAT050.jsp`, and the composition bld is:

- `dbms/MDC/STAT/standard/MDCSTAT05001`
- Main fields: `COMPST_ISU_CD`, `COMPST_ISU_NM`, `COMPST_ISU_CU1_SHRS`, `VALU_AMT`, `COMPST_AMT`, `COMPST_RTO`

As of the current probe, direct `getJsonData.cmd` calls return `LOGOUT` without an authenticated KRX session.

The collector supports `KRX_MDC_COOKIE` for these calls:

```bash
KRX_MDC_COOKIE="<cookie from logged-in data.krx.co.kr session>" node scripts/collect-krx-pdf-history.mjs
```

KoAct full ISIN mappings are stored in `data/krx_etf_codes.csv`, discovered from the KRX ETF finder autocomplete.

## Recommended Architecture

Use KRX as the primary metadata source:

1. KRX Open API: ETF daily trading, NAV, net assets, liquidity.
2. KRX Data System PDF: daily ETF composition, when a logged-in session and bld mapping are available.
3. Manager websites: fallback for composition data when KRX PDF is inaccessible or delayed.

This keeps manager-specific collectors like TIMEFOLIO and KoAct as fallbacks instead of making them the foundation.

## KoAct Slow Backfill

KoAct exposes holdings through a JSON endpoint, but repeated fast requests can trigger Cloudflare. Use the slow collector for backfills:

```bash
npm run collect:koact-slow -- --from 2026-05-01 --to 2026-05-22 --delay-ms 120000 --retry-delay-ms 600000
```

The script:

- Writes raw JSON to `data/raw/koact_pdf_slow/`.
- Appends progress to `data/raw/koact_pdf_slow_progress.jsonl`.
- Skips ETF/date pairs already present in `data/snapshots`.
- Merges only successful holdings responses into the snapshot CSV.
- Runs newest dates first by default so recent analysis fills before old backfill.

In this Codex desktop environment, use the PowerShell downloader when Node fetch cannot reach external sites:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\collect-koact-slow-download.ps1 -From 2026-05-01 -To 2026-05-22 -DelaySeconds 120
npm run import:koact-slow
```
