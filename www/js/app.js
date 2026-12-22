/* 热量管家 · 主应用 */
(function () {
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  const state = Store.init();
  const ui = { tab: "today", date: U.today(), metric: "weight", sheet: null, charts: [], onboard: null };
  const APP_VERSION = "1.1.2";
  const ACT = { 1.2: "久坐少动", 1.35: "轻度活动", 1.5: "中度活动", 1.65: "高强度" };

  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ic(name, cls) { return '<svg class="ic ' + (cls || "") + '"><use href="#i-' + name + '"/></svg>'; }
  function n(v) { const x = Number(v); return isFinite(x) ? x : 0; }
  function kfmt(v) { return Math.round(n(v)).toLocaleString("zh-CN"); }
  function one(v) { return (Math.round(n(v) * 10) / 10).toFixed(1); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function toast(msg, type) {
    const root = $("#toast-root");
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.innerHTML = ic(type === "error" ? "info" : "check") + "<span>" + esc(msg) + "</span>";
    root.appendChild(el);
    setTimeout(function () { el.style.opacity = "0"; el.style.transition = "opacity .25s"; }, 2600);
    setTimeout(function () { el.remove(); }, 2900);
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.settings.theme === "light" ? "light" : "dark";
    const use = $(".top-actions [data-act='toggle-theme'] use");
    if (use) use.setAttribute("href", state.settings.theme === "light" ? "#i-moon" : "#i-sun");
  }

  function applyFontScale() {
    const scale = clamp(Number(state.settings.fontScale) || 1, 0.85, 1.25);
    document.documentElement.style.setProperty("--fs", scale);
  }

  function mealIcon(m) {
    return { breakfast: "sun", lunch: "utensils", dinner: "moon", snack: "heart" }[m] || "utensils";
  }
  function mealName(m) { return MEAL_NAMES[m] || m; }
  function mealKcal(date, m) { const d = state.logs[date]; return d ? Store.mealKcal(d, m) : 0; }
  function dayData(date) { return state.logs[date] || Store.emptyDay(); }

  function greet() {
    const h = new Date().getHours();
    if (h < 5) return "夜深了";
    if (h < 11) return "早上好";
    if (h < 14) return "中午好";
    if (h < 18) return "下午好";
    return "晚上好";
  }

  function bodySeries(metric, days) {
    const out = [];
    const total = days || 90;
    for (let i = total - 1; i >= 0; i--) {
      const dt = U.add(U.today(), -i);
      const d = state.logs[dt];
      if (!d) continue;
      const v = metric === "bf" ? d.bodyFat : d.weight;
      if (v !== null && v !== undefined && v !== "") out.push({ date: dt, value: n(v) });
    }
    return out;
  }

  function valueDaysAgo(metric, days) {
    for (let i = days; i <= days + 5; i++) {
      const d = state.logs[U.add(U.today(), -i)];
      if (d) {
        const v = metric === "bf" ? d.bodyFat : d.weight;
        if (v !== null && v !== undefined && v !== "") return n(v);
      }
    }
    return null;
  }

  function calc(date) {
    const t = Nutrition.targets(state.profile, date);
    const d = dayData(date);
    const intake = Store.intake(d);
    const exercise = Store.burn(d);
    const allowance = t.targetIntake + exercise;
    const cheatMeals = Array.isArray(d.cheatMeals) ? d.cheatMeals.slice() : [];
    return {
      t: t, intake: intake, exercise: exercise, allowance: allowance,
      remaining: allowance - intake,
      deficit: t.tdee + exercise - intake,
      cheatDay: cheatMeals.length > 0,
      cheatMeals: cheatMeals,
      p: (function () { let s = 0; MEALS.forEach(function (m) { (d.meals[m] || []).forEach(function (it) { s += n(it.p); }); }); return s; })(),
      f: (function () { let s = 0; MEALS.forEach(function (m) { (d.meals[m] || []).forEach(function (it) { s += n(it.f); }); }); return s; })(),
      c: (function () { let s = 0; MEALS.forEach(function (m) { (d.meals[m] || []).forEach(function (it) { s += n(it.c); }); }); return s; })(),
      sodium: (function () { let s = 0; MEALS.forEach(function (m) { (d.meals[m] || []).forEach(function (it) { s += Nutrition.itemSodium(it); }); }); return s; })()
    };
  }

  function cheatBanner(c) {
    const names = (c.cheatMeals || []).map(mealName).join("、");
    return '<div class="cheat-banner fade-up">' + ic("flag") +
      '<div><b>放纵日</b><span>' + esc(names || "已设置") + ' 已设为放纵餐 · 当天不参与缺口、平均摄入和体脂预测</span></div>' +
      '<button class="btn sm" data-act="open-cheat">调整</button></div>';
  }

  function rangeRemainText(consumed, range, unit, decimals) {
    const cur = n(consumed), lo = n(range && range.min), hi = n(range && range.max);
    const fmt = function (v) { return decimals ? one(v) : kfmt(v); };
    if (cur < lo) return "还需 " + fmt(lo - cur) + unit;
    if (cur > hi) return "超 " + fmt(cur - hi) + unit;
    return "余 " + fmt(hi - cur) + unit;
  }

  function rangeRemainClass(consumed, range) {
    const cur = n(consumed), lo = n(range && range.min), hi = n(range && range.max);
    return cur < lo ? "need" : cur > hi ? "over" : "";
  }

  function adviceContext() {
    const date = U.today();
    const c = calc(date);
    const t = c.t;
    const body = Nutrition.currentBody();
    return {
      date: date,
      hour: new Date().getHours(),
      consumed: {
        kcal: Math.round(c.intake),
        protein: +c.p.toFixed(1),
        fat: +c.f.toFixed(1),
        carbs: +c.c.toFixed(1),
        sodium: Math.round(c.sodium)
      },
      targets: {
        kcal: t.targetIntake,
        protein: t.proteinMax,
        fat: t.fatMax,
        carbs: t.carbsMax,
        sodium: t.sodiumMax
      },
      ranges: {
        protein: { min: t.proteinMin, max: t.proteinMax },
        fat: { min: t.fatMin, max: t.fatMax },
        carbs: { min: t.carbsMin, max: t.carbsMax },
        sodium: { min: t.sodiumMin, max: t.sodiumMax }
      },
      allowance: Math.round(c.allowance),
      remaining: {
        kcal: Math.round(c.remaining),
        protein: +(t.proteinMax - c.p).toFixed(1),
        fat: +(t.fatMax - c.f).toFixed(1),
        carbs: +(t.carbsMax - c.c).toFixed(1),
        sodium: t.sodiumMax - Math.round(c.sodium)
      },
      exerciseKcal: Math.round(c.exercise),
      plannedDeficit: t.plannedDeficit,
      goal: { rateWeeklyKg: state.profile.goalRate, targetBodyFat: state.profile.targetBodyFat },
      body: { weightKg: body.weight, bodyFatPct: body.bodyFat }
    };
  }

  /* ================= 今日 ================= */
  function viewToday() {
    const c = calc(ui.date);
    const advCtx = adviceContext();
    const advStats = [
      { t: "热量 " + (advCtx.remaining.kcal < 0 ? "已超 " + kfmt(-advCtx.remaining.kcal) : "剩 " + kfmt(advCtx.remaining.kcal)) + " kcal", cls: advCtx.remaining.kcal < 0 ? "over" : "" },
      { t: "碳水 " + rangeRemainText(advCtx.consumed.carbs, advCtx.ranges.carbs, "g", true), cls: rangeRemainClass(advCtx.consumed.carbs, advCtx.ranges.carbs) },
      { t: "蛋白 " + rangeRemainText(advCtx.consumed.protein, advCtx.ranges.protein, "g", true), cls: rangeRemainClass(advCtx.consumed.protein, advCtx.ranges.protein) },
      { t: "脂肪 " + rangeRemainText(advCtx.consumed.fat, advCtx.ranges.fat, "g", true), cls: rangeRemainClass(advCtx.consumed.fat, advCtx.ranges.fat) }
    ];
    const intakePct = c.allowance > 0 ? Math.round(c.intake / c.allowance * 100) : 0;
    const body = Nutrition.currentBody();
    const fc = Nutrition.forecast(120);
    const act = Nutrition.activityEstimate(28);
    const dayAct = state.logs[ui.date] || {};
    const daySteps = n(dayAct.steps);
    const dayWatch = n(dayAct.watchKcal);
    const over = c.remaining < 0;
    const pct = clamp(c.intake / Math.max(1, c.allowance), 0, 1);
    const ringPct = c.cheatDay ? 1 : pct;
    const C = 2 * Math.PI * 118;
    const bf4 = fc.series[Math.min(28, fc.series.length - 1)];
    const eta = fc.eta;
    const etaWeeks = eta ? Math.max(0, Math.round(U.diff(U.today(), eta.date) / 7)) : null;

    const macro = [
      { k: "蛋白质", v: c.p, min: c.t.proteinMin, max: c.t.proteinMax, cls: "p", color: "var(--mint)", unit: "g" },
      { k: "脂肪", v: c.f, min: c.t.fatMin, max: c.t.fatMax, cls: "f", color: "var(--amber)", unit: "g" },
      { k: "碳水", v: c.c, min: c.t.carbsMin, max: c.t.carbsMax, cls: "c", color: "var(--blue)", unit: "g" },
      { k: "钠", v: c.sodium, min: c.t.sodiumMin, max: c.t.sodiumMax, cls: "na", color: "var(--coral)", unit: "mg" }
    ];

    const meals = MEALS.map(function (m) {
      const items = dayData(ui.date).meals[m] || [];
      const kc = items.reduce(function (a, it) { return a + n(it.kcal); }, 0);
      const names = items.map(function (it) { return it.name; }).join(" · ");
      const cheat = Store.isCheatMeal(dayData(ui.date), m);
      return '' +
        '<div class="meal-row ' + m.charAt(0) + (cheat ? " cheat" : "") + '">' +
          '<div class="meal-ico">' + ic(mealIcon(m)) + '</div>' +
          '<div class="meal-main">' +
            '<div class="t"><b>' + mealName(m) + '</b>' + (cheat ? '<span class="cheat-mini">' + ic("flag") + '放纵餐</span>' : '<span>' + (items.length ? items.length + " 项" : "未记录") + '</span>') + '</div>' +
            '<div class="d">' + (cheat ? (names ? "放纵餐 · " + names : "这顿不记录 · 点右侧 × 可取消") : (names || "点右侧 + 添加食物")) + '</div>' +
          '</div>' +
          (cheat
            ? '<div class="meal-kcal cheat-kcal">放纵</div><button class="meal-add cheat-cancel" data-act="toggle-cheat" data-meal="' + m + '" aria-label="取消放纵餐" title="取消放纵餐">' + ic("x") + '</button>'
            : '<div class="meal-kcal">' + (kc ? kfmt(kc) : "—") + (kc ? '<small> kcal</small>' : "") + '</div><button class="meal-add" data-act="open-add-food" data-meal="' + m + '" aria-label="添加">' + ic("plus") + '</button>') +
        '</div>';
    }).join("");

    const trains = (dayData(ui.date).exercises || []);
    const trainHtml = trains.length ? trains.map(function (e) {
      return '<div class="train-item"><div class="ti">' + ic(e.type && e.type.indexOf("力量") >= 0 ? "dumbbell" : "zap") + '</div>' +
        '<div class="tm"><b>' + esc(e.name || e.type || "训练") + '</b><span>' + (e.minutes ? e.minutes + " 分钟 · " : "") + (e.source === "ai" ? "截图识别" : "手动记录") + '</span></div>' +
        '<div class="tk">−' + kfmt(e.kcal) + ' kcal</div></div>';
    }).join("") : '<div class="empty-train">还没有训练记录<br>上传手表/健身 App 截图自动计算消耗</div>';

    const insights = [];
    if (c.cheatDay) {
      const cheatInsightNames = (c.cheatMeals || []).map(mealName).join("、");
      insights.push({ i: "flag", t: "今天是放纵日（" + esc(cheatInsightNames) + "）。享受美食就好，这一天不计入缺口、平均摄入和体脂预测；明天正常记录即可，不需要补偿性节食。" });
    } else if (c.intake === 0) {
      insights.push({ i: "utensils", t: "今天还没有记录饮食。先记下第一餐，缺口数据才有意义。" });
    } else {
      if (c.p < c.t.proteinMin) insights.push({ i: "zap", t: "蛋白质距最低还差 <b>" + Math.round(c.t.proteinMin - c.p) + "g</b>（最低 " + c.t.proteinMin + "g），可以补一份鸡胸、鸡蛋或无糖酸奶。" });
      else if (c.p > c.t.proteinMax) insights.push({ i: "info", t: "蛋白质超过上限 <b>" + Math.round(c.p - c.t.proteinMax) + "g</b>，通常不必紧张，注意总热量即可。" });
      if (c.deficit < 100) insights.push({ i: "flame", t: "今天缺口偏小。晚餐少一点主食，或散步 30 分钟即可补上。" });
      else if (c.deficit > Math.max(900, c.t.plannedDeficit * 1.6)) insights.push({ i: "info", t: "缺口偏大（<b>" + kfmt(c.deficit) + " kcal</b>），长期容易掉肌肉，建议适当增加整体摄入；如果蛋白质还没到最低，优先补蛋白。" });
      if (c.intake > c.allowance + 250) insights.push({ i: "info", t: "今天摄入超出预算 <b>" + kfmt(c.intake - c.allowance) + " kcal</b>，明天回到节奏即可，不必补偿性节食。" });
      if (!insights.length) {
        const rangeOk = [
          [c.p, c.t.proteinMin, c.t.proteinMax],
          [c.f, c.t.fatMin, c.t.fatMax],
          [c.c, c.t.carbsMin, c.t.carbsMax],
          [c.sodium, c.t.sodiumMin, c.t.sodiumMax]
        ].every(function (x) { return x[0] >= x[1] && x[0] <= x[2]; });
        insights.push({ i: "check", t: rangeOk ? "碳蛋脂和钠都在范围内，缺口也在计划内，继续保持。" : "缺口在计划内，碳蛋脂和钠的范围状态见首页进度条。" });
      }
    }
    if (!body.date) insights.push({ i: "scale", t: "还没有体重/体脂记录。建议每周固定 2–3 次晨起空腹测量，预测会更准。" });

    return '' +
    '<div class="greeting fade-up">' +
      '<div><h1>' + greet() + '，' + esc(state.profile.name || "朋友") + '</h1>' +
        '<p>' + U.fmt(ui.date, true) + ' · 周' + U.weekday(ui.date) + ' · ' + (c.cheatDay ? "放纵日 · 今天不计算缺口" : (c.remaining >= 0 ? "还可摄入 " + kfmt(c.remaining) + " kcal" : "已超出 " + kfmt(-c.remaining) + " kcal")) + '</p></div>' +
      '<div class="streak-pill">' + ic("flame") + '连续记录 ' + Store.streak() + ' 天</div>' +
    '</div>' +

    (c.cheatDay ? cheatBanner(c) : '') +
    '<div class="card hero fade-up">' +
      '<div class="ring-wrap">' +
        '<svg viewBox="0 0 268 268">' +
          '<defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">' +
            (c.cheatDay ? '<stop offset="0" stop-color="#ffc46b"/><stop offset="1" stop-color="#ff8b7b"/>' : (over ? '<stop offset="0" stop-color="#ff8b7b"/><stop offset="1" stop-color="#ffc46b"/>' : '<stop offset="0" stop-color="#d7ff6a"/><stop offset="1" stop-color="#77e2b4"/>')) +
          '</linearGradient></defs>' +
          '<circle class="ring-track" cx="134" cy="134" r="118"/>' +
          '<circle class="ring-bar" cx="134" cy="134" r="118" stroke="url(#ringGrad)" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - ringPct)).toFixed(1) + '"/>' +
        '</svg>' +
        (c.cheatDay
          ? '<div class="ring-center ring-cheat"><div class="rc-flag">' + ic("flag") + '</div><div class="rc-title">放纵日</div><div class="rc-sub">今天不计算缺口</div><div class="rc-meta">不参与平均摄入与预测</div><div class="rc-recorded">已记录 <b>' + kfmt(c.intake) + '</b> kcal</div></div>'
          : '<div class="ring-center">' +
              '<div class="ring-allow"><span>可摄入</span><b>' + kfmt(c.allowance) + '</b><em>kcal</em></div>' +
              '<div class="ring-intake"><span>已摄入</span><b>' + kfmt(c.intake) + '</b><em>kcal</em></div>' +
              '<div class="ring-target">目标缺口 ' + kfmt(c.t.plannedDeficit) + ' kcal</div>' +
              '<div class="ring-pct' + (intakePct > 100 ? ' over' : '') + '">已摄入 ' + intakePct + '%</div>' +
            '</div>') +
      '</div>' +
      '<div class="hero-stats">' +
        '<div class="macro-list">' +
          macro.map(function (x) {
            const st = Nutrition.rangeStatus(x.v, x.min, x.max);
            const scale = Math.max(n(x.max) * 1.15, n(x.v) * 1.05, 1);
            const minPct = clamp(n(x.min) / scale * 100, 0, 100);
            const maxPct = clamp(n(x.max) / scale * 100, 0, 100);
            const fillPct = clamp(n(x.v) / scale * 100, 0, 100);
            return '<div class="macro-row ' + st.key + '"><div class="top"><div class="name"><i style="background:' + x.color + '"></i>' + x.k + '</div>' +
              '<div class="val"><b>' + kfmt(x.v) + '</b> / <span class="range-text">' + kfmt(x.min) + '–' + kfmt(x.max) + '</span> ' + (x.unit || "g") +
              ' <span class="macro-state ' + st.key + '">' + st.label + '</span></div></div>' +
              '<div class="macro-bar ' + x.cls + ' range-bar"><span class="mb-range" style="left:' + minPct.toFixed(1) + '%;width:' + Math.max(0, maxPct - minPct).toFixed(1) + '%"></span><i class="mb-fill" style="width:' + fillPct.toFixed(1) + '%"></i></div></div>';
          }).join("") +
        '</div>' +
        '<div class="hero-kpis">' +
          '<div class="kpi"><div class="k">' + ic("flame") + '总消耗</div><div class="v">' + kfmt(c.t.tdee + c.exercise) + '<small>kcal</small></div></div>' +
          '<div class="kpi"><div class="k">' + ic("dumbbell") + '训练</div><div class="v">' + kfmt(c.exercise) + '<small>kcal</small></div></div>' +
          '<div class="kpi"><div class="k">' + ic(c.cheatDay ? "flag" : "target") + (c.cheatDay ? '放纵日' : '计划缺口') + '</div><div class="v">' + (c.cheatDay ? "不计" : kfmt(c.t.plannedDeficit) + '<small>kcal</small>') + '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="quick-row fade-up">' +
      '<button class="quick-btn" data-act="quick-photo"><div class="qic">' + ic("camera") + '</div><div class="qt"><b>拍照记一餐</b><span>AI 识别食物与份量</span></div></button>' +
      '<button class="quick-btn" data-act="quick-text"><div class="qic">' + ic("text") + '</div><div class="qt"><b>文字记一餐</b><span>告诉我你吃了什么</span></div></button>' +
      '<button class="quick-btn" data-act="open-weight"><div class="qic">' + ic("scale") + '</div><div class="qt"><b>记体重体脂</b><span>更新身体数据</span></div></button>' +
      '<button class="quick-btn" data-act="open-add-exercise"><div class="qic">' + ic("dumbbell") + '</div><div class="qt"><b>上传训练截图</b><span>换算消耗热量</span></div></button>' +
    '</div>' +

    '<button class="advice-cta fade-up" data-act="open-advice">' +
      '<div class="advice-cta-icon">' + ic("sparkles") + '</div>' +
      '<div class="advice-cta-main"><b>问问能不能吃</b><span>结合今天的碳蛋脂和钠范围，帮你判断现在适不适合吃</span>' +
        '<div class="advice-cta-stats">' +
          advStats.map(function (x) { return '<span' + (x.cls ? ' class="' + x.cls + '"' : '') + '>' + x.t + '</span>'; }).join("") +
        '</div>' +
      '</div>' +
      '<span class="advice-cta-go">问一问' + ic("right") + '</span>' +
    '</button>' +

    '<div class="dash-grid fade-up">' +
      '<div class="dash-col">' +
        '<div class="card"><div class="card-head"><div class="card-title">' + ic("utensils") + '今日饮食</div>' +
          '<div style="display:flex;align-items:center;gap:4px">' +
            '<span class="card-sub">' + (c.cheatDay ? "放纵日" : (c.intake ? kfmt(c.intake) + " kcal" : "等待记录")) + '</span>' +
            '<button class="link-btn cheat-link' + (c.cheatDay ? " active" : "") + '" data-act="open-cheat">' + ic("flag") + (c.cheatDay ? "调整" : "放纵餐") + '</button>' +
          '</div></div>' +
          '<div class="meal-list">' + meals + '</div></div>' +
        '<div class="card"><div class="card-head"><div class="card-title">' + ic("sparkles") + '今日建议</div><span class="card-sub">' + (c.cheatDay ? "放纵日" : "基于你的目标") + '</span></div>' +
          '<div class="insight">' + insights.slice(0, 3).map(function (x) {
            return '<div class="insight-item"><div class="ii">' + ic(x.i) + '</div><p>' + x.t + '</p></div>';
          }).join("") + '</div></div>' +
      '</div>' +
      '<div class="dash-col">' +
        '<div class="card body-card"><div class="card-head"><div class="card-title">' + ic("scale") + '身体变化</div>' +
          '<button class="link-btn" data-act="open-weight">记录' + ic("right") + '</button></div>' +
          '<div class="big"><div class="body-num num">' + one(body.weight) + '<small>kg</small></div>' +
            '<div class="body-side"><div class="trend-pill ' + (weightTrend() > 0 ? "up" : "") + '">' + ic(weightTrend() > 0 ? "arrow-up" : "arrow-down") +
              (weightTrend() === null ? "暂无趋势" : Math.abs(weightTrend()).toFixed(1) + " kg / 7天") + '</div>' +
              '<div class="tiny muted">体脂 <b style="color:var(--text)">' + one(body.bodyFat) + '%</b> · ' + (body.date ? U.fmt(body.date) : "未记录") + '</div></div></div>' +
          '<canvas class="spark" id="spark-weight"></canvas>' +
          '<div class="forecast-line"><div class="fl">按当前节奏，4 周后体脂</div><div class="fr"><b>' + one(bf4.bf) + '%</b> ' +
            (etaWeeks !== null ? '· 目标约 ' + etaWeeks + ' 周' : '') + '</div></div>' +
        '</div>' +
        '<div class="card"><div class="card-head"><div class="card-title">' + ic("dumbbell") + '训练消耗</div>' +
          '<button class="link-btn" data-act="open-add-exercise">添加' + ic("plus") + '</button></div>' +
          '<div class="train-list">' + trainHtml + '</div>' +
          '<div class="forecast-line"><div class="fl">今日训练抵扣</div><div class="fr">+' + kfmt(c.exercise) + ' kcal</div></div>' +
        '</div>' +
        '<div class="card"><div class="card-head"><div class="card-title">' + ic("zap") + '活动 / 手表</div>' +
          '<button class="link-btn" data-act="open-activity">记录' + ic("plus") + '</button></div>' +
          '<div style="display:flex;gap:20px;align-items:flex-end">' +
            '<div><div class="tiny muted">步数</div><div class="body-num num" style="font-size:calc(29px * var(--fs))">' + (daySteps ? kfmt(daySteps) : "—") + '<small>步</small></div></div>' +
            '<div><div class="tiny muted">手表热量</div><div class="body-num num" style="font-size:calc(29px * var(--fs))">' + (dayWatch ? kfmt(dayWatch) : "—") + '<small>kcal</small></div></div>' +
          '</div>' +
          '<div class="forecast-line"><div class="fl">最近 28 天等效活动系数</div><div class="fr">' +
            (act ? '<b>×' + act.factor.toFixed(2) + '</b> · ' + act.days + ' 天数据' : '<span class="muted">记录 3 天后再评估</span>') +
          '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function weightTrend() {
    const latest = Nutrition.currentBody();
    const prev = valueDaysAgo("weight", 7);
    if (!prev || !latest.weight) return null;
    return latest.weight - prev;
  }

  /* ================= 饮食记录 ================= */
  function viewDiary() {
    const c = calc(ui.date);
    const pState = Nutrition.rangeStatus(c.p, c.t.proteinMin, c.t.proteinMax);
    const body = state.logs[ui.date] || {};
    const days = [];
    for (let i = 3; i >= -3; i--) {
      const dt = U.add(ui.date, -i);
      if (dt > U.today()) continue;
      days.push(dt);
    }
    const strip = days.map(function (dt) {
      const has = Store.logged(dt);
      return '<button class="day-pill ' + (dt === ui.date ? "active" : "") + ' ' + (has ? "has-log" : "") + ' ' + (dt === U.today() ? "today" : "") + '" data-act="select-day" data-date="' + dt + '">' +
        '<div class="w">周' + U.weekday(dt) + '</div><div class="d">' + U.parse(dt).getDate() + '</div><div class="dot"></div></button>';
    }).join("");

    const mealCards = MEALS.map(function (m) {
      const items = dayData(ui.date).meals[m] || [];
      const kc = items.reduce(function (a, it) { return a + n(it.kcal); }, 0);
      const cheat = Store.isCheatMeal(dayData(ui.date), m);
      return '<div class="card diary-meal' + (cheat ? " cheat" : "") + '">' +
        '<div class="diary-meal-head"><div class="meal-ico">' + ic(mealIcon(m)) + '</div>' +
          '<div class="dm"><b>' + mealName(m) + (cheat ? ' <span class="cheat-mini">' + ic("flag") + '放纵餐</span>' : '') + '</b><span>' + (cheat ? (items.length ? items.length + " 项记录保留 · 不参与当天统计" : "这顿不记录") : (items.length ? items.length + " 项 · " + Math.round(items.reduce(function (a, it) { return a + n(it.grams); }, 0)) + " g" : "还没有记录")) + '</span></div>' +
          '<div class="kcal num">' + (cheat ? '<span class="cheat-text">放纵</span>' : (kc ? kfmt(kc) + ' <small class="muted">kcal</small>' : '')) + '</div>' +
          (cheat
            ? '<button class="meal-add cheat-cancel" data-act="toggle-cheat" data-meal="' + m + '" title="取消放纵餐" aria-label="取消放纵餐">' + ic("x") + '</button>'
            : '<button class="meal-add" data-act="open-add-food" data-meal="' + m + '">' + ic("plus") + '</button>') + '</div>' +
        (items.length ? '<div class="item-list' + (cheat ? " cheat-items" : "") + '">' + items.map(function (it) {
          return '<div class="food-item" data-act="edit-item" data-meal="' + m + '" data-id="' + it.id + '">' +
            '<div class="food-thumb">' + (it.photoId ? '<img data-photo="' + it.photoId + '" style="display:none" alt="">' : '') + ic("utensils") + '</div>' +
            '<div class="food-main"><div class="n">' + esc(it.name) + (it.source === "ai" ? ' <span class="badge lime">AI</span>' : '') + '</div>' +
              '<div class="s">' + Math.round(n(it.grams)) + 'g · 蛋白 ' + one(it.p) + ' · 脂肪 ' + one(it.f) + ' · 碳水 ' + one(it.c) + '</div></div>' +
            '<div class="food-kcal">' + kfmt(it.kcal) + '<span>kcal</span></div>' +
            '<button class="ri-del" data-act="del-item" data-meal="' + m + '" data-id="' + it.id + '">' + ic("trash") + '</button>' +
          '</div>';
        }).join("") + '</div>' : '') +
      '</div>';
    }).join("");

    const trains = body.exercises || [];
    const trainHtml = trains.length ? trains.map(function (e) {
      return '<div class="train-item"><div class="ti">' + ic("dumbbell") + '</div>' +
        '<div class="tm"><b>' + esc(e.name || e.type) + '</b><span>' + (e.minutes ? e.minutes + " 分钟 · " : "") + (e.source === "ai" ? "截图识别" : "手动") + '</span></div>' +
        '<div class="tk">−' + kfmt(e.kcal) + '</div>' +
        '<button class="ri-del" data-act="del-exercise" data-id="' + e.id + '">' + ic("trash") + '</button></div>';
    }).join("") : '<div class="empty-train">还没有训练记录</div>';

    return '<div class="page-head fade-up"><div><h1>饮食记录</h1><p>' + U.fmt(ui.date, true) + ' · 周' + U.weekday(ui.date) + ' · ' + (c.cheatDay ? "放纵日 · 不计算缺口" : "每一口都算数") + '</p></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="open-weight">' + ic("scale") + '身体数据</button>' +
      '<button class="btn sm" data-act="open-cheat">' + ic("flag") + '放纵餐</button>' +
      '<button class="btn sm primary" data-act="open-add-food" data-meal="' + guessMeal() + '">' + ic("plus") + '记一餐</button></div></div>' +
      '<div class="date-strip">' + strip + '</div>' +
      (c.cheatDay ? cheatBanner(c) : '') +
      '<div class="diary-summary">' +
        '<div class="sum-cell"><div class="k">' + (c.cheatDay ? "已记录摄入" : "摄入") + '</div><div class="v">' + kfmt(c.intake) + ' <small>kcal</small></div></div>' +
        '<div class="sum-cell"><div class="k">总消耗</div><div class="v">' + kfmt(c.t.tdee + c.exercise) + ' <small>kcal</small></div></div>' +
        (c.cheatDay
          ? '<div class="sum-cell cheat-cell"><div class="k">放纵日</div><div class="v">不计缺口</div></div>'
          : '<div class="sum-cell ' + (c.deficit >= 0 ? "lime" : "coral") + '"><div class="k">' + (c.deficit >= 0 ? "热量缺口" : "热量盈余") + '</div><div class="v">' + kfmt(Math.abs(c.deficit)) + ' <small>kcal</small></div></div>') +
        '<div class="sum-cell"><div class="k">蛋白质 <span class="macro-state ' + pState.key + '">' + pState.label + '</span></div><div class="v">' + Math.round(c.p) + ' <small>/ ' + kfmt(c.t.proteinMin) + '–' + kfmt(c.t.proteinMax) + ' g</small></div></div>' +
      '</div>' +
      '<div class="diary-layout"><div>' + mealCards + '</div>' +
        '<div class="diary-right">' +
          '<div class="card"><div class="card-head"><div class="card-title">' + ic("scale") + '当天身体数据</div>' +
            '<button class="link-btn" data-act="open-weight">编辑' + ic("pencil") + '</button></div>' +
            '<div style="display:flex;gap:18px;align-items:flex-end"><div><div class="tiny muted">体重</div><div class="body-num num" style="font-size:calc(30px * var(--fs))">' + (body.weight ? one(body.weight) : "—") + '<small>kg</small></div></div>' +
            '<div><div class="tiny muted">体脂</div><div class="body-num num" style="font-size:calc(30px * var(--fs))">' + (body.bodyFat ? one(body.bodyFat) : "—") + '<small>%</small></div></div></div>' +
          '</div>' +
          '<div class="card"><div class="card-head"><div class="card-title">' + ic("dumbbell") + '训练</div>' +
            '<button class="link-btn" data-act="open-add-exercise">添加' + ic("plus") + '</button></div>' +
            '<div class="train-list">' + trainHtml + '</div></div>' +
          '<div class="card"><div class="card-head"><div class="card-title">' + ic("info") + '小提示</div></div>' +
            '<p class="small muted" style="margin:0;line-height:1.7">体重受水分、盐分和糖原影响，单日波动 1–2kg 很正常。看 7 天平均值更可靠；体脂率建议固定在晨起空腹、同一台体脂秤上测量。</p></div>' +
        '</div>' +
      '</div>';
  }

  function guessMeal() {
    const h = new Date().getHours();
    if (h < 10) return "breakfast";
    if (h < 15) return "lunch";
    if (h < 21) return "dinner";
    return "snack";
  }

  /* ================= 趋势 ================= */
  function viewTrends() {
    const body = Nutrition.currentBody();
    const fc = Nutrition.forecast(120);
    const isKcal = ui.metric === "kcal";
    const metricKey = ui.metric === "bf" ? "bf" : "weight";
    const hist = isKcal ? [] : bodySeries(metricKey, 90);
    const forecastPts = fc.series.filter(function (p, i) { return i > 0 && i % 2 === 0; }).map(function (p) {
      return { date: p.date, value: isKcal ? p.deficit : (ui.metric === "bf" ? p.bf : p.weight) };
    });
    const series = isKcal ? [] : [
      { label: ui.metric === "bf" ? "体脂率" : "体重", color: Charts.css("--lime", "#d7ff6a"), points: hist, area: true },
      { label: "预测", color: Charts.css("--mint", "#77e2b4"), points: forecastPts, dash: true, dot: false, width: 1.8 }
    ];

    if (isKcal) {
      const intakePts = [], burnPts = [];
      for (let i = 13; i >= 0; i--) {
        const dt = U.add(U.today(), -i);
        const d = state.logs[dt];
        if (!d || Store.isCheatDay(d)) continue;
        const intake = Store.intake(d);
        if (intake > 0) intakePts.push({ date: dt, value: intake });
        if (intake > 0) burnPts.push({ date: dt, value: Math.round(Nutrition.targets(state.profile, dt).tdee + Store.burn(d)) });
      }
      series.push({ label: "摄入", color: Charts.css("--amber", "#ffc46b"), points: intakePts, area: true });
      series.push({ label: "总消耗", color: Charts.css("--blue", "#8fb4ff"), points: burnPts, dash: true, dot: false });
    }

    const w7 = weightTrend();
    const avg = Nutrition.recentDeficit(14);
    const bf4 = fc.series[Math.min(28, fc.series.length - 1)];
    const eta = fc.eta;
    const etaText = eta ? (U.diff(U.today(), eta.date) <= 0 ? "已达成" : U.fmt(eta.date) + "（约 " + Math.max(1, Math.round(U.diff(U.today(), eta.date) / 7)) + " 周）") : "按当前节奏 120 天内未达目标";

    const rows = [14, 28, 56, 84].map(function (d) {
      const p = fc.series[Math.min(d, fc.series.length - 1)];
      return '<tr><td>' + (d / 7) + ' 周后</td><td>' + one(p.weight) + ' kg</td><td>' + one(p.bf) + '%</td></tr>';
    }).join("");

    const dayStats = [];
    for (let i = 6; i >= 0; i--) {
      const dt = U.add(U.today(), -i);
      const d = state.logs[dt];
      if (!d) { dayStats.push({ date: dt, deficit: null }); continue; }
      if (Store.isCheatDay(d)) { dayStats.push({ date: dt, deficit: null, cheat: true }); continue; }
      if (Store.intake(d) === 0) { dayStats.push({ date: dt, deficit: null }); continue; }
      const t = Nutrition.targets(state.profile, dt);
      dayStats.push({ date: dt, deficit: t.tdee + Store.burn(d) - Store.intake(d) });
    }
    const maxAbs = Math.max.apply(null, dayStats.map(function (x) { return Math.abs(x.deficit || 0); }).concat([1]));
    const bars = dayStats.map(function (x) {
      const h = x.deficit === null ? 3 : Math.max(4, Math.abs(x.deficit) / maxAbs * 100);
      const cls = x.cheat ? "cheat" : (x.deficit === null ? "" : x.deficit < 0 ? "over" : "");
      return '<div class="week-bar ' + cls + '" title="' + (x.cheat ? "放纵日，不计入" : x.deficit === null ? "未记录" : kfmt(x.deficit) + " kcal") + '">' +
        '<i style="height:' + (x.cheat ? 35 : h) + '%"></i><span>' + (x.cheat ? "放纵" : "周" + U.weekday(x.date)) + '</span></div>';
    }).join("");

    return '<div class="page-head fade-up"><div><h1>趋势预测</h1><p>用真实的每日缺口，推算体脂与体重的走向</p></div>' +
      '<div class="metric-tabs">' +
        '<button class="metric-tab ' + (ui.metric === "weight" ? "active" : "") + '" data-act="metric" data-metric="weight">体重</button>' +
        '<button class="metric-tab ' + (ui.metric === "bf" ? "active" : "") + '" data-act="metric" data-metric="bf">体脂率</button>' +
        '<button class="metric-tab ' + (ui.metric === "kcal" ? "active" : "") + '" data-act="metric" data-metric="kcal">热量</button>' +
      '</div></div>' +

      '<div class="trend-kpis">' +
        '<div class="sum-cell"><div class="k">当前体重</div><div class="v">' + one(body.weight) + ' <small>kg</small></div></div>' +
        '<div class="sum-cell"><div class="k">当前体脂</div><div class="v">' + one(body.bodyFat) + ' <small>%</small></div></div>' +
        '<div class="sum-cell"><div class="k">近 7 天体重变化</div><div class="v ' + (w7 > 0 ? "up" : "") + '">' + (w7 === null ? "—" : (w7 > 0 ? "+" : "") + w7.toFixed(1)) + ' <small>kg</small></div></div>' +
        '<div class="sum-cell"><div class="k">近 14 天平均缺口' + (avg.days && avg.days < 14 ? '（' + avg.days + ' 天）' : '') + '</div><div class="v">' + (avg.days ? kfmt(avg.avgDeficit) : "—") + ' <small>kcal</small></div>' +
          (avg.cheatDays ? '<div class="tiny muted" style="margin-top:4px">已剔除 ' + avg.cheatDays + ' 个放纵日</div>' : '') + '</div>' +
      '</div>' +

      '<div class="trend-layout">' +
        '<div class="card chart-card"><div class="card-head"><div class="card-title">' + ic("chart") + (isKcal ? "热量摄入与消耗" : ui.metric === "bf" ? "体脂率趋势" : "体重趋势") + '</div>' +
          '<span class="card-sub">真实记录 + 虚线预测</span></div>' +
          (isKcal ? '' : '<div class="chart-legend"><div class="legend-item"><i style="background:var(--lime)"></i>真实记录</div><div class="legend-item"><i class="dash" style="color:var(--mint)"></i>按当前节奏预测</div></div>') +
          '<div class="chart-canvas-wrap"><canvas id="trend-canvas"></canvas><div class="chart-tooltip" id="trend-tip"></div></div>' +
        '</div>' +
        '<div class="card forecast-card"><div class="card-head"><div class="card-title">' + ic("target") + '预期变化</div>' +
          '<span class="badge ' + (fc.basis === "actual" ? "lime" : "") + '">' + (fc.basis === "actual" ? "按最近实际" : "按计划") + '</span></div>' +
          '<div class="forecast-big">' + one(bf4.bf) + '%<small> · 4 周后体脂</small></div>' +
          '<div class="small muted" style="margin:6px 0 14px">体重约 ' + one(bf4.weight) + ' kg，脂肪减少 ' + one(Math.max(0, body.weight * body.bodyFat / 100 - bf4.fm)) + ' kg</div>' +
          (fc.targetBf && fc.targetBf < fc.floorBf ? '<div class="ai-status warn" style="margin:0 0 12px">' + ic("info") + '<div><b>目标低于健康下限</b><p>预测按 ' + fc.floorBf + '% 体脂封顶。建议把目标设在 ' + fc.floorBf + '% 以上。</p></div></div>' : '') +
          '<div class="forecast-row"><span>目标体脂</span><b>' + one(state.profile.targetBodyFat) + '%</b></div>' +
          '<div class="forecast-row"><span>预计达成</span><b style="color:var(--lime)">' + etaText + '</b></div>' +
          '<div class="forecast-row"><span>平均每日缺口</span><b>' + kfmt(fc.dailyDeficit) + ' kcal</b></div>' +
          '<div class="forecast-row"><span>预计每周减脂</span><b>' + one(fc.weeklyLoss) + ' kg</b></div>' +
          '<div class="forecast-row"><span>每日摄入</span><b>' + kfmt(fc.baseIntake) + ' kcal</b></div>' +
          '<div class="hr"></div>' +
          '<table class="projection-table"><thead><tr><th>时间</th><th>体重</th><th>体脂</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("flame") + '最近 7 天缺口</div>' +
        '<span class="card-sub">柱子越高，缺口越大</span></div><div class="week-bars">' + bars + '</div></div>' +

      '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("info") + '预测是怎么算的</div></div>' +
        '<p class="small muted" style="margin:0;line-height:1.75">基础代谢采用 Katch-McArdle 公式（有体脂数据时）或 Mifflin-St Jeor；TDEE = 基础代谢 × 活动系数 + 训练消耗。每 7700 kcal 缺口约减少 1kg 脂肪。预测会随体重下降自动降低基础代谢，因此越接近目标，速度会自然变慢。标记为放纵餐的日期不计入近 14 天平均缺口、平均摄入和预测。水分、糖原和测量误差会造成短期波动，请以 7 天平均值为准。</p></div>';
  }

  /* ================= 我的 ================= */
  function viewProfile() {
    const p = state.profile;
    const fontScale = Number(state.settings.fontScale) || 1;
    const ai = state.settings.ai || {};
    const aiReady = AI.ready();
    const preset = AI.PRESETS[ai.preset];
    const t = Nutrition.targets();
    const fc = Nutrition.forecast(120);
    const act = Nutrition.activityEstimate(28);
    const estBody = Nutrition.currentBody();
    const estStepsDefault = act && act.avgSteps ? act.avgSteps : 8000;
    const estFactorDefault = Nutrition.stepFactor(estStepsDefault) || 1.35;
    const estTdeeDefault = Math.round(Nutrition.bmr(p, estBody.weight, estBody.bodyFat) * estFactorDefault);
    const eta = fc.eta;
    const etaText = eta ? (U.diff(U.today(), eta.date) <= 0 ? "目标已达成" : "约 " + Math.max(1, Math.round(U.diff(U.today(), eta.date) / 7)) + " 周 · " + U.fmt(eta.date)) : "按当前节奏暂未达目标";

    const rateBtn = [0, 0.25, 0.5, 0.75].map(function (r) {
      return '<button class="chip ' + (Number(p.goalRate) === r ? "active" : "") + '" data-act="set-goal-rate" data-rate="' + r + '">' + (r === 0 ? "维持" : "−" + r + " kg/周") + '</button>';
    }).join("");

    const proteinBtn = [1.6, 1.8, 2.0].map(function (r) {
      return '<button class="chip ' + (Number(p.proteinPerKg) === r ? "active" : "") + '" data-act="set-protein" data-v="' + r + '">' + r + ' g/kg</button>';
    }).join("");

    return '<div class="profile-hero fade-up"><div class="profile-avatar">' + esc((p.name || "我").slice(0, 1)) + '</div>' +
      '<div><h1>' + esc(p.name || "我的计划") + '</h1><p>' + (p.sex === "female" ? "女" : "男") + ' · ' + p.age + ' 岁 · ' + p.height + ' cm · ' + one(p.weight) + ' kg</p>' +
      '<div class="profile-badges"><span class="badge lime">' + (p.goalRate == 0 ? "维持体重" : "减脂 " + p.goalRate + " kg/周") + '</span><span class="badge">' + (ACT[p.activity] || "活动量") + '</span>' +
      (aiReady ? '<span class="badge lime">AI 已连接</span>' : '<span class="badge coral">AI 未配置</span>') + '</div></div></div>' +

      '<div class="settings-grid">' +
        '<div>' +
          '<div class="card"><div class="card-head"><div class="card-title">' + ic("user") + '身体数据</div><span class="card-sub">用于计算 BMR / TDEE</span></div>' +
            '<div class="form-grid">' +
              '<div class="field full"><label>称呼</label><input class="input" id="pf-name" value="' + esc(p.name) + '" placeholder="怎么称呼你"></div>' +
              '<div class="field"><label>性别</label><select class="select" id="pf-sex"><option value="male"' + (p.sex === "male" ? " selected" : "") + '>男</option><option value="female"' + (p.sex === "female" ? " selected" : "") + '>女</option></select></div>' +
              '<div class="field"><label>年龄</label><div class="input-group"><input class="input" id="pf-age" type="number" value="' + p.age + '"><span class="unit">岁</span></div></div>' +
              '<div class="field"><label>身高</label><div class="input-group"><input class="input" id="pf-height" type="number" value="' + p.height + '"><span class="unit">cm</span></div></div>' +
              '<div class="field"><label>体重</label><div class="input-group"><input class="input" id="pf-weight" type="number" step="0.1" value="' + one(p.weight) + '"><span class="unit">kg</span></div></div>' +
              '<div class="field"><label>体脂率</label><div class="input-group"><input class="input" id="pf-bf" type="number" step="0.1" value="' + one(p.bodyFat) + '"><span class="unit">%</span></div></div>' +
              '<div class="field full"><label>体脂秤基础代谢 BMR（可选）</label><div class="input-group"><input class="input" id="pf-bmr" type="number" value="' + (p.scaleBmr || "") + '" placeholder="例如 1760"><span class="unit">kcal</span></div></div>' +
              '<div class="field"><label>日常活动量</label><select class="select" id="pf-activity">' +
                Object.keys(ACT).map(function (k) { return '<option value="' + k + '"' + (Number(p.activity) === Number(k) ? " selected" : "") + '>' + ACT[k] + '（×' + k + '）</option>'; }).join("") +
              '</select></div>' +
            '</div>' +
            '<div class="tiny muted" style="margin-top:10px">活动量不含训练；训练消耗单独记录后加回。</div>' +
            '<div class="tiny muted" style="margin-top:4px">体脂秤 BMR 填了会优先使用；留空则按体脂率公式估算。换了体脂秤或体重变化大时记得更新。</div>' +
            '<button class="btn primary wide" style="margin-top:14px" data-act="save-profile">保存身体数据</button>' +
          '</div>' +

          '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("target") + '减脂计划</div><span class="card-sub">目标缺口 ' + kfmt(t.plannedDeficit) + ' kcal/天</span></div>' +
            '<div class="small muted" style="margin-bottom:9px">每周目标减重</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px">' + rateBtn + '</div>' +
            '<div class="form-grid">' +
              '<div class="field"><label>目标体脂率</label><div class="input-group"><input class="input" id="pf-target-bf" type="number" step="0.1" value="' + one(p.targetBodyFat) + '"><span class="unit">%</span></div></div>' +
              '<div class="field"><label>每日目标摄入</label><div class="input-group"><input class="input" value="' + t.targetIntake + '" disabled><span class="unit">kcal</span></div></div>' +
            '</div>' +
            '<div class="small muted" style="margin:14px 0 8px">蛋白质上限（最低按 1.2 g/kg）</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' + proteinBtn + '</div>' +
            '<div class="tiny muted" style="margin-top:7px">当前范围：' + t.proteinMin + '–' + t.proteinMax + ' g</div>' +
            '<div class="plan-preview" style="margin-top:16px">' +
              '<div class="plan-line"><span>基础代谢 BMR' + (p.scaleBmr ? '（体脂秤）' : '') + '</span><b>' + kfmt(t.bmr) + ' kcal</b></div>' +
              '<div class="plan-line"><span>每日总消耗 TDEE</span><b>' + kfmt(t.tdee) + ' kcal</b></div>' +
              '<div class="plan-line"><span>蛋白质范围</span><b>' + kfmt(t.proteinMin) + '–' + kfmt(t.proteinMax) + ' g</b></div>' +
              '<div class="plan-line"><span>脂肪范围</span><b>' + kfmt(t.fatMin) + '–' + kfmt(t.fatMax) + ' g</b></div>' +
              '<div class="plan-line"><span>碳水范围</span><b>' + kfmt(t.carbsMin) + '–' + kfmt(t.carbsMax) + ' g</b></div>' +
              '<div class="plan-line"><span>钠范围</span><b>' + kfmt(t.sodiumMin) + '–' + kfmt(t.sodiumMax) + ' mg</b></div>' +
              '<div class="plan-line"><span>预计达成目标</span><b class="lime">' + etaText + '</b></div>' +
            '</div>' +
            '<button class="btn wide" data-act="save-goal">保存计划</button>' +
          '</div>' +
          '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("zap") + '活动系数评估</div>' +
            '<span class="badge ' + (act && act.days >= 3 ? "lime" : "") + '">' + (act ? "最近 " + act.days + " 天" : "暂无数据") + '</span></div>' +
            (act
              ? '<div class="forecast-big">×' + act.factor.toFixed(2) + '<small> 建议系数</small></div>' +
                '<div class="plan-preview" style="margin-top:10px">' +
                  '<div class="plan-line"><span>当前设置</span><b>×' + act.current.toFixed(2) + '</b></div>' +
                  '<div class="plan-line"><span>日均步数</span><b>' + (act.avgSteps ? kfmt(act.avgSteps) + ' 步' : "—") + '</b></div>' +
                  '<div class="plan-line"><span>手表数据</span><b>' + act.watchDays + ' 天' + (act.avgWatch ? " · 均 " + kfmt(act.avgWatch) + " kcal" : "") + '</b></div>' +
                  '<div class="plan-line"><span>估算 TDEE</span><b>' + kfmt(act.tdee) + ' kcal</b></div>' +
                  '<div class="plan-line"><span>建议目标摄入</span><b class="lime">' + kfmt(act.recommendedIntake) + ' kcal</b></div>' +
                '</div>' +
                '<p class="tiny muted" style="margin:10px 0 0;line-height:1.65">' + esc(act.advice) + '</p>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
                  '<button class="btn sm" data-act="open-activity">记录步数/手表</button>' +
                  (act.days >= 3 ? '<button class="btn sm primary" data-act="apply-activity">应用 ×' + act.factor.toFixed(2) + '</button>' : '') +
                '</div>'
              : '<p class="small muted" style="margin:0 0 12px;line-height:1.65">记录每天步数和手表热量，连续 3 天以上即可估算真实活动系数，让 TDEE 更贴近你。</p>' +
                '<button class="btn sm primary" data-act="open-activity">记录步数/手表</button>') +
            '<div class="field" style="margin-top:16px">' +
              '<label>不知道每天多少步？拖一个大致范围</label>' +
              '<input class="range" type="range" id="act-est-steps" data-input="act-est-steps" min="2000" max="20000" step="500" value="' + estStepsDefault + '">' +
              '<div class="range-labels"><span>2,000</span><span>20,000</span></div>' +
              '<div class="tiny muted" id="act-est-result" style="margin-top:4px">约 ' + kfmt(estStepsDefault) + ' 步 → 系数 ×' + estFactorDefault.toFixed(2) + ' · TDEE 约 ' + kfmt(estTdeeDefault) + ' kcal</div>' +
              '<button class="btn sm" style="margin-top:8px" data-act="apply-estimated-activity">用这个系数</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div>' +
          '<div class="card"><div class="card-head"><div class="card-title">' + ic("ai") + 'AI 识别</div>' +
            '<span class="badge ' + (aiReady ? "lime" : "coral") + '">' + (aiReady ? "已连接" : "未配置") + '</span></div>' +
            '<p class="small muted" style="margin:0 0 12px;line-height:1.65">配置一个支持视觉的模型，就能拍照识别中餐、读取训练截图。照片只发送给你填写的接口，不经过第三方服务器。</p>' +
            '<div class="setting-row"><div class="sl"><b>当前模型</b><span>' + (aiReady ? esc((preset ? preset.name + " · " : "") + ai.model) : "未配置，拍照后只能手动记录") + '</span></div>' +
              '<button class="btn sm" data-act="open-ai">配置' + ic("right") + '</button></div>' +
            '<div class="setting-row"><div class="sl"><b>本地估算</b><span>没有 AI 也能用文字 + 食物库估算</span></div><span class="sv">' + FOODS.length + ' 种食物</span></div>' +
          '</div>' +

          '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("download") + '数据与备份</div></div>' +
            '<div class="setting-row"><div class="sl"><b>导出备份</b><span>JSON 文件，包含照片与全部记录</span></div><button class="btn sm" data-act="export-data">导出</button></div>' +
            '<div class="setting-row"><div class="sl"><b>导入备份</b><span>换手机/重装系统后恢复</span></div><button class="btn sm" data-act="import-data">导入</button></div>' +
            '<div class="setting-row"><div class="sl"><b>清空全部数据</b><span>不可恢复，请先备份</span></div><button class="btn sm danger" data-act="reset-data">清空</button></div>' +
            '<input type="file" id="import-input" accept="application/json,.json" hidden>' +
          '</div>' +

          '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("settings") + '字体大小</div><span class="badge">' + Math.round(fontScale * 100) + '%</span></div>' +
            '<p class="small muted" style="margin:0 0 12px;line-height:1.65">调整 App 内所有文字大小，包括首页、记录、弹层和图表文字，立即生效。</p>' +
            '<div class="seg" style="display:grid;grid-template-columns:repeat(4,1fr);width:100%">' +
              [["0.9", "小"], ["1", "标准"], ["1.1", "大"], ["1.2", "特大"]].map(function (x) {
                return '<button class="' + (Math.abs(fontScale - Number(x[0])) < 0.01 ? "active" : "") + '" data-act="set-font-scale" data-scale="' + x[0] + '">' + x[1] + '</button>';
              }).join("") +
            '</div>' +
            '<p class="tiny muted" style="margin:10px 0 0;line-height:1.7">如果调大后按钮或卡片文字换行，属于正常现象；可随时改回标准。</p>' +
          '</div>' +

          '<div class="card" style="margin-top:18px"><div class="card-head"><div class="card-title">' + ic("settings") + '更多</div></div>' +
            (window.AndroidBridge && typeof AndroidBridge.hasGalleryPermission === "function"
              ? '<div class="setting-row"><div class="sl"><b>相册读取权限</b><span>' + (AndroidBridge.hasGalleryPermission() ? "已授权，可直接读取本地相册" : "未授权，选择照片时会自动申请") + '</span></div><button class="btn sm" data-act="gallery-permission">' + (AndroidBridge.hasGalleryPermission() ? "已授权" : "授权") + '</button></div>'
              : '') +
            '<div class="setting-row"><div class="sl"><b>检查更新</b><span>当前 v' + APP_VERSION + ' · Android 可直接下载新版</span></div><button class="btn sm" data-act="check-update">检查</button></div>' +
            '<div class="setting-row"><div class="sl"><b>主题</b><span>深色更适合晚上记录</span></div>' +
              '<div class="seg" style="width:130px"><button class="' + (state.settings.theme !== "light" ? "active" : "") + '" data-act="set-theme" data-theme="dark">深色</button><button class="' + (state.settings.theme === "light" ? "active" : "") + '" data-act="set-theme" data-theme="light">浅色</button></div></div>' +
            '<div class="setting-row"><div class="sl"><b>重新设置引导</b><span>重新填写身体数据与目标</span></div><button class="btn sm" data-act="restart-onboard">开始</button></div>' +
            '<div class="setting-row"><div class="sl"><b>版本</b><span>热量管家 v' + APP_VERSION + ' · 本地优先</span></div><span class="sv">Windows / Android</span></div>' +
            '<p class="tiny muted" style="margin:14px 0 0;line-height:1.7">所有记录保存在本机。AI Key 只存于本机设置中；卸载或清空应用会删除数据，请定期导出备份。</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /* ================= 渲染 ================= */
  function updateChrome() {
    $$(".nav-item").forEach(function (b) { b.classList.toggle("active", b.dataset.tab === ui.tab); });
    $$(".tab-item").forEach(function (b) { b.classList.toggle("active", b.dataset.tab === ui.tab); });
    const label = $("#topbar-date"), sub = $("#topbar-sub");
    if (label) label.textContent = ui.date === U.today() ? "今天" : U.fmt(ui.date);
    if (sub) sub.textContent = "周" + U.weekday(ui.date) + (ui.date === U.today() ? " · " + U.fmt(ui.date) : "");
    const next = $("[data-act='date-next']");
    if (next) next.style.opacity = ui.date >= U.today() ? ".3" : "1";
    const av = $("#top-avatar");
    if (av) av.textContent = (state.profile.name || "我").slice(0, 1);
    const side = $("#side-streak");
    if (side) {
      const st = Store.streak();
      side.innerHTML = '<div class="k">连续记录</div><div class="v">' + st + '<small>天</small></div>' +
        '<div class="bar"><i style="width:' + Math.min(100, st / 30 * 100) + '%"></i></div>' +
        '<div class="tiny muted">' + (st >= 7 ? "习惯正在形成" : "每天记一笔，预测更准") + '</div>';
    }
  }

  function destroyCharts() {
    ui.charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    ui.charts = [];
  }

  function afterRender() {
    $$("img[data-photo]").forEach(function (img) {
      Store.Photos.get(img.dataset.photo).then(function (src) {
        if (!src) return;
        img.src = src;
        img.style.display = "block";
        const svg = img.parentElement.querySelector("svg");
        if (svg) svg.style.display = "none";
      });
    });

    if (ui.tab === "today") {
      const cv = $("#spark-weight");
      if (cv) {
        const vals = bodySeries("weight", 30).map(function (x) { return x.value; });
        if (vals.length < 2) vals.push(Nutrition.currentBody().weight - 0.4, Nutrition.currentBody().weight);
        Charts.spark(cv, vals.slice(-14));
      }
    }
    if (ui.tab === "trends") {
      const canvas = $("#trend-canvas");
      if (canvas) {
        const isKcal = ui.metric === "kcal";
        let series = [];
        if (isKcal) {
          const intakePts = [], burnPts = [];
          for (let i = 13; i >= 0; i--) {
            const dt = U.add(U.today(), -i);
            const d = state.logs[dt];
            if (!d || Store.intake(d) === 0) continue;
            intakePts.push({ date: dt, value: Store.intake(d) });
            burnPts.push({ date: dt, value: Math.round(Nutrition.targets(state.profile, dt).tdee + Store.burn(d)) });
          }
          series = [
            { label: "摄入", color: Charts.css("--amber", "#ffc46b"), points: intakePts, area: true },
            { label: "总消耗", color: Charts.css("--blue", "#8fb4ff"), points: burnPts, dash: true, dot: false }
          ];
        } else {
          const key = ui.metric === "bf" ? "bf" : "weight";
          const hist = bodySeries(key, 90);
          const fc = Nutrition.forecast(120);
          const forecastPts = fc.series.filter(function (p, i) { return i > 0 && i % 2 === 0; }).map(function (p) {
            return { date: p.date, value: ui.metric === "bf" ? p.bf : p.weight };
          });
          series = [
            { label: ui.metric === "bf" ? "体脂率" : "体重", color: Charts.css("--lime", "#d7ff6a"), points: hist, area: true },
            { label: "预测", color: Charts.css("--mint", "#77e2b4"), points: forecastPts, dash: true, dot: false, width: 1.8 }
          ];
        }
        const chart = new Charts.LineChart(canvas, $("#trend-tip"), { decimals: isKcal ? 0 : 1 });
        chart.setData(series);
        ui.charts.push(chart);
      }
    }
  }

  function render() {
    updateChrome();
    destroyCharts();
    const html = ui.tab === "today" ? viewToday() : ui.tab === "diary" ? viewDiary() : ui.tab === "trends" ? viewTrends() : viewProfile();
    const view = $("#view");
    view.innerHTML = html;
    view.classList.remove("fade-up");
    void view.offsetWidth;
    afterRender();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setTab(tab) {
    ui.tab = tab;
    render();
  }

  function setDate(date) {
    if (date > U.today()) return;
    ui.date = date;
    render();
  }

  function openSheet(type, data) {
    ui.sheet = Object.assign({ type: type }, data || {});
    document.body.classList.add("sheet-open");
    if (window.Sheets) Sheets.render();
  }

  function closeSheet() {
    if (ui.sheet && ui.sheet.poll) {
      clearInterval(ui.sheet.poll);
      ui.sheet.poll = null;
    }
    if (ui.sheet && ui.sheet.type === "ai" && window.Sheets && Sheets.persistAI) {
      try { Sheets.persistAI(); } catch (e) { }
    }
    ui.sheet = null;
    const root = $("#sheet-root");
    root.innerHTML = "";
    document.body.classList.remove("sheet-open");
  }

  /* ================= 事件 ================= */
  const actions = {
    nav: function (el) { setTab(el.dataset.tab); },
    "date-prev": function () { setDate(U.add(ui.date, -1)); },
    "date-next": function () { setDate(U.add(ui.date, 1)); },
    "date-today": function () { setDate(U.today()); },
    "select-day": function (el) { setDate(el.dataset.date); },
    "toggle-theme": function () {
      state.settings.theme = state.settings.theme === "light" ? "dark" : "light";
      Store.save(); applyTheme(); render();
    },
    "set-theme": function (el) {
      state.settings.theme = el.dataset.theme;
      Store.save(); applyTheme(); render();
    },
    "set-font-scale": function (el) {
      const scale = Number(el.dataset.scale) || 1;
      state.settings.fontScale = clamp(scale, 0.85, 1.25);
      Store.save();
      applyFontScale();
      render();
      toast("字体大小已调整");
    },
    metric: function (el) { ui.metric = el.dataset.metric; render(); },
    "quick-add": function () { openSheet("food", { mode: "photo", meal: guessMeal(), items: [] }); },
    "quick-photo": function () { openSheet("food", { mode: "photo", meal: guessMeal(), items: [] }); },
    "quick-text": function () { openSheet("food", { mode: "text", meal: guessMeal(), items: [] }); },
    "open-add-food": function (el) { openSheet("food", { mode: "photo", meal: el.dataset.meal || guessMeal(), items: [] }); },
    "open-add-exercise": function () { openSheet("exercise", { mode: "manual" }); },
    "open-weight": function () { openSheet("weight", {}); },
    "open-activity": function () { openSheet("activity", {}); },
    "apply-activity": function () {
      const act = Nutrition.activityEstimate(28);
      if (!act) return;
      state.profile.activity = act.factor;
      Store.save();
      render();
      toast("活动系数已更新为 ×" + act.factor);
    },
    "apply-estimated-activity": function () {
      const el = document.getElementById("act-est-steps");
      const steps = n(el && el.value) || 8000;
      const factor = Nutrition.stepFactor(steps);
      if (!factor) return;
      state.profile.activity = factor;
      Store.save();
      render();
      toast("已按约 " + kfmt(steps) + " 步把活动系数设为 ×" + factor.toFixed(2));
    },
    "open-ai": function () { openSheet("ai", {}); },
    "open-advice": function () { openSheet("advice", { query: "", result: null }); },
    "open-cheat": function () { openSheet("cheat", { date: ui.date }); },
    "close-sheet": closeSheet,
    "sheet-backdrop": function (el, e) { if (e.target === el) closeSheet(); },
    "edit-item": function (el) { if (window.Sheets) Sheets.openEditItem(ui.date, el.dataset.meal, el.dataset.id); },
    "del-item": function (el, e) {
      e.stopPropagation();
      Store.removeItem(ui.date, el.dataset.meal, el.dataset.id);
      render();
      toast("已删除");
    },
    "del-exercise": function (el) {
      Store.removeExercise(ui.date, el.dataset.id);
      render();
      toast("已删除训练记录");
    },
    "save-profile": function () {
      const p = state.profile;
      p.name = $("#pf-name").value.trim();
      p.sex = $("#pf-sex").value;
      p.age = clamp(n($("#pf-age").value), 12, 90);
      p.height = clamp(n($("#pf-height").value), 120, 230);
      const w = clamp(n($("#pf-weight").value), 30, 250);
      const bf = clamp(n($("#pf-bf").value), 3, 60);
      p.activity = n($("#pf-activity").value) || 1.35;
      const scaleBmr = n(($("#pf-bmr") || {}).value);
      p.scaleBmr = scaleBmr >= 800 && scaleBmr <= 4000 ? Math.round(scaleBmr) : null;
      Store.setBody(ui.date, w, bf);
      Store.save();
      render();
      toast("身体数据已更新");
    },
    "set-goal-rate": function (el) {
      state.profile.goalRate = n(el.dataset.rate);
      Store.save(); render();
    },
    "set-protein": function (el) {
      state.profile.proteinPerKg = n(el.dataset.v);
      Store.save(); render();
    },
    "save-goal": function () {
      state.profile.targetBodyFat = clamp(n($("#pf-target-bf").value), 3, 60);
      Store.save(); render();
      toast("计划已更新");
    },
    "export-data": async function () {
      try {
        toast("正在打包备份…");
        const data = await Store.exportData();
        const text = JSON.stringify(data);
        const name = "热量管家备份-" + U.today() + ".json";
        if (window.AndroidBridge && window.AndroidBridge.saveFile) {
          const r = window.AndroidBridge.saveFile(name, text);
          toast(r ? "已保存到下载目录" : "保存失败");
        } else if (window.chrome && window.chrome.webview) {
          window.chrome.webview.postMessage({ type: "save", filename: name, content: text });
          toast("请选择保存位置…");
        } else {
          const blob = new Blob([text], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = name;
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
          toast("备份已下载");
        }
      } catch (e) {
        toast("导出失败：" + e.message, "error");
      }
    },
    "import-data": function () { const inp = $("#import-input"); if (inp) inp.click(); },
    "reset-data": function () {
      if (!confirm("确定清空全部记录吗？此操作不可恢复，建议先导出备份。")) return;
      if (!confirm("再确认一次：所有饮食、体重、训练记录和照片都会被删除。")) return;
      Store.reset();
      Store.Photos.clear();
      location.reload();
    },
    "restart-onboard": function () { if (window.Sheets) Sheets.onboard(); },
    "gallery-permission": function () {
      if (!(window.AndroidBridge && typeof AndroidBridge.requestGalleryPermission === "function")) return;
      AndroidBridge.requestGalleryPermission();
      toast("请在系统弹窗中允许访问照片");
      setTimeout(function () { render(); }, 1500);
    },
    "check-update": function () {
      if (window.AndroidBridge && typeof AndroidBridge.checkUpdate === "function") {
        openSheet("update", { status: "checking" });
        setTimeout(function () {
          let res;
          try { res = JSON.parse(AndroidBridge.checkUpdate()); }
          catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
          const s = ui.sheet;
          if (!s || s.type !== "update") return;
          s.status = "done";
          s.result = res;
          if (window.Sheets) Sheets.render();
        }, 60);
      } else {
        window.open("https://github.com/llyxc-zht/calorie-os/releases/latest", "_blank");
        toast("已打开发布页");
      }
    },
    "open-url": function (el) {
      const url = el.dataset.url;
      if (!url) return;
      if (window.AndroidBridge && typeof AndroidBridge.openUrl === "function") {
        AndroidBridge.openUrl(url);
      } else {
        window.open(url, "_blank");
      }
    },
    "update-download": function () {
      const s = ui.sheet;
      if (!s || !s.result || !s.result.apkUrl) return;
      if (!(window.AndroidBridge && typeof AndroidBridge.downloadUpdate === "function")) {
        const url = s.result.apkUrl;
        if (window.AndroidBridge && typeof AndroidBridge.openUrl === "function") AndroidBridge.openUrl(url);
        else window.open(url, "_blank");
        return;
      }
      const startDownload = function (url, isMirror) {
        let filename = String(url).split("/").pop().split("?")[0];
        if (!filename) filename = "CalorieOS-" + APP_VERSION + ".apk";
        let res;
        try { res = JSON.parse(AndroidBridge.downloadUpdate(url, filename)); }
        catch (e) { res = { ok: false, error: String(e && e.message ? e.message : e) }; }
        if (!res.ok) {
          s.downloading = false;
          s.downloadError = res.error || "无法开始下载";
          if (window.Sheets) Sheets.render();
          return;
        }
        s.downloading = true;
        s.downloaded = false;
        s.downloadError = "";
        s.downloadPct = 0;
        s.downloadId = res.id;
        s.downloadUrl = url;
        s.downloadMirrorTried = !!isMirror;
        if (s.poll) clearInterval(s.poll);
        s.poll = setInterval(function () {
          const cur = ui.sheet;
          if (!cur || cur.type !== "update") {
            clearInterval(s.poll);
            s.poll = null;
            return;
          }
          let st;
          try { st = JSON.parse(AndroidBridge.getDownloadStatus(cur.downloadId)); }
          catch (e) { return; }
          if (!st || !st.ok) return;
          cur.downloadPct = st.percent || 0;
          const pctEl = document.getElementById("dl-pct");
          if (pctEl) pctEl.textContent = cur.downloadPct + "%";
          const bar = document.getElementById("dl-bar");
          if (bar) bar.style.width = cur.downloadPct + "%";
          if (st.status === 8) {
            clearInterval(s.poll);
            s.poll = null;
            cur.downloading = false;
            cur.downloaded = true;
            cur.downloadPct = 100;
            if (window.Sheets) Sheets.render();
            toast("下载完成，正在打开安装界面…");
          } else if (st.status === 16) {
            clearInterval(s.poll);
            s.poll = null;
            cur.downloading = false;
            const mirror = cur.result && cur.result.mirrorApkUrl;
            if (!cur.downloadMirrorTried && mirror && mirror !== cur.downloadUrl) {
              startDownload(mirror, true);
              return;
            }
            cur.downloadError = "下载失败：" + (st.error || "未知错误") + "（代码 " + st.reason + "）";
            if (window.Sheets) Sheets.render();
          }
        }, 600);
        if (window.Sheets) Sheets.render();
      };
      startDownload(s.result.apkUrl, false);
    }
  };

  document.addEventListener("click", function (e) {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const fn = actions[el.dataset.act];
    if (!fn) return;
    e.preventDefault();
    fn(el, e);
  });

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener("message", function (ev) {
      const d = ev.data;
      if (d && d.type === "save-result") {
        toast(d.ok ? "备份已保存" : "已取消保存", d.ok ? undefined : "error");
      }
    });
  }

  document.addEventListener("change", function (e) {
    const el = e.target;
    if (el.id === "import-input" && el.files && el.files[0]) {
      const reader = new FileReader();
      reader.onload = async function () {
        try {
          const obj = JSON.parse(reader.result);
          if (!confirm("导入会覆盖当前全部数据，确定继续吗？")) return;
          await Store.importData(obj);
          toast("导入成功，正在刷新…");
          setTimeout(function () { location.reload(); }, 700);
        } catch (err) {
          toast("导入失败：" + err.message, "error");
        }
      };
      reader.readAsText(el.files[0]);
    }
    if (window.Sheets && Sheets.onChange) Sheets.onChange(el, e);
  });

  document.addEventListener("input", function (e) {
    if (window.Sheets && Sheets.onInput) Sheets.onInput(e.target, e);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target && e.target.id === "advice-q" && !e.isComposing) {
      e.preventDefault();
      const btn = document.querySelector("[data-act='advice-ask']");
      if (btn) btn.click();
      return;
    }
    if (e.key === "Escape") {
      if (ui.sheet) closeSheet();
      else if (ui.onboard) { /* 引导中不允许 Esc */ }
    }
  });

  // 暴露
  window.App = {
    ui: ui, state: state, render: render, toast: toast, openSheet: openSheet, closeSheet: closeSheet,
    setTab: setTab, setDate: setDate, actions: actions, esc: esc, ic: ic, kfmt: kfmt, one: one, n: n, clamp: clamp,
    calc: calc, bodySeries: bodySeries, guessMeal: guessMeal, applyTheme: applyTheme, applyFontScale: applyFontScale,
    adviceContext: adviceContext
  };
  window.App.version = APP_VERSION;

  function boot() {
    if (window.AndroidBridge) document.documentElement.classList.add("android");
    applyFontScale();
    applyTheme();
    if (!state.onboarded && window.Sheets) {
      setTimeout(function () { Sheets.onboard(); }, 250);
    }
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
