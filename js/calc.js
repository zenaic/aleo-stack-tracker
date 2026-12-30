(function (global) {
  const GOALS = [150000, 500000, 1000000];

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function sortedDeposits(deposits) {
    return deposits.slice().sort((a, b) => new Date(a.at) - new Date(b.at));
  }

  function isWithdrawal(row) {
    return row && row.kind === "withdrawal";
  }

  const MOVE_WINDOW_MS = 30 * 86400000;

  // Chain rows saved before native staking came from ZKWorkPool.
  function venueOf(row) {
    if (!row) return "";
    if (row.venue) return row.venue;
    return row.tx || row.source === "chain" ? "zkwork" : "";
  }

  // ALEO withdrawn from ZKWorkPool and bonded natively soon after is a move, so its lots carry over.
  function movedAmounts(deposits) {
    const moved = {};
    const open = [];
    let hasLots = false;
    sortedDeposits(deposits).forEach((row) => {
      const at = new Date(row.at).getTime();
      const venue = venueOf(row);
      if (isWithdrawal(row)) {
        if (venue === "zkwork" && hasLots) open.push({ id: row.id, at, left: num(row.aleo) });
        return;
      }
      hasLots = true;
      if (venue !== "native") return;
      let need = num(row.aleo);
      for (let i = open.length - 1; i >= 0 && need > 1e-9; i -= 1) {
        const out = open[i];
        if (out.left <= 1e-9 || at - out.at > MOVE_WINDOW_MS) continue;
        const take = Math.min(out.left, need);
        out.left -= take;
        need -= take;
        moved[out.id] = (moved[out.id] || 0) + take;
        moved[row.id] = (moved[row.id] || 0) + take;
      }
    });
    return moved;
  }

  function ledger(deposits) {
    const moved = movedAmounts(deposits);
    return sortedDeposits(deposits).map((row) => {
      const out = moved[row.id] || 0;
      if (!(out > 0)) return row;
      const gross = num(row.aleo);
      const net = gross - out;
      if (net < 1e-6) return null;
      return { ...row, aleo: net, usdCost: num(row.usdCost) * (net / gross), moved: out, venue: "net" };
    }).filter(Boolean);
  }

  function fifoBasis(deposits, currentAleo) {
    const events = ledger(deposits);
    const lots = [];
    let deposited = 0;
    let depositedCost = 0;
    for (const event of events) {
      if (isWithdrawal(event)) {
        let left = num(event.aleo);
        while (left > 1e-9 && lots.length) {
          const lot = lots[0];
          const take = Math.min(lot.aleo, left);
          const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
          lot.aleo -= take;
          lot.cost -= takeCost;
          left -= take;
          if (lot.aleo <= 1e-8) lots.shift();
        }
        continue;
      }
      lots.push({ aleo: num(event.aleo), cost: num(event.usdCost) });
      deposited += num(event.aleo);
      depositedCost += num(event.usdCost);
    }
    const remainingAleo = lots.reduce((s, lot) => s + lot.aleo, 0);
    const remainingCost = lots.reduce((s, lot) => s + lot.cost, 0);
    const stack = Math.max(0, num(currentAleo));

    if (stack <= 0) {
      return {
        totalCost: 0,
        depositedCost,
        deposited,
        rewards: 0,
        avgCost: 0,
        remainingLots: []
      };
    }

    if (stack + 1e-9 >= remainingAleo) {
      return {
        totalCost: remainingCost,
        depositedCost,
        deposited,
        rewards: stack - remainingAleo,
        avgCost: remainingCost / stack,
        remainingLots: lots
      };
    }

    let sell = remainingAleo - stack;
    const remainingLots = lots.map((lot) => ({ aleo: lot.aleo, cost: lot.cost }));
    while (sell > 1e-9 && remainingLots.length) {
      const lot = remainingLots[0];
      const take = Math.min(lot.aleo, sell);
      const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
      lot.aleo -= take;
      lot.cost -= takeCost;
      sell -= take;
      if (lot.aleo <= 1e-8) remainingLots.shift();
    }
    const cost = remainingLots.reduce((s, lot) => s + lot.cost, 0);
    return {
      totalCost: cost,
      depositedCost,
      deposited,
      rewards: 0,
      avgCost: cost / stack,
      remainingLots
    };
  }

  function fifoRealized(deposits, fallbackPrice) {
    const lots = [];
    const sales = [];
    ledger(deposits).forEach((event) => {
      if (isWithdrawal(event)) {
        let left = num(event.aleo);
        let cost = 0;
        let taken = 0;
        while (left > 1e-9 && lots.length) {
          const lot = lots[0];
          const take = Math.min(lot.aleo, left);
          const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
          lot.aleo -= take;
          lot.cost -= takeCost;
          left -= take;
          taken += take;
          cost += takeCost;
          if (lot.aleo <= 1e-8) lots.shift();
        }
        const price = num(event.price) > 0 ? num(event.price) : num(fallbackPrice);
        const proceeds = price > 0 ? taken * price : null;
        sales.push({
          at: event.at,
          aleo: taken,
          cost,
          price: price > 0 ? price : null,
          proceeds,
          gain: proceeds == null ? null : proceeds - cost,
          estimated: !(num(event.price) > 0)
        });
        return;
      }
      lots.push({ aleo: num(event.aleo), cost: num(event.usdCost) });
    });
    const proceeds = sales.reduce((sum, row) => sum + (row.proceeds || 0), 0);
    const cost = sales.reduce((sum, row) => sum + row.cost, 0);
    const known = sales.filter((row) => row.gain != null);
    return {
      sales,
      proceeds,
      cost,
      gain: known.length ? known.reduce((sum, row) => sum + row.gain, 0) : null,
      estimated: sales.some((row) => row.estimated)
    };
  }

  function shortAddress(address) {
    const text = String(address || "");
    return text.length > 16 ? text.slice(0, 9) + "…" + text.slice(-5) : text;
  }

  function stakeIssue(market) {
    const issue = market && market.stakeIssue;
    if (issue === "inactive") return "Your validator is not in the active committee, so this stake earns no rewards.";
    if (issue === "oversized") return "Your validator holds more than 25% of all stake, so this stake earns no rewards.";
    if (issue === "small") return "The bonded balance is under 10,000 ALEO, so it earns no rewards.";
    return "";
  }

  function dailyRewardAleo(stack, aprPct) {
    return Math.max(0, stack) * (Math.max(0, aprPct) / 100) / 365;
  }

  function dailyBuyAleo(usdPerDay, price) {
    if (!(price > 0)) return 0;
    return Math.max(0, usdPerDay) / price;
  }

  function projectedDaily(stack, price, aprPct, usdPerDay) {
    return dailyBuyAleo(usdPerDay, price) + dailyRewardAleo(stack, aprPct);
  }

  function daysBetween(a, b) {
    return Math.max(0, (b.getTime() - a.getTime()) / 86400000);
  }

  function historicalPace(deposits, currentAleo, excludeOneTime) {
    const list = ledger(deposits).filter((row) => !isWithdrawal(row));
    if (!list.length) return { aleoPerDay: 0, days: 0 };
    const start = new Date(list[0].at);
    const days = Math.max(daysBetween(start, new Date()), 1);
    let stack = num(currentAleo);
    if (excludeOneTime) {
      const oneTime = list.filter((d) => d.oneTime).reduce((s, d) => s + num(d.aleo), 0);
      stack = Math.max(0, stack - oneTime);
    }
    return { aleoPerDay: stack / days, days };
  }

  function goalDate(currentAleo, goal, aleoPerDay) {
    if (currentAleo >= goal) return { reached: true, date: null, days: 0 };
    if (!(aleoPerDay > 0)) return { reached: false, date: null, days: null };
    const days = (goal - currentAleo) / aleoPerDay;
    return { reached: false, date: new Date(Date.now() + days * 86400000), days };
  }

  function projectYear(startAleo, price, aprPct, usdPerDay) {
    let stack = Math.max(0, startAleo);
    const buy = dailyBuyAleo(usdPerDay, price);
    const dailyFactor = 1 + Math.max(0, aprPct) / 100 / 365;
    for (let i = 0; i < 365; i += 1) {
      stack = stack * dailyFactor + buy;
    }
    return stack;
  }

  function priceAt(series, ts) {
    if (!series || !series.length) return null;
    let best = series[0];
    let bestDiff = Math.abs(series[0].t - ts);
    for (const p of series) {
      const diff = Math.abs(p.t - ts);
      if (diff < bestDiff) {
        best = p;
        bestDiff = diff;
      }
    }
    return best.price;
  }

  function stackHistory(deposits, currentAleo, aprPct, fromMs, toMs) {
    const list = ledger(deposits);
    const points = [];
    const start = fromMs;
    const end = toMs;
    const day = 86400000;
    const first = list.length ? new Date(list[0].at).getTime() : end;
    let cursor = Math.min(start, first);
    const daily = [];

    while (cursor <= end) {
      daily.push(cursor);
      cursor += day;
    }
    if (daily[daily.length - 1] !== end) daily.push(end);

    const simulated = [];
    let stack = 0;
    let lastT = first;
    let depIndex = 0;
    const factor = 1 + Math.max(0, aprPct) / 100 / 365;

    for (const t of daily) {
      if (t < first) {
        simulated.push({ t, stack: 0, deposits: 0 });
        continue;
      }
      const days = Math.max(0, (t - lastT) / day);
      if (stack > 0 && days > 0) stack *= Math.pow(factor, days);
      lastT = t;
      while (depIndex < list.length && new Date(list[depIndex].at).getTime() <= t) {
        const amount = num(list[depIndex].aleo);
        stack += isWithdrawal(list[depIndex]) ? -amount : amount;
        if (stack < 0) stack = 0;
        depIndex += 1;
      }
      const deposited = list
        .filter((d) => !isWithdrawal(d) && new Date(d.at).getTime() <= t)
        .reduce((s, d) => s + num(d.aleo), 0);
      simulated.push({ t, stack, deposits: deposited });
    }

    const endSim = simulated.length ? simulated[simulated.length - 1].stack : 0;
    const scale = endSim > 0 && currentAleo > 0 ? currentAleo / endSim : 1;
    for (const row of simulated) {
      if (row.t < start) continue;
      const stackNow = row.t >= end ? currentAleo : row.stack * scale;
      points.push({
        t: row.t,
        stack: Math.max(0, stackNow),
        deposits: row.deposits
      });
    }
    if (!points.length) {
      points.push({
        t: end,
        stack: currentAleo,
        deposits: list.filter((d) => !isWithdrawal(d)).reduce((s, d) => s + num(d.aleo), 0)
      });
    } else {
      points[points.length - 1].stack = currentAleo;
    }
    return points;
  }

  global.ASTCalc = {
    GOALS,
    fifoBasis,
    fifoRealized,
    isWithdrawal,
    venueOf,
    movedAmounts,
    ledger,
    shortAddress,
    stakeIssue,
    dailyRewardAleo,
    dailyBuyAleo,
    projectedDaily,
    historicalPace,
    goalDate,
    projectYear,
    priceAt,
    stackHistory,
    sortedDeposits
  };
})(window);
