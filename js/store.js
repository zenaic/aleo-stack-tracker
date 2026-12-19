(function (global) {
  const KEYS = {
    settings: "ast.settings",
    deposits: "ast.deposits",
    scenarios: "ast.scenarios",
    market: "ast.market",
    sync: "ast.sync",
    baseline: "ast.baseline"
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

  function settings() {
    const saved = read(KEYS.settings, {});
    return {
      wallet: typeof saved.wallet === "string" ? saved.wallet : "",
      zkAleo: Number.isFinite(Number(saved.zkAleo)) ? Number(saved.zkAleo) : 0,
      dailyBuyUsd: Number.isFinite(Number(saved.dailyBuyUsd)) ? Number(saved.dailyBuyUsd) : 5.5,
      autoFetchBalance: saved.autoFetchBalance !== false
    };
  }

  function saveSettings(next) {
    write(KEYS.settings, {
      wallet: String(next.wallet || "").trim(),
      zkAleo: Number(next.zkAleo) || 0,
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
    return read(KEYS.market, null);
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

  function exportBackup() {
    return {
      app: "aleo-stack-tracker",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: settings(),
      deposits: deposits(),
      scenarios: scenarios(),
      baseline: baseline(),
      sync: syncState()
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
    return data;
  }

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
    exportBackup,
    importBackup,
    uid
  };
})(window);
