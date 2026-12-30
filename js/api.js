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

  const EXPLORER = "https://api.explorer.provable.com/v1/mainnet/";
  const HISTORY = "https://api.provable.com/v2/mainnet/";
  const MIN_STAKE = 10000;
  const DELEGATORS_KEY = "aleo1qgqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqanmpl0";
  const YEAR_SECONDS = 365 * 86400;

  function creditsUrl(mapping, key) {
    return EXPLORER + "program/credits.aleo/mapping/" + mapping + "/" + encodeURIComponent(key);
  }

  function parseCommittee(data) {
    const members = data && data.members;
    const total = Number(data && data.total_stake) / 1e6;
    if (!members || !(total > 0)) throw new Error("Committee missing");
    const validators = Object.keys(members).map((address) => ({
      address,
      stake: Number(members[address][0]) / 1e6,
      open: !!members[address][1],
      commission: Number(members[address][2]) || 0
    })).sort((a, b) => b.stake - a.stake);
    return { total, validators };
  }

  async function committee() {
    const { data, stale } = await getJson(EXPLORER + "committee/latest", "committee");
    return { ...parseCommittee(data), stale };
  }

  async function committeeAt(height) {
    return parseCommittee(await fetchJson(EXPLORER + "committee/" + height));
  }

  async function delegatorCount() {
    const { data, stale } = await getText(creditsUrl("metadata", DELEGATORS_KEY), "delegators");
    const match = String(data).match(/([0-9]+)u32/);
    if (!match) throw new Error("Delegator count missing");
    return { count: Number(match[1]), stale };
  }

  // Validators with no bonds or unbonds in a window all grow at the same rate.
  function sharedGrowth(before, after) {
    const start = {};
    before.validators.forEach((v) => { start[v.address] = v.stake; });
    const growth = after.validators
      .filter((v) => start[v.address] > 0)
      .map((v) => v.stake / start[v.address] - 1)
      .sort((a, b) => a - b);
    let best = [];
    growth.forEach((g, i) => {
      if (!(g > 0)) return;
      const group = growth.slice(i).filter((other) => other - g <= g * 0.001);
      if (group.length > best.length) best = group;
    });
    return best.length >= 2 ? best[Math.floor(best.length / 2)] : null;
  }

  async function networkYield() {
    const cached = cacheGet("network-yield");
    if (cached && cached.data && Date.now() - cached.at < 30 * 60000) return { ...cached.data, stale: false };
    try {
      const latest = await latestHeight();
      const end = latest.height - 10;
      const pair = await Promise.all([committeeAt(end), blockMeta(end)]);
      for (const span of [43200, 7200, 1800]) {
        const start = end - span;
        const earlier = await Promise.all([committeeAt(start), blockMeta(start)]);
        const seconds = pair[1].timestamp - earlier[1].timestamp;
        const growth = sharedGrowth(earlier[0], pair[0]);
        if (!(seconds > 0) || growth == null) continue;
        const apr = (growth / seconds) * YEAR_SECONDS * 100;
        if (!(apr > 0) || apr > 200) continue;
        const data = { apr, blockSeconds: seconds / span };
        cacheSet("network-yield", data);
        return { ...data, stale: false };
      }
      throw new Error("Staking rate missing");
    } catch (err) {
      if (cached && cached.data) return { ...cached.data, stale: true };
      throw err;
    }
  }

  function netApr(grossApr, validator, total, stake, wallet) {
    const known = Number.isFinite(grossApr);
    if (!validator) return { apr: 0, issue: "inactive" };
    if (validator.stake > total / 4) return { apr: 0, issue: "oversized" };
    if (validator.address === wallet) return { apr: known ? grossApr : null, issue: "" };
    if (stake < MIN_STAKE) return { apr: 0, issue: "small" };
    return { apr: known ? grossApr * (1 - validator.commission / 100) : null, issue: "" };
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

  async function unbondingState(address) {
    const { data, stale } = await getText(creditsUrl("unbonding", address), "unbonding-" + address);
    return { ...parseUnstaking(data), stale };
  }

  async function latestHeight() {
    const { data, stale } = await getText(EXPLORER + "latest/height", "height");
    const height = Number(String(data).trim());
    if (!(height > 0)) throw new Error("Height missing");
    return { height, stale };
  }

  async function blockMeta(height) {
    const { data } = await getJson(EXPLORER + "block/" + encodeURIComponent(height));
    const meta = data && data.header && data.header.metadata ? data.header.metadata : null;
    const timestamp = Number(meta && meta.timestamp);
    const blockHeight = Number(meta && meta.height);
    if (!(timestamp > 0) || !(blockHeight > 0)) throw new Error("Block time missing");
    return { height: blockHeight, timestamp };
  }

  async function bondedState(address) {
    const { data, stale } = await getText(creditsUrl("bonded", address), "bonded-" + address);
    const text = String(data == null ? "" : data).replace(/"/g, "").trim();
    if (!text || text === "null") return { balance: 0, validator: "", stale };
    const validator = text.match(/validator:\s*(aleo1[0-9a-z]{58})/);
    const micro = text.match(/microcredits:\s*([0-9]+)u64/);
    if (!validator || !micro) throw new Error("Bonded balance unreadable");
    return { balance: Number(micro[1]) / 1e6, validator: validator[1], stale };
  }

  // Earlier versions cached whole blocks and pool data that nothing reads now.
  function dropOldCache() {
    try {
      Object.keys(localStorage).forEach((key) => {
        if (/^ast\.api\.(block-|beta-|zk-|unstaking-)/.test(key)) localStorage.removeItem(key);
      });
    } catch (err) {
      /* Storage may be unavailable. */
    }
  }
  dropOldCache();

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

  async function fetchJson(url) {
    let failure = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok) return await res.json();
        failure = new Error("HTTP " + res.status);
        if (res.status < 500 && res.status !== 429) break;
      } catch (err) {
        failure = err;
      }
    }
    throw failure;
  }

  function futureArgs(tr) {
    const out = (tr.outputs || []).find((o) => /arguments:/.test(String(o.value || "")));
    const match = out && String(out.value).match(/arguments:\s*\[([^\]]*)\]/);
    return match ? match[1].split(",").map((part) => part.trim()) : [];
  }

  function nativeMoves(tx, address) {
    const moves = [];
    ((tx && tx.execution && tx.execution.transitions) || []).forEach((tr) => {
      if (tr.program !== "credits.aleo") return;
      const args = futureArgs(tr);
      if (tr.function === "bond_public" && args[0] === address) {
        moves.push({ kind: "deposit", validator: args[1], aleo: parseMicro(args[3]) });
      } else if (tr.function === "bond_validator" && args[0] === address) {
        moves.push({ kind: "deposit", validator: address, aleo: parseMicro(args[2]) });
      } else if (tr.function === "unbond_public" && args[1] === address) {
        moves.push({ kind: "withdrawal", validator: "", aleo: parseMicro(args[2]) });
      }
    });
    return moves.filter((move) => move.aleo > 0);
  }

  async function listHistory(address, filter, accept, opts) {
    const rows = [];
    let cursorBn = null;
    let cursorTid = null;
    let pages = 0;
    let complete = false;
    const maxPages = opts.full ? 40 : 3;
    while (pages < maxPages) {
      let url = HISTORY + "transactions/address/" + encodeURIComponent(address) + "?limit=50&" + filter;
      if (cursorBn && cursorTid) {
        url += "&cursor_block_number=" + encodeURIComponent(cursorBn) + "&cursor_transition_id=" + encodeURIComponent(cursorTid);
      }
      const data = await fetchJson(url);
      const txs = Array.isArray(data.transactions) ? data.transactions : [];
      pages += 1;
      let reachedKnown = false;
      for (const row of txs) {
        if (row.transaction_status && row.transaction_status !== "Accepted") continue;
        if (!accept(row.function_id)) continue;
        if (!opts.full && opts.known[row.transaction_id]) {
          reachedKnown = true;
          break;
        }
        rows.push(row);
      }
      if (opts.onProgress) opts.onProgress(rows.length);
      if (reachedKnown) break;
      const next = data.next_cursor || {};
      if (txs.length < 50 || !next.block_number || !next.transition_id ||
        (String(next.block_number) === String(cursorBn) && next.transition_id === cursorTid)) {
        complete = true;
        break;
      }
      cursorBn = next.block_number;
      cursorTid = next.transition_id;
    }
    return { rows, complete };
  }

  // An unbond that would leave under 10,000 ALEO releases the whole position.
  // The drop in the validator's stake during that block shows what was really released.
  async function releasedAmount(event, validator) {
    try {
      const pair = await Promise.all([committeeAt(event.height - 1), committeeAt(event.height)]);
      const growth = sharedGrowth(pair[0], pair[1]) || 0;
      const after = {};
      pair[1].validators.forEach((v) => { after[v.address] = v.stake; });
      const drops = pair[0].validators
        .filter((v) => after[v.address] != null && (!validator || v.address === validator))
        .map((v) => v.stake * (1 + growth) - after[v.address])
        .filter((drop) => drop > event.aleo - 20 && drop < event.aleo + MIN_STAKE);
      if (drops.length !== 1) return event.aleo;
      return drops[0] > event.aleo + 20 ? Math.round(drops[0] * 1e6) / 1e6 : event.aleo;
    } catch (err) {
      return event.aleo;
    }
  }

  async function stakingHistory(address, options) {
    const opts = {
      known: (options && options.knownIds) || {},
      full: !options || options.full !== false,
      onProgress: options && options.onProgress
    };
    const priorBonds = (options && options.priorBonds) || [];
    const streams = [
      ["program_id=credits.aleo&function_id=bond_public", () => true],
      ["program_id=credits.aleo&function_id=unbond_public", () => true],
      ["program_id=zkwork_staking.aleo", (fn) => fn === "stake_public" || fn === "withdraw"]
    ];
    if (options && options.isValidator) streams.push(["program_id=credits.aleo&function_id=bond_validator", () => true]);
    const lists = await Promise.all(streams.map(([filter, accept]) => listHistory(address, filter, accept, opts)));

    const unique = [];
    const seen = {};
    lists.forEach((list) => list.rows.forEach((row) => {
      if (seen[row.transaction_id] || opts.known[row.transaction_id]) return;
      seen[row.transaction_id] = true;
      unique.push(row);
    }));

    const skipped = [];
    const detailed = await mapPool(unique, 5, async (row) => {
      const tx = await fetchJson(HISTORY + "transaction/" + encodeURIComponent(row.transaction_id));
      if (tx && tx.type === "fee") return null;
      if (!tx || !tx.execution) throw new Error("Transaction missing");
      const base = {
        tx: row.transaction_id,
        at: new Date(Number(row.block_timestamp) * 1000).toISOString(),
        height: Number(row.block_number)
      };
      if (row.function_id === "stake_public" || row.function_id === "withdraw") {
        return {
          ...base,
          venue: "zkwork",
          kind: row.function_id === "withdraw" ? "withdrawal" : "deposit",
          aleo: transitionAmount(tx, "zkwork_staking.aleo", row.function_id)
        };
      }
      const moves = nativeMoves(tx, address);
      if (!moves.length) {
        skipped.push(row.transaction_id);
        return null;
      }
      const first = moves[0];
      const aleo = moves.filter((m) => m.kind === first.kind).reduce((sum, m) => sum + m.aleo, 0);
      return { ...base, venue: "native", kind: first.kind, validator: first.validator, aleo };
    });

    const events = detailed.filter((event) => event && event.aleo > 0)
      .sort((a, b) => a.height - b.height);
    const bonds = priorBonds.concat(events.filter((e) => e.venue === "native" && e.kind === "deposit"))
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    const unbonds = events.filter((e) => e.venue === "native" && e.kind === "withdrawal");
    await mapPool(unbonds, 4, async (event) => {
      const before = bonds.filter((b) => b.validator && new Date(b.at) <= new Date(event.at));
      event.validator = before.length ? before[before.length - 1].validator : "";
      if (event.validator !== address) event.aleo = await releasedAmount(event, event.validator);
    });

    return {
      events,
      skipped,
      complete: opts.full && lists.every((list) => list.complete)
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

  function setUnstakeTiming(result) {
    if (!(result.unstakingAleo > 0)) {
      result.unstakeReady = false;
      result.unstakeEtaAt = null;
      return;
    }
    if (!result.unstakeHeight || !result.blockHeight) return;
    result.unstakeReady = result.blockHeight >= result.unstakeHeight;
    if (result.unstakeReady) {
      result.unstakeEtaAt = null;
    } else if (result.blockSeconds > 0) {
      const waitMs = (result.unstakeHeight - result.blockHeight) * result.blockSeconds * 1000;
      result.unstakeEtaAt = new Date(Date.now() + waitMs).toISOString();
    }
  }

  async function refreshMarket(options) {
    const wallet = (options && options.wallet) || "";
    const autoFetch = !options || options.autoFetchBalance !== false;
    const hasWallet = /^aleo1[0-9a-z]{58}$/.test(wallet);
    const result = {
      staking: "native",
      wallet: hasWallet ? wallet : "",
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
      grossApr: null,
      bondedAleo: null,
      validator: null,
      commission: null,
      validatorOpen: null,
      validatorStake: null,
      stakeIssue: "",
      walletAleo: null,
      unstakingAleo: null,
      unstakeHeight: null,
      blockHeight: null,
      unstakeReady: false,
      unstakeEtaAt: null,
      blockSeconds: null,
      stakers: null,
      tvl: null,
      validators: null,
      usdcx: null
    };

    const none = Promise.resolve(null);
    const tasks = await Promise.allSettled([
      coinbaseSpot(),
      krakenSpot(),
      geckoMarkets(),
      committee(),
      networkYield(),
      usdcxOnAleo(),
      coinbaseStats(),
      delegatorCount(),
      hasWallet ? bondedState(wallet) : none,
      hasWallet ? publicBalance(wallet) : none,
      hasWallet ? unbondingState(wallet) : none,
      hasWallet ? latestHeight() : none
    ]);
    const take = (index, label) => {
      if (tasks[index].status === "fulfilled") return tasks[index].value;
      result.errors.push(label);
      return null;
    };

    result.coinbase = take(0, "Coinbase");
    result.kraken = take(1, "Kraken");
    const gecko = take(2, "CoinGecko");
    if (gecko) {
      result.marketCap = gecko.marketCap;
      result.circulating = gecko.circulating;
      result.change30d = gecko.change30d;
    }
    const network = take(3, "Validators");
    if (network) {
      result.tvl = network.total;
      result.validators = network.validators;
    }
    const rate = take(4, "Staking APR");
    if (rate) {
      result.grossApr = rate.apr;
      result.blockSeconds = rate.blockSeconds;
    }

    if (result.coinbase && result.coinbase.price) {
      result.price = result.coinbase.price;
      result.usedSource = "Coinbase";
    } else if (result.kraken && result.kraken.price) {
      result.price = result.kraken.price;
      result.usedSource = "Kraken";
    }

    const usdcx = take(5, "DefiLlama");
    if (usdcx) result.usdcx = usdcx.amount;
    const stats = take(6, "24h price");
    if (stats) {
      result.change24h = stats.change24h;
      result.dayHigh = stats.high;
      result.dayLow = stats.low;
    }
    const delegators = take(7, "Delegators");
    if (delegators) result.stakers = delegators.count;

    const prev = global.ASTStore.market();
    const carry = (keys) => keys.forEach((key) => {
      if (result[key] == null && prev[key] != null) result[key] = prev[key];
    });
    if (prev) carry(["change24h", "dayHigh", "dayLow", "grossApr", "blockSeconds", "stakers", "tvl", "validators", "legacyRate"]);

    if (hasWallet) {
      const bonded = take(8, "Balance");
      if (bonded) {
        result.validator = bonded.validator;
        if (autoFetch) result.bondedAleo = bonded.balance;
      }
      const liquid = take(9, "Wallet balance");
      if (liquid) result.walletAleo = liquid.balance;
      const unbonding = take(10, "Unbonding");
      if (unbonding) {
        result.unstakingAleo = unbonding.aleo;
        result.unstakeHeight = unbonding.height;
      }
      const latest = take(11, "Block height");
      if (latest) result.blockHeight = latest.height;
      if (prev && prev.wallet === wallet) {
        carry(["validator", "walletAleo", "unstakingAleo", "unstakeHeight", "blockHeight"]);
        if (autoFetch) carry(["bondedAleo"]);
      }
      setUnstakeTiming(result);
    }

    result.apr = result.grossApr;
    if (result.validator && result.validators && result.tvl > 0) {
      const mine = result.validators.find((v) => v.address === result.validator) || null;
      const bonded = tasks[8].status === "fulfilled" ? tasks[8].value : null;
      const stake = bonded ? bonded.balance : result.bondedAleo != null ? result.bondedAleo : global.ASTStore.settings().stakedAleo;
      const net = netApr(result.grossApr, mine, result.tvl, stake, wallet);
      result.apr = net.apr;
      result.stakeIssue = net.issue;
      if (mine) {
        result.commission = mine.commission;
        result.validatorOpen = mine.open;
        result.validatorStake = mine.stake;
      }
    }
    result.apy = result.apr == null ? null : apyFromApr(result.apr);

    const staleBits = tasks.filter((t) => t.status === "fulfilled" && t.value && t.value.stale);
    result.offline = !navigator.onLine || (!result.price && staleBits.length > 0) || result.errors.length >= 4;
    if (!result.price && prev && prev.price) {
      return { ...prev, offline: true, updatedAt: prev.updatedAt, errors: result.errors };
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
    bondedState,
    stakingHistory,
    dailyPrices,
    rangeMs,
    apyFromApr
  };
})(window);
