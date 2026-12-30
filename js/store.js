(function (global) {
  const KEYS = {
    settings: "ast.settings",
    deposits: "ast.deposits",
    scenarios: "ast.scenarios",
    market: "ast.market",
    sync: "ast.sync",
    baseline: "ast.baseline",
    privacy: "ast.privacy",
    alerts: "ast.alerts",
    watch: "ast.watch",
    backup: "ast.backup",
    buys: "ast.buys"
  };

  const DEFAULT_SCENARIOS = {
    bear: { price: 0.0175, prob: 30 },
    base: { price: 0.0625, prob: 45 },
    bull: { price: 0.19, prob: 25 }
  };

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  // Older saves kept a zkALEO balance. Carry it over as ALEO until the bonded balance is read.
  function stakedFrom(saved) {
    if (saved.stakedAleo != null) return Math.max(0, Number(saved.stakedAleo) || 0);
    const zk = Number(saved.zkAleo) || 0;
    if (!(zk > 0)) return 0;
    const old = read(KEYS.market, null) || {};
    const rate = Number(old.rate) || Number(old.legacyRate) || 1;
    return Math.round(zk * rate * 1e6) / 1e6;
  }

  function settings() {
    const saved = read(KEYS.settings, {}) || {};
    return {
      wallet: typeof saved.wallet === "string" ? saved.wallet : "",
      stakedAleo: stakedFrom(saved),
      dailyBuyUsd: Number.isFinite(Number(saved.dailyBuyUsd)) ? Number(saved.dailyBuyUsd) : 5.5,
      autoFetchBalance: saved.autoFetchBalance !== false
    };
  }

  function saveSettings(next) {
    write(KEYS.settings, {
      wallet: String(next.wallet || "").trim(),
      stakedAleo: stakedFrom(next),
      dailyBuyUsd: Number(next.dailyBuyUsd) || 5.5,
      autoFetchBalance: next.autoFetchBalance !== false
    });
  }

  function deposits() {
    const list = read(KEYS.deposits, []);
    return Array.isArray(list) ? list : [];
  }

  function saveDeposits(list) {
    write(KEYS.deposits, list);
  }

  function scenarios() {
    const saved = read(KEYS.scenarios, DEFAULT_SCENARIOS);
    return {
      bear: { ...DEFAULT_SCENARIOS.bear, ...(saved.bear || {}) },
      base: { ...DEFAULT_SCENARIOS.base, ...(saved.base || {}) },
      bull: { ...DEFAULT_SCENARIOS.bull, ...(saved.bull || {}) }
    };
  }

  function saveScenarios(next) {
    write(KEYS.scenarios, next);
  }

  function market() {
    const saved = read(KEYS.market, null);
    if (!saved || saved.staking === "native") return saved;
    const kept = { staking: "native", legacyRate: Number(saved.rate) || null };
    ["updatedAt", "offline", "coinbase", "kraken", "usedSource", "price", "marketCap", "circulating",
      "change30d", "change24h", "dayHigh", "dayLow", "walletAleo", "blockHeight", "usdcx"].forEach((key) => {
      if (saved[key] != null) kept[key] = saved[key];
    });
    kept.errors = [];
    return kept;
  }

  function saveMarket(snapshot) {
    write(KEYS.market, snapshot);
  }

  function syncState() {
    return read(KEYS.sync, null);
  }

  function saveSync(next) {
    write(KEYS.sync, next);
  }

  function baseline() {
    return read(KEYS.baseline, null);
  }

  function saveBaseline(next) {
    if (!next) localStorage.removeItem(KEYS.baseline);
    else write(KEYS.baseline, next);
  }

  function privacy() {
    const saved = read(KEYS.privacy, {});
    return {
      blur: !!saved.blur,
      amounts: saved.amounts !== false,
      money: saved.money !== false,
      wallet: saved.wallet !== false,
      log: saved.log !== false,
      charts: saved.charts !== false,
      pinHash: typeof saved.pinHash === "string" ? saved.pinHash : "",
      pinSalt: typeof saved.pinSalt === "string" ? saved.pinSalt : ""
    };
  }

  function savePrivacy(next) {
    const current = privacy();
    write(KEYS.privacy, {
      blur: next.blur != null ? !!next.blur : current.blur,
      amounts: next.amounts != null ? !!next.amounts : current.amounts,
      money: next.money != null ? !!next.money : current.money,
      wallet: next.wallet != null ? !!next.wallet : current.wallet,
      log: next.log != null ? !!next.log : current.log,
      charts: next.charts != null ? !!next.charts : current.charts,
      pinHash: next.pinHash != null ? String(next.pinHash) : current.pinHash,
      pinSalt: next.pinSalt != null ? String(next.pinSalt) : current.pinSalt
    });
  }

  function alerts() {
    const saved = read(KEYS.alerts, {});
    return {
      notify: !!saved.notify,
      priceBelow: Number(saved.priceBelow) > 0 ? Number(saved.priceBelow) : 0,
      priceAbove: Number(saved.priceAbove) > 0 ? Number(saved.priceAbove) : 0,
      unstake: saved.unstake !== false,
      missedBuy: saved.missedBuy !== false,
      major: saved.major !== false,
      goalNear: saved.goalNear !== false
    };
  }

  function saveAlerts(next) {
    write(KEYS.alerts, {
      notify: !!next.notify,
      priceBelow: Number(next.priceBelow) > 0 ? Number(next.priceBelow) : 0,
      priceAbove: Number(next.priceAbove) > 0 ? Number(next.priceAbove) : 0,
      unstake: next.unstake !== false,
      missedBuy: next.missedBuy !== false,
      major: next.major !== false,
      goalNear: next.goalNear !== false
    });
  }

  function cleanHandle(value) {
    const text = String(value || "").trim().replace(/^@/, "");
    const fromUrl = text.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})/i);
    const handle = fromUrl ? fromUrl[1] : text;
    return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : "";
  }

  function parsePost(value) {
    const text = String(value || "").trim();
    const match = text.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/([0-9]{5,25})/i);
    if (!match) return null;
    return { handle: match[1], id: match[2] };
  }

  function watch() {
    const saved = read(KEYS.watch, {});
    const accounts = Array.isArray(saved.accounts) ? saved.accounts.map(cleanHandle).filter(Boolean) : [];
    const posts = Array.isArray(saved.posts)
      ? saved.posts.map((row) => {
        if (row && row.handle && row.id) return { handle: cleanHandle(row.handle), id: String(row.id) };
        return parsePost(row);
      }).filter((row) => row && row.handle && /^[0-9]{5,25}$/.test(row.id))
      : [];
    return {
      accounts: Array.from(new Set(accounts)),
      posts
    };
  }

  function saveWatch(next) {
    const clean = watchFrom(next);
    write(KEYS.watch, clean);
    return clean;
  }

  function watchFrom(next) {
    const accounts = Array.isArray(next && next.accounts) ? next.accounts.map(cleanHandle).filter(Boolean) : [];
    const posts = [];
    const seen = {};
    (Array.isArray(next && next.posts) ? next.posts : []).forEach((row) => {
      const parsed = row && row.handle && row.id
        ? { handle: cleanHandle(row.handle), id: String(row.id) }
        : parsePost(row);
      if (!parsed || !parsed.handle || seen[parsed.id]) return;
      seen[parsed.id] = true;
      posts.push(parsed);
    });
    return { accounts: Array.from(new Set(accounts)), posts: posts.slice(0, 80) };
  }

  function backupMeta() {
    return read(KEYS.backup, null);
  }

  function saveBackupMeta(next) {
    write(KEYS.backup, next);
  }

  function buyLog() {
    const saved = read(KEYS.buys, {});
    return saved && typeof saved === "object" ? saved : {};
  }

  function saveBuyLog(next) {
    write(KEYS.buys, next || {});
  }

  function exportBackup() {
    return {
      app: "aleo-stack-tracker",
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: settings(),
      deposits: deposits(),
      scenarios: scenarios(),
      baseline: baseline(),
      sync: syncState(),
      privacy: {
        blur: privacy().blur,
        amounts: privacy().amounts,
        money: privacy().money,
        wallet: privacy().wallet,
        log: privacy().log,
        charts: privacy().charts
      },
      alerts: alerts(),
      watch: watch(),
      buys: buyLog()
    };
  }

  function importBackup(raw) {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!data || data.app !== "aleo-stack-tracker" || !Array.isArray(data.deposits)) {
      throw new Error("Not an Aleo Stack Tracker backup");
    }
    if (data.settings) saveSettings(data.settings);
    saveDeposits(data.deposits);
    if (data.scenarios) saveScenarios(data.scenarios);
    saveBaseline(data.baseline || null);
    if (data.sync) saveSync(data.sync);
    if (data.privacy) savePrivacy(data.privacy);
    if (data.alerts) saveAlerts(data.alerts);
    if (data.watch) saveWatch(data.watch);
    if (data.buys) saveBuyLog(data.buys);
    return data;
  }

  function migrate() {
    try {
      const saved = read(KEYS.settings, null);
      if (saved && saved.stakedAleo == null) saveSettings(saved);
    } catch (err) {
      /* Storage may be unavailable. */
    }
  }
  migrate();

  function uid() {
    return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  global.ASTStore = {
    DEFAULT_SCENARIOS,
    settings,
    saveSettings,
    deposits,
    saveDeposits,
    scenarios,
    saveScenarios,
    market,
    saveMarket,
    syncState,
    saveSync,
    baseline,
    saveBaseline,
    privacy,
    savePrivacy,
    alerts,
    saveAlerts,
    watch,
    saveWatch,
    cleanHandle,
    parsePost,
    backupMeta,
    saveBackupMeta,
    buyLog,
    saveBuyLog,
    exportBackup,
    importBackup,
    uid
  };
})(window);
