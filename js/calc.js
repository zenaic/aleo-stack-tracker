(function (global) {
  const GOALS = [150000, 500000, 1000000];

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function sortedDeposits(deposits) {
    return deposits.slice().sort((a, b) => new Date(a.at) - new Date(b.at));
  }

  function fifoBasis(deposits, currentAleo) {
    const lots = sortedDeposits(deposits).map((d) => ({
      aleo: num(d.aleo),
      cost: num(d.usdCost)
    }));
    const deposited = lots.reduce((s, l) => s + l.aleo, 0);
    const depositedCost = lots.reduce((s, l) => s + l.cost, 0);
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

    if (stack + 1e-9 >= deposited) {
      return {
        totalCost: depositedCost,
        depositedCost,
        deposited,
        rewards: stack - deposited,
        avgCost: depositedCost / stack,
        remainingLots: lots
      };
    }

    let left = stack;
    let cost = 0;
    const remainingLots = [];
    for (const lot of lots) {
      if (left <= 0) break;
      const take = Math.min(lot.aleo, left);
      const takeCost = lot.aleo > 0 ? lot.cost * (take / lot.aleo) : 0;
      cost += takeCost;
      remainingLots.push({ aleo: take, cost: takeCost });
      left -= take;
    }
    return {
      totalCost: cost,
      depositedCost,
      deposited,
      rewards: 0,
      avgCost: cost / stack,
      remainingLots
    };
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
    const list = sortedDeposits(deposits);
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
    const list = sortedDeposits(deposits);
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
        stack += num(list[depIndex].aleo);
        depIndex += 1;
      }
      const deposited = list
        .filter((d) => new Date(d.at).getTime() <= t)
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
      points.push({ t: end, stack: currentAleo, deposits: list.reduce((s, d) => s + num(d.aleo), 0) });
    } else {
      points[points.length - 1].stack = currentAleo;
    }
    return points;
  }

  global.ASTCalc = {
    GOALS,
    fifoBasis,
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
