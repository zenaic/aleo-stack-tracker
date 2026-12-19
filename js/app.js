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

    $("totalCost").textContent = deposits.some((d) => !ASTCalc.isWithdrawal(d)) ? money(basis.totalCost) : "—";
    $("avgCost").textContent = cents(basis.avgCost);
    $("curValue").textContent = stack > 0 && Number.isFinite(value) ? money(value) : "—";
    $("pnl").textContent = stack > 0 && Number.isFinite(pnl)
      ? money(pnl) + (Number.isFinite(pnlPct) ? " · " + pnlPct.toFixed(1) + "%" : "")
      : "—";
    $("pnl").className = "value " + (pnl > 0 ? "good" : pnl < 0 ? "bad" : "");
    const depositRows = deposits.filter((d) => !ASTCalc.isWithdrawal(d));
    $("rewardHint").textContent =
      basis.rewards > 0
        ? "Includes " + aleo(basis.rewards) + " ALEO of staking rewards at $0 FIFO cost."
        : depositRows.length
          ? "FIFO uses the deposit log. Withdrawals remove the oldest lots first."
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
    $("apy").textContent = Number.isFinite(market.apy) ? market.apy.toFixed(2) + "%" : "—";
    $("usdcx").textContent = Number.isFinite(market.usdcx) ? money(market.usdcx, 0) : "—";
    $("breakEven").textContent = basis.avgCost > 0 ? money(basis.avgCost, 6) : "—";
    $("chg24").textContent = Number.isFinite(market.change24h) ? market.change24h.toFixed(2) + "%" : "—";
    $("chg24").className = Number.isFinite(market.change24h) ? (market.change24h >= 0 ? "good" : "bad") : "";
    $("dayRange").textContent =
      Number.isFinite(market.dayLow) && Number.isFinite(market.dayHigh)
        ? money(market.dayLow, 6) + " – " + money(market.dayHigh, 6)
        : "—";

    const walletAleo = Number.isFinite(market.walletAleo) ? market.walletAleo : null;
    const unstakingAleo = Number.isFinite(market.unstakingAleo) ? market.unstakingAleo : null;
    const totalAleo = stack + (walletAleo || 0) + (unstakingAleo || 0);
    const totalValue = price > 0 ? totalAleo * price : NaN;
    $("holdStaked").textContent = stack > 0 ? aleo(stack) + " ALEO" : "—";
    $("holdWallet").textContent = walletAleo == null ? "—" : aleo(walletAleo, 6) + " ALEO";
    $("holdUnstake").textContent =
      unstakingAleo == null
        ? "—"
        : unstakingAleo > 0
          ? aleo(unstakingAleo) + " ALEO" + (market.unstakeReady ? " · ready" : " · waiting")
          : "None";
    $("holdTotal").textContent = totalAleo > 0 ? aleo(totalAleo) + " ALEO" : "—";
    $("holdValue").textContent = totalAleo > 0 && Number.isFinite(totalValue) ? money(totalValue) : "—";
    if (!settings.wallet) {
      $("holdHint").textContent = "Add a wallet address to read public ALEO and any ZKWorkPool unstake.";
    } else if (unstakingAleo > 0 && market.unstakeHeight) {
      $("holdHint").textContent = market.unstakeReady
        ? "Unstaking has reached block " + market.unstakeHeight + ". Withdraw it in the staking app when you want the ALEO back in the wallet."
        : "Unstaking unlocks at block " + market.unstakeHeight + (market.blockHeight ? ". Current block " + market.blockHeight + "." : ".");
    } else {
      $("holdHint").textContent = "Total adds staked ALEO, public wallet ALEO, and anything still unstaking.";
    }

    const dailyReward = ASTCalc.dailyRewardAleo(stack, market.apr || 0);
    $("rewDay").textContent = stack > 0 && dailyReward > 0 ? aleo(dailyReward, 4) + " ALEO" : "—";
    $("rewDayUsd").textContent = dailyReward > 0 && price > 0 ? money(dailyReward * price) : "—";
    $("rew30").textContent = dailyReward > 0 ? aleo(dailyReward * 30) + " ALEO" : "—";
    $("rewYear").textContent = dailyReward > 0 ? aleo(dailyReward * 365) + " ALEO" : "—";
    $("apyHome").textContent = Number.isFinite(market.apy) ? market.apy.toFixed(2) + "%" : "—";

    const buyUsd = settings.dailyBuyUsd || 5.5;
    const buyAleo = ASTCalc.dailyBuyAleo(buyUsd, price || 0);
    $("buyWhen").textContent = money(buyUsd) + " at 7:10 PM CT";
    $("buyAmt").textContent = buyAleo > 0 ? aleo(buyAleo) + " ALEO" : "—";
    const buy = dailyBuyState(deposits);
    $("buyStatus").textContent = buy.label;
    $("buyStatus").className = buy.tone;
    $("lastStake").textContent = buy.lastStake
      ? aleo(buy.lastStake.aleo) + " ALEO · " + ASTTime.formatDateTime(buy.lastStake.at)
      : "—";
    $("buyHint").textContent = buy.hint;

    const base = ASTStore.baseline();
    if (base && Number.isFinite(base.stack)) {
      const stackDelta = stack - base.stack;
      const valueDelta = Number.isFinite(value) && Number.isFinite(base.value) ? value - base.value : NaN;
      $("baseWhen").textContent = ASTTime.formatDateTime(base.at);
      $("baseStack").textContent = (stackDelta >= 0 ? "+" : "") + aleo(stackDelta) + " ALEO";
      $("baseStack").className = stackDelta >= 0 ? "good" : "bad";
      $("baseValue").textContent = Number.isFinite(valueDelta) ? ((valueDelta >= 0 ? "+" : "") + money(valueDelta)) : "—";
      $("baseValue").className = Number.isFinite(valueDelta) ? (valueDelta >= 0 ? "good" : "bad") : "";
    } else {
      $("baseWhen").textContent = "Not saved";
      $("baseStack").textContent = "—";
      $("baseStack").className = "";
      $("baseValue").textContent = "—";
      $("baseValue").className = "";
    }

    $("zkApr").textContent = Number.isFinite(market.apr) ? market.apr.toFixed(2) + "%" : "—";
    $("zkApy").textContent = Number.isFinite(market.apy) ? market.apy.toFixed(2) + "%" : "—";
    $("zkStakers").textContent = Number.isFinite(market.stakers) ? compact(market.stakers) : "—";
    $("zkTvl").textContent = Number.isFinite(market.tvl) ? aleo(market.tvl, 0) + " ALEO" : "—";
    $("mainApr").textContent = Number.isFinite(market.mainApr) ? market.mainApr.toFixed(2) + "%" : "—";
    $("mainApy").textContent = Number.isFinite(market.mainApy) ? market.mainApy.toFixed(2) + "%" : "—";
    $("mainStakers").textContent = Number.isFinite(market.mainStakers) ? compact(market.mainStakers) : "—";
    $("mainTvl").textContent = Number.isFinite(market.mainTvl) ? aleo(market.mainTvl, 0) + " ALEO" : "—";
    if (Number.isFinite(market.apr) && Number.isFinite(market.mainApr)) {
      const edge = market.apr - market.mainApr;
      $("poolEdge").textContent = (edge >= 0 ? "+" : "") + edge.toFixed(2) + " pts";
      $("poolEdge").className = edge >= 0 ? "good" : "bad";
    } else {
      $("poolEdge").textContent = "—";
      $("poolEdge").className = "";
    }

    renderAttention({
      settings,
      stack,
      price,
      basis,
      market,
      walletAleo,
      unstakingAleo,
      buy
    });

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

  function latestBuySlot(now) {
    const today = ASTTime.toDateInput(now);
    let slot = new Date(ASTTime.zonedLocalToUtc(today, "19:10"));
    if (now.getTime() < slot.getTime()) {
      const earlier = new Date(slot.getTime() - 26 * 3600000);
      slot = new Date(ASTTime.zonedLocalToUtc(ASTTime.toDateInput(earlier), "19:10"));
    }
    return slot;
  }

  function dailyBuyState(deposits) {
    const stakes = ASTCalc.sortedDeposits(deposits).filter((row) => !ASTCalc.isWithdrawal(row));
    const lastStake = stakes.length ? stakes[stakes.length - 1] : null;
    const now = new Date();
    const slot = latestBuySlot(now);
    const todaySlot = new Date(ASTTime.zonedLocalToUtc(ASTTime.toDateInput(now), "19:10"));
    const windowStart = new Date(slot.getTime() - 10 * 60000);
    const landed = stakes.find((row) => new Date(row.at).getTime() >= windowStart.getTime());
    const hoursLate = (now.getTime() - slot.getTime()) / 3600000;
    const nextLabel = now.getTime() < todaySlot.getTime() ? "Next buy tonight at 7:10 PM CT" : "Next buy tomorrow at 7:10 PM CT";
    if (landed) {
      return {
        landed: true,
        late: false,
        lastStake,
        label: "Stake landed " + ASTTime.formatTime(landed.at),
        tone: "good",
        hint: "Matched " + aleo(landed.aleo) + " ALEO at " + ASTTime.formatDateTime(landed.at) + ". " + nextLabel + "."
      };
    }
    if (!lastStake) {
      return {
        landed: false,
        late: false,
        lastStake: null,
        label: nextLabel,
        tone: "",
        hint: "No stake is in the log yet. A stake after 7:00 PM CT counts for that evening."
      };
    }
    if (hoursLate >= 0 && hoursLate < 3) {
      return {
        landed: false,
        late: false,
        lastStake,
        label: "Waiting on the " + ASTTime.formatTime(slot) + " stake",
        tone: "",
        hint: "Nothing staked yet since 7:00 PM CT. The log updates after the wallet history sync."
      };
    }
    return {
      landed: false,
      late: hoursLate >= 3,
      lastStake,
      label: "No stake since " + ASTTime.formatDateTime(slot),
      tone: hoursLate >= 3 ? "bad" : "",
      hint: nextLabel + ". Last stake was " + ASTTime.formatDateTime(lastStake.at) + "."
    };
  }

  function renderAttention(info) {
    const items = [];
    const market = info.market || {};
    if (info.unstakingAleo > 0 && market.unstakeReady) {
      items.push({ tone: "warn", text: aleo(info.unstakingAleo) + " ALEO is unstaked and ready to withdraw." });
    } else if (info.unstakingAleo > 0) {
      items.push({
        tone: "warn",
        text: aleo(info.unstakingAleo) + " ALEO is unstaking until block " + (market.unstakeHeight || "—") + "."
      });
    }
    if (info.walletAleo > 1) {
      items.push({ tone: "warn", text: aleo(info.walletAleo) + " ALEO is sitting unstaked in the wallet." });
    }
    if (info.buy && info.buy.lastStake) {
      const hoursSince = (Date.now() - new Date(info.buy.lastStake.at).getTime()) / 3600000;
      if (hoursSince >= 72) {
        items.push({
          tone: "warn",
          text: "No ZKWorkPool stake in the last 3 days. Last stake " + ASTTime.formatDateTime(info.buy.lastStake.at) + "."
        });
      }
    }
    if (Number.isFinite(market.apr) && Number.isFinite(market.mainApr) && market.apr + 0.25 < market.mainApr) {
      items.push({
        tone: "warn",
        text: "ZKWorkPool APR is " + (market.mainApr - market.apr).toFixed(2) + " points below MainPool."
      });
    }
    if (info.price > 0 && info.basis.avgCost > 0 && info.price < info.basis.avgCost) {
      items.push({
        tone: "warn",
        text: "Price is below the FIFO average cost of " + money(info.basis.avgCost, 6) + "."
      });
    }
    if (market.errors && market.errors.length) {
      items.push({ tone: "warn", text: "Some live reads failed: " + market.errors.join(", ") + "." });
    }
    $("attentionCard").hidden = !items.length;
    $("attentionList").innerHTML = items
      .map((item) => '<div class="attention-item ' + item.tone + '">' + item.text + "</div>")
      .join("");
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
    const sync = ASTStore.syncState();
    if ($("syncLine")) {
      $("syncLine").textContent = sync && sync.at
        ? "Wallet history synced " + ASTTime.formatDateTime(sync.at) + (sync.complete ? "." : ". More history will load on the next refresh.")
        : "";
    }
    const list = ASTCalc.sortedDeposits(ASTStore.deposits()).slice().reverse();
    if (!list.length) {
      $("depositList").innerHTML = '<div class="empty">No deposits yet.</div>';
      return;
    }
    $("depositList").innerHTML = list
      .map((d) => {
        const withdrawal = ASTCalc.isWithdrawal(d);
        return (
          '<div class="deposit"><div class="top"><strong>' +
          (withdrawal ? "Withdrew " : "") +
          aleo(d.aleo) +
          " ALEO</strong><span>" +
          (withdrawal ? "Out" : money(d.usdCost)) +
          "</span></div><div class=\"tiny\">" +
          ASTTime.formatDateTime(d.at) +
          (d.price && !withdrawal ? " · " + money(d.price, 6) : "") +
          (d.oneTime && !withdrawal ? ' · <span class="tag">one-time</span>' : "") +
          (d.source === "chain" ? ' · <span class="tag">wallet</span>' : "") +
          "</div>" +
          (d.note ? '<div class="hint">' + escapeHtml(d.note) + "</div>" : "") +
          '<div class="actions">' +
          (withdrawal ? "" : '<button class="btn" data-edit="' + d.id + '">Edit</button>') +
          '<button class="btn danger" data-del="' +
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

  function knownTxIds(wallet) {
    const known = {};
    ASTStore.deposits().forEach((row) => {
      if (row.tx && (!row.wallet || row.wallet === wallet)) known[row.tx] = true;
    });
    return known;
  }

  function matchesChainEvent(row, event) {
    if (ASTCalc.isWithdrawal(row) !== (event.kind === "withdrawal")) return false;
    const dt = Math.abs(new Date(row.at).getTime() - new Date(event.at).getTime());
    if (dt > 20 * 60000) return false;
    const diff = Math.abs(Number(row.aleo) - event.aleo);
    return diff <= Math.max(0.05, event.aleo * 0.002);
  }

  function mergeChainEvents(wallet, events, prices, fallbackPrice) {
    const current = ASTStore.deposits().filter((row) => !(row.source === "chain" && row.wallet && row.wallet !== wallet));
    const used = {};
    const next = current.slice();

    events.forEach((event) => {
      let index = next.findIndex((row) => row.tx === event.tx);
      if (index < 0) {
        index = next.findIndex((row, i) => !used[i] && !row.tx && matchesChainEvent(row, event));
      }
      const pricePoint = ASTCalc.priceAt(prices, new Date(event.at).getTime());
      const price = pricePoint || fallbackPrice || 0;
      if (index >= 0) {
        used[index] = true;
        const prev = next[index];
        const keepCost = prev.costEdited || (prev.usdCost > 0 && prev.source !== "chain");
        next[index] = {
          ...prev,
          tx: event.tx,
          wallet,
          source: prev.source === "chain" || !prev.tx ? "chain" : prev.source,
          kind: event.kind,
          at: event.at,
          aleo: event.aleo,
          usdCost: event.kind === "withdrawal" ? 0 : keepCost ? prev.usdCost : event.aleo * price,
          price: event.kind === "withdrawal" ? 0 : keepCost && prev.price ? prev.price : price,
          note: prev.note || (event.kind === "withdrawal"
            ? "ZKWorkPool withdrawal from the public explorer."
            : "ZKWorkPool deposit from the public explorer. USD cost is estimated from the ALEO price at that time.")
        };
        if (!prev.tx) next[index].source = prev.source || "chain";
        return;
      }
      next.push({
        id: "tx-" + event.tx,
        tx: event.tx,
        wallet,
        source: "chain",
        kind: event.kind,
        at: event.at,
        aleo: event.aleo,
        usdCost: event.kind === "withdrawal" ? 0 : event.aleo * price,
        price: event.kind === "withdrawal" ? 0 : price,
        oneTime: false,
        note: event.kind === "withdrawal"
          ? "ZKWorkPool withdrawal from the public explorer."
          : "ZKWorkPool deposit from the public explorer. USD cost is estimated from the ALEO price at that time."
      });
    });

    return next.filter((row) => {
      if (row.source === "chain") return true;
      const opening = String(row.id || "").indexOf("prior") === 0 && /Opening ZKWorkPool/i.test(row.note || "");
      return !opening;
    });
  }

  async function syncWalletHistory(full) {
    const settings = ASTStore.settings();
    const wallet = settings.wallet;
    if (!/^aleo1[0-9a-z]{58}$/.test(wallet)) return;
    const sync = ASTStore.syncState();
    const needFull = full || !sync || sync.wallet !== wallet || !sync.complete;
    if ($("syncLine")) $("syncLine").textContent = "Reading wallet history from the public explorer…";
    if ($("settingsMsg") && state.screen === "settings") {
      $("settingsMsg").textContent = "Reading wallet history from the public explorer…";
    }
    try {
      const history = await ASTApi.poolHistory(wallet, {
        full: needFull,
        knownIds: knownTxIds(wallet),
        onProgress: function (count) {
          if ($("syncLine")) $("syncLine").textContent = "Reading wallet history… " + count + " transactions.";
          if ($("settingsMsg") && state.screen === "settings") {
            $("settingsMsg").textContent = "Reading wallet history… " + count + " transactions.";
          }
        }
      });
      const fresh = history.events.filter((event) => !knownTxIds(wallet)[event.tx] || needFull);
      let prices = [];
      if (fresh.length) {
        const times = fresh.map((event) => new Date(event.at).getTime());
        prices = await ASTApi.dailyPrices(Math.min.apply(null, times), Math.max.apply(null, times));
      }
      const fallback = state.market && state.market.price ? state.market.price : 0;
      const merged = mergeChainEvents(wallet, history.events, prices, fallback);
      ASTStore.saveDeposits(merged);
      ASTStore.saveSync({
        wallet,
        at: new Date().toISOString(),
        complete: needFull ? history.complete || history.events.length === 0 : !!(sync && sync.complete)
      });
      if ($("settingsMsg") && state.screen === "settings") {
        $("settingsMsg").textContent =
          "Wallet history is stored on this device. Pulled " + history.events.length + " ZKWorkPool transactions.";
      }
      renderAll();
    } catch (err) {
      if ($("syncLine")) $("syncLine").textContent = "Could not read wallet history. The saved log is unchanged.";
      if ($("settingsMsg") && state.screen === "settings") {
        $("settingsMsg").textContent = "Could not read wallet history. The saved log is unchanged.";
      }
    }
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
    if (settings.wallet) await syncWalletHistory(false);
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
    if (state.editingId) {
      const prev = list.find((d) => d.id === state.editingId);
      if (prev) {
        entry.tx = prev.tx;
        entry.source = prev.source;
        entry.wallet = prev.wallet;
        entry.kind = prev.kind;
        entry.costEdited = true;
      }
    }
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
    const rows = [["id", "datetime_ct", "aleo", "usd_cost", "price", "one_time", "note", "kind", "tx"]];
    ASTCalc.sortedDeposits(ASTStore.deposits()).forEach((d) => {
      rows.push([
        d.id,
        ASTTime.toDateInput(d.at) + " " + ASTTime.toTimeInput(d.at),
        d.aleo,
        d.usdCost || "",
        d.price || "",
        d.oneTime ? "yes" : "no",
        d.note || "",
        ASTCalc.isWithdrawal(d) ? "withdrawal" : "deposit",
        d.tx || ""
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
        const kind = String(r[idx("kind", 7)] || "deposit").toLowerCase();
        const withdrawal = kind === "withdrawal";
        if (!(aleoAmt > 0) || !datePart) continue;
        if (!withdrawal && !(usd > 0)) continue;
        next.push({
          id: (idx("id", -1) >= 0 && r[idx("id", -1)]) || ASTStore.uid(),
          at: ASTTime.zonedLocalToUtc(datePart, timePart || "00:00"),
          aleo: aleoAmt,
          usdCost: withdrawal ? 0 : usd,
          price: withdrawal ? 0 : Number(r[idx("price", 4)]) || usd / aleoAmt,
          oneTime: /^(1|y|yes|true)$/i.test(String(r[idx("one_time", 5)] || "")),
          note: r[idx("note", 6)] || "",
          kind: withdrawal ? "withdrawal" : "deposit",
          tx: r[idx("tx", 8)] || ""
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
      refresh(true).then(() => syncWalletHistory(true));
    });
    $("saveBaselineBtn").addEventListener("click", () => {
      const { zk, aleo: stack } = currentStack();
      const price = state.market && state.market.price ? state.market.price : 0;
      if (!(stack > 0)) return;
      ASTStore.saveBaseline({
        at: new Date().toISOString(),
        stack,
        zk,
        price,
        value: price > 0 ? stack * price : null
      });
      renderHome();
    });
    $("clearBaselineBtn").addEventListener("click", () => {
      ASTStore.saveBaseline(null);
      renderHome();
    });
    $("backupBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(ASTStore.exportBackup(), null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "aleo-stack-backup.json";
      a.click();
      URL.revokeObjectURL(a.href);
      $("backupMsg").textContent = "Backup downloaded at " + ASTTime.formatDateTime(new Date()) + ". Keep the file private.";
    });
    $("restoreBackup").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (!confirm("Replace the data on this device with this backup?")) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          ASTStore.importBackup(String(reader.result || ""));
          fillSettings();
          state.market = ASTStore.market();
          $("backupMsg").textContent = "Backup restored at " + ASTTime.formatDateTime(new Date()) + ".";
          renderAll();
          refresh(false);
        } catch (err) {
          $("backupMsg").textContent = "That file is not an Aleo Stack Tracker backup.";
        }
      };
      reader.readAsText(file);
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
      navigator.serviceWorker.register("./sw.js").then(function (reg) {
        reg.update().catch(function () {});
      }).catch(function () {});
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        if (refreshing) return;
        refreshing = true;
        location.reload();
      });
    }
  }

  init();
})();
