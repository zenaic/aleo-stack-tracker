(function (global) {
  const CACHE_KEY = "ast.news";
  const SEEN_KEY = "ast.newsSeen";

  function decode(text) {
    const el = document.createElement("textarea");
    el.innerHTML = String(text || "");
    return el.value.replace(/\s+/g, " ").trim();
  }

  function relevant(title) {
    return /\b(aleo|zkaleo|provable|usdcx|usad)\b/i.test(title || "");
  }

  function talksAboutAleo(text, loose) {
    const value = String(text || "");
    if (/\b(zkaleo|usdcx|usad)\b/i.test(value)) return true;
    if (/\$aleo\b/i.test(value) || /@aleohq\b/i.test(value) || /aleo\.org/i.test(value)) return true;
    if (/\bALEO\b/.test(value)) return true;
    if (/\baleo\s+(network|blockchain|mainnet|token|coin|wallet|staking|price)\b/i.test(value)) return true;
    if (!/\baleo\b/i.test(value)) return false;
    if (loose) return true;
    return /\b(crypto|provable|privacy|zero[- ]knowledge|zk|kraken|coinbase|binance|ledger|circle|stablecoin|listing|mainnet|token|blockchain)\b/i.test(value);
  }

  function majorImpact(text) {
    return /\b(listed|listing|delist\w*|now live|trading halt|halted|suspended|unlock(?:s|ed|ing)?|exploit\w*|hack(?:ed|s|ing)?|outage|mainnet|lawsuit|layoff|laid off|insolven\w*|bankrupt\w*|fundrais\w*|raised \$|withdrawal(?:s)? (?:paused|halted|disabled)|deposit(?:s)? (?:paused|halted|disabled))\b/i.test(text || "");
  }

  function plainText(html) {
    return decode(String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " "));
  }

  function tweetHandle(url) {
    const match = String(url || "").match(/(?:x|twitter)\.com\/([^/]+)\/status\//i);
    return match ? match[1] : "";
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(url, "https://aleo.org");
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
      return parsed.href;
    } catch (err) {
      return "";
    }
  }

  function itemId(item) {
    return item.url || item.title;
  }

  function readCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeCache(payload) {
    localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  }

  function seenIds() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  function markSeen(ids) {
    const next = Array.from(new Set(seenIds().concat(ids))).slice(-200);
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  }

  function parseBlog(html) {
    const items = [];
    const re = /<span>([A-Za-z]+ \d{1,2}, \d{4})<\/span>[\s\S]*?<h5 class="blog__slider-card-title">([^<]+)<\/h5>[\s\S]*?href="(\/post\/[^"]+)"/g;
    let match;
    while ((match = re.exec(html))) {
      const url = safeUrl("https://aleo.org" + match[3]);
      const title = decode(match[2]);
      if (!url || !title) continue;
      items.push({
        id: url,
        title,
        url,
        source: "Aleo",
        kind: "official",
        at: new Date(match[1] + " 12:00:00").toISOString(),
        impact: majorImpact(title)
      });
    }
    return items;
  }

  function parseFeed(payload, source, kind) {
    const rows = (payload && payload.items) || [];
    return rows.map((row) => {
      const title = decode(row.title || "");
      const url = safeUrl(row.link || row.guid || "");
      const at = row.pubDate ? new Date(row.pubDate.replace(" ", "T") + "Z") : null;
      return {
        id: url || title,
        title,
        url,
        source,
        kind,
        at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
        impact: majorImpact(title)
      };
    }).filter((item) => item.title && item.url && relevant(item.title));
  }

  function tweetTime(row) {
    if (row && Number.isFinite(Number(row.created_timestamp))) {
      return new Date(Number(row.created_timestamp) * 1000).toISOString();
    }
    const parsed = row && row.created_at ? new Date(row.created_at) : null;
    return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null;
  }

  function keepTweet(item, loose) {
    if (!item.title || !item.url || !/\/status\//i.test(item.url)) return false;
    if (/^aleohq$/i.test(item.handle)) return true;
    if (talksAboutAleo(item.title, loose)) return true;
    if (/^(provablehq|1howardwu)$/i.test(item.handle) && majorImpact(item.title)) return true;
    return false;
  }

  function parseFx(payload, loose) {
    const rows = (payload && payload.results) || [];
    return rows.map((row) => {
      const handle = row && row.author && row.author.screen_name ? row.author.screen_name : "";
      const url = safeUrl(row.url || (handle && row.id ? "https://x.com/" + handle + "/status/" + row.id : ""));
      const full = decode(row.text || row.raw_text || "");
      return {
        id: url || full,
        title: full,
        url,
        source: handle ? "@" + handle : "X",
        kind: "tweet",
        at: tweetTime(row),
        handle,
        impact: majorImpact(full)
      };
    }).filter((item) => keepTweet(item, loose)).map((item) => {
      item.title = item.title.slice(0, 280);
      delete item.handle;
      return item;
    });
  }

  async function loadFxAccount(handle) {
    const data = await getJson("https://api.fxtwitter.com/2/profile/" + encodeURIComponent(handle) + "/statuses");
    if (!data || data.code !== 200) throw new Error("No timeline");
    const userAdded = watchList().accounts.some((name) => name.toLowerCase() === String(handle).toLowerCase());
    const loose = userAdded || /^(aleohq|provablehq|1howardwu|kylezink|alcove_wallet)$/i.test(handle);
    return parseFx(data, loose);
  }

  async function loadFxSearch(query) {
    const data = await getJson("https://api.fxtwitter.com/2/search?q=" + encodeURIComponent(query) + "&feed=latest&count=30");
    if (!data || data.code !== 200) throw new Error("Search unavailable");
    return parseFx(data, false);
  }

  const WATCH_POSTS = [
    ["Tonvip1102", "2134565686810927559"],
    ["cryptoissimple", "2134560320605552984"],
    ["BoogerFliker909", "2134427199826735363"],
    ["SummyXBT", "2134408685921415317"],
    ["IAlasmawi", "2134338183005692407"],
    ["SvmanagedServc", "2134312396021981679"],
    ["AG_Alerts", "2134266276377776262"],
    ["WhisprNews", "2133935914489463136"],
    ["YsmmWeb3", "2133004350104764812"],
    ["mvteuszi", "2132794123723935957"],
    ["yapatap", "2132208355489837557"],
    ["XRPdunce", "2132189836723277991"],
    ["LYMPCRYPTO", "2131858524896362905"],
    ["ArisAsymAlphaX", "2131302440204935420"],
    ["__spekulator__", "2131056105488859541"],
    ["fuckeverycrypto", "2130872271774318767"],
    ["Nick_Myhaylov", "2130684161585246464"],
    ["JacobWalkerQ1", "2130484627689357535"],
    ["missyellow8toth", "2130396834367476198"],
    ["LoganBarnesQ6", "2130325116571541555"],
    ["mamudiins", "2130194858979545460"],
    ["nehalzzzz1", "2129841856125280641"],
    ["oisindoher6587", "2128867828254302308"],
    ["blackrue", "2128846382798914042"],
    ["Jkspry75", "2128286566309044235"],
    ["Alien38583", "2128249461956554860"],
    ["SmithThei3", "2128249149481238748"],
    ["IsaiahPowellT5", "2128195274149699926"],
    ["EthanTaylorG7", "2127811992253854132"],
    ["BenjaminUs15", "2127756507571716267"],
    ["Mabub2Abdulaziz", "2127535941468450853"],
    ["daguyoverthere", "2127395859079856516"],
    ["ADAplanktonPLEB", "2126933675237351807"],
    ["CalebRichardsT4", "2126808336603758974"],
    ["DAWResearch", "2126639185834475567"],
    ["MichaelSmithX9", "2126131593794486563"],
    ["ZacharyTaylor39", "2125970842454732830"],
    ["CharlesMooreX1", "2125944202575917322"],
    ["HoneyBearish", "2125930254166270029"],
    ["BASEGEMSLLC", "2125754941360775374"],
    ["AndrewJenkinsT6", "2125750949616431398"],
    ["TravisNolan82", "2125743617340018989"],
    ["ChangqingXue", "2125405358998863994"],
    ["RPosvanc", "2125050820857131216"],
    ["0xWeb3born", "2124937171748732933"],
    ["Mar1986649", "2124901529178218527"]
  ];

  function watchList() {
    const saved = global.ASTStore && ASTStore.watch ? ASTStore.watch() : { accounts: [], posts: [] };
    const posts = WATCH_POSTS.map((row) => ({ handle: row[0], id: row[1] }));
    const seen = {};
    posts.forEach((row) => {
      seen[row.id] = true;
    });
    (saved.posts || []).forEach((row) => {
      if (!row || !row.id || seen[row.id]) return;
      seen[row.id] = true;
      posts.push(row);
    });
    return { accounts: saved.accounts || [], posts };
  }

  function readPostCache() {
    try {
      const raw = localStorage.getItem("ast.watchPostCache");
      const data = raw ? JSON.parse(raw) : null;
      return data && data.items ? data : { at: 0, items: {} };
    } catch (err) {
      return { at: 0, items: {} };
    }
  }

  async function loadWatchPost(handle, id) {
    const cache = readPostCache();
    const cached = cache.items[id];
    if (cached && cached.item && Date.now() - Number(cached.at || 0) < 12 * 3600000) {
      return [cached.item];
    }
    const data = await getJson("https://api.fxtwitter.com/" + encodeURIComponent(handle) + "/status/" + encodeURIComponent(id));
    if (!data || !data.tweet) throw new Error("No post");
    const items = parseFx({ results: [data.tweet] }, false);
    if (items[0]) {
      cache.items[id] = { at: Date.now(), item: items[0] };
      cache.at = Date.now();
      try {
        localStorage.setItem("ast.watchPostCache", JSON.stringify(cache));
      } catch (err) {
        /* Cache is optional. */
      }
    }
    return items;
  }

  async function loadWatchPosts() {
    const items = [];
    const posts = watchList().posts;
    for (let i = 0; i < posts.length; i += 10) {
      const chunk = posts.slice(i, i + 10);
      const tasks = await Promise.allSettled(chunk.map((row) => loadWatchPost(row.handle, row.id)));
      const failed = [];
      tasks.forEach((task, index) => {
        if (task.status === "fulfilled") items.push.apply(items, task.value);
        else failed.push(chunk[index]);
      });
      if (!failed.length) continue;
      const retry = await Promise.allSettled(failed.map((row) => loadWatchPost(row.handle, row.id)));
      retry.forEach((task) => {
        if (task.status === "fulfilled") items.push.apply(items, task.value);
      });
    }
    return items;
  }

  function parseTweets(payload) {
    const rows = (payload && payload.items) || [];
    return rows.map((row) => {
      const title = decode(row.title || "");
      const body = plainText(row.description || row.content || "");
      const text = (body.length > title.length ? body : title).slice(0, 240);
      const url = safeUrl(row.link || row.guid || "");
      const handle = tweetHandle(url);
      const at = row.pubDate ? new Date(String(row.pubDate).replace(" ", "T") + "Z") : null;
      return {
        id: url || text,
        title: text,
        url,
        source: handle ? "@" + handle : "X",
        kind: "tweet",
        at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
        handle,
        impact: majorImpact(text)
      };
    }).filter((item) => {
      if (!item.title || !item.url || !/\/status\//i.test(item.url)) return false;
      if (/^aleohq$/i.test(item.handle)) return true;
      return talksAboutAleo(item.title, true);
    }).map((item) => {
      delete item.handle;
      return item;
    });
  }

  async function loadAccountTweets(handle, allowFeed) {
    try {
      return await loadFxAccount(handle);
    } catch (err) {
      if (!allowFeed) return [];
      return loadTweets(handle);
    }
  }

  async function loadTweets(handle) {
    const feeds = [
      "https://nitter.net/" + handle + "/rss",
      "https://nitter.poast.org/" + handle + "/rss",
      "https://xcancel.com/" + handle + "/rss"
    ];
    let lastError = null;
    for (let i = 0; i < feeds.length; i += 1) {
      try {
        const data = await getJson(feedUrl(feeds[i]));
        if (data && data.status === "ok" && data.items && data.items.length) {
          return parseTweets(data);
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) throw lastError;
    return [];
  }

  async function getText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  }

  async function getJson(url) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function feedUrl(rss) {
    return "https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(rss);
  }

  async function scan() {
    const tasks = await Promise.allSettled([
      getText("https://aleo.org/blog/").then(parseBlog),
      getJson(feedUrl("https://news.google.com/rss/search?q=Aleo+crypto&hl=en-US&gl=US&ceid=US:en")).then((data) => parseFeed(data, "Google News", "market")),
      getJson(feedUrl('https://news.google.com/rss/search?q="Aleo Network" OR zkALEO OR "Aleo blockchain"&hl=en-US&gl=US&ceid=US:en')).then((data) => parseFeed(data, "Google News", "market")),
      getJson(feedUrl("https://cointelegraph.com/rss/tag/aleo")).then((data) => parseFeed(data, "Cointelegraph", "market")),
      loadFxSearch("Aleo OR zkALEO OR $ALEO OR @AleoHQ OR \"Aleo Network\"").catch(() => []),
      loadFxSearch("ALEO (listing OR listed OR delisting OR halt OR unlock OR exploit OR outage OR mainnet)").catch(() => []),
      loadAccountTweets("AleoHQ", true),
      loadAccountTweets("ProvableHQ", true),
      loadAccountTweets("1HowardWu", true),
      loadAccountTweets("kylezink", true),
      loadAccountTweets("alcove_wallet", true),
      loadAccountTweets("coinbase", false),
      loadAccountTweets("CoinbaseAssets", false),
      loadAccountTweets("krakenfx", false),
      loadAccountTweets("krakenlistings", false),
      loadAccountTweets("binance", false),
      loadAccountTweets("WuBlockchain", false),
      loadAccountTweets("tier10k", false),
      loadAccountTweets("WatcherGuru", false),
      loadAccountTweets("Ledger", false),
      loadAccountTweets("circle", false),
      loadWatchPosts()
    ].concat(watchList().accounts.map((handle) => loadAccountTweets(handle, true))));

    const merged = [];
    const seen = {};
    tasks.forEach((task) => {
      if (task.status !== "fulfilled") return;
      task.value.forEach((item) => {
        const key = item.url || item.title;
        const titleKey = item.kind === "tweet" ? "" : String(item.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (seen[key] || (titleKey && seen[titleKey])) return;
        seen[key] = true;
        if (titleKey) seen[titleKey] = true;
        merged.push(item);
      });
    });

    merged.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
    const newest = merged.slice(0, 100);
    const kept = {};
    newest.forEach((item) => {
      kept[item.url || item.title] = true;
    });
    merged.forEach((item) => {
      if (!item.impact || kept[item.url || item.title]) return;
      if (newest.filter((row) => row.impact).length >= 8) return;
      newest.push(item);
      kept[item.url || item.title] = true;
    });
    const items = newest;
    const failed = tasks.filter((task) => task.status !== "fulfilled").length;
    if (!items.length) {
      const cached = readCache();
      if (cached && cached.items && cached.items.length) {
        return { ...cached, stale: true, failed };
      }
      throw new Error("No news");
    }
    const payload = {
      at: new Date().toISOString(),
      items,
      stale: false,
      failed
    };
    writeCache(payload);
    return payload;
  }

  function cached() {
    return readCache();
  }

  function unseenCount(items) {
    const seen = {};
    seenIds().forEach((id) => {
      seen[id] = true;
    });
    return (items || []).filter((item) => !seen[itemId(item)]).length;
  }

  global.ASTNews = {
    scan,
    cached,
    unseenCount,
    markSeen,
    itemId,
    seenIds
  };
})(window);
