# 📈 Active ETF Flow Monitor (액티브 ETF 수급 추적기) 기능 명세서

본 문서는 한국 상장 액티브 ETF의 일자별 구성 종목(PDF, Portfolio Deposit File) 스냅샷 데이터를 비교 분석하여 자금 유입 종목과 운용사들의 매수 확산 정도를 모니터링하는 **Active ETF Flow Monitor (액티브 ETF 수급 추적기)**의 시스템 기능 명세서입니다.

---

## 1. 프로젝트 개요 (Overview)

### 1.1 배경 및 목적
액티브 ETF는 패시브 ETF와 달리 기초지수 대비 초과수익을 목표로 펀드매니저가 종목을 직접 선정하고 비중을 조절합니다. 매 영업일 공시되는 PDF 데이터를 비교 분석하면 **액티브 펀드매니저들이 현재 시장에서 어떤 종목을 집중적으로 매수/매도하고 있는지** 실시간으로 포착할 수 있습니다.
본 시스템은 국내 자산운용사(타임폴리오, 삼성액티브자산운용 등)의 웹 데이터를 직접 수집하여 일자별 포트폴리오 변동 내역을 집계하고, 독자적인 시그널 스코어를 계산하여 **수급이 유입되는 유망 종목을 선제적으로 탐색**할 수 있도록 돕는 초경량 MVP 시스템입니다.

### 1.2 주요 기능 요약
- **일자별 스냅샷 비교 (Flow Analysis)**: 임의의 시작일과 종료일을 선택하여 개별 ETF 내 종목들의 비중 변동($\Delta\text{Weight}$), 평가금액 변동, 보유 수량 변동을 정밀 추적합니다.
- **ETF 다중 선택 및 묶음 집계 (Bundle Aggregation)**: 복수의 ETF를 사용자 정의 묶음(그룹)으로 지정하고 합산하여 수급 유입/유출 추이를 통합 분석합니다.
- **시그널 스코어링 (Signal Scoring)**: 수급 강도와 매수 확산 폭을 종합하여 고득점 유망 후보군을 자동으로 랭킹화하는 고유 알고리즘을 적용합니다.
- **자동 수집 엔진 (Data Scraping Engine)**: 외부 라이브러리 의존성 없이 주요 자산운용사(Timefolio, KoAct)의 holdings 정보를 수집하는 스크래퍼 및 과거 데이터를 적재할 수 있는 수집 CLI를 내장하고 있습니다.
- **초경량 무의존성 아키텍처**: Node.js 표준 모듈만 사용하여 빠른 속도와 가벼운 서버 가동을 지원합니다.

---

## 2. 시스템 아키텍처 (Architecture)

시스템은 **데이터 수집 레이어 (Data Collectors)**, **핵심 분석 엔진 (Core Flow Engine)**, **HTTP API 서버 (REST API Server)**, 그리고 **반응형 SPA 프론트엔드 (Single Page Dashboard)**의 4개 레이어로 구성됩니다.

```mermaid
graph TD
    subgraph Data Layer
        TF[타임폴리오 운용사 웹] -->|웹 스크래핑 / PDF/Excel API| C_TF[timefolio.mjs Collector]
        KA[KoAct 운용사 웹] -->|웹 스크래핑| C_KA[koact.mjs Collector]
    end

    subgraph CLI Scripts
        SCR_C[collect.mjs] -->|호출| C_TF & C_KA
        SCR_H[collect-timefolio-history.mjs] -->|과거 엑셀 다운로드| C_TF
        SCR_D[discover-timefolio.mjs] -->|신규 ETF 메타데이터 발굴| C_TF
    end

    subgraph Data Store (CSV)
        SCR_C -->|CSV 일자별 스냅샷 저장| SNAP[data/snapshots/holdings_YYYY-MM-DD.csv]
        SCR_H -->|CSV 저장| SNAP
        SCR_D -->|메타데이터 갱신| METADATA[data/source_etfs.csv]
    end

    subgraph Core Engine & Server
        FE[flowEngine.mjs] -->|CSV 파싱 및 수급/시그널 연산| SNAP & METADATA
        SRV[server.mjs] -->|API 제공 및 정적 자원 서빙| FE
    end

    subgraph Frontend Dashboard (SPA)
        UI[index.html / app.js / styles.css] -->|REST API 요청| SRV
    end
```

### 2.1 컴포넌트별 역할
- **`server.mjs`**: 내장 `node:http` 모듈을 이용한 초경량 Vanilla HTTP 서버로, 정적 파일 서빙과 REST API 엔드포인트 핸들러를 담당합니다.
- **`src/flowEngine.mjs`**: CSV 로드, 개별 ETF 비교 연산, 다중 묶음 집계 연산, 종목별 시그널 스코어링 등의 비즈니스 핵심 연산 로직을 포함합니다.
- **`src/xlsx.mjs` & `src/csv.mjs`**: 외부 라이브러리(SheetJS 등) 의존성 없이 XLSX 압축 구조(zlib)를 직접 파싱하고 CSV 포맷을 효율적으로 토큰화하는 경량 파서 라이브러리입니다.
- **`src/collectors/`**: 자산운용사별 웹 소스코드 구조에 맞춘 크롤링 및 PDF/Excel 연동 어댑터입니다.
- **`scripts/`**: 데이터 수집, 과거 이력 구축, ETF 리스트 탐색을 위한 CLI 스크립트 모음입니다.
- **`public/`**: Semantic HTML5와 Modern CSS3 Grid/Flexbox 및 Vanilla Javascript 기반의 세련된 다크/라이트 모드 하이브리드 대시보드 화면입니다.

---

## 3. 데이터 구조 및 스키마 (Data Structure)

본 프로젝트는 DBMS 설치 없이 로컬 CSV 플랫 파일을 영속성 저장소로 활용합니다.

### 3.1 ETF 수집 대상 목록 (`data/source_etfs.csv`)
스크래핑 대상이 되는 ETF의 정보와 활성화 상태를 정의합니다.

| 컬럼명 | 데이터 타입 | 설명 | 예시 |
| :--- | :--- | :--- | :--- |
| `code` | String | ETF 종목 코드 (6자리) | `441800` |
| `name` | String | ETF 명칭 | `TIME Korea플러스배당액티브` |
| `manager` | String | 운용사명 | `TIMEFOLIO` |
| `category` | String | ETF 분류 카테고리 | `코스피/스타일` |
| `provider` | String | 수집기 프로바이더 ID | `timefolio` |
| `enabled` | String (Y/N) | 수집 및 대시보드 노출 활성화 여부 | `Y` |

### 3.2 보유 종목 스냅샷 데이터 (`data/snapshots/holdings_YYYY-MM-DD.csv`)
매 영업일 수집되는 ETF별 구성 종목 내역(PDF)을 기록하는 물리 저장소 구조입니다.

| 컬럼명 | 데이터 타입 | 설명 | 예시 |
| :--- | :--- | :--- | :--- |
| `date` | String (YYYY-MM-DD) | 공시(수집) 기준 영업일자 | `2026-05-22` |
| `etf_code` | String | ETF 종목 코드 | `441800` |
| `stock_code` | String | ETF 내 편입 종목 코드 (주식, 채권, 현금 등) | `005930` |
| `stock_name` | String | 편입 종목명 | `삼성전자` |
| `market` | String | 소속 시장 정보 | `KOSPI` |
| `sector` | String | 소속 업종 | `반도체` |
| `quantity` | Number | 보유 수량 | `154030` |
| `weight` | Number | ETF 내 비중 (%) | `8.45` |
| `value_krw` | Number | 보유 평가금액 (원) | `10782100000` |
| `source_url` | String | 수집 대상 웹 URL | `https://...` |
| `collected_at` | String | 수집 실행 타임스탬프 | `2026-05-23T01:00:00.000Z` |

---

## 4. 핵심 기능 상세 및 연산 알고리즘

### 4.1 일자별 스냅샷 비교 및 상태 분류 (`classifyEtfRow`)
지정된 시작일($t_{from}$)과 종료일($t_{to}$) 사이의 개별 ETF 포트폴리오를 비교하여 구성 종목의 상태 변동을 판별합니다.

- **비교 로직**:
  - 시작일 데이터 $previous$, 종료일 데이터 $current$를 매핑합니다.
  - 두 시점 데이터를 기준으로 아래 테이블과 같이 변동 상태를 5가지로 자동 판별합니다.

| 변동 상태 | 상태 코드 (Status) | 판별 조건 명세 |
| :--- | :---: | :--- |
| **신규** | `New` | 시작일($t_{from}$)에는 편입되지 않았으나, 종료일($t_{to}$)에는 편입됨 |
| **제외** | `Removed` | 시작일($t_{from}$)에는 편입되었으나, 종료일($t_{to}$)에는 편입 제외됨 |
| **증가** | `Increased` | 비중($Weight$) 또는 평가금액($Value$) 중 하나라도 이전 대비 상승함 |
| **감소** | `Decreased` | 비중($Weight$) 또는 평가금액($Value$) 중 하나라도 이전 대비 하락함 |
| **유지** | `Maintained` | 보유 수량, 비중, 평가금액의 변화가 전혀 없이 동일함 |

---

### 4.2 포트폴리오 묶음 집계 및 방향성 판별 (`classifyStance`)
복수의 ETF를 선택(체크)하여 묶었을 때, 단일 종목 입장에서 전체 펀드 매니저들의 종합적인 매매 방향성을 분류합니다.

- **스탠스 판별 규칙**:
  1. **`순매수 확산`**: 
     - 선택한 ETF들의 종합 평가금액 변동 합산액($\sum \Delta Value_{KRW}$)이 양수($>0$)이고, 
     - 해당 종목의 비중을 확대한(신규/증가) ETF 개수가 축소한(제외/감소) ETF 개수보다 $1$개 이상 많으며, 
     - 비중을 확대한 ETF 개수가 최소 $2$개 이상일 때.
  2. **`순매수`**:
     - 합산 평가금액 변동액($\sum \Delta Value_{KRW}$)이 양수($>0$)이나, 확산 조건을 충족하지 못할 때.
  3. **`축소 우위`**:
     - 합산 평가금액 변동액이 음수($<0$)이고, 비중을 감소시킨 ETF 개수가 증가시킨 ETF 개수보다 많을 때.
  4. **`중립`**:
     - 상기 조건 외 변동폭이 극히 미미하거나 매수/매도 규모 및 개수가 균형을 이룰 때.

---

### 4.3 독자적인 시그널 스코어 알고리즘 (`scoreStock`)
여러 ETF 매니저가 동시에 집중적으로 매수하는 **확산도(Breadth)**와 매수 강도를 판단하는 **확신도(Conviction)**를 가중 결합하여 점수화합니다. 이 점수를 기반으로 수급 강도가 가장 강한 유망주를 쉽게 소팅할 수 있습니다.

$$\text{Signal Score} = \frac{\Delta\text{Value (KRW)}}{100,000,000} + (\text{Increased ETFs} - \text{Decreased ETFs}) \times 4 + (\Delta\text{Weight}) \times 1.5 + (\text{Held ETFs}) \times 1.2$$

#### 각 요소별 의미 및 가중치:
1. **순매수 금액 기여도** ($\frac{\Delta\text{Value}}{1억}$): 수급의 절대적 규모를 반영합니다. (1억 원당 1점 부여)
2. **매수 확산 기여도** ($(\text{Increased} - \text{Decreased}) \times 4$): 여러 액티브 펀드 매니저들이 동시에 비중을 늘렸다면 시장 공감대가 형성된 것으로 보고 강력한 가산점을 부여합니다. (순 증가 ETF 1개당 4점)
3. **포트폴리오 내 비중 변화** ($\Delta\text{Weight} \times 1.5$): 펀드 규모 대비 펀드 매니저가 얼마나 비중 있게 실었는지의 "확신 정도"를 반영합니다. (합산 비중 변동 1%p당 1.5점)
4. **보유 유지 기여도** ($\text{Held} \times 1.2$): 현재 선택 그룹 내 총 몇 개의 ETF가 해당 종목을 편입하고 있는지 반영합니다. (현재 보유 ETF 1개당 1.2점)

---

## 5. 데이터 수집 및 적재 (Scraping & CLI)

운용사별 공시 화면 웹 스크래퍼 및 로컬 CSV 갱신을 위해 3종의 CLI 유틸리티 명령어가 구현되어 있습니다.

```bash
# 1. 운용사 사이트 스캔 및 신규 ETF 발굴
npm run discover:timefolio

# 2. 지정된 전체 활성 ETF의 최신 holdings 스냅샷 당일 수집
npm run collect

# 3. 과거 특정 일자의 PDF 엑셀 스냅샷을 역사적 데이터로 축적
npm run collect:timefolio-history -- YYYY-MM-DD [YYYY-MM-DD ...]
```

### 5.1 TIMEFOLIO 스크래핑 엔진 (`src/collectors/timefolio.mjs`)
- **실시간 데이터 수집**: 공식 웹 포털의 각 ETF 상세 화면 HTML을 파싱하여, 자산구성내역 테이블 구조에서 종목명, 주식코드, 수량, 비중, 평가금액을 실시간으로 크롤링합니다.
- **과거 데이터 수집**: TIMEFOLIO의 백엔드 엑셀 내보내기 엔드포인트(`pdf_excel.php?idx=...&pdfDate=YYYY-MM-DD`)를 직접 호출하여 바이너리 엑셀 스트림을 취득한 뒤, 내장 `xlsx.mjs` 파서를 통해 셀 데이터를 추출 및 정규화합니다.

### 5.2 KoAct 스크래핑 엔진 (`src/collectors/koact.mjs`)
- 삼성액티브자산운용 KoAct 공식 웹페이지의 holdings REST API 혹은 HTML 내장 JSON 구조를 파싱하여 종목별 holdings 스냅샷 내역을 추출합니다. KOSPI/KOSDAQ 시장 구분 정보 및 업종 메타데이터를 정규화하여 출력합니다.

---

## 6. REST API 명세 (REST API Specification)

백엔드 서버(`server.mjs`)는 다음과 같은 초경량 RESTful API 엔드포인트를 제공합니다.

### 6.1 `GET /api/health`
- **설명**: 서버 상태 점검 및 로드된 데이터베이스의 스냅샷 일자 목록을 제공합니다.
- **응답 형식**: `JSON`
- **응답 예시**:
  ```json
  {
    "ok": true,
    "snapshotDates": ["2026-05-14", "2026-05-15", "2026-05-22"],
    "etfCount": 8
  }
  ```

### 6.2 `POST /api/reload`
- **설명**: 신규 데이터 수집 CLI 실행 후, 서버 재기동 없이 메모리 데이터 스토어를 최신화합니다.
- **응답 형식**: `JSON`
- **응답 예시**:
  ```json
  {
    "ok": true,
    "snapshotDates": ["2026-05-14", "2026-05-15", "2026-05-22"]
  }
  ```

### 6.3 `GET /api/etfs`
- **설명**: 시스템 내 활성화된 모든 액티브 ETF의 기본 메타데이터 및 지정된 기간 사이의 요약 통계(종목 수, 비중 변경/증가/감소 건수 등)를 반환합니다.
- **쿼리 파라미터**:
  - `from`: 시작 기준일 (기본값: 데이터 최하단 일자)
  - `to`: 종료 기준일 (기본값: 데이터 최상단 일자)
- **응답 예시**:
  ```json
  {
    "etfs": [
      {
        "code": "441800",
        "name": "TIME Korea플러스배당액티브",
        "manager": "TIMEFOLIO",
        "category": "코스피/스타일",
        "holdingCount": 42,
        "changedCount": 18,
        "increasedCount": 10,
        "decreasedCount": 8,
        "netValueDeltaKrw": 450000000,
        "topIncreased": "삼성전자"
      }
    ],
    "snapshotDates": ["2026-05-14", "2026-05-15", "2026-05-22"]
  }
  ```

### 6.4 `GET /api/etfs/:etf_code/flows`
- **설명**: 개별 ETF 하나에 대한 특정 기간 내 구성 종목별 상세 변동 내역(비중 변동액, 수량 변동액, 평가금액 변동액 등)을 반환합니다.
- **경로 파라미터**: `etf_code` (예: `441800`)
- **쿼리 파라미터**:
  - `from`, `to`: 분석 대상 기간
  - `sort`: 정렬 기준 (`value` - 평가금액 증가순, `weight` - 비중 증가순, `current` - 현재 비중순, `status` - 신규/증가 우선)
- **응답 예시**:
  ```json
  {
    "meta": {
      "from": "2026-05-15",
      "to": "2026-05-22",
      "etf": { "code": "441800", "name": "TIME Korea플러스배당액티브" }
    },
    "summary": {
      "holdingCount": 42,
      "newCount": 2,
      "removedCount": 1,
      "increasedCount": 15,
      "decreasedCount": 12,
      "netValueDeltaKrw": 1240000000
    },
    "rows": [
      {
        "stockCode": "005930",
        "stockName": "삼성전자",
        "market": "KOSPI",
        "sector": "반도체",
        "previousWeight": 8.12,
        "currentWeight": 8.45,
        "weightDelta": 0.33,
        "previousValueKrw": 10230000000,
        "currentValueKrw": 10782000000,
        "valueDeltaKrw": 552000000,
        "quantityDelta": 8200,
        "status": "증가"
      }
    ]
  }
  ```

### 6.5 `GET /api/flows`
- **설명**: 사용자가 선택한 복수의 ETF 리스트를 그룹(묶음)으로 합산하여 기간 내 종합 수급 유입 및 매수 확산 시그널을 집계합니다.
- **쿼리 파라미터**:
  - `etfs`: 콤마(`,`)로 구분된 ETF 코드 문자열 (예: `441800,453540`)
  - `from`, `to`: 분석 대상 기간
  - `sort`: 묶음 정렬 기준 (`score` - 시그널 점수순, `value` - 순증가 금액순, `breadth` - 확산 ETF 수순, `weight` - 비중 변화순)
  - `market`: 코스피/코스닥 필터 (KOSPI | KOSDAQ) (선택)
  - `sector`: 특정 업종 필터 (선택)
- **응답 예시**:
  ```json
  {
    "meta": {
      "from": "2026-05-15",
      "to": "2026-05-22",
      "etfCount": 2,
      "etfs": [
        { "code": "441800", "name": "TIME Korea플러스배당액티브" },
        { "code": "453540", "name": "TIME K-컬처액티브" }
      ]
    },
    "rows": [
      {
        "stockCode": "005930",
        "stockName": "삼성전자",
        "market": "KOSPI",
        "sector": "반도체",
        "valueDeltaKrw": 820000000,
        "weightDelta": 0.45,
        "quantityDelta": 11500,
        "currentValueKrw": 16400000000,
        "currentWeight": 14.2,
        "increasedEtfs": 2,
        "decreasedEtfs": 0,
        "heldEtfs": 2,
        "signalScore": 22.4,
        "stance": "순매수 확산"
      }
    ]
  }
  ```

---

## 7. 사용자 인터페이스 (UI) 기능 명세

대시보드 프론트엔드는 단일 페이지 웹 애플리케이션(SPA)으로 기획되어, 별도의 프레임워크 로딩 없이 직관적이고 미려한 그리드 화면을 제공합니다.

### 7.1 제어 영역 (Control Band)
- **조회 날짜 필터 (`fromDate`, `toDate`)**: 시스템에 축적된 수집 일자 리스트가 드롭다운 옵션으로 자동 주입됩니다.
- **ETF 검색 바**: ETF 코드, 명칭, 운용사 텍스트를 실시간으로 필터링하여 리스트에 반영합니다.
- **ETF 분류 필터**: 주식형, 혼합형 등 운용 대상 카테고리별로 리스트를 필터링합니다.
- **정렬 옵션**: 개별 ETF 내 종목 정렬 기준 및 다중 묶음 집계의 우선순위 뷰 기준을 동적으로 재조정합니다.
- **새로고침 버튼 (`↻`)**: 수집 스크립트가 실행된 후 브라우저 새로고침 없이 수동으로 서버 메모리 데이터를 리로드합니다.

### 7.2 정보 요약 카드 (Summary Grid)
- 대시보드 최상단에서 현재 가동 중인 데이터 소스 종류(데모 CSV vs 실데이터), 로드된 액티브 ETF 개수, 선택된 그룹 크기, 변동 종목 정보를 한눈에 시각화해 줍니다.

### 7.3 분석 워크스페이스 레이아웃 (Workspace)
1. **좌측 패널 (ETF List Panel)**:
   - 현재 등록된 모든 액티브 ETF 리스트가 표시됩니다.
   - 각 ETF 요약 데이터(최대 증가 종목, 변경 개수 등)가 축약된 카드로 출력됩니다.
   - **단일 선택**: 행을 클릭하면 해당 ETF의 상세 내역이 상단 테이블에 동기화됩니다.
   - **그룹 선택**: 체크박스를 체크하면 하단 "묶음 집계 테이블"에 자동으로 추가되어 실시간 합산 연산됩니다.
2. **우측 상단 테이블 (ETF별 변화)**:
   - 선택된 단일 ETF 내 개별 종목들의 상태(`신규`, `제외`, `증가`, `감소`, `유지`)와 함께 각 자산 변동폭을 그리드로 보여줍니다.
   - `신규`는 초록색, `제외`는 빨간색 등 변동 특성에 적합한 고대비 컬러 배지가 표시되어 시인성을 높였습니다.
3. **우측 하단 테이블 (선택 ETF 묶음 집계)**:
   - 체크박스로 묶인 여러 ETF들의 합산 변화를 계산하여 노출합니다.
   - 펀드매니저들의 매수 컨센서스를 나타내는 **시그널 점수**와 **수급 스탠스 배지**가 부여되어, 시장 전반에서 어떤 개별주로 매수세가 "확산"되는지 직접 관측할 수 있습니다.

---

## 8. 향후 로드맵 및 고도화 방향 (Roadmap)

1. **국내 메이저 운용사 전체 확장**:
   - TIGER (미래에셋), KODEX (삼성), SOL (신한), ACE (한투) 등 주요 자산운용사의 공시 및 웹 파싱 모듈을 확장하여 국내 상장 모든 액티브 ETF로 대상을 전수화합니다.
2. **거래소 정보데이터시스템(KRX) 연동**:
   - 운용사 웹 크롤링 방식 외에도 KRX 정보포털 API/OTP 세션을 모방하여 보다 안정적이고 체계적인 데이터 일괄 취득 인프라로 전환합니다.
3. **이종 데이터 통합 및 지표 시각화**:
   - 액티브 ETF 수급 정보에 기관/외국인 순매수 금액, 당일 총 거래대금 대비 ETF 유입 비중, 공매도 잔고 추이 등을 결합하여 2차원 탐색 차트를 제공하는 고도화 분석 레이어를 준비합니다.
