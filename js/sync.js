(function (global) {
  let running = null;

  function noteFor(event) {
    if (event.venue === "native") {
      return event.kind === "withdrawal"
        ? "Native unbond from the public explorer."
        : "Native bond from the public explorer. USD cost is estimated from the ALEO price at that time.";
    }
    return event.kind === "withdrawal"
      ? "ZKWorkPool withdrawal from the public explorer."
      : "ZKWorkPool deposit from the public explorer. USD cost is estimated from the ALEO price at that time.";
  }

  function matchesChainEvent(row, event) {
    if (ASTCalc.isWithdrawal(row) !== (event.kind === "withdrawal")) return false;
    const dt = Math.abs(new Date(row.at).getTime() - new Date(event.at).getTime());
    if (dt > 20 * 60000) return false;
    const diff = Math.abs(Number(row.aleo) - event.aleo);
    return diff <= Math.max(0.05, event.aleo * 0.002);
  }

  function mergeChainEvents(wallet, events, prices, fallbackPrice) {
    const next = ASTStore.deposits().filter((row) => !(row.source === "chain" && row.wallet && row.wallet !== wallet));

    events.forEach((event) => {
      const withdrawal = event.kind === "withdrawal";
      const price = ASTCalc.priceAt(prices, new Date(event.at).getTime()) || fallbackPrice || 0;
      const chain = { tx: event.tx, wallet, kind: event.kind, at: event.at, aleo: event.aleo, venue: event.venue };
      if (event.validator) chain.validator = event.validator;
      const index = next.findIndex((row) => !row.tx && matchesChainEvent(row, event));
      if (index >= 0) {
        const prev = next[index];
        const keepCost = prev.costEdited || prev.usdCost > 0;
        next[index] = {
          ...prev,
          ...chain,
          source: prev.source || "chain",
          costEdited: !withdrawal && keepCost ? true : prev.costEdited,
          usdCost: withdrawal ? 0 : keepCost ? prev.usdCost : event.aleo * price,
          price: withdrawal || keepCost ? (prev.price || price) : price,
          note: prev.note || noteFor(event)
        };
        return;
      }
      next.push({
        id: "tx-" + event.tx,
        ...chain,
        source: "chain",
        usdCost: withdrawal ? 0 : event.aleo * price,
        price,
        oneTime: false,
        note: noteFor(event)
      });
    });

    const hasPoolHistory = next.some((row) => row.tx && ASTCalc.venueOf(row) === "zkwork");
    if (!hasPoolHistory) return next;
    return next.filter((row) => {
      if (row.source === "chain") return true;
      return !(String(row.id || "").indexOf("prior") === 0 && /Opening ZKWorkPool/i.test(row.note || ""));
    });
  }

  function needsFull(wallet) {
    const sync = ASTStore.syncState();
    return !sync || sync.wallet !== wallet || !sync.complete || sync.staking !== "native";
  }

  async function run(wallet, full, onProgress) {
    const sync = ASTStore.syncState();
    const needFull = !!full || needsFull(wallet);
    const sameWallet = sync && sync.wallet === wallet && sync.staking === "native";
    const skipped = sameWallet && Array.isArray(sync.skipped) ? sync.skipped : [];
    const mine = ASTStore.deposits().filter((row) => row.tx && (!row.wallet || row.wallet === wallet));
    const known = {};
    mine.forEach((row) => { known[row.tx] = true; });
    skipped.forEach((id) => { known[id] = true; });
    const market = ASTStore.market() || {};

    const history = await ASTApi.stakingHistory(wallet, {
      full: needFull,
      knownIds: known,
      onProgress,
      isValidator: market.validator === wallet,
      priorBonds: mine.filter((row) => row.venue === "native" && row.validator && !ASTCalc.isWithdrawal(row))
    });
    let prices = [];
    if (history.events.length) {
      const times = history.events.map((event) => new Date(event.at).getTime());
      prices = await ASTApi.dailyPrices(Math.min.apply(null, times), Math.max.apply(null, times));
    }
    if (ASTStore.settings().wallet !== wallet) return { added: 0 };
    const latest = ASTStore.market() || market;
    ASTStore.saveDeposits(mergeChainEvents(wallet, history.events, prices, latest.price || 0));
    ASTStore.saveSync({
      wallet,
      staking: "native",
      at: new Date().toISOString(),
      complete: needFull ? history.complete : true,
      skipped: skipped.concat(history.skipped).slice(-300)
    });
    return { added: history.events.length };
  }

  function syncHistory(wallet, full, onProgress) {
    if (running) {
      if (!full) return running;
      return running.catch(() => null).then(() => syncHistory(wallet, true, onProgress));
    }
    running = run(wallet, full, onProgress).finally(() => { running = null; });
    return running;
  }

  global.ASTSync = { syncHistory, needsFull };
})(window);
