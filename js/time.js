(function (global) {
  const TZ = "America/Chicago";

  function parts(date) {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    const map = {};
    for (const p of fmt.formatToParts(date)) {
      if (p.type !== "literal") map[p.type] = p.value;
    }
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: Number(map.hour),
      minute: Number(map.minute),
      second: Number(map.second)
    };
  }

  function formatDateTime(isoOrDate) {
    const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(date) + " CT";
  }

  function formatDate(isoOrDate) {
    const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(date);
  }

  function formatTime(isoOrDate) {
    const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hour: "numeric",
      minute: "2-digit"
    }).format(date) + " CT";
  }

  function toDateInput(isoOrDate) {
    const p = parts(isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate));
    return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
  }

  function toTimeInput(isoOrDate) {
    const p = parts(isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate));
    return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  }

  function zonedLocalToUtc(dateStr, timeStr) {
    const [year, month, day] = dateStr.split("-").map(Number);
    const [hour, minute] = (timeStr || "00:00").split(":").map(Number);
    let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
    for (let i = 0; i < 4; i += 1) {
      const got = parts(new Date(utc));
      const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
      const actual = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, got.second);
      utc += wanted - actual;
    }
    return new Date(utc).toISOString();
  }

  function addDays(date, days) {
    return new Date(date.getTime() + days * 86400000);
  }

  global.ASTTime = {
    TZ,
    parts,
    formatDateTime,
    formatDate,
    formatTime,
    toDateInput,
    toTimeInput,
    zonedLocalToUtc,
    addDays
  };
})(window);
