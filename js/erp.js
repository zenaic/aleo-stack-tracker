(function () {
  const $ = (id) => document.getElementById(id);
  const state = {
    market: ASTStore.market(),
    news: ASTNews.cached(),
    view: "command"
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

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function snapshot() {
    const settings = ASTStore.settings();
    const market = state.market || {};
    const stack = Number(settings.stakedAleo) || 0;
    const price = market.price || 0;
    const value = price > 0 ? stack * price : NaN;
    const deposits = ASTCalc.ledger(ASTStore.deposits());
    const basis = ASTCalc.fifoBasis(deposits, stack);
    const remainingAleo = (basis.remainingLots || []).reduce((sum, lot) => sum + lot.aleo, 0);
    const lotAvg = remainingAleo > 0 ? basis.totalCost / remainingAleo : 0;
    return { settings, market, stack, price, value, deposits, basis, remainingAleo, lotAvg };
  }

  function openLots(deposits, stack) {
    const lots = [];
    ASTCalc.sortedDeposits(deposits).forEach((event) => {
      if (ASTCalc.isWithdrawal(event)) {
        let left = Number(event.aleo) || 0;
        while (left > 1e-9 && lots.length) {
          const lot = lots[0];
          const take = Math.min(lot.aleo, left);
          const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
          lot.aleo -= take;
          lot.cost -= takeCost;
          left -= take;
          if (lot.aleo <= 1e-8) lots.shift();
        }
        return;
      }
      lots.push({
        at: event.at,
        aleo: Number(event.aleo) || 0,
        cost: Number(event.usdCost) || 0
      });
    });
    let remaining = lots.reduce((sum, lot) => sum + lot.aleo, 0);
    if (stack + 1e-9 < remaining) {
      let sell = remaining - stack;
      while (sell > 1e-9 && lots.length) {
        const lot = lots[0];
        const take = Math.min(lot.aleo, sell);
        const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
        lot.aleo -= take;
        lot.cost -= takeCost;
        sell -= take;
        if (lot.aleo <= 1e-8) lots.shift();
      }
    }
    return lots.filter((lot) => lot.aleo > 1e-8);
  }

  function unstakeShort(market) {
    if (!market) return "waiting";
    if (market.unstakeReady) return "ready";
    if (market.unstakeEtaAt) {
      const ms = new Date(market.unstakeEtaAt).getTime() - Date.now();
      if (ms <= 0) return "ready soon";
      const minutes = Math.max(1, Math.round(ms / 60000));
      if (minutes < 90) return "about " + minutes + " min";
      return "about " + (minutes / 60).toFixed(1) + " hr";
    }
    return "waiting";
  }

  function buyStatus(deposits) {
    const stakes = ASTCalc.sortedDeposits(deposits).filter((row) => !ASTCalc.isWithdrawal(row));
    const now = new Date();
    const today = ASTTime.toDateInput(now);
    let slot = new Date(ASTTime.zonedLocalToUtc(today, "19:10"));
    if (now.getTime() < slot.getTime()) {
      const earlier = new Date(slot.getTime() - 26 * 3600000);
      slot = new Date(ASTTime.zonedLocalToUtc(ASTTime.toDateInput(earlier), "19:10"));
    }
    const windowStart = slot.getTime() - 10 * 60000;
    const landed = stakes.find((row) => new Date(row.at).getTime() >= windowStart);
    if (landed) return "Landed " + ASTTime.formatTime(landed.at);
    if ((now.getTime() - slot.getTime()) / 3600000 >= 3) return "Not in the log yet";
    return "Waiting on the 7:10 PM CT stake";
  }

  function lastStake(deposits) {
    const stakes = ASTCalc.sortedDeposits(deposits).filter((row) => !ASTCalc.isWithdrawal(row));
    return stakes.length ? stakes[stakes.length - 1] : null;
  }

  function exceptions(info) {
    const items = [];
    const market = info.market;
    const issue = ASTCalc.stakeIssue(market);
    if (issue) items.push({ tone: "warn", text: issue });
    if (market.unstakingAleo > 0 && market.unstakeReady) {
      items.push({ tone: "warn", text: aleo(market.unstakingAleo) + " ALEO is unbonded and ready to claim." });
    } else if (market.unstakingAleo > 0) {
      items.push({ tone: "warn", text: aleo(market.unstakingAleo) + " ALEO is still unbonding (" + unstakeShort(market) + ")." });
    }
    if (market.walletAleo > 1) {
      items.push({ tone: "warn", text: aleo(market.walletAleo) + " ALEO is unstaked in the wallet." });
    }
    const stake = lastStake(info.deposits);
    if (stake && (Date.now() - new Date(stake.at).getTime()) / 3600000 >= 72) {
      items.push({ tone: "warn", text: "No stake recorded in the last 3 days." });
    }
    if (info.price > 0 && info.basis.avgCost > 0 && info.price < info.basis.avgCost) {
      items.push({ tone: "warn", text: "Price is below the average cost of " + money(info.basis.avgCost, 6) + "." });
    }
    if (!info.settings.wallet) {
      items.push({ tone: "warn", text: "No wallet is saved in the tracker yet." });
    }
    if (!items.length) items.push({ tone: "good", text: "No operating exceptions right now." });
    return items;
  }

  function briefing(info) {
    const lines = [];
    if (!(info.stack > 0)) {
      lines.push("The tracker has no staked stack yet. Add your wallet address or bonded ALEO in the tracker, then reopen this view.");
      return lines;
    }
    const pnl = Number.isFinite(info.value) ? info.value - info.basis.totalCost : NaN;
    lines.push(
      "Staked position is " + aleo(info.stack) + " ALEO" +
      (Number.isFinite(info.value) ? ", worth " + money(info.value) : "") + "."
    );
    lines.push(
      "FIFO cost is " + money(info.basis.totalCost) +
      ". Average cost is " + money(info.basis.avgCost, 6) + " per ALEO" +
      (Number.isFinite(pnl) ? ". Unrealized result is " + money(pnl) + "." : ".")
    );
    if (info.basis.rewards > 0 && info.lotAvg > 0) {
      lines.push(
        "Staking rewards added " + aleo(info.basis.rewards) +
        " ALEO at $0 cost. Without those rewards, average cost would be " +
        money(info.lotAvg, 6) + ". Rewards lowered the average to " + money(info.basis.avgCost, 6) + "."
      );
    }
    if (info.market.apr > 0) {
      const daily = ASTCalc.dailyRewardAleo(info.stack, info.market.apr);
      lines.push(
        "At " + info.market.apr.toFixed(2) + "% APR" +
        (Number.isFinite(info.market.commission) ? " after the " + info.market.commission + "% validator commission" : "") +
        ", native staking is estimated to add about " + aleo(daily, 2) +
        " ALEO per day. That estimate changes with network rewards and total stake."
      );
    }
    const goal = ASTCalc.GOALS.find((item) => info.stack < item);
    if (goal) {
      const pace = ASTCalc.projectedDaily(info.stack, info.price, info.market.apr || 0, info.settings.dailyBuyUsd || 5.5);
      const eta = ASTCalc.goalDate(info.stack, goal, pace);
      lines.push(
        "Next goal is " + goal.toLocaleString("en-US") + " ALEO, " + aleo(goal - info.stack) + " ALEO away" +
        (eta.date ? ". At the current buy and staking pace, the estimate is " + ASTTime.formatDate(eta.date) + "." : ".")
      );
    } else {
      lines.push("The 1,000,000 ALEO goal is already reached.");
    }
    const news = (state.news && state.news.items) || [];
    const tweets = news.filter((item) => item.kind === "tweet");
    const major = news.filter((item) => item.impact);
    if (tweets.length) {
      lines.push("Latest Aleo tweet from " + tweets[0].source + ": " + tweets[0].title);
    } else if (news.length) {
      lines.push("Latest ALEO headline: " + news[0].title + ".");
    }
    if (major.length) {
      lines.push("Major item: " + major[0].title);
    }
    lines.push("This briefing is an operating summary for your own records. Projections are speculative entertainment, not financial advice.");
    return lines;
  }

  function weekly(info) {
    const cutoff = Date.now() - 7 * 86400000;
    const week = info.deposits.filter((row) => new Date(row.at).getTime() >= cutoff);
    const inbound = week.filter((row) => !ASTCalc.isWithdrawal(row));
    const outbound = week.filter((row) => ASTCalc.isWithdrawal(row));
    const aleoIn = inbound.reduce((sum, row) => sum + (Number(row.aleo) || 0), 0);
    const aleoOut = outbound.reduce((sum, row) => sum + (Number(row.aleo) || 0), 0);
    const usdIn = inbound.reduce((sum, row) => sum + (Number(row.usdCost) || 0), 0);
    const reward = ASTCalc.dailyRewardAleo(info.stack, info.market.apr || 0) * 7;
    const realized = ASTCalc.fifoRealized(info.deposits, info.price);
    return {
      aleoIn,
      aleoOut,
      usdIn,
      deposits: inbound.length,
      withdrawals: outbound.length,
      reward,
      lines: [
        "Last 7 days: " + inbound.length + " deposits totaling " + aleo(aleoIn) + " ALEO and " + money(usdIn) + " of recorded cost.",
        "Withdrawals: " + outbound.length + " totaling " + aleo(aleoOut) + " ALEO.",
        "Current staked stack: " + aleo(info.stack) + " ALEO" + (Number.isFinite(info.value) ? " worth " + money(info.value) : "") + ".",
        "Average cost: " + money(info.basis.avgCost, 6) + ". Staking rewards in the stack: " + aleo(info.basis.rewards || 0) + " ALEO.",
        "Seven-day staking estimate at the current APR: " + aleo(reward, 2) + " ALEO.",
        "Withdrawals in the full log: realized result " + (realized.gain == null ? "not available" : money(realized.gain)) + (realized.estimated ? ", with some proceeds estimated from the current price." : "."),
        "Unbonding: " + (info.market.unstakingAleo > 0 ? unstakeShort(info.market) : "none") + ".",
        "Daily buy: " + buyStatus(info.deposits) + ".",
        "Speculative entertainment, not financial advice."
      ]
    };
  }

  function render() {
    const info = snapshot();
    $("erpStack").textContent = info.stack > 0 ? aleo(info.stack) : "—";
    $("erpValue").textContent = Number.isFinite(info.value) ? money(info.value) : "—";
    $("erpCost").textContent = info.basis.totalCost > 0 ? money(info.basis.totalCost) : "—";
    $("erpAvg").textContent = info.basis.avgCost > 0 ? money(info.basis.avgCost, 6) : "—";
    $("rewardNote").textContent = info.basis.rewards > 0
      ? "Includes " + aleo(info.basis.rewards) + " ALEO of staking rewards at $0 cost."
      : "Average cost uses FIFO lots from the tracker log.";

    $("briefing").innerHTML = briefing(info).map((line) => '<div class="brief-line">' + escapeHtml(line) + "</div>").join("");
    $("exceptions").innerHTML = exceptions(info).map((item) => '<div class="exception ' + item.tone + '">' + escapeHtml(item.text) + "</div>").join("");

    let running = 0;
    const ledger = ASTCalc.sortedDeposits(info.deposits);
    $("ledgerList").innerHTML = ledger.length
      ? ledger.map((row) => {
        const withdrawal = ASTCalc.isWithdrawal(row);
        running += withdrawal ? -(Number(row.aleo) || 0) : (Number(row.aleo) || 0);
        return (
          '<div class="ledger-row"><span>' +
          ASTTime.formatDate(row.at) + "<br>" +
          (withdrawal ? "Withdrawal" : "Deposit") +
          '</span><span>' +
          (withdrawal ? "−" : "+") + aleo(row.aleo) + " ALEO<br>Balance " + aleo(running) +
          "</span></div>"
        );
      }).join("")
      : '<div class="empty">No ledger rows yet.</div>';

    const lots = openLots(info.deposits, info.stack);
    const lotHtml = lots.map((lot, index) => {
      const unit = lot.aleo > 0 ? lot.cost / lot.aleo : 0;
      return (
        '<div class="lot-row"><span>Lot ' + (index + 1) + "<br>" + ASTTime.formatDate(lot.at) +
        '</span><span>' + aleo(lot.aleo) + " ALEO<br>" + money(lot.cost) + " · " + money(unit, 6) + "</span></div>"
      );
    }).join("");
    const rewardLot = info.basis.rewards > 0
      ? '<div class="lot-row"><span>Staking rewards<br>$0 cost</span><span>' + aleo(info.basis.rewards) + " ALEO<br>" + money(0) + "</span></div>"
      : "";
    $("lotList").innerHTML = lotHtml || rewardLot
      ? lotHtml + rewardLot
      : '<div class="empty">No open lots yet.</div>';

    $("opsWallet").textContent = info.settings.wallet ? "Saved on this device" : "Not saved";
    $("opsPublic").textContent = Number.isFinite(info.market.walletAleo) ? aleo(info.market.walletAleo, 6) + " ALEO" : "—";
    $("opsUnstake").textContent = info.market.unstakingAleo > 0
      ? aleo(info.market.unstakingAleo) + " ALEO · " + unstakeShort(info.market)
      : (info.market.unstakingAleo === 0 ? "None" : "—");
    const stake = lastStake(info.deposits);
    $("opsStake").textContent = stake ? aleo(stake.aleo) + " ALEO · " + ASTTime.formatDateTime(stake.at) : "—";
    $("opsBuy").textContent = money(info.settings.dailyBuyUsd || 5.5) + " at 7:10 PM CT";
    $("opsBuyStatus").textContent = buyStatus(info.deposits);
    const realized = ASTCalc.fifoRealized(info.deposits, info.price);
    $("opsRealized").textContent = realized.gain == null ? "—" : money(realized.gain);
    $("opsValidator").textContent = !info.market.validator ? "—"
      : info.market.validator === info.settings.wallet ? "This wallet" : ASTCalc.shortAddress(info.market.validator);
    $("opsFee").textContent = Number.isFinite(info.market.commission) ? info.market.commission + "%" : "—";
    $("opsApr").textContent = Number.isFinite(info.market.apr) ? info.market.apr.toFixed(2) + "%" : "—";
    $("opsReward").textContent = info.stack > 0 && info.market.apr > 0
      ? aleo(ASTCalc.dailyRewardAleo(info.stack, info.market.apr), 2) + " ALEO"
      : "—";
    const goal = ASTCalc.GOALS.find((item) => info.stack < item);
    $("opsGoal").textContent = goal ? aleo(goal - info.stack) + " ALEO to " + goal.toLocaleString("en-US") : "All goals reached";

    const news = (state.news && state.news.items) || [];
    const tweets = news.filter((item) => item.kind === "tweet").slice(0, 8);
    const major = news.filter((item) => item.impact).slice(0, 6);
    $("erpTweets").innerHTML = tweets.length
      ? tweets.map((item) => '<div class="news-mini"><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener">' + escapeHtml(item.title) + '</a><div class="tiny">' + escapeHtml(item.source) + (item.at ? " · " + ASTTime.formatDateTime(item.at) : "") + (item.impact ? " · Major" : "") + "</div></div>").join("")
      : '<div class="empty">No Aleo tweets cached yet.</div>';
    $("erpMajor").innerHTML = major.length
      ? major.map((item) => '<div class="news-mini"><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener">' + escapeHtml(item.title) + '</a><div class="tiny">' + escapeHtml(item.source) + (item.at ? " · " + ASTTime.formatDateTime(item.at) : "") + "</div></div>").join("")
      : '<div class="empty">No major Aleo items in the latest scan.</div>';
    $("erpNews").innerHTML = news.length
      ? news.slice(0, 5).map((item) => '<div class="news-mini"><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener">' + escapeHtml(item.title) + "</a></div>").join("")
      : '<div class="empty">No ALEO headlines cached yet.</div>';

    const report = weekly(info);
    $("weeklyReport").innerHTML = report.lines.map((line) => '<div class="brief-line">' + escapeHtml(line) + "</div>").join("");
    $("erpUpdated").textContent = info.market.updatedAt
      ? "Records read " + ASTTime.formatDateTime(new Date()) + ". Market data " + ASTTime.formatDateTime(info.market.updatedAt) + "."
      : "Using records stored on this device.";
  }

  function setView(name) {
    state.view = name;
    document.querySelectorAll(".erp-view").forEach((el) => el.classList.remove("active"));
    $("view-" + name).classList.add("active");
    $("erpTabs").querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === name);
    });
  }

  async function refresh() {
    const settings = ASTStore.settings();
    try {
      const market = await ASTApi.refreshMarket({
        wallet: settings.wallet,
        autoFetchBalance: settings.autoFetchBalance
      });
      if (market.bondedAleo != null && market.wallet === settings.wallet && settings.autoFetchBalance) {
        ASTStore.saveSettings({ ...settings, stakedAleo: market.bondedAleo });
      }
      state.market = market;
      ASTStore.saveMarket(market);
    } catch (err) {
      state.market = ASTStore.market();
    }
    if (/^aleo1[0-9a-z]{58}$/.test(settings.wallet)) {
      try {
        await ASTSync.syncHistory(settings.wallet, false);
      } catch (err) {
        /* Keep the saved log. */
      }
    }
    const cached = ASTNews.cached();
    const fresh = cached && cached.at && Date.now() - new Date(cached.at).getTime() < 15 * 60000;
    if (fresh) {
      state.news = cached;
    } else {
      try {
        state.news = await ASTNews.scan();
      } catch (err) {
        state.news = cached;
      }
    }
    render();
    if (globalThis.ASTPrivacy) ASTPrivacy.apply();
  }

  $("erpTabs").addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (btn) setView(btn.dataset.view);
  });
  $("exportReportBtn").addEventListener("click", () => {
    const info = snapshot();
    const text = ["ALEO ERP Intelligence weekly report", ASTTime.formatDateTime(new Date()), ""].concat(weekly(info).lines).join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "aleo-erp-weekly-report.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  render();
  refresh();
})();
