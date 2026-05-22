# 📈 Active ETF Flow Monitor (액티브 ETF 수급 추적기)

> 한국 상장 액티브 ETF의 일자별 구성 종목(PDF) 스냅샷을 비교 분석하여, **자금 유입 종목과 운용사들의 매수 확산 정도를 한눈에 모니터링**할 수 있는 초경량 MVP 시스템입니다.

---

## 🌟 Key Features (주요 기능)

- **일자별 스냅샷 비교 (Flow Analysis)**: 시작일과 종료일의 자산구성내역(PDF)을 분석하여 종목별 비중 변동($\Delta$), 평가금액 변동, 보유 수량 변동을 정밀 추적합니다.
- **독자적인 시그널 스코어링 (Signal Scoring)**: 단순 유입 금액뿐만 아니라 **매수 확산 폭(얼마나 많은 ETF가 동시에 샀는가)**과 **매수 강도**를 종합하여 고득점 유망 후보군을 자동으로 랭킹화합니다.
- **ETF 다중 선택 (Bundle Aggregation)**: 여러 액티브 ETF를 그룹으로 묶어 통합 유입/유출 추이를 합산 분석할 수 있습니다.
- **운용사 웹 스크래핑 엔진 (Timefolio Collector)**: 타임폴리오자산운용의 실시간 PDF 데이터 및 과거 엑셀 데이터를 자동으로 수집·적재하는 어댑터가 내장되어 있습니다.
- **초경량 무의존성 아키텍처 (Zero-dependency)**: SheetJS 등 무거운 외부 라이브러리 없이, Node.js 표준 모듈과 커스텀 XML 파서만을 활용하여 고속으로 동작합니다.

---

## 📂 Directory Structure (폴더 구조)

```
fund-analysis/
├── server.mjs                    # Vanilla HTTP 서버 (정적 파일 & REST API 제공)
├── package.json                  # 의존성 및 실행 스크립트 정의
├── README.md                     # 본 프로젝트 문서
├── src/                          # 핵심 백엔드 엔진 및 라이브러리
│   ├── flowEngine.mjs            # 수급 집계, 정렬, 시그널 점수 계산 등 비즈니스 로직
│   ├── csv.mjs                   # 경량 CSV 파서 및 스트링파이어
│   ├── xlsx.mjs                  # zlib 기반 무의존성 고속 XLSX 파서
│   └── collectors/
│       └── timefolio.mjs         # TIMEFOLIO ETF 실시간/과거 스크래핑 어댑터
├── scripts/                      # 데이터 수집 CLI 스크립트
│   ├── discover-timefolio.mjs    # TIMEFOLIO 웹에서 ETF 메타데이터 자동 발굴 및 CSV 갱신
│   ├── collect.mjs               # 활성화된 전체 ETF의 최신 일일 holdings 스냅샷 수집
│   └── collect-timefolio-history.mjs # 엑셀 다운로드를 통한 특정 과거 일자 스냅샷 수집
├── data/                         # CSV 기반 플랫 데이터 저장소
│   ├── active_etfs.csv           # 액티브 ETF 기본 메타 데이터 (데모용)
│   ├── holdings_snapshots.csv    # ETF 보유 종목 스냅샷 데이터 (데모용)
│   ├── source_etfs.csv           # 수집 대상 실데이터 ETF 목록 및 스크래핑 소스 정보
│   ├── latest_collected_holdings.csv  # 가장 최근 수집 완료된 스냅샷 백업
│   └── snapshots/                # 실데이터 일자별 수집 보관함 (holdings_YYYY-MM-DD.csv)
├── public/                       # 바닐라 HTML5/CSS3/JS 기반 반응형 SPA 프론트엔드
│   ├── index.html                # 메인 UI 레이아웃
│   ├── styles.css                # 세련된 다크/라이트 하이브리드 CSS 스타일시트
│   └── app.js                    # SPA 비즈니스 로직 및 API 연동 스크립트
└── test/                         # 테스트 코드
    └── flowEngine.test.mjs       # flowEngine 핵심 함수 단위 테스트 (Node.js 테스트 러너)
```

---

## 🚀 Quick Start (빠른 시작)

### 1. 개발 서버 실행

의존성 설치가 필요 없으며, 바로 Node.js 환경에서 서버를 구동할 수 있습니다.

```powershell
# 개발 서버 구동 (기본 포트: 4173)
npm start
```

실행 후 브라우저에서 `http://localhost:4173`으로 접속합니다. 기본적으로 `data/` 내부의 데모 CSV 파일을 기반으로 대시보드가 활성화됩니다.

### 2. 테스트 코드 실행

Node.js 내장 테스트 러너를 통해 핵심 엔진 로직의 정밀도를 검증합니다.

```powershell
npm test
```

---

## 📥 Data Collection CLI (실데이터 수집 방법)

본 MVP에는 TIMEFOLIO ETF에서 실제 당일 공시 데이터를 크롤링하고 축적할 수 있는 CLI 도구가 포함되어 있습니다.

### 1. 최신 당일 스냅샷 수집

`data/source_etfs.csv`에 `enabled`가 `Y`로 설정된 ETF들의 실시간 PDF 내역을 웹 스크래핑하여 신규 일자 파일을 생성합니다.

```powershell
npm run collect
```

**출력 및 저장 경로:**
- `data/snapshots/holdings_YYYY-MM-DD.csv` (당일 날짜 기준 신규 생성)
- `data/latest_collected_holdings.csv` (최신 백업용)

### 2. 과거 특정 일자 스냅샷 수집

타임폴리오 엑셀 다운로드 API(`pdf_excel.php?idx=...&pdfDate=...`)를 직접 호출하여 원하는 과거 영업일의 스냅샷 데이터를 강제로 수집합니다.

```powershell
# 예시: 2026년 5월 14일 및 5월 21일 스냅샷 수집
npm run collect:timefolio-history -- 2026-05-14 2026-05-21
```

### 3. ETF 수집 소스 리스트 갱신

타임폴리오 ETF 라인업 페이지를 스캔하여 신규 출시된 액티브 ETF 소스를 자동으로 탐색하고 `data/source_etfs.csv`를 최신화합니다.

```powershell
npm run discover:timefolio
```

---

## 🧮 Core Algorithms (핵심 알고리즘 및 지표)

### 1. 개별 종목 변동 상태 분류 (`classifyEtfRow`)

이전 일자(`from`)와 현재 일자(`to`)의 데이터를 비교하여 펀드 내 종목의 상태를 판별합니다.

| 분류 상태 | 조건 명세 |
| :--- | :--- |
| **신규 (New)** | `from`에 미존재하나 `to`에 존재 |
| **제외 (Removed)** | `from`에 존재하나 `to`에 미존재 |
| **증가 (Increased)** | 비중($Weight$) 또는 평가금액($Value$) 중 하나라도 상승 |
| **감소 (Decreased)** | 비중 또는 평가금액 중 하나라도 하락 |
| **유지 (Maintained)** | 모든 수치 변동 없음 |

### 2. 묶음 집계 스탠스 판별 (`classifyStance`)

다수의 ETF를 묶었을 때 종합적인 수급의 방향성을 판단합니다.

- **순매수 확산**: 누적 순평가금액 변동이 양수(+)이면서, 비중을 확대한 ETF 개수가 축소한 ETF 개수보다 $1$ 이상 많고 최소 $2$개 이상일 때.
- **순매수**: 금액 기준 양수(+)의 변동을 보였을 때.
- **축소 우위**: 평가금액 변동이 음수(-)이고 감소시킨 ETF 개수가 증가시킨 ETF 개수보다 많을 때.
- **중립**: 그 외 변동이 미미하거나 균형을 이룰 때.

### 3. 탐색 시그널 스코어 공식 (`scoreStock`)

여러 ETF 매니저가 동시에 집중 매수하는 **확산도(Breadth)**와 **확신도(Conviction)**를 가중 합산하는 수식입니다.

$$\text{Signal Score} = \frac{\Delta\text{Value (KRW)}}{100,000,000} + (\text{Increased ETFs} - \text{Decreased ETFs}) \times 4 + (\Delta\text{Weight}) \times 1.5 + (\text{Held ETFs}) \times 1.2$$

- **금액 기여도**: 1억 원당 1점
- **확산 기여도**: 순 증가 ETF 1개당 4점 (동일 종목 동시 확대 가산점)
- **비중 기여도**: 누적 비중 변화 1%p당 1.5점
- **보유 기여도**: 현재 편입 중인 ETF 개수당 1.2점

---

## 🔌 API Specification (REST API 상세)

모든 API는 `application/json; charset=utf-8` 형식으로 데이터를 반환합니다.

### 1. `GET /api/health`
- **설명**: 서버 상태 점검 및 시스템 가동 정보 조회
- **응답**:
  ```json
  {
    "ok": true,
    "snapshotDates": ["2026-05-15", "2026-05-22"],
    "etfCount": 5
  }
  ```

### 2. `POST /api/reload`
- **설명**: 새로 수집 완료된 CSV 데이터를 메모리에 재로드
- **응답**:
  ```json
  {
    "ok": true,
    "snapshotDates": ["2026-05-15", "2026-05-22"]
  }
  ```

### 3. `GET /api/etfs`
- **설명**: 액티브 ETF 목록 및 요약 변동 통계 조회
- **쿼리 파라미터**: `from` (시작일), `to` (종료일)
- **응답**:
  ```json
  {
    "etfs": [
      {
        "code": "441800",
        "name": "TIME Korea플러스배당액티브",
        "manager": "TIMEFOLIO",
        "category": "국내주식",
        "holdingCount": 4,
        "changedCount": 4,
        "increasedCount": 2,
        "decreasedCount": 2,
        "netValueDeltaKrw": 220000000,
        "topIncreased": "삼성전자"
      }
    ],
    "snapshotDates": ["2026-05-15", "2026-05-22"]
  }
  ```

### 4. `GET /api/etfs/:etf_code/flows`
- **설명**: 개별 ETF 단일 대상의 포트폴리오 변동 상세 정보
- **쿼리 파라미터**: `from`, `to`, `sort` (`value` \| `weight` \| `current` \| `status`)

### 5. `GET /api/flows`
- **설명**: 복수 ETF 선택 그룹에 대한 종합 수급 분석 (묶음 집계용)
- **쿼리 파라미터**: `from`, `to`, `sort` (`score` \| `value` \| `breadth` \| `weight`), `etfs` (콤마로 구분된 ETF 코드 문자열), `market` (KOSPI \| KOSDAQ), `sector` (업종 필터)

### 6. `GET /api/stocks/:stock_code`
- **설명**: 특정 종목이 어떤 액티브 ETF에 얼마나 포함되어 있고 변화했는지의 세부 이력 조회

---

## 📈 Future Roadmap & Expansion Plan (향후 개발 로드맵)

1. **멀티 운용사 어댑터 확장**: 
   - **KoAct** (삼성액티브자산운용), **KODEX** (삼성자산운용), **TIGER** (미래에셋자산운용), **SOL** (신한자산운용), **ACE** (한국투자신탁운용) 등 메이저 운용사별 스크래핑 어댑터 모듈 개발.
2. **KRX 정보데이터시스템 연동**:
   - 일일 보안 인증용 OTP(`generate.cmd`) 자동 갱신 모듈을 구축하여 전수 조사 및 실시간 공시 데이터 반영.
3. **고도화된 수급 분석 레이어**:
   - 액티브 ETF 내부 수급과 더불어 해당 종목의 **일일 총 거래대금**, **기관/외국인 수급**, **공매도 잔고** 및 **실적 공시 이벤트**의 연동 및 교차 분석 차트 구현.
