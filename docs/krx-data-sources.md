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

As of the current probe, the menu loader redirects unauthenticated requests to the KRX login flow. Direct `getJsonData.cmd` calls also return an error page without an authenticated session.

The collector supports `KRX_MDC_COOKIE` for these calls, but the daily ETF PDF bld still needs to be captured from an authenticated browser session.

## Recommended Architecture

Use KRX as the primary metadata source:

1. KRX Open API: ETF daily trading, NAV, net assets, liquidity.
2. KRX Data System PDF: daily ETF composition, when a logged-in session and bld mapping are available.
3. Manager websites: fallback for composition data when KRX PDF is inaccessible or delayed.

This keeps manager-specific collectors like TIMEFOLIO and KoAct as fallbacks instead of making them the foundation.
