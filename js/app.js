(function () {
  const $ = (id) => document.getElementById(id);
  const state = {
    screen: "home",
    priceRange: "1w",
    valueRange: "1w",
    market: ASTStore.market(),
    history: { price: [], value: [], source: "" },
    editingId: null,
    timer: null
  };

  function money(n, digits) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: digits == null ? 2 : digits,
      maximumFractionDigits: digits == null ? 2 : digits
    });
  }

  function aleo(n, digits) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", {
      minimumFractionDigits: digits == null ? 2 : digits,
      maximumFractionDigits: digits == null ? 2 : digits
    });
  }

  function compact(n) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  function cents(avgUsd) {
    if (!Number.isFinite(avgUsd) || avgUsd <= 0) return "—";
    return (avgUsd * 100).toFixed(2) + "¢";
  }

  function currentStack() {
    const s = ASTStore.settings();
    const rate = state.market && state.market.rate ? state.market.rate : 0;
    const zk = Number(s.zkAleo) || 0;
    return { settings: s, rate, zk, aleo: rate > 0 ? zk * rate : 0 };
  }

  function setScreen(name) {
    state.screen = name;
    document.querySelectorAll(".screen").forEach((el) => el.classList.remove("active"));
    $("screen-" + name).classList.add("active");
    document.querySelectorAll(".nav button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.screen === name);
    });
    if (name === "charts") renderCharts();
  }

  function renderHome() {
    const { settings, rate, zk, aleo: stack } = currentStack();
    const market = state.market || {};
    const price = market.price;
    const value = price > 0 ? stack * price : NaN;
    const deposits = ASTStore.deposits();
    const basis = ASTCalc.fifoBasis(deposits, stack);
    const pnl = Number.isFinite(value) ? value - basis.totalCost : NaN;
    const pnlPct = basis.totalCost > 0 && Number.isFinite(pnl) ? (pnl / basis.totalCost) * 100 : NaN;

    $("setupBanner").hidden = zk > 0;
    $("stackAleo").textContent = stack > 0 ? aleo(stack) + " ALEO" : "— ALEO";
    $("stackUsd").textContent = stack > 0 && Number.isFinite(value) ? money(value) : "—";
    $("zkBal").textContent = zk > 0 ? aleo(zk, 6) : "—";
    $("exRate").textContent = rate > 0 ? rate.toFixed(6) + " ALEO" : "—";
    $("stackHint").textContent =
      zk > 0 && rate > 0
        ? aleo(zk, 6) + " zkALEO × " + rate.toFixed(6) + " = " + aleo(stack) + " ALEO"
        : "ALEO = zkALEO × exchange rate";

    $("totalCost").textContent = deposits.length ? money(basis.totalCost) : "—";
    $("avgCost").textContent = cents(basis.avgCost);
    $("curValue").textContent = stack > 0 && Number.isFinite(value) ? money(value) : "—";
    $("pnl").textContent = stack > 0 && Number.isFinite(pnl)
      ? money(pnl) + (Number.isFinite(pnlPct) ? " · " + pnlPct.toFixed(1) + "%" : "")
      : "—";
    $("pnl").className = "value " + (pnl > 0 ? "good" : pnl < 0 ? "bad" : "");
    $("rewardHint").textContent =
      basis.rewards > 0
        ? "Includes " + aleo(basis.rewards) + " ALEO of staking rewards at $0 FIFO cost."
        : deposits.length
          ? "FIFO uses the deposit log. Adding a deposit adds its USD cost to total cost."
          : "Add deposits in the log to compute cost basis.";

    $("pxCoinbase").textContent = market.coinbase ? money(market.coinbase.price, 6) : "—";
    $("pxKraken").textContent = market.kraken ? money(market.kraken.price, 6) : "—";
    $("pxUsed").textContent = market.usedSource && price ? market.usedSource + " · " + money(price, 6) : "—";
    $("mcap").textContent = market.marketCap ? money(market.marketCap, 0) : "—";
    $("circ").textContent = market.circulating ? compact(market.circulating) + " ALEO" : "—";
    $("chg30").textContent = Number.isFinite(market.change30d) ? market.change30d.toFixed(2) + "%" : "—";
    $("chg30").className = Number.isFinite(market.change30d)
      ? market.change30d >= 0
        ? "good"
        : "bad"
      : "";
    $("apr").textContent = Number.isFinite(market.apr) ? market.apr.toFixed(2) + "%" : "—";
    $("usdcx").textContent = Number.isFinite(market.usdcx) ? money(market.usdcx, 0) : "—";

    if (market.updatedAt) {
      $("updatedLine").textContent = "Last updated " + ASTTime.formatDateTime(market.updatedAt);
    }
    $("offlineBanner").hidden = !(market.offline || !navigator.onLine);
    const pill = $("statusPill");
    if (!navigator.onLine || market.offline) {
      pill.textContent = "Offline";
      pill.className = "pill stale";
    } else if (market.price) {
      pill.textContent = "Live";
      pill.className = "pill live";
    } else {
      pill.textContent = "Idle";
      pill.className = "pill";
    }
  }

  function renderGoals() {
    const { settings, aleo: stack } = currentStack();
    const market = state.market || {};
    const price = market.price || 0;
    const apr = market.apr || 0;
    const buyUsd = settings.dailyBuyUsd || 5.5;
    const proj = ASTCalc.projectedDaily(stack, price, apr, buyUsd);
    const paceAll = ASTCalc.historicalPace(ASTStore.deposits(), stack, false);
    const paceEx = ASTCalc.historicalPace(ASTStore.deposits(), stack, true);

    $("paceBuy").textContent =
      money(buyUsd) + " at 7:10 PM CT → " + aleo(ASTCalc.dailyBuyAleo(buyUsd, price)) + " ALEO";
    $("paceProj").textContent = aleo(proj) + " ALEO";
    $("paceAll").textContent = aleo(paceAll.aleoPerDay) + " ALEO / day";
    $("paceEx").textContent = aleo(paceEx.aleoPerDay) + " ALEO / day";

    $("goalList").innerHTML = ASTCalc.GOALS.map((goal) => {
      const pct = Math.min(100, (stack / goal) * 100);
      const eta = ASTCalc.goalDate(stack, goal, proj);
      const etaText = eta.reached
        ? "Reached"
        : eta.date
          ? "Est. " + ASTTime.formatDate(eta.date)
          : "Need price and APR";
      return (
        '<div class="goal"><div class="meta"><span>' +
        compact(goal) +
        " ALEO</span><span>" +
        pct.toFixed(1) +
        "% · " +
        etaText +
        '</span></div><div class="bar"><i style="width:' +
        pct +
        '%"></i></div></div>'
      );
    }).join("");

    const editingScenarios = document.activeElement && $("scenarioEditors").contains(document.activeElement);
    if (!editingScenarios) renderScenarios();
    else renderScenarioResults();
  }

  function renderScenarios() {
    const sc = ASTStore.scenarios();
    const { settings, aleo: stack } = currentStack();
    const apr = (state.market && state.market.apr) || 0;
    const buyUsd = settings.dailyBuyUsd || 5.5;
    const circ = (state.market && state.market.circulating) || 0;
    const keys = [
      ["bear", "Bear"],
      ["base", "Base"],
      ["bull", "Bull"]
    ];

    $("scenarioEditors").innerHTML = keys
      .map(([key, label]) => {
        return (
          '<div class="scenario"><strong>' +
          label +
          '</strong><div class="inline" style="margin-top:8px">' +
          '<div><label>Price</label><input data-sc="' +
          key +
          '" data-field="price" inputmode="decimal" value="' +
          sc[key].price +
          '" /></div>' +
          '<div><label>Probability %</label><input data-sc="' +
          key +
          '" data-field="prob" inputmode="decimal" value="' +
          sc[key].prob +
          '" /></div></div></div>'
        );
      })
      .join("");

    renderScenarioResults();

    $("scenarioEditors").querySelectorAll("input").forEach((input) => {
      input.addEventListener("change", () => {
        const next = ASTStore.scenarios();
        next[input.dataset.sc][input.dataset.field] = Number(input.value);
        ASTStore.saveScenarios(next);
        renderScenarioResults();
      });
    });
  }

  function renderScenarioResults() {
    const sc = ASTStore.scenarios();
    const { settings, aleo: stack } = currentStack();
    const apr = (state.market && state.market.apr) || 0;
    const buyUsd = settings.dailyBuyUsd || 5.5;
    const circ = (state.market && state.market.circulating) || 0;
    const keys = [
      ["bear", "Bear"],
      ["base", "Base"],
      ["bull", "Bull"]
    ];
    let weight = 0;
    let ev = 0;
    $("scenarioResults").innerHTML = keys
      .map(([key, label]) => {
        const price = Number(sc[key].price) || 0;
        const prob = Number(sc[key].prob) || 0;
        const projected = ASTCalc.projectYear(stack, price, apr, buyUsd);
        const value = projected * price;
        const mcap = price * circ;
        weight += prob;
        ev += (prob / 100) * value;
        return (
          '<div class="row"><span>' +
          label +
          " stack</span><span>" +
          aleo(projected, 0) +
          " ALEO</span></div>" +
          '<div class="row"><span>' +
          label +
          " value</span><span>" +
          money(value) +
          "</span></div>" +
          '<div class="row"><span>' +
          label +
          " market-cap check</span><span>" +
          (circ ? money(mcap, 0) : "—") +
          "</span></div>"
        );
      })
      .join("");
    $("scenarioEv").textContent = weight ? money(ev * (100 / weight)) : "—";
  }

  function renderLog() {
    const list = ASTCalc.sortedDeposits(ASTStore.deposits()).slice().reverse();
    if (!list.length) {
      $("depositList").innerHTML = '<div class="empty">No deposits yet.</div>';
      return;
    }
    $("depositList").innerHTML = list
      .map((d) => {
        return (
          '<div class="deposit"><div class="top"><strong>' +
          aleo(d.aleo) +
          " ALEO</strong><span>" +
          money(d.usdCost) +
          "</span></div><div class=\"tiny\">" +
          ASTTime.formatDateTime(d.at) +
          (d.price ? " · " + money(d.price, 6) : "") +
          (d.oneTime ? ' · <span class="tag">one-time</span>' : "") +
          "</div>" +
          (d.note ? '<div class="hint">' + escapeHtml(d.note) + "</div>" : "") +
          '<div class="actions"><button class="btn" data-edit="' +
          d.id +
          '">Edit</button><button class="btn danger" data-del="' +
          d.id +
          '">Delete</button></div></div>'
        );
      })
      .join("");
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function fillSettings() {
    const s = ASTStore.settings();
    $("walletInput").value = s.wallet || "";
    $("zkInput").value = s.zkAleo || "";
    $("buyInput").value = s.dailyBuyUsd || 5.5;
    $("autoFetch").checked = s.autoFetchBalance !== false;
  }

  function renderAll() {
    renderHome();
    renderGoals();
    renderLog();
    if (state.screen === "charts") renderCharts();
  }

  async function loadHistory(range) {
    try {
      const hist = await ASTApi.priceHistory(range);
      state.history.price = hist.points || [];
      state.history.source = hist.source;
    } catch (err) {
      state.history.price = [];
      state.history.source = "";
    }
  }

  async function renderCharts() {
    await loadHistory(state.priceRange);
    const priceSeries = state.history.price.map((p) => ({ t: p.t, y: p.price }));
    ASTCharts.drawLine($("priceChart"), priceSeries, {
      color: "#2dd4bf",
      formatY: (v) => "$" + v.toFixed(4)
    });
    $("priceChartSrc").textContent = state.history.source
      ? "Source: " + state.history.source
      : "Price history unavailable. Last chart data will appear after a successful refresh.";

    if (state.valueRange !== state.priceRange) await loadHistory(state.valueRange);
    const { aleo: stack } = currentStack();
    const apr = (state.market && state.market.apr) || 0;
    const deposits = ASTStore.deposits();
    const to = Date.now();
    const from = to - ASTApi.rangeMs(state.valueRange);
    const hist = ASTCalc.stackHistory(deposits, stack, apr, from, to);
    const valueSeries = hist.map((p) => {
      const px = ASTCalc.priceAt(state.history.price, p.t) || (state.market && state.market.price) || 0;
      return { t: p.t, y: p.stack * px };
    });
    ASTCharts.drawLine($("valueChart"), valueSeries, {
      color: "#60a5fa",
      fill: "rgba(96, 165, 250, 0.12)",
      formatY: (v) => "$" + v.toFixed(0)
    });

    const first = deposits.length ? new Date(ASTCalc.sortedDeposits(deposits)[0].at).getTime() : to - 30 * 86400000;
    const growth = ASTCalc.stackHistory(deposits, stack, apr, first, to).map((p) => ({ t: p.t, y: p.stack }));
    ASTCharts.drawLine($("growthChart"), growth, {
      color: "#a78bfa",
      fill: "rgba(167, 139, 250, 0.12)",
      formatY: (v) => aleo(v, v >= 1000 ? 0 : 2)
    });
  }

  async function refresh(manual) {
    $("statusPill").textContent = "Updating";
    const settings = ASTStore.settings();
    try {
      const market = await ASTApi.refreshMarket({
        wallet: settings.wallet,
        autoFetchBalance: settings.autoFetchBalance
      });
      if (market.zkBalance != null && settings.autoFetchBalance) {
        ASTStore.saveSettings({ ...settings, zkAleo: market.zkBalance });
        $("zkInput").value = market.zkBalance;
      }
      state.market = market;
      ASTStore.saveMarket(market);
    } catch (err) {
      const cached = ASTStore.market();
      if (cached) state.market = { ...cached, offline: true };
    }
    renderAll();
    if (manual && state.screen === "charts") renderCharts();
  }

  function openDeposit(deposit) {
    state.editingId = deposit ? deposit.id : null;
    $("depositModalTitle").textContent = deposit ? "Edit deposit" : "Add deposit";
    const now = new Date();
    $("depDate").value = deposit ? ASTTime.toDateInput(deposit.at) : ASTTime.toDateInput(now);
    $("depTime").value = deposit ? ASTTime.toTimeInput(deposit.at) : ASTTime.toTimeInput(now);
    $("depAleo").value = deposit ? deposit.aleo : "";
    $("depUsd").value = deposit ? deposit.usdCost : "";
    $("depPrice").value = deposit && deposit.price ? deposit.price : "";
    $("depNote").value = deposit ? deposit.note || "" : "";
    $("depOneTime").checked = !!(deposit && deposit.oneTime);
    $("depositModal").classList.add("open");
  }

  function closeDeposit() {
    $("depositModal").classList.remove("open");
    state.editingId = null;
  }

  function saveDeposit() {
    const aleoAmt = Number($("depAleo").value);
    let usd = Number($("depUsd").value);
    let price = Number($("depPrice").value);
    if (!(aleoAmt > 0)) return;
    if (!(usd > 0) && price > 0) usd = aleoAmt * price;
    if (!(price > 0) && usd > 0) price = usd / aleoAmt;
    if (!(usd > 0) && state.market && state.market.price) {
      price = state.market.price;
      usd = aleoAmt * price;
    }
    if (!(usd > 0)) return;
    const at = ASTTime.zonedLocalToUtc($("depDate").value, $("depTime").value);
    const list = ASTStore.deposits();
    const entry = {
      id: state.editingId || ASTStore.uid(),
      at,
      aleo: aleoAmt,
      usdCost: usd,
      price: price || 0,
      oneTime: $("depOneTime").checked,
      note: $("depNote").value.trim()
    };
    const next = state.editingId ? list.map((d) => (d.id === state.editingId ? entry : d)) : list.concat(entry);
    ASTStore.saveDeposits(next);
    closeDeposit();
    renderAll();
  }

  function csvEscape(value) {
    const text = String(value == null ? "" : value);
    if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function exportCsv() {
    const rows = [["id", "datetime_ct", "aleo", "usd_cost", "price", "one_time", "note"]];
    ASTCalc.sortedDeposits(ASTStore.deposits()).forEach((d) => {
      rows.push([
        d.id,
        ASTTime.toDateInput(d.at) + " " + ASTTime.toTimeInput(d.at),
        d.aleo,
        d.usdCost,
        d.price || "",
        d.oneTime ? "yes" : "no",
        d.note || ""
      ]);
    });
    const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "aleo-deposits.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") cell += ch;
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter((r) => r.some((c) => String(c).trim()));
  }

  function depositsFromCsv(text) {
    const rows = parseCsv(String(text || ""));
    if (!rows.length) return [];
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (name, fallback) => {
      const i = header.indexOf(name);
      return i >= 0 ? i : fallback;
    };
    const start = header.includes("aleo") || header.includes("usd_cost") ? 1 : 0;
    const next = [];
    for (let i = start; i < rows.length; i += 1) {
      const r = rows[i];
      const dt = r[idx("datetime_ct", 1)] || r[0];
      const [datePart, timePart] = String(dt).trim().split(/\s+/);
      const aleoAmt = Number(r[idx("aleo", 2)]);
      const usd = Number(r[idx("usd_cost", 3)]);
      if (!(aleoAmt > 0) || !(usd > 0) || !datePart) continue;
      next.push({
        id: (idx("id", -1) >= 0 && r[idx("id", -1)]) || ASTStore.uid(),
        at: ASTTime.zonedLocalToUtc(datePart, timePart || "00:00"),
        aleo: aleoAmt,
        usdCost: usd,
        price: Number(r[idx("price", 4)]) || usd / aleoAmt,
        oneTime: /^(1|y|yes|true)$/i.test(String(r[idx("one_time", 5)] || "")),
        note: r[idx("note", 6)] || ""
      });
    }
    return next;
  }

  function applyDepositCsv(text) {
    const next = depositsFromCsv(text);
    if (!next.length) return false;
    ASTStore.saveDeposits(next);
    renderAll();
    return true;
  }

  function importCsv(file) {
    const reader = new FileReader();
    reader.onload = function () {
      applyDepositCsv(String(reader.result || ""));
    };
    reader.readAsText(file);
  }

  async function restoreLocalHistory() {
    const host = location.hostname;
    if (host !== "127.0.0.1" && host !== "localhost") return;
    if (ASTStore.deposits().length) return;
    try {
      const res = await fetch("local-data/aleo-deposits.csv", { cache: "no-store" });
      if (!res.ok) return;
      applyDepositCsv(await res.text());
    } catch (err) {
      /* Local restore is optional. */
    }
  }

  function bind() {
    document.querySelectorAll(".nav button").forEach((btn) => {
      btn.addEventListener("click", () => setScreen(btn.dataset.screen));
    });
    $("priceRange").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      state.priceRange = btn.dataset.range;
      $("priceRange").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderCharts();
    });
    $("valueRange").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      state.valueRange = btn.dataset.range;
      $("valueRange").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderCharts();
    });
    $("addDepositBtn").addEventListener("click", () => openDeposit(null));
    $("cancelDepositBtn").addEventListener("click", closeDeposit);
    $("saveDepositBtn").addEventListener("click", saveDeposit);
    $("exportCsvBtn").addEventListener("click", exportCsv);
    $("importCsv").addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) importCsv(e.target.files[0]);
      e.target.value = "";
    });
    $("depositList").addEventListener("click", (e) => {
      const edit = e.target.closest("[data-edit]");
      const del = e.target.closest("[data-del]");
      if (edit) {
        const item = ASTStore.deposits().find((d) => d.id === edit.dataset.edit);
        if (item) openDeposit(item);
      }
      if (del && confirm("Delete this deposit?")) {
        ASTStore.saveDeposits(ASTStore.deposits().filter((d) => d.id !== del.dataset.del));
        renderAll();
      }
    });
    $("saveSettingsBtn").addEventListener("click", () => {
      const wallet = $("walletInput").value.trim();
      if (wallet && !/^aleo1[0-9a-z]{58}$/.test(wallet)) {
        $("settingsMsg").textContent = "That does not look like an Aleo address.";
        return;
      }
      ASTStore.saveSettings({
        wallet,
        zkAleo: Number($("zkInput").value) || 0,
        dailyBuyUsd: Number($("buyInput").value) || 5.5,
        autoFetchBalance: $("autoFetch").checked
      });
      $("settingsMsg").textContent = "Saved on this device at " + ASTTime.formatDateTime(new Date()) + ".";
      refresh(true);
    });
    $("fetchBalBtn").addEventListener("click", async () => {
      const wallet = $("walletInput").value.trim();
      if (!/^aleo1[0-9a-z]{58}$/.test(wallet)) {
        $("settingsMsg").textContent = "Enter a valid Aleo address first.";
        return;
      }
      $("settingsMsg").textContent = "Reading public ZKWorkPool balance…";
      try {
        const bal = await ASTApi.zkBalance(wallet);
        $("zkInput").value = bal.balance;
        $("settingsMsg").textContent = "Balance read from the public explorer. Save to keep it on this device.";
      } catch (err) {
        $("settingsMsg").textContent = "Could not read the balance. Last saved value is unchanged.";
      }
    });
    window.addEventListener("resize", () => {
      if (state.screen === "charts") renderCharts();
    });
    window.addEventListener("online", () => refresh(false));
    window.addEventListener("offline", () => renderHome());
  }

  async function init() {
    fillSettings();
    bind();
    await restoreLocalHistory();
    if (state.market) renderAll();
    await refresh(false);
    state.timer = setInterval(() => refresh(false), 60000);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    }
  }

  init();
})();
