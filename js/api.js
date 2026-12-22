(function (global) {
  const CACHE_PREFIX = "ast.api.";

  function cacheSet(key, data) {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), data }));
    } catch (err) {
      /* quota */
    }
  }

  function cacheGet(key) {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  async function getJson(url, cacheKey) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (cacheKey) cacheSet(cacheKey, data);
      return { data, stale: false };
    } catch (err) {
      const cached = cacheKey ? cacheGet(cacheKey) : null;
      if (cached) return { data: cached.data, stale: true, cachedAt: cached.at };
      throw err;
    }
  }

  async function getText(url, cacheKey) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.text();
      if (cacheKey) cacheSet(cacheKey, data);
      return { data, stale: false };
    } catch (err) {
      const cached = cacheKey ? cacheGet(cacheKey) : null;
      if (cached) return { data: cached.data, stale: true, cachedAt: cached.at };
      throw err;
    }
  }

  function parseMicro(value) {
    if (value == null) return 0;
    const text = String(value).replace(/"/g, "").trim();
    const match = text.match(/([0-9]+)u64/);
    if (!match) return 0;
    return Number(match[1]) / 1e6;
  }

  function parseState(raw) {
    const text = typeof raw === "string" ? raw : JSON.stringify(raw);
    const supply = text.match(/total_supply:\s*([0-9]+)u64/);
    const reserve = text.match(/total_reserve:\s*([0-9]+)u64/);
    if (!supply || !reserve) return null;
    const totalSupply = Number(supply[1]) / 1e6;
    const totalReserve = Number(reserve[1]) / 1e6;
    if (!(totalSupply > 0)) return null;
    return {
      totalSupply,
      totalReserve,
      rate: totalReserve / totalSupply
    };
  }

  async function coinbaseSpot() {
    const { data, stale } = await getJson("https://api.coinbase.com/v2/prices/ALEO-USD/spot", "coinbase");
    const price = Number(data && data.data && data.data.amount);
    if (!(price > 0)) throw new Error("Coinbase price missing");
    return { price, stale, source: "Coinbase" };
  }

  async function krakenSpot() {
    const { data, stale } = await getJson("https://api.kraken.com/0/public/Ticker?pair=ALEOUSD", "kraken");
    const row = data && data.result && (data.result.ALEOUSD || data.result.ALEOUSD);
    const price = Number(row && row.c && row.c[0]);
    if (!(price > 0)) throw new Error("Kraken price missing");
    return { price, stale, source: "Kraken" };
  }

  async function geckoMarkets() {
    const url = "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=aleo&price_change_percentage=30d";
    const { data, stale } = await getJson(url, "gecko-markets");
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) throw new Error("CoinGecko market missing");
    return {
      stale,
      marketCap: Number(row.market_cap) || 0,
      circulating: Number(row.circulating_supply) || 0,
      change30d: Number(row.price_change_percentage_30d_in_currency)
    };
  }

  function poolFromOverview(data, stale) {
    const d = data && data.data ? data.data : data;
    const increment = Number(d.last_reward_increment);
    const staked = Number(d.last_staked_amount);
    const totalAleo = Number(d.total_aleo_amount) / 1e6;
    const totalZk = Number(d.total_staleo_amount) / 1e6;
    const apr = staked > 0 ? (increment / staked) * 365 * 100 : 0;
    const rate = totalZk > 0 ? totalAleo / totalZk : 0;
    return {
      stale,
      apr,
      rate,
      stakers: Number(d.stakers_amount) || 0,
      tvl: totalAleo,
      lastStaked: staked / 1e6
    };
  }

  async function betaOverview() {
    const { data, stale } = await getJson("https://betastaking.com/zk/api/overview", "beta-zk");
    const pool = poolFromOverview(data, stale);
    if (!(pool.apr >= 0) || !(pool.rate >= 0)) throw new Error("ZKWorkPool overview missing");
    return pool;
  }

  async function mainOverview() {
    const { data, stale } = await getJson("https://betastaking.com/api/overview", "beta-main");
    const pool = poolFromOverview(data, stale);
    if (!(pool.apr > 0)) throw new Error("MainPool overview missing");
    return pool;
  }

  async function coinbaseStats() {
    const { data, stale } = await getJson("https://api.exchange.coinbase.com/products/ALEO-USD/stats", "coinbase-stats");
    const open = Number(data && data.open);
    const last = Number(data && data.last);
    const high = Number(data && data.high);
    const low = Number(data && data.low);
    if (!(open > 0) || !(last > 0)) throw new Error("Coinbase stats missing");
    return {
      stale,
      open,
      last,
      high: high > 0 ? high : null,
      low: low > 0 ? low : null,
      change24h: ((last - open) / open) * 100
    };
  }

  function parseUnstaking(raw) {
    const text = String(raw == null ? "" : raw).replace(/"/g, "");
    if (!text || text === "null") return { aleo: 0, height: 0 };
    const micro = text.match(/microcredits:\s*([0-9]+)u64/);
    const height = text.match(/height:\s*([0-9]+)u32/);
    return {
      aleo: micro ? Number(micro[1]) / 1e6 : 0,
      height: height ? Number(height[1]) : 0
    };
  }

  async function publicBalance(address) {
    const url =
      "https://api.explorer.provable.com/v1/mainnet/program/credits.aleo/mapping/account/" +
      encodeURIComponent(address);
    const { data, stale } = await getText(url, "public-bal-" + address);
    if (data == null || data === "null" || data === "") return { balance: 0, stale };
    return { balance: parseMicro(data), stale };
  }

  async function unstakingState(address) {
    const url =
      "https://api.explorer.provable.com/v1/mainnet/program/zkwork_staking.aleo/mapping/unstakings/" +
      encodeURIComponent(address);
    const { data, stale } = await getText(url, "unstaking-" + address);
    return { ...parseUnstaking(data), stale };
  }

  async function latestHeight() {
    const { data, stale } = await getText("https://api.explorer.provable.com/v1/mainnet/latest/height", "height");
    const height = Number(String(data).trim());
    if (!(height > 0)) throw new Error("Height missing");
    return { height, stale };
  }

  async function blockMeta(height) {
    const { data } = await getJson(
      "https://api.explorer.provable.com/v1/mainnet/block/" + encodeURIComponent(height),
      "block-" + height
    );
    const meta = data && data.header && data.header.metadata ? data.header.metadata : null;
    const timestamp = Number(meta && meta.timestamp);
    const blockHeight = Number(meta && meta.height);
    if (!(timestamp > 0) || !(blockHeight > 0)) throw new Error("Block time missing");
    return { height: blockHeight, timestamp };
  }

  async function blockSeconds() {
    const cached = cacheGet("block-pace");
    if (cached && Date.now() - cached.at < 10 * 60000 && Number(cached.data) > 0) {
      return { seconds: Number(cached.data), stale: false };
    }
    const latest = await latestHeight();
    const olderHeight = Math.max(1, latest.height - 300);
    const pair = await Promise.all([blockMeta(latest.height), blockMeta(olderHeight)]);
    const deltaTime = pair[0].timestamp - pair[1].timestamp;
    const deltaHeight = pair[0].height - pair[1].height;
    const seconds = deltaHeight > 0 && deltaTime > 0 ? deltaTime / deltaHeight : 0;
    if (!(seconds > 0.4) || seconds > 40) throw new Error("Block pace missing");
    cacheSet("block-pace", seconds);
    return { seconds, stale: false };
  }

  async function onchainRate() {
    const { data, stale } = await getText(
      "https://api.explorer.provable.com/v1/mainnet/program/zkwork_staking.aleo/mapping/state/true",
      "zk-state"
    );
    const parsed = parseState(data);
    if (!parsed) throw new Error("Pool state missing");
    return { ...parsed, stale };
  }

  async function zkBalance(address) {
    const url =
      "https://api.explorer.provable.com/v1/mainnet/program/zkwork_staking.aleo/mapping/account/" +
      encodeURIComponent(address);
    const { data, stale } = await getText(url, "zk-bal-" + address);
    if (data == null || data === "null" || data === "") return { balance: 0, stale };
    return { balance: parseMicro(data), stale };
  }

  async function usdcxOnAleo() {
    const { data, stale } = await getJson("https://stablecoins.llama.fi/stablecoins", "llama-stables");
    const assets = (data && data.peggedAssets) || [];
    const usdc = assets.find((a) => a.symbol === "USDC" || a.symbol === "USDCx" || String(a.id) === "2");
    const chains = (usdc && usdc.chainCirculating) || {};
    const aleoKey = Object.keys(chains).find((name) => name.toLowerCase() === "aleo");
    const aleo = aleoKey ? chains[aleoKey] : null;
    const amount = aleo && aleo.current ? Number(aleo.current.peggedUSD) : 0;
    return { amount, stale, label: "USDCx" };
  }

  function coinbaseGranularity(range) {
    if (range === "1w") return 3600;
    if (range === "1m") return 21600;
    return 86400;
  }

  function rangeMs(range) {
    if (range === "1w") return 7 * 86400000;
    if (range === "1m") return 30 * 86400000;
    if (range === "3m") return 90 * 86400000;
    return 365 * 86400000;
  }

  async function coinbaseCandles(range) {
    const gran = coinbaseGranularity(range);
    const end = Math.floor(Date.now() / 1000);
    const start = end - Math.floor(rangeMs(range) / 1000);
    const maxSpan = gran * 299;
    const chunks = [];
    let cursor = start;
    while (cursor < end) {
      const chunkEnd = Math.min(end, cursor + maxSpan);
      const url =
        "https://api.exchange.coinbase.com/products/ALEO-USD/candles?granularity=" +
        gran +
        "&start=" +
        new Date(cursor * 1000).toISOString() +
        "&end=" +
        new Date(chunkEnd * 1000).toISOString();
      const { data } = await getJson(url, "cb-candles-" + range + "-" + cursor);
      if (Array.isArray(data)) chunks.push(...data);
      cursor = chunkEnd;
    }
    const points = chunks
      .map((row) => ({ t: Number(row[0]) * 1000, price: Number(row[4]) }))
      .filter((p) => p.t && p.price > 0)
      .sort((a, b) => a.t - b.t);
    const dedup = [];
    for (const p of points) {
      if (!dedup.length || dedup[dedup.length - 1].t !== p.t) dedup.push(p);
    }
    if (dedup.length < 2) throw new Error("Coinbase candles missing");
    return dedup;
  }

  async function krakenOhlc(range) {
    const interval = range === "1w" ? 60 : range === "1m" ? 240 : 1440;
    const { data } = await getJson(
      "https://api.kraken.com/0/public/OHLC?pair=ALEOUSD&interval=" + interval,
      "kr-ohlc-" + range
    );
    const rows = data && data.result && data.result.ALEOUSD;
    if (!Array.isArray(rows)) throw new Error("Kraken OHLC missing");
    const cutoff = Date.now() - rangeMs(range);
    return rows
      .map((row) => ({ t: Number(row[0]) * 1000, price: Number(row[4]) }))
      .filter((p) => p.t >= cutoff && p.price > 0);
  }

  async function geckoChart(range) {
    const days = range === "1w" ? 7 : range === "1m" ? 30 : range === "3m" ? 90 : 365;
    const { data } = await getJson(
      "https://api.coingecko.com/api/v3/coins/aleo/market_chart?vs_currency=usd&days=" + days,
      "gecko-chart-" + range
    );
    const prices = (data && data.prices) || [];
    return prices.map((row) => ({ t: Number(row[0]), price: Number(row[1]) })).filter((p) => p.price > 0);
  }

  function transitionAmount(tx, program, fn) {
    const transitions = (tx && tx.execution && tx.execution.transitions) || [];
    for (const tr of transitions) {
      if (tr.program !== program || tr.function !== fn) continue;
      for (const input of tr.inputs || []) {
        const match = String(input.value || "").match(/^([0-9]+)u64$/);
        if (match && Number(match[1]) > 0) return Number(match[1]) / 1e6;
      }
    }
    return 0;
  }

  async function mapPool(items, limit, worker) {
    const out = new Array(items.length);
    let next = 0;
    async function run() {
      while (next < items.length) {
        const index = next;
        next += 1;
        out[index] = await worker(items[index], index);
      }
    }
    const runners = [];
    for (let i = 0; i < Math.min(limit, items.length); i += 1) runners.push(run());
    await Promise.all(runners);
    return out;
  }

  async function poolHistory(address, options) {
    const known = (options && options.knownIds) || {};
    const full = !options || options.full !== false;
    const onProgress = options && options.onProgress;
    const rows = [];
    let cursorBn = null;
    let cursorTid = null;
    let pages = 0;
    let reachedKnown = false;
    const maxPages = full ? 40 : 3;

    while (pages < maxPages) {
      let url =
        "https://api.provable.com/v2/mainnet/transactions/address/" +
        encodeURIComponent(address) +
        "?limit=50&program_id=zkwork_staking.aleo";
      if (cursorBn && cursorTid) {
        url +=
          "&cursor_block_number=" +
          encodeURIComponent(cursorBn) +
          "&cursor_transition_id=" +
          encodeURIComponent(cursorTid);
      }
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("History HTTP " + res.status);
      const data = await res.json();
      const txs = Array.isArray(data.transactions) ? data.transactions : [];
      pages += 1;
      if (!txs.length) break;
      for (const row of txs) {
        if (row.transaction_status && row.transaction_status !== "Accepted") continue;
        if (row.function_id !== "stake_public" && row.function_id !== "withdraw") continue;
        if (!full && known[row.transaction_id]) {
          reachedKnown = true;
          break;
        }
        rows.push(row);
      }
      if (onProgress) onProgress(rows.length);
      if (reachedKnown) break;
      const nextCursor = data.next_cursor || {};
      if (!nextCursor.block_number || !nextCursor.transition_id) break;
      if (String(nextCursor.block_number) === String(cursorBn) && nextCursor.transition_id === cursorTid) break;
      cursorBn = nextCursor.block_number;
      cursorTid = nextCursor.transition_id;
      if (txs.length < 50) break;
    }

    const unique = [];
    const seen = {};
    for (const row of rows) {
      if (seen[row.transaction_id]) continue;
      seen[row.transaction_id] = true;
      unique.push(row);
    }

    const detailed = await mapPool(unique, 5, async (row) => {
      const res = await fetch(
        "https://api.provable.com/v2/mainnet/transaction/" + encodeURIComponent(row.transaction_id),
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Transaction HTTP " + res.status);
      const tx = await res.json();
      const kind = row.function_id === "withdraw" ? "withdrawal" : "deposit";
      const aleo = transitionAmount(tx, "zkwork_staking.aleo", row.function_id);
      return {
        tx: row.transaction_id,
        at: new Date(Number(row.block_timestamp) * 1000).toISOString(),
        kind,
        aleo
      };
    });

    return {
      events: detailed.filter((event) => event.aleo > 0),
      complete: full && !reachedKnown && pages < maxPages,
      pages
    };
  }

  async function dailyPrices(fromMs, toMs) {
    const start = Math.floor(fromMs / 1000) - 86400;
    const end = Math.floor(toMs / 1000) + 86400;
    const points = [];
    let cursor = start;
    while (cursor < end) {
      const chunkEnd = Math.min(end, cursor + 86400 * 299);
      const url =
        "https://api.exchange.coinbase.com/products/ALEO-USD/candles?granularity=86400&start=" +
        new Date(cursor * 1000).toISOString() +
        "&end=" +
        new Date(chunkEnd * 1000).toISOString();
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            data.forEach((row) => {
              const t = Number(row[0]) * 1000;
              const price = Number(row[4]);
              if (t && price > 0) points.push({ t, price });
            });
          }
        }
      } catch (err) {
        /* Fall through to whatever prices were collected. */
      }
      cursor = chunkEnd;
    }
    points.sort((a, b) => a.t - b.t);
    return points;
  }

  async function priceHistory(range) {
    try {
      return { points: await coinbaseCandles(range), source: "Coinbase", stale: false };
    } catch (err) {
      try {
        return { points: await krakenOhlc(range), source: "Kraken", stale: false };
      } catch (err2) {
        const points = await geckoChart(range);
        return { points, source: "CoinGecko", stale: false };
      }
    }
  }

  async function refreshMarket(options) {
    const wallet = (options && options.wallet) || "";
    const autoFetch = !options || options.autoFetchBalance !== false;
    const result = {
      updatedAt: new Date().toISOString(),
      offline: false,
      errors: [],
      coinbase: null,
      kraken: null,
      usedSource: null,
      price: null,
      marketCap: null,
      circulating: null,
      change30d: null,
      change24h: null,
      dayHigh: null,
      dayLow: null,
      apr: null,
      apy: null,
      rate: null,
      zkBalance: null,
      walletAleo: null,
      unstakingAleo: null,
      unstakeHeight: null,
      blockHeight: null,
      unstakeReady: false,
      unstakeEtaAt: null,
      blockSeconds: null,
      stakers: null,
      tvl: null,
      mainApr: null,
      mainApy: null,
      mainStakers: null,
      mainTvl: null,
      usdcx: null
    };

    const tasks = await Promise.allSettled([
      coinbaseSpot(),
      krakenSpot(),
      geckoMarkets(),
      betaOverview(),
      onchainRate(),
      usdcxOnAleo(),
      coinbaseStats(),
      mainOverview()
    ]);

    if (tasks[0].status === "fulfilled") result.coinbase = tasks[0].value;
    else result.errors.push("Coinbase");
    if (tasks[1].status === "fulfilled") result.kraken = tasks[1].value;
    else result.errors.push("Kraken");
    if (tasks[2].status === "fulfilled") {
      result.marketCap = tasks[2].value.marketCap;
      result.circulating = tasks[2].value.circulating;
      result.change30d = tasks[2].value.change30d;
    } else result.errors.push("CoinGecko");
    if (tasks[3].status === "fulfilled") {
      result.apr = tasks[3].value.apr;
      result.apy = apyFromApr(tasks[3].value.apr);
      result.rate = tasks[3].value.rate;
      result.stakers = tasks[3].value.stakers;
      result.tvl = tasks[3].value.tvl;
    } else result.errors.push("BetaStaking");
    if (tasks[4].status === "fulfilled" && tasks[4].value.rate > 0) {
      result.rate = tasks[4].value.rate;
    }

    if (result.coinbase && result.coinbase.price) {
      result.price = result.coinbase.price;
      result.usedSource = "Coinbase";
    } else if (result.kraken && result.kraken.price) {
      result.price = result.kraken.price;
      result.usedSource = "Kraken";
    }

    if (tasks[5].status === "fulfilled") result.usdcx = tasks[5].value.amount;
    else result.errors.push("DefiLlama");
    if (tasks[6].status === "fulfilled") {
      result.change24h = tasks[6].value.change24h;
      result.dayHigh = tasks[6].value.high;
      result.dayLow = tasks[6].value.low;
    } else result.errors.push("24h price");
    if (tasks[7].status === "fulfilled") {
      result.mainApr = tasks[7].value.apr;
      result.mainApy = apyFromApr(tasks[7].value.apr);
      result.mainStakers = tasks[7].value.stakers;
      result.mainTvl = tasks[7].value.tvl;
    } else result.errors.push("MainPool");

    if (wallet && /^aleo1[0-9a-z]{58}$/.test(wallet)) {
      const holdingTasks = await Promise.allSettled([
        autoFetch ? zkBalance(wallet) : Promise.resolve(null),
        publicBalance(wallet),
        unstakingState(wallet),
        latestHeight(),
        unstakingState(wallet).then((state) => (state.aleo > 0 ? blockSeconds() : null)).catch(() => null)
      ]);
      if (autoFetch) {
        if (holdingTasks[0].status === "fulfilled" && holdingTasks[0].value) {
          result.zkBalance = holdingTasks[0].value.balance;
        } else result.errors.push("Balance");
      }
      if (holdingTasks[1].status === "fulfilled") result.walletAleo = holdingTasks[1].value.balance;
      else result.errors.push("Wallet balance");
      if (holdingTasks[2].status === "fulfilled") {
        result.unstakingAleo = holdingTasks[2].value.aleo;
        result.unstakeHeight = holdingTasks[2].value.height;
      } else result.errors.push("Unstaking");
      if (holdingTasks[3].status === "fulfilled") result.blockHeight = holdingTasks[3].value.height;
      else result.errors.push("Block height");
      if (holdingTasks[4] && holdingTasks[4].status === "fulfilled" && holdingTasks[4].value) {
        result.blockSeconds = holdingTasks[4].value.seconds;
      }
      if (result.unstakingAleo > 0 && result.unstakeHeight && result.blockHeight) {
        result.unstakeReady = result.blockHeight >= result.unstakeHeight;
        if (!result.unstakeReady && result.blockSeconds > 0) {
          const waitMs = (result.unstakeHeight - result.blockHeight) * result.blockSeconds * 1000;
          result.unstakeEtaAt = new Date(Date.now() + waitMs).toISOString();
        }
      }
    }

    const prev = global.ASTStore.market();
    if (prev) {
      [
        "change24h",
        "dayHigh",
        "dayLow",
        "mainApr",
        "mainApy",
        "mainStakers",
        "mainTvl",
        "walletAleo",
        "unstakingAleo",
        "unstakeHeight",
        "blockHeight",
        "blockSeconds",
        "unstakeEtaAt",
        "stakers",
        "tvl",
        "apy"
      ].forEach((key) => {
        if (result[key] == null && prev[key] != null) result[key] = prev[key];
      });
      if (result.unstakingAleo > 0 && result.unstakeHeight && result.blockHeight) {
        result.unstakeReady = result.blockHeight >= result.unstakeHeight;
        if (!result.unstakeReady && result.blockSeconds > 0 && !result.unstakeEtaAt) {
          const waitMs = (result.unstakeHeight - result.blockHeight) * result.blockSeconds * 1000;
          result.unstakeEtaAt = new Date(Date.now() + waitMs).toISOString();
        }
      }
    }

    const staleBits = tasks.filter((t) => t.status === "fulfilled" && t.value && t.value.stale);
    result.offline = !navigator.onLine || (!result.price && staleBits.length > 0) || result.errors.length >= 4;
    if (!result.price) {
      const prev = global.ASTStore.market();
      if (prev && prev.price) {
        return { ...prev, offline: true, updatedAt: prev.updatedAt, errors: result.errors };
      }
    }
    return result;
  }

  function apyFromApr(apr) {
    if (!Number.isFinite(apr) || apr < 0) return null;
    return (Math.pow(1 + apr / 100 / 365, 365) - 1) * 100;
  }

  global.ASTApi = {
    refreshMarket,
    priceHistory,
    zkBalance,
    poolHistory,
    dailyPrices,
    rangeMs,
    apyFromApr
  };
})(window);
