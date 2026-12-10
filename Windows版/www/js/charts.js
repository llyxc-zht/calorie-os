/* 轻量 Canvas 图表 */
(function () {
  function css(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v || "").trim() || fallback;
  }

  function fontPx(px) {
    const fs = parseFloat(css("--fs", "1")) || 1;
    return (px * fs).toFixed(1) + "px";
  }

  function ts(date) { return U.parse(date).getTime(); }

  function niceDomain(min, max) {
    if (!isFinite(min) || !isFinite(max)) return [0, 1];
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.14;
    let lo = min - pad;
    let hi = max + pad;
    const span = hi - lo;
    let step = Math.pow(10, Math.floor(Math.log10(span / 4)));
    const err = span / 4 / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    return [lo, hi, step];
  }

  function roundedPath(ctx, pts) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const t = 0.2;
      const c1x = p1.x + (p2.x - p0.x) * t;
      const c1y = p1.y + (p2.y - p0.y) * t;
      const c2x = p2.x - (p3.x - p1.x) * t;
      const c2y = p2.y - (p3.y - p1.y) * t;
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
    }
  }

  function LineChart(canvas, tooltip, opts) {
    const state = { series: [], opts: opts || {}, hover: -1 };
    const ctx = canvas.getContext("2d");
    let raf = null;

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(10, Math.round(rect.width * dpr));
      canvas.height = Math.max(10, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      state.w = rect.width;
      state.h = rect.height;
      draw();
    }

    function points(series) {
      return series.points.filter(function (p) { return isFinite(p.value); }).map(function (p) {
        return { x: ts(p.date), y: p.value, date: p.date, value: p.value };
      });
    }

    function draw() {
      if (!state.w || !state.h) return;
      const W = state.w, H = state.h;
      const padL = 42, padR = 14, padT = 16, padB = 24;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      ctx.clearRect(0, 0, W, H);
      const textColor = css("--muted", "#7f897d");
      const lineColor = css("--line", "rgba(255,255,255,.075)");
      const textMain = css("--text", "#eef2ea");

      const all = [];
      state.series.forEach(function (s) { all.push.apply(all, points(s)); });
      if (!all.length) {
        ctx.fillStyle = textColor;
        ctx.font = fontPx(12) + " " + css("--font", "sans-serif");
        ctx.textAlign = "center";
        ctx.fillText("还没有足够的数据，先记录几天吧", W / 2, H / 2);
        return;
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      all.forEach(function (p) {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      });
      if (maxX === minX) { maxX += 86400000; minX -= 86400000; }
      const dom = niceDomain(minY, maxY);
      const loY = dom[0], hiY = dom[1], stepY = dom[2];

      const X = function (x) { return padL + (x - minX) / (maxX - minX) * plotW; };
      const Y = function (y) { return padT + (hiY - y) / (hiY - loY) * plotH; };

      // 网格
      ctx.font = fontPx(10) + " " + css("--font", "sans-serif");
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let y = loY; y <= hiY + stepY / 2; y += stepY) {
        const yy = Y(y);
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 5]);
        ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = textColor;
        const label = state.opts.decimals ? y.toFixed(state.opts.decimals) : Math.round(y);
        ctx.fillText(label, padL - 9, yy);
      }

      // X 轴标签
      const ticks = 5;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (let i = 0; i < ticks; i++) {
        const t = minX + (maxX - minX) * i / (ticks - 1);
        const d = new Date(t);
        const label = (d.getMonth() + 1) + "/" + d.getDate();
        ctx.fillStyle = textColor;
        ctx.fillText(label, Math.min(W - padR - 12, Math.max(padL + 12, X(t))), H - padB + 8);
      }

      state.series.forEach(function (s) {
        const pts = points(s).map(function (p) { return { x: X(p.x), y: Y(p.y), date: p.date, value: p.value }; });
        if (!pts.length) return;
        const color = s.color || css("--lime", "#d7ff6a");
        if (s.area && pts.length > 1) {
          const grad = ctx.createLinearGradient(0, padT, 0, H - padB);
          grad.addColorStop(0, hexA(color, 0.26));
          grad.addColorStop(1, hexA(color, 0));
          roundedPath(ctx, pts);
          ctx.lineTo(pts[pts.length - 1].x, H - padB);
          ctx.lineTo(pts[0].x, H - padB);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = s.width || 2.2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (s.dash) ctx.setLineDash([5, 5]);
        else ctx.setLineDash([]);
        if (pts.length === 1) {
          ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
        } else {
          roundedPath(ctx, pts);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        if (s.dot !== false && pts.length) {
          const last = pts[pts.length - 1];
          ctx.beginPath(); ctx.arc(last.x, last.y, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = color; ctx.fill();
          ctx.beginPath(); ctx.arc(last.x, last.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = hexA(color, 0.16); ctx.fill();
        }
      });

      // hover
      if (state.hover >= 0 && tooltip) {
        const hv = state.hover;
        const x = padL + hv * plotW;
        ctx.strokeStyle = hexA(textMain, 0.22);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, H - padB); ctx.stroke();
      }
      state.map = { padL: padL, padR: padR, minX: minX, maxX: maxX, W: W, H: H };
    }

    function hexA(color, alpha) {
      color = (color || "").trim();
      if (color.indexOf("rgb") === 0) return color.replace(/rgba?\(([^)]+)\)/, function (m, p) { return "rgba(" + p + "," + alpha + ")"; });
      if (color.charAt(0) === "#") {
        let h = color.slice(1);
        if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
        const num = parseInt(h, 16);
        return "rgba(" + ((num >> 16) & 255) + "," + ((num >> 8) & 255) + "," + (num & 255) + "," + alpha + ")";
      }
      return color;
    }

    function nearest(clientX) {
      if (!state.map) return -1;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const r = (x - state.map.padL) / (state.map.W - state.map.padL - state.map.padR);
      return Math.max(0, Math.min(1, r));
    }

    function onMove(ev) {
      if (!state.map) return;
      const target = ev.touches ? ev.touches[0] : ev;
      const t = nearest(target.clientX);
      const time = state.map.minX + (state.map.maxX - state.map.minX) * t;
      let bestDate = null, bestDiff = Infinity;
      state.series.forEach(function (s) {
        s.points.forEach(function (p) {
          const diff = Math.abs(ts(p.date) - time);
          if (diff < bestDiff) { bestDiff = diff; bestDate = p.date; }
        });
      });
      if (!bestDate) return;
      const rows = [];
      state.series.forEach(function (s) {
        const p = s.points.find(function (x) { return x.date === bestDate; });
        if (p && isFinite(p.value)) rows.push({ label: s.label || "", value: p.value, color: s.color });
      });
      if (!rows.length) return;
      tooltip.innerHTML = "<b>" + U.fmt(bestDate) + " 周" + U.weekday(bestDate) + "</b>" +
        rows.map(function (r) {
          const v = state.opts.decimals ? Number(r.value).toFixed(state.opts.decimals) : Math.round(r.value);
          return '<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:' + (r.color || "#d7ff6a") + ';margin-right:5px"></span>' + r.label + " " + v;
        }).join("<br>");
      tooltip.classList.add("show");
      const px = state.map.padL + t * (state.map.W - state.map.padL - state.map.padR);
      const py = (ev.touches ? ev.touches[0] : ev).clientY - canvas.getBoundingClientRect().top;
      tooltip.style.left = Math.max(70, Math.min(state.map.W - 70, px)) + "px";
      tooltip.style.top = Math.max(20, py - 8) + "px";
      state.hover = t;
      draw();
    }

    function onLeave() {
      state.hover = -1;
      if (tooltip) tooltip.classList.remove("show");
      draw();
    }

    function setData(series, options) {
      state.series = series || [];
      if (options) state.opts = Object.assign(state.opts, options);
      draw();
    }

    const ro = new ResizeObserver(function () { resize(); });
    ro.observe(canvas.parentElement);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("touchmove", onMove, { passive: true });
    canvas.addEventListener("touchend", onLeave);
    resize();

    return { setData: setData, redraw: draw, resize: resize, destroy: function () { ro.disconnect(); } };
  }

  function spark(canvas, values, options) {
    const opts = options || {};
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);
    const vals = (values || []).filter(function (v) { return isFinite(v); });
    if (vals.length < 2) {
      ctx.fillStyle = css("--muted", "#7f897d");
      ctx.font = fontPx(10.5) + " " + css("--font", "sans-serif");
      ctx.textAlign = "center";
      ctx.fillText("记录 2 次以上即可看到趋势", W / 2, H / 2);
      return;
    }
    const min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    const pad = (max - min) * 0.2 || 1;
    const lo = min - pad, hi = max + pad;
    const color = opts.color || css("--lime", "#d7ff6a");
    const pts = vals.map(function (v, i) {
      return { x: 6 + i / (vals.length - 1) * (W - 12), y: 10 + (hi - v) / (hi - lo) * (H - 20), value: v };
    });
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, hexA(color, 0.24));
    grad.addColorStop(1, hexA(color, 0));
    roundedPath(ctx, pts);
    ctx.lineTo(pts[pts.length - 1].x, H);
    ctx.lineTo(pts[0].x, H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    roundedPath(ctx, pts);
    ctx.stroke();
    const last = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(last.x, last.y, 2.8, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.beginPath(); ctx.arc(last.x, last.y, 6, 0, Math.PI * 2); ctx.fillStyle = hexA(color, 0.18); ctx.fill();
  }

  function hexA(color, alpha) {
    color = (color || "").trim();
    if (color.indexOf("rgb") === 0) return color.replace(/rgba?\(([^)]+)\)/, function (m, p) { return "rgba(" + p + "," + alpha + ")"; });
    if (color.charAt(0) === "#") {
      let h = color.slice(1);
      if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
      const num = parseInt(h, 16);
      return "rgba(" + ((num >> 16) & 255) + "," + ((num >> 8) & 255) + "," + (num & 255) + "," + alpha + ")";
    }
    return color;
  }

  window.Charts = { LineChart: LineChart, spark: spark, css: css };
})();
