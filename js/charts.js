(function (global) {
  function drawLine(canvas, series, options) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 320;
    const cssH = canvas.clientHeight || 180;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { l: 46, r: 10, t: 12, b: 28 };
    const w = cssW - pad.l - pad.r;
    const h = cssH - pad.t - pad.b;
    ctx.fillStyle = "#10161e";
    ctx.fillRect(0, 0, cssW, cssH);

    if (!series || series.length < 2) {
      ctx.fillStyle = "#8b9bb0";
      ctx.font = "13px Segoe UI, sans-serif";
      ctx.fillText("Not enough data yet", pad.l, cssH / 2);
      return;
    }

    const xs = series.map((p) => p.t);
    const ys = series.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    if (minY === maxY) {
      minY *= 0.98;
      maxY *= 1.02;
      if (minY === maxY) {
        minY -= 1;
        maxY += 1;
      }
    }
    const xOf = (t) => pad.l + ((t - minX) / (maxX - minX || 1)) * w;
    const yOf = (v) => pad.t + (1 - (v - minY) / (maxY - minY || 1)) * h;

    ctx.strokeStyle = "#243140";
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i += 1) {
      const y = pad.t + (h * i) / 3;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + w, y);
      ctx.stroke();
      const val = maxY - ((maxY - minY) * i) / 3;
      ctx.fillStyle = "#8b9bb0";
      ctx.font = "11px Segoe UI, sans-serif";
      ctx.fillText(options.formatY(val), 4, y + 4);
    }

    ctx.beginPath();
    series.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yOf(p.y);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = options.color || "#2dd4bf";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.lineTo(xOf(series[series.length - 1].t), pad.t + h);
    ctx.lineTo(xOf(series[0].t), pad.t + h);
    ctx.closePath();
    ctx.fillStyle = options.fill || "rgba(45, 212, 191, 0.12)";
    ctx.fill();

    ctx.fillStyle = "#8b9bb0";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.fillText(global.ASTTime.formatDate(minX), pad.l, cssH - 8);
    const endLabel = global.ASTTime.formatDate(maxX);
    ctx.fillText(endLabel, pad.l + w - ctx.measureText(endLabel).width, cssH - 8);
  }

  global.ASTCharts = { drawLine };
})(window);
