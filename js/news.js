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
        at: new Date(match[1] + " 12:00:00").toISOString()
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
        at: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null
      };
    }).filter((item) => item.title && item.url && relevant(item.title));
  }

  async function getText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  }

  async function getJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  function feedUrl(rss) {
    return "https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(rss);
  }

  async function scan() {
    const tasks = await Promise.allSettled([
      getText("https://aleo.org/blog/").then(parseBlog),
      getJson(feedUrl("https://news.google.com/rss/search?q=Aleo+crypto&hl=en-US&gl=US&ceid=US:en")).then((data) => parseFeed(data, "Google News", "market")),
      getJson(feedUrl('https://news.google.com/rss/search?q="Aleo Network" OR zkALEO OR "Aleo blockchain"&hl=en-US&gl=US&ceid=US:en')).then((data) => parseFeed(data, "Google News", "market")),
      getJson(feedUrl("https://cointelegraph.com/rss/tag/aleo")).then((data) => parseFeed(data, "Cointelegraph", "market"))
    ]);

    const merged = [];
    const seen = {};
    tasks.forEach((task) => {
      if (task.status !== "fulfilled") return;
      task.value.forEach((item) => {
        const key = item.url || item.title;
        const titleKey = String(item.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (seen[key] || (titleKey && seen[titleKey])) return;
        seen[key] = true;
        if (titleKey) seen[titleKey] = true;
        merged.push(item);
      });
    });

    merged.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
    const items = merged.slice(0, 30);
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
