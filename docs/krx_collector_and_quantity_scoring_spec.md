# 🏛️ KRX 통합 수집기 및 수량 기반 추정 거래 대금 엔진 설계서 (Technical Design Spec)

본 문서는 기존 **Active ETF Flow Monitor**가 지닌 평가금액 변동 중심 분석의 주가 착시 현상(Passive Drift)을 제거하고, 개별 운용사별 수집기의 파편화 문제를 극복하기 위한 **1) 한국거래소(KRX) 통합 수집기** 및 **2) 수량 변화 기반 추정 순매수 대금 연산 엔진**의 상세 기술 설계서입니다.

---

## 1. 배경 및 문제 정의

### 1.1 기존 시스템의 한계 (Passive Drift 주가 왜곡)
현재 시스템은 임의의 두 시점($t_{from}$, $t_{to}$)의 보유 종목 평가금액 차액($\Delta Value_{KRW}$)을 기반으로 수급 강도를 계산합니다.
- **문제점**: 매니저가 주식을 한 주도 매매하지 않았더라도, 주가가 급등하면 평가금액과 비중이 증가하여 **매니저가 집중 매수한 것으로 오판**하는 왜곡이 발생합니다.
- **해결 방안**: 주가 등락에 따른 평가금액 자연 증감을 격리하고, 오직 매니저의 의도적인 액티브 거래 행위인 **'수량 변화($\Delta\text{Quantity}$)'**만을 발라내어 수급 시그널 스코어를 계산합니다.

### 1.2 운용사별 개별 스크래핑의 비효율성
- **문제점**: 운용사 홈페이지마다 holdings 테이블의 HTML 태그가 다르고 수시로 리뉴얼되어 크롤러 유지보수가 어렵습니다.
- **해결 방안**: 국내 상장 모든 ETF의 PDF(구성자산내역) 공시를 총괄하는 **한국거래소(KRX) 정보데이터시스템의 백엔드 API**를 타깃으로 통합 수집기를 구축하여 단일 파이프라인으로 전환합니다.

---

## 2. 수량 기반 수급 연산 엔진 설계 (Quantity-based Engine)

### 2.1 추정 순매수 대금 (Estimated Transaction Value) 정의
주가 등락의 영향을 제거하고, 매니저의 거래 행위로 발생한 순수 수급 금액만을 추정하기 위해 아래 수식을 적용합니다.

$$\text{Estimated Transaction Value} = (Qty_{to} - Qty_{from}) \times Price_{avg}$$

여기서 평균 거래 단가($Price_{avg}$)는 대시보드 정밀도와 데이터 확보 가능성에 따라 아래 중 하나로 정의합니다.
* **1순위 (정밀안)**: 기간 내 평균 주가 $\frac{Price_{from} + Price_{to}}{2}$ 또는 종료일 주가 $Price_{to}$ 적용.
* **2순위 (경량안)**: 주가 데이터를 외부에 별도 요청하지 않고 스냅샷 자체의 평균단가($\frac{Value_{to}}{Qty_{to}}$)를 역산하여 적용.

#### 💡 주가 왜곡 제거 예시 비교
* **가정**: 펀드 보유량 10,000주 동일. 주가 70,000원 $\rightarrow$ 80,000원 상승 ($\Delta Qty = 0$)

| 연산 모델 | 계산 수식 | 연산 결과 | 착시 제거 검증 |
| :--- | :--- | :--- | :---: |
| **기존 모델** | $8\text{억} - 7\text{억}$ | **+1억 원 (수급 유입으로 오판)** | ❌ 왜곡 잔존 |
| **개선 모델** | $(10,000 - 10,000) \times 80,000$ | **0원 (순수 거래액 0원)** |  **왜곡 완벽 제거** |

---

### 2.2 펀드 환매/설정에 따른 기계적 수량 변화 제거 (Active Alpha Delta)
ETF 자체의 자금 유출입(설정/환매)이 발생하면 매니저의 선호도와 무관하게 모든 종목의 수량이 비례적으로 늘거나 줄어듭니다. 이를 보정하여 매니저의 **"진짜 액티브 알파 선택"**만을 추출합니다.

1. **ETF 설정 좌수 증가율 ($R_{fund}$)** 계산:
   $$R_{fund} = \frac{TotalShares_{to}}{TotalShares_{from}}$$
   *(단, 총좌수 데이터를 구하기 어려운 경우, 펀드 전체 평가금액의 증가율로 대행)*

2. **종목별 기계적 매수 수량 ($Qty_{expected}$)** 도출:
   $$Qty_{expected} = Qty_{from} \times R_{fund}$$

3. **순수 액티브 초과 매수 수량 ($\Delta Qty_{active}$)** 계산:
   $$\Delta Qty_{active} = Qty_{to} - Qty_{expected}$$

4. **최종 알파 순매수 대금 (Alpha Net Buy)**:
   $$\text{Alpha Net Buy (KRW)} = \Delta Qty_{active} \times Price_{to}$$

---

### 2.3 개선된 시그널 스코어 공식 (`scoreStock`)
수량 기반 추정 순매수액과 알파 초과 매수 대금을 조합하여 시그널 스코어 수식을 업그레이드합니다.

$$\text{New Signal Score} = \frac{\text{Alpha Net Buy (KRW)}}{100,000,000} + (\text{Increased ETFs} - \text{Decreased ETFs}) \times 5 + (\text{Active Weight Delta}) \times 2.0$$

- **Alpha Net Buy 기여도**: 기계적 유입을 제거한 순수 초과 매수 대금 1억 원당 1점.
- **확산 기여도 가중치 강화**: 여러 펀드매니저가 일시에 초과 매수한 동시 확산에 더 큰 가중치(4점 $\rightarrow$ 5점) 부여.
- **Active 비중 기여도**: 자연 증가분을 제외하고 매니저가 적극적으로 펀드 내에서 늘린 비중($Active\ Weight\ \Delta$) 1%p당 2.0점 부여.

---

## 3. 한국거래소(KRX) 통합 수집기 설계

KRX 정보데이터시스템의 내부 API를 안전하고 견고하게 호출하기 위한 통신 아키텍처 사양입니다.

### 3.1 KRX API 정보 개요
- **MDC 메인 주소**: `https://data.krx.co.kr/contents/MDC/MDI/mdiLoader/index.cmd`
- **호출 타깃 BLD 코드**: `dbcontent/mdc/board/oth/selectEtfPdfDetail`

### 3.2 수집 핸드셰이크 시퀀스 (Handshake Process)

```mermaid
sequenceDiagram
    autonumber
    participant Collector as KRX 수집 모듈 (collect-krx.mjs)
    participant KRX as KRX 데이터 포털 서버

    Note over Collector, KRX: 1단계: 세션 쿠키 수립
    Collector ->> KRX: GET /contents/MDC/MDI/mdiLoader/index.cmd
    KRX -->> Collector: 응답 (쿠키 발급: JSESSIONID=...)

    Note over Collector, KRX: 2단계: 보안 OTP 토큰 발급
    Collector ->> KRX: POST /contents/MDC/MDI/mdiLoader/generate.cmd<br/>Body: [bld=dbcontent/.../selectEtfPdfDetail, name=OTP]
    KRX -->> Collector: OTP 문자열 반환 (예: "a1b2c3d4...")

    Note over Collector, KRX: 3단계: 실제 holdings PDF 데이터 요청
    Collector ->> KRX: POST /contents/MDC/MDI/mdiLoader/valForm.cmd<br/>Headers: [Cookie: JSESSIONID, Referer]<br/>Body: [codeVal=OTP, isuCd=KR7441800007, trdDd=20260522, ...]
    KRX -->> Collector: 최종 holdings JSON 데이터 반환
```

### 3.3 API 요청 파라미터 세부 명세

| 파라미터 키 | 필수 여부 | 설정 값 및 설명 | 예시 |
| :--- | :---: | :--- | :--- |
| `bld` | 필수 | KRX 내부 쿼리 바인딩 식별자 | `dbcontent/mdc/board/oth/selectEtfPdfDetail` |
| `codeVal` | 필수 | 2단계에서 발급받은 OTP 토큰값 | `a1b2c3d4...` |
| `isuCd` | 필수 | ETF 표준 종목코드 (12자리 A/KR로 시작) | `KR7441800007` (TIME Korea플러스배당) |
| `trdDd` | 필수 | 수집 타겟 기준 영업일자 (YYYYMMDD) | `20260522` |

---

## 4. 시스템 구조적 영향도 및 아키텍처 변경점

### 4.1 디렉토리 신규 컴포넌트 추가
- **`src/collectors/krx.mjs`**: KRX 포털의 HTTP 쿠키/OTP 핸드셰이크 및 개별 ETF PDF 데이터 파싱 로직을 담당하는 핵심 모듈.
- **`scripts/collect-krx.mjs`**: 전체 active ETF 목록을 KRX에서 순차적으로 루프를 돌며 다운로드하고, `data/snapshots/holdings_YYYY-MM-DD.csv` 형태로 적재해 주는 최신 수집 CLI 스크립트.

### 4.2 데이터 스토어(CSV) 구조 확장
수량 및 단가 기반 연산을 위해 기존 holdings 스냅샷 스키마에 **`standard_code(표준코드)`**, **`price(당일단가)`** 컬럼이 추가적으로 보강됩니다.
```csv
date,etf_code,standard_code,stock_code,stock_name,market,sector,quantity,weight,price,value_krw,collected_at
2026-05-22,441800,KR7441800007,005930,삼성전자,KOSPI,반도체,10000,8.45,80000,800000000,2026-05-23T01:00:00Z
```

### 4.3 분석 엔진(`src/flowEngine.mjs`) 업데이트 영역
- `getEtfFlow` 및 `aggregateFlows` 내의 변동 계산 함수를 기존 `$Value_{to} - Value_{from}$` 연산에서, 위 2.1장 및 2.2장의 **`Alpha Net Buy` 및 `Estimated Transaction Value` 공식**을 따르는 점수 모델로 완전 교체합니다.
