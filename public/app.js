const state = {
  dates: [],
  etfs: [],
  selectedEtf: null,
  checkedEtfs: new Set()
};

const elements = {
  snapshotRange: document.querySelector("#snapshotRange"),
  refreshButton: document.querySelector("#refreshButton"),
  fromDate: document.querySelector("#fromDate"),
  toDate: document.querySelector("#toDate"),
  etfSearch: document.querySelector("#etfSearch"),
  categoryFilter: document.querySelector("#categoryFilter"),
  etfSort: document.querySelector("#etfSort"),
  bundleSort: document.querySelector("#bundleSort"),
  etfCount: document.querySelector("#etfCount"),
  selectedChanged: document.querySelector("#selectedChanged"),
  bundleCount: document.querySelector("#bundleCount"),
  etfList: document.querySelector("#etfList"),
  selectedEtfName: document.querySelector("#selectedEtfName"),
  selectedEtfMeta: document.querySelector("#selectedEtfMeta"),
  selectedEtfStats: document.querySelector("#selectedEtfStats"),
  etfFlowRows: document.querySelector("#etfFlowRows"),
  bundleMeta: document.querySelector("#bundleMeta"),
  bundleRows: document.querySelector("#bundleRows")
};

await boot();

async function boot() {
  const { snapshotDates } = await fetchJson("/api/etfs");
  state.dates = snapshotDates;
  renderDateOptions(snapshotDates);
  bindEvents();
  await loadEtfs();
}

function bindEvents() {
  for (const element of [elements.fromDate, elements.toDate]) {
    element.addEventListener("change", loadEtfs);
  }

  elements.etfSearch.addEventListener("input", renderEtfList);
  elements.categoryFilter.addEventListener("change", renderEtfList);
  elements.etfSort.addEventListener("change", () => {
    if (state.selectedEtf) loadEtfFlow(state.selectedEtf);
  });
  elements.bundleSort.addEventListener("change", loadBundle);

  elements.refreshButton.addEventListener("click", async () => {
    await fetch("/api/reload", { method: "POST" });
    await loadEtfs();
  });
}

async function loadEtfs() {
  const params = new URLSearchParams({
    from: elements.fromDate.value,
    to: elements.toDate.value
  });
  const data = await fetchJson(`/api/etfs?${params}`);
  state.etfs = data.etfs;

  if (!state.selectedEtf || !state.etfs.some((etf) => etf.code === state.selectedEtf)) {
    state.selectedEtf = state.etfs[0]?.code || null;
  }

  if (!state.checkedEtfs.size && state.etfs.length) {
    const timefolio = state.etfs.find((etf) => etf.manager.toLowerCase().includes("timefolio"));
    const koact = state.etfs.find((etf) => etf.name.toLowerCase().includes("koact"));
    [timefolio, koact].filter(Boolean).forEach((etf) => state.checkedEtfs.add(etf.code));
    if (!state.checkedEtfs.size) {
      state.etfs.slice(0, 2).forEach((etf) => state.checkedEtfs.add(etf.code));
    }
  }

  elements.snapshotRange.textContent = `${elements.fromDate.value} → ${elements.toDate.value}`;
  elements.etfCount.textContent = `${state.etfs.length}개`;
  renderCategoryOptions();
  renderEtfList();

  if (state.selectedEtf) await loadEtfFlow(state.selectedEtf);
  await loadBundle();
}

function renderDateOptions(dates) {
  elements.fromDate.innerHTML = dates
    .map((date, index) => `<option value="${date}" ${index === 0 ? "selected" : ""}>${date}</option>`)
    .join("");
  elements.toDate.innerHTML = dates
    .map((date, index) => `<option value="${date}" ${index === dates.length - 1 ? "selected" : ""}>${date}</option>`)
    .join("");
}

function renderEtfList() {
  const query = elements.etfSearch.value.trim().toLowerCase();
  const category = elements.categoryFilter.value;
  const etfs = state.etfs.filter((etf) => {
    const haystack = `${etf.code} ${etf.name} ${etf.manager} ${etf.category}`.toLowerCase();
    return haystack.includes(query) && (!category || etf.category === category);
  });

  elements.etfList.innerHTML = etfs
    .map((etf) => `
      <div class="etf-item ${etf.code === state.selectedEtf ? "selected" : ""}" data-etf-code="${escapeHtml(etf.code)}">
        <input type="checkbox" ${state.checkedEtfs.has(etf.code) ? "checked" : ""} aria-label="${escapeHtml(etf.name)} 묶음 포함" />
        <div class="etf-title">
          <strong>${escapeHtml(etf.name)}</strong>
          <span>${escapeHtml(etf.code)} · ${escapeHtml(etf.manager)} · ${escapeHtml(etf.category)}</span>
          <div class="etf-metrics">
            <span class="category-chip">${escapeHtml(etf.category)}</span>
            ${etf.hasHoldings === false ? "<span>구성종목 미수집</span>" : ""}
            <span>변경 ${etf.changedCount}</span>
            <span>증가 ${etf.increasedCount}</span>
            <span>감소 ${etf.decreasedCount}</span>
            <span>${escapeHtml(etf.topIncreased)}</span>
          </div>
        </div>
      </div>
    `)
    .join("");

  elements.etfList.querySelectorAll(".etf-item").forEach((item) => {
    const code = item.dataset.etfCode;
    item.addEventListener("click", async () => {
      state.selectedEtf = code;
      renderEtfList();
      await loadEtfFlow(code);
    });

    const checkbox = item.querySelector("input");
    checkbox.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (checkbox.checked) {
        state.checkedEtfs.add(code);
      } else {
        state.checkedEtfs.delete(code);
      }
      renderEtfList();
      await loadBundle();
    });
  });
}

function renderCategoryOptions() {
  const selected = elements.categoryFilter.value;
  const categories = [...new Set(state.etfs.map((etf) => etf.category))].sort((a, b) => {
    const order = ["코스피", "코스닥", "코스피/스타일", "국내 테마", "나스닥", "나스닥/채권혼합", "S&P500", "다우존스", "중국", "글로벌 테마", "미국", "기타"];
    return (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b));
  });
  elements.categoryFilter.innerHTML = `<option value="">전체</option>${categories
    .map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`)
    .join("")}`;
  elements.categoryFilter.value = categories.includes(selected) ? selected : "";
}

async function loadEtfFlow(etfCode) {
  const params = new URLSearchParams({
    from: elements.fromDate.value,
    to: elements.toDate.value,
    sort: elements.etfSort.value
  });
  const data = await fetchJson(`/api/etfs/${encodeURIComponent(etfCode)}/flows?${params}`);
  const { etf } = data.meta;

  elements.selectedEtfName.textContent = etf.name;
  elements.selectedEtfMeta.textContent = `${etf.code} · ${etf.manager} · ${data.meta.from} → ${data.meta.to}`;
  elements.selectedChanged.textContent = `${data.summary.newCount + data.summary.removedCount + data.summary.increasedCount + data.summary.decreasedCount}개`;
  elements.selectedEtfStats.innerHTML = `
    <span>보유 ${data.summary.holdingCount}</span>
    <span>신규 ${data.summary.newCount}</span>
    <span>제외 ${data.summary.removedCount}</span>
    <span>증가 ${data.summary.increasedCount}</span>
    <span>감소 ${data.summary.decreasedCount}</span>
  `;

  elements.etfFlowRows.innerHTML = data.rows
    .map((row) => {
      const valueClass = row.valueDeltaKrw >= 0 ? "positive" : "negative";
      return `
        <tr>
          <td><span class="${statusBadgeClass(row.status)}">${escapeHtml(row.status)}</span></td>
          <td>
            <div class="stock-name">
              <strong>${escapeHtml(row.stockName)}</strong>
              <span>${escapeHtml(row.stockCode)}</span>
            </div>
          </td>
          <td>${escapeHtml(row.market)}</td>
          <td>${row.previousWeight.toFixed(2)}%</td>
          <td>${row.currentWeight.toFixed(2)}%</td>
          <td class="${valueClass}">${formatPercentPoint(row.weightDelta)}</td>
          <td class="${valueClass}">${formatKrw(row.valueDeltaKrw)}</td>
          <td class="${valueClass}">${formatNumber(row.quantityDelta)}</td>
        </tr>
      `;
    })
    .join("");
}

async function loadBundle() {
  const selectedCodes = [...state.checkedEtfs];
  elements.bundleCount.textContent = `${selectedCodes.length}개`;

  if (!selectedCodes.length) {
    elements.bundleMeta.textContent = "묶음에 포함할 ETF를 체크하세요.";
    elements.bundleRows.innerHTML = "";
    return;
  }

  const params = new URLSearchParams({
    from: elements.fromDate.value,
    to: elements.toDate.value,
    sort: elements.bundleSort.value,
    etfs: selectedCodes.join(",")
  });
  const data = await fetchJson(`/api/flows?${params}`);
  const names = data.meta.etfs.map((etf) => etf.name).join(", ");
  elements.bundleMeta.textContent = `${data.meta.etfCount}개 ETF 합산: ${names}`;

  elements.bundleRows.innerHTML = data.rows
    .map((row) => {
      const valueClass = row.valueDeltaKrw >= 0 ? "positive" : "negative";
      return `
        <tr>
          <td>
            <div class="stock-name">
              <strong>${escapeHtml(row.stockName)}</strong>
              <span>${escapeHtml(row.stockCode)}</span>
            </div>
          </td>
          <td>${escapeHtml(row.market)}</td>
          <td class="${valueClass}">${formatKrw(row.valueDeltaKrw)}</td>
          <td class="${valueClass}">${formatPercentPoint(row.weightDelta)}</td>
          <td>${row.increasedEtfs}</td>
          <td>${row.decreasedEtfs}</td>
          <td>${row.heldEtfs}</td>
          <td><span class="${row.stance === "순매수 확산" ? "badge strong" : "badge"}">${escapeHtml(row.stance)}</span></td>
        </tr>
      `;
    })
    .join("");
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response.json();
}

function statusBadgeClass(status) {
  if (status === "신규") return "badge new";
  if (status === "제외") return "badge removed";
  if (status === "증가") return "badge strong";
  return "badge";
}

function formatKrw(value) {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 100_000_000) return `${sign}${(abs / 100_000_000).toFixed(1)}억`;
  if (abs >= 10_000) return `${sign}${Math.round(abs / 10_000).toLocaleString("ko-KR")}만`;
  return `${sign}${abs.toLocaleString("ko-KR")}원`;
}

function formatPercentPoint(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%p`;
}

function formatNumber(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("ko-KR")}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
