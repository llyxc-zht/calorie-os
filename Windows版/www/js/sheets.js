/* 弹层：记录饮食 / 训练 / 体重 / AI 设置 / 引导 */
(function () {
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const esc = function (s) { return App.esc(s); };
  const ic = function (n) { return App.ic(n); };
  const n = App.n;
  const kfmt = App.kfmt;
  const one = App.one;

  function sheetRoot() { return $("#sheet-root"); }
  function mealName(m) { return MEAL_NAMES[m] || m; }
  function mealIcon(m) { return { breakfast: "sun", lunch: "utensils", dinner: "moon", snack: "heart" }[m] || "utensils"; }
  function nativePick() {
    return !!(window.AndroidBridge && typeof AndroidBridge.pickImage === "function");
  }
  function analyzingBlock(text) {
    return '<div class="analyzing"><div class="spinner"></div><b>AI 正在识别…</b><p>' + text + '</p><div class="progress-track"><i></i></div></div>';
  }

  function shell(title, sub, body, foot, opts) {
    const o = opts || {};
    return '<div class="sheet-backdrop" data-act="sheet-backdrop">' +
      '<div class="sheet ' + (o.wide ? "wide" : "") + '">' +
        '<div class="sheet-head"><div><h3>' + title + '</h3>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' +
          '<button class="sheet-close" data-act="close-sheet">' + ic("x") + '</button></div>' +
        '<div class="sheet-body">' + body + '</div>' +
        (foot ? '<div class="sheet-foot">' + foot + '</div>' : '') +
      '</div></div>';
  }

  function mount(html) {
    const root = sheetRoot();
    root.innerHTML = html;
    requestAnimationFrame(function () {
      const b = root.querySelector(".sheet-backdrop");
      if (b) b.classList.add("show");
    });
  }

  function totalOf(items) {
    return (items || []).reduce(function (a, it) {
      a.kcal += n(it.kcal); a.p += n(it.p); a.f += n(it.f); a.c += n(it.c); a.sodium += Nutrition.itemSodium(it); return a;
    }, { kcal: 0, p: 0, f: 0, c: 0, sodium: 0 });
  }

  function withBase(it) {
    return Object.assign({}, it, {
      base: { grams: n(it.grams), kcal: n(it.kcal), p: n(it.p), f: n(it.f), c: n(it.c), sodium: Nutrition.itemSodium(it) }
    });
  }

  function reScale(it, grams) {
    const b = it.base || { grams: it.grams, kcal: it.kcal, p: it.p, f: it.f, c: it.c };
    const g = Math.max(1, Math.min(3000, n(grams) || 1));
    const k = g / Math.max(1, b.grams);
    it.grams = Math.round(g);
    it.kcal = Math.round(b.kcal * k);
    it.p = +(b.p * k).toFixed(1);
    it.f = +(b.f * k).toFixed(1);
    it.c = +(b.c * k).toFixed(1);
  }

  /* ================= 饮食弹层 ================= */
  function initFood(s) {
    if (s.mode === undefined) s.mode = "photo";
    if (!s.meal) s.meal = App.guessMeal();
    if (!Array.isArray(s.items)) s.items = [];
    if (!s.photo) s.photo = null;
    if (!s.search) s.search = "";
    if (!s.text) s.text = "";
    if (!s.hint) s.hint = "";
    if (s.error === undefined) s.error = "";
    if (!s.notes) s.notes = "";
    if (!s.confidence) s.confidence = null;
    if (s.busy === undefined) s.busy = false;
  }

  function foodBody(s) {
    let mode = "";
    if (s.mode === "photo") {
      mode += (s.photo
        ? '<div class="photo-preview"><img src="' + s.photo + '" alt="餐食照片">' +
          '<div class="pp-actions"><button data-act="food-remove-photo" title="移除">' + ic("x") + '</button></div></div>' +
          '<div class="field" style="margin-top:12px"><label>补充说明（可选）</label><input class="input" id="food-hint" value="' + esc(s.hint) + '" placeholder="例如：这碗面是两人份 / 没吃完一半"></div>' +
          '<button class="btn primary wide" style="margin-top:12px" data-act="food-analyze" ' + (s.busy ? "disabled" : "") + '>' + ic("sparkles") + (s.items.length ? "重新识别" : "开始识别") + '</button>'
        : '<div class="photo-pick" ' + (nativePick() ? 'data-act="pick-gallery" ' : '') + 'style="position:relative;overflow:hidden;cursor:pointer"><div class="pi">' + ic("camera") + '</div><b>拍照或选择图片</b><span>' + (nativePick() ? "点击此区域打开相册选择图片" : "支持相册照片，建议拍清楚餐具和食物") + '</span>' +
          (nativePick() ? '' : '<input type="file" id="food-photo-file" accept="image/*" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer">') + '</div>' +
          (nativePick() ? '' : '<button class="btn primary wide" style="margin-top:10px" data-act="pick-gallery">从相册选择图片</button>') +
          (s.busy ? analyzingBlock("正在读取照片并准备识别…") : ''));
      if (s.busy) {
        mode = analyzingBlock("正在拆解食物、估算份量与烹饪油，通常 5–20 秒…");
      }
      if (s.busy && s.photo) mode = '<div class="photo-preview"><img src="' + s.photo + '" alt="餐食照片"></div>' + analyzingBlock("正在拆解食物、估算份量与烹饪油，通常 5–20 秒…");
    } else if (s.mode === "text") {
      mode += '<div class="field"><label>这餐吃了什么？</label><textarea class="textarea" id="food-text" placeholder="例如：一碗米饭、一份番茄炒蛋、一杯无糖豆浆&#10;也可以写：两个鸡蛋、200g 鸡胸肉、半碗西兰花">' + esc(s.text) + '</textarea></div>' +
        '<button class="btn primary wide" style="margin-top:12px" data-act="food-analyze" ' + (s.busy ? "disabled" : "") + '>' + ic("sparkles") + (AI.ready() ? "AI 估算营养" : "用本地食物库估算") + '</button>' +
        (s.busy ? analyzingBlock("正在拆解食物与份量，通常 5–20 秒…") : '');
      if (s.unknown && s.unknown.length) {
        mode += '<div class="ai-status warn">' + ic("info") + '<div><b>这些没认出来</b><p>' + s.unknown.map(esc).join("、") + '，可以改用搜索添加。</p></div></div>';
      }
    } else if (s.mode === "search") {
      mode += '<div class="search-box">' + ic("search") + '<input class="input" id="food-search" data-input="food-search" value="' + esc(s.search) + '" placeholder="搜索食物，如：米饭、鸡胸、番茄炒蛋"></div>' +
        '<div class="food-results" id="food-results">' + searchList(s.search) + '</div>';
    } else {
      mode += '<div class="form-grid">' +
        '<div class="field full"><label>食物名称</label><input class="input" id="m-name" placeholder="例如：自制牛肉面"></div>' +
        '<div class="field"><label>份量</label><div class="input-group"><input class="input" id="m-grams" type="number" value="100"><span class="unit">g</span></div></div>' +
        '<div class="field"><label>热量</label><div class="input-group"><input class="input" id="m-kcal" type="number" value=""><span class="unit">kcal</span></div></div>' +
        '<div class="field"><label>蛋白质</label><div class="input-group"><input class="input" id="m-p" type="number" step="0.1" value=""><span class="unit">g</span></div></div>' +
        '<div class="field"><label>脂肪</label><div class="input-group"><input class="input" id="m-f" type="number" step="0.1" value=""><span class="unit">g</span></div></div>' +
        '<div class="field"><label>碳水</label><div class="input-group"><input class="input" id="m-c" type="number" step="0.1" value=""><span class="unit">g</span></div></div>' +
        '<div class="field"><label>钠（可选）</label><div class="input-group"><input class="input" id="m-sodium" type="number" value=""><span class="unit">mg</span></div></div>' +
        '<div class="field full"><button class="btn wide" data-act="food-manual-add">' + ic("plus") + '添加到清单</button></div>' +
        '</div>';
    }

    if (s.error) {
      mode += '<div class="ai-status warn" style="margin-top:12px">' + ic("info") + '<div><b>识别失败</b><p>' + esc(s.error) + '</p></div></div>';
    }

    if (s.items.length) {
      const t = totalOf(s.items);
      mode += '<div class="tiny muted" style="margin:2px 0 6px">AI 估算结果 · 参考中国食物成分表 / USDA FoodData Central · 点右侧铅笔可单独改</div>' +
        '<div class="result-list">' + s.items.map(function (it, i) {
        return '<div class="result-item"><div class="ri-main"><b>' + esc(it.name) + '</b><span class="ri-macros">' + one(it.p) + 'P · ' + one(it.f) + 'F · ' + one(it.c) + 'C · Na ' + Math.round(Nutrition.itemSodium(it)) + 'mg</span></div>' +
          '<input class="grams" type="number" inputmode="decimal" data-change="food-grams" data-i="' + i + '" value="' + Math.round(n(it.grams)) + '"><span class="g-unit">g</span>' +
          '<div class="ri-kcal">' + kfmt(it.kcal) + '<span class="tiny muted"> kcal</span></div>' +
          '<button class="ri-del" data-act="food-edit-result" data-i="' + i + '" title="编辑">' + ic("pencil") + '</button>' +
          '<button class="ri-del" data-act="food-del-item" data-i="' + i + '">' + ic("trash") + '</button></div>';
      }).join("") + '</div>' +
        '<div class="result-total"><div><div class="rt-k">合计</div><div class="rt-m" id="food-total-macro">蛋白 ' + one(t.p) + ' · 脂肪 ' + one(t.f) + ' · 碳水 ' + one(t.c) + ' · 钠 ' + Math.round(t.sodium) + 'mg</div></div>' +
        '<div class="rt-v num" id="food-total-kcal">' + kfmt(t.kcal) + ' <span class="tiny" style="color:var(--muted);font-weight:500">kcal</span></div></div>';
    }

    if (s.notes) {
      mode += '<div class="tiny muted" style="margin-top:10px;line-height:1.6">' + ic("info") + ' ' + esc(s.notes) + (s.confidence ? ' · 置信度 ' + Math.round(s.confidence * 100) + '%' : '') + '</div>';
    }
    return mode;
  }

  function searchList(q) {
    const list = findFoods(q).slice(0, 50);
    if (!list.length) return '<div class="empty-train" style="margin:12px">没有找到，换个关键词或手动添加</div>';
    let html = "", cat = "";
    list.forEach(function (f) {
      if (f.cat !== cat) { cat = f.cat; html += '<div class="food-cat">' + cat + '</div>'; }
      html += '<button class="food-result" data-act="food-pick" data-id="' + f.id + '">' +
        '<div class="fr-main"><b>' + esc(f.name) + '</b><span>' + Math.round(f.kcal) + ' kcal / 100g · 一份约 ' + f.portion + f.unit + '</span></div>' +
        '<div class="fr-k">' + Math.round(f.kcal * f.portion / 100) + ' kcal</div>' +
        '<span class="fr-add">' + ic("plus") + '</span></button>';
    });
    return html;
  }

  function updateSearch() {
    const s = App.ui.sheet;
    if (!s || s.type !== "food") return;
    const box = $("#food-results");
    if (box) box.innerHTML = searchList(s.search);
  }

  function foodSheet() {
    const s = App.ui.sheet;
    initFood(s);
    const t = totalOf(s.items);
    const body = '' +
      '<div class="meal-picker">' + MEALS.map(function (m) {
        return '<button class="' + (s.meal === m ? "active" : "") + '" data-act="food-meal" data-meal="' + m + '">' + mealName(m) + '</button>';
      }).join("") + '</div>' +
      '<div class="mode-tabs">' +
        '<button class="mode-tab ' + (s.mode === "photo" ? "active" : "") + '" data-act="food-mode" data-mode="photo">' + ic("camera") + '拍照</button>' +
        '<button class="mode-tab ' + (s.mode === "text" ? "active" : "") + '" data-act="food-mode" data-mode="text">' + ic("text") + '文字</button>' +
        '<button class="mode-tab ' + (s.mode === "search" ? "active" : "") + '" data-act="food-mode" data-mode="search">' + ic("search") + '搜索</button>' +
        '<button class="mode-tab ' + (s.mode === "manual" ? "active" : "") + '" data-act="food-mode" data-mode="manual">' + ic("pencil") + '手动</button>' +
      '</div>' +
      (s.mode === "photo" && !AI.ready() ? '<div class="ai-status warn">' + ic("ai") + '<div><b>拍照识别需要 AI 接口</b><p>配置一个支持视觉的模型后，就能自动识别中餐份量。也可以先用文字/搜索记录。</p><div style="display:flex;gap:6px;margin-top:8px"><button class="btn sm" data-act="open-ai">去配置</button><button class="btn sm ghost" data-act="food-mode" data-mode="text">用文字记录</button></div></div></div>' : '') +
      (s.mode === "photo" && AI.ready() && !AI.visionAvailable() ? '<div class="ai-status warn">' + ic("ai") + '<div><b>当前模型不支持图片</b><p>请到 AI 设置换一个视觉模型（如 GLM-4V、Qwen-VL）。</p></div></div>' : '') +
      foodBody(s);
    const foot = s.items.length ?
      '<div style="flex:0 0 auto;padding-right:10px"><div class="tiny muted">合计</div><div class="num" style="font-size:calc(17px * var(--fs));font-weight:800;color:var(--lime)" id="food-foot-kcal">' + kfmt(t.kcal) + ' kcal</div></div>' +
      '<button class="btn primary" data-act="food-save">保存到' + mealName(s.meal) + '</button>' : '';
    mount(shell("记录饮食", U.fmt(App.ui.date) + " · " + mealName(s.meal), body, foot, { wide: true }));
  }

  /* ================= 训练弹层 ================= */
  function exerciseSheet() {
    const s = App.ui.sheet;
    if (!s.mode) s.mode = "manual";
    if (!s.exType) s.exType = "strength";
    if (!s.minutes) s.minutes = 45;
    if (!Array.isArray(s.workouts)) s.workouts = [];
    if (!s.photo) s.photo = null;
    if (s.busy === undefined) s.busy = false;
    if (s.error === undefined) s.error = "";

    let body = '<div class="mode-tabs" style="grid-template-columns:1fr 1fr">' +
      '<button class="mode-tab ' + (s.mode === "ai" ? "active" : "") + '" data-act="ex-mode" data-mode="ai">' + ic("image") + '截图识别</button>' +
      '<button class="mode-tab ' + (s.mode === "manual" ? "active" : "") + '" data-act="ex-mode" data-mode="manual">' + ic("pencil") + '手动记录</button></div>';

    if (s.mode === "manual") {
      body += '<div class="exercise-grid">' + Nutrition.METS.map(function (m) {
        return '<button class="' + (s.exType === m.id ? "active" : "") + '" data-act="ex-type" data-id="' + m.id + '">' + m.name + '</button>';
      }).join("") + '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>训练时长</label><div class="input-group"><input class="input" id="ex-minutes" data-input="ex-minutes" type="number" value="' + s.minutes + '"><span class="unit">分钟</span></div></div>' +
          '<div class="field"><label>预计消耗</label><div class="input-group"><input class="input" id="ex-kcal" type="number" value="' + (s.kcal || Nutrition.exerciseKcal(s.exType, s.minutes, Nutrition.currentBody().weight)) + '"><span class="unit">kcal</span></div></div>' +
        '</div>' +
        '<div class="tiny muted" style="margin-top:8px">按 MET × 体重 × 时长估算；如手表有准确数据，可直接修改消耗。</div>' +
        '<button class="btn primary wide" style="margin-top:16px" data-act="ex-save-manual">' + ic("check") + '记录这次训练</button>';
    } else {
      if (!AI.ready()) {
        body += '<div class="ai-status warn">' + ic("ai") + '<div><b>截图识别需要 AI 接口</b><p>配置视觉模型后，可直接读取手表/健身 App 的活动热量。也可以手动记录。</p><div style="display:flex;gap:6px;margin-top:8px"><button class="btn sm" data-act="open-ai">去配置</button><button class="btn sm ghost" data-act="ex-mode" data-mode="manual">手动记录</button></div></div></div>';
      }
      body += (s.photo
        ? '<div class="photo-preview"><img src="' + s.photo + '" alt="训练截图"><div class="pp-actions"><button data-act="ex-remove-photo">' + ic("x") + '</button></div></div>' +
          '<button class="btn primary wide" style="margin-top:12px" data-act="ex-analyze" ' + (s.busy ? "disabled" : "") + '>' + ic("sparkles") + '识别训练与热量</button>'
        : '<div class="photo-pick" ' + (nativePick() ? 'data-act="pick-gallery" ' : '') + 'style="position:relative;overflow:hidden;cursor:pointer"><div class="pi">' + ic("image") + '</div><b>上传训练截图</b><span>' + (nativePick() ? "点击此区域打开相册选择截图" : "支持 Apple 健身、Keep、训记、华为运动健康等") + '</span>' +
          (nativePick() ? '' : '<input type="file" id="train-photo-file" accept="image/*" style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer">') + '</div>' +
          (nativePick() ? '' : '<button class="btn primary wide" style="margin-top:10px" data-act="pick-gallery">从相册选择截图</button>'));
      if (s.busy) body += analyzingBlock("正在读取截图里的训练与消耗…");
      if (s.error) body += '<div class="ai-status warn">' + ic("info") + '<div><b>识别失败</b><p>' + esc(s.error) + '</p></div></div>';
      if (s.workouts.length) {
        body += '<div class="result-list">' + s.workouts.map(function (w, i) {
          return '<div class="result-item"><div class="ri-main"><b>' + esc(w.type) + '</b><span>' + (w.note ? esc(w.note) : "训练记录") + '</span></div>' +
            '<input class="grams" type="number" data-change="ex-ai-min" data-i="' + i + '" value="' + (w.minutes || 0) + '"><span class="g-unit">分</span>' +
            '<input class="grams" type="number" data-change="ex-ai-kcal" data-i="' + i + '" value="' + (w.kcal || 0) + '"><span class="g-unit">kcal</span>' +
            '<button class="ri-del" data-act="ex-del-workout" data-i="' + i + '">' + ic("trash") + '</button></div>';
        }).join("") + '</div>' +
          '<button class="btn primary wide" data-act="ex-save-ai">' + ic("check") + '保存 ' + s.workouts.length + ' 条训练</button>';
      }
    }
    mount(shell("记录训练消耗", U.fmt(App.ui.date) + " · 训练热量会加回今日预算", body, "", {}));
  }

  /* ================= 体重弹层 ================= */
  function weightSheet() {
    const s = App.ui.sheet;
    const d = stateLog(App.ui.date);
    if (s.weight === undefined) s.weight = d.weight || Nutrition.currentBody().weight;
    if (s.bf === undefined) s.bf = d.bodyFat || Nutrition.currentBody().bodyFat;
    const body = '<div class="form-grid">' +
      '<div class="field"><label>体重</label><div class="input-group"><input class="input" id="w-weight" type="number" step="0.1" value="' + one(s.weight) + '"><span class="unit">kg</span></div></div>' +
      '<div class="field"><label>体脂率</label><div class="input-group"><input class="input" id="w-bf" type="number" step="0.1" value="' + one(s.bf) + '"><span class="unit">%</span></div></div>' +
      '</div>' +
      '<p class="tiny muted" style="margin:12px 0 0;line-height:1.65">建议晨起空腹、排便后测量。体脂秤的绝对值可能有偏差，但同一台秤的趋势很有参考价值。</p>';
    mount(shell("记录身体数据", U.fmt(App.ui.date) + " · 周" + U.weekday(App.ui.date), body,
      '<button class="btn" data-act="close-sheet">取消</button><button class="btn primary" data-act="w-save">保存</button>'));
  }

  function stateLog(date) { return Store.day(date, false) || {}; }

  /* ================= AI 设置 ================= */
  function aiSheet() {
    const s = App.ui.sheet;
    const cfg = Store.get().settings.ai;
    if (s.testing === undefined) s.testing = false;
    if (s.testResult === undefined) s.testResult = "";
    const options = Object.keys(AI.PRESETS).map(function (k) {
      return '<option value="' + k + '"' + (cfg.preset === k ? " selected" : "") + '>' + AI.PRESETS[k].name + '</option>';
    }).join("");
    const body = '<div class="form-grid">' +
      '<div class="field full"><label>服务商预设</label><select class="select" id="ai-preset" data-change="ai-preset">' + options + '</select></div>' +
      '<div class="field full"><label>接口地址 Base URL</label><input class="input" id="ai-base" value="' + esc(cfg.baseUrl) + '" placeholder="https://.../v1"></div>' +
      '<div class="field full"><label>模型名称</label><input class="input" id="ai-model" value="' + esc(cfg.model) + '" placeholder="如 glm-4v-plus / qwen-vl-max-latest"></div>' +
      '<div class="field full"><label>API Key</label>' +
        '<div style="display:flex;gap:8px"><input class="input" id="ai-key" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(cfg.apiKey) + '" placeholder="rk_... / sk-...">' +
        '<button class="btn sm" style="flex:none" data-act="paste-key">粘贴</button></div>' +
        '<div class="tiny muted" style="margin-top:5px">普通输入框，Android 可直接长按粘贴，或点「粘贴」读取剪贴板。</div>' +
      '</div>' +
      '</div>' +
      '<div class="ai-status" style="margin-top:14px">' + ic("lock") + '<div><b>Key 只保存在本机</b><p>请求由 App 直接发往你填写的接口，不经过任何中转服务器。照片仅用于本次识别。</p></div></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-act="ai-test" ' + (s.testing ? "disabled" : "") + '>' + (s.testing ? "测试中…" : "测试连接") + '</button>' +
      '<button class="btn" data-act="ai-clear">清空配置</button></div>' +
      (s.testResult ? '<div class="ai-status ' + (s.testResult.indexOf("成功") === 0 ? "" : "warn") + '" style="margin-top:10px">' + ic(s.testResult.indexOf("成功") === 0 ? "check" : "info") + '<div><b>' + esc(s.testResult) + '</b></div></div>' : '') +
      '<p class="tiny muted" style="margin:14px 0 0;line-height:1.7">修改会自动保存在本机；三项填全后点「保存配置」即可。推荐：DeepSeek deepseek-flash（图文）、智谱 GLM-4V、阿里云百炼 Qwen-VL、OpenAI gpt-4o-mini，都兼容 OpenAI 的 /chat/completions 格式。DeepSeek 旧的 deepseek-chat 只能文字，拍照请选 deepseek-flash。</p>';
    mount(shell("AI 识别设置", "用一个视觉模型识别中餐与训练截图", body,
      '<button class="btn" data-act="close-sheet">取消</button><button class="btn primary" data-act="ai-save">保存配置</button>', { wide: true }));
  }

  /* ================= 编辑单项 ================= */
  function editSheet() {
    const s = App.ui.sheet;
    const it = s.item;
    const body = '<div class="form-grid">' +
      '<div class="field full"><label>食物名称</label><input class="input" id="e-name" value="' + esc(it.name) + '"></div>' +
      '<div class="field"><label>份量</label><div class="input-group"><input class="input" id="e-grams" data-change="edit-grams" type="number" value="' + Math.round(n(it.grams)) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>热量</label><div class="input-group"><input class="input" id="e-kcal" type="number" value="' + Math.round(n(it.kcal)) + '"><span class="unit">kcal</span></div></div>' +
      '<div class="field"><label>蛋白质</label><div class="input-group"><input class="input" id="e-p" type="number" step="0.1" value="' + one(it.p) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>脂肪</label><div class="input-group"><input class="input" id="e-f" type="number" step="0.1" value="' + one(it.f) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>碳水</label><div class="input-group"><input class="input" id="e-c" type="number" step="0.1" value="' + one(it.c) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>钠</label><div class="input-group"><input class="input" id="e-sodium" type="number" value="' + Math.round(Nutrition.itemSodium(it)) + '"><span class="unit">mg</span></div></div>' +
      '</div>' +
      '<button class="btn danger wide" style="margin-top:16px" data-act="edit-delete">' + ic("trash") + '删除这一项</button>';
    mount(shell("编辑食物", mealName(s.meal) + " · " + U.fmt(s.date), body,
      '<button class="btn" data-act="close-sheet">取消</button><button class="btn primary" data-act="edit-save">保存</button>'));
  }

  /* ================= 渲染入口 ================= */
  function compareVersion(a, b) {
    const pa = String(a || "").replace(/^v/i, "").split(/[.\-+]/).map(function (x) { return parseInt(x, 10) || 0; });
    const pb = String(b || "").replace(/^v/i, "").split(/[.\-+]/).map(function (x) { return parseInt(x, 10) || 0; });
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }

  function updateSheet() {
    const s = App.ui.sheet;
    const current = (window.App && App.version) || "1.0.1";
    let body = "";
    if (s.status === "checking") {
      body = '<div class="analyzing"><div class="spinner"></div><p>正在读取 GitHub Release…</p></div>';
    } else {
      const r = s.result || {};
      if (!r.ok) {
        body = '<div class="ai-status warn">' + ic("info") + '<div><b>检查更新失败</b><p>' + esc(r.error || "网络错误") + '</p></div></div>' +
          '<p class="tiny muted" style="margin-top:12px;line-height:1.7">请确认手机能访问 GitHub。也可以直接打开发布页手动下载。</p>' +
          '<button class="btn wide" style="margin-top:12px" data-act="open-url" data-url="https://github.com/llyxc-zht/calorie-os/releases/latest">打开发布页</button>';
      } else {
        const latest = r.version || "";
        const cmp = compareVersion(latest, current);
        if (cmp > 0) {
          body = '<div class="forecast-big">发现新版本 <small>' + esc(latest) + '</small></div>' +
            '<p class="small muted" style="margin:6px 0 12px">当前 v' + esc(current) + '，可以下载覆盖安装，记录会保留。</p>';
        } else if (cmp === 0) {
          body = '<div class="forecast-big">已是最新版本 <small>v' + esc(current) + '</small></div>' +
            '<p class="small muted" style="margin:6px 0 12px">你正在使用最新版。</p>';
        } else {
          body = '<div class="forecast-big">当前版本较新 <small>v' + esc(current) + '</small></div>' +
            '<p class="small muted" style="margin:6px 0 12px">GitHub 上的最新发布是 ' + esc(latest) + '。</p>';
        }
        if (r.notes) {
          body += '<div class="ai-status" style="margin-top:12px">' + ic("info") + '<div><b>版本说明</b><div class="tiny" style="margin-top:5px;max-height:180px;overflow:auto;white-space:pre-wrap;line-height:1.6">' + esc(r.notes) + '</div></div></div>';
        }
        const buttons = [];
        if (cmp > 0 && r.apkUrl && !s.downloading && !s.downloaded) {
          buttons.push('<button class="btn primary" data-act="update-download">' + ic("download") + '下载并安装 APK</button>');
        }
        if (r.pageUrl) {
          buttons.push('<button class="btn" data-act="open-url" data-url="' + esc(r.pageUrl) + '">打开发布页</button>');
        }
        if (buttons.length) {
          body += '<div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">' + buttons.join("") + '</div>';
        }
        if (s.downloading) {
          const pct = Math.max(0, Math.min(100, s.downloadPct || 0));
          body += '<div class="ai-status" style="margin-top:14px">' + ic("download") + '<div><b>正在下载更新 <span id="dl-pct">' + pct + '%</span></b>' +
            '<div class="progress-track" style="width:100%;margin-top:7px"><i id="dl-bar" style="width:' + pct + '%;animation:none"></i></div>' +
            '<p>下载由系统 DownloadManager 完成，通知栏也能看到进度；完成后会自动打开安装界面。</p></div></div>';
        }
        if (s.downloaded) {
          body += '<div class="ai-status" style="margin-top:14px">' + ic("check") + '<div><b>下载完成</b><p>已触发系统安装界面；若没有弹出，请在系统设置中允许「热量管家」安装未知应用后重试。</p></div></div>';
        }
        if (s.downloadError) {
          body += '<div class="ai-status warn" style="margin-top:14px">' + ic("info") + '<div><b>下载失败</b><p>' + esc(s.downloadError) + '</p>' +
            (s.result && s.result.apkUrl ? '<button class="btn sm" style="margin-top:8px" data-act="open-url" data-url="' + esc(s.result.apkUrl) + '">用浏览器下载 APK</button>' : '') +
            '</div></div>';
        }
        body += '<p class="tiny muted" style="margin-top:12px;line-height:1.7">下载在 App 内完成，通知栏可看进度；安装时请允许「热量管家」安装未知应用。同签名覆盖安装会保留本机记录。</p>';
      }
    }
    mount(shell("检查更新", "当前版本 v" + current, body, "", { wide: true }));
  }

  function resultEditSheet() {
    const s = App.ui.sheet;
    const it = s.item;
    const body = '<div class="form-grid">' +
      '<div class="field full"><label>菜品名称</label><input class="input" id="re-name" value="' + esc(it.name) + '"></div>' +
      '<div class="field"><label>份量</label><div class="input-group"><input class="input" id="re-grams" data-change="re-grams" type="number" value="' + Math.round(n(it.grams)) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>热量</label><div class="input-group"><input class="input" id="re-kcal" type="number" value="' + Math.round(n(it.kcal)) + '"><span class="unit">kcal</span></div></div>' +
      '<div class="field"><label>蛋白质</label><div class="input-group"><input class="input" id="re-p" type="number" step="0.1" value="' + one(it.p) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>脂肪</label><div class="input-group"><input class="input" id="re-f" type="number" step="0.1" value="' + one(it.f) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>碳水</label><div class="input-group"><input class="input" id="re-c" type="number" step="0.1" value="' + one(it.c) + '"><span class="unit">g</span></div></div>' +
      '<div class="field"><label>钠</label><div class="input-group"><input class="input" id="re-sodium" type="number" value="' + Math.round(Nutrition.itemSodium(it)) + '"><span class="unit">mg</span></div></div>' +
      '</div>' +
      '<p class="tiny muted" style="margin:10px 0 0;line-height:1.65">改份量会自动按比例换算营养；也可以单独改菜名和营养值。只影响这一次识别结果，保存后才会写入当天饮食。</p>' +
      '<button class="btn danger wide" style="margin-top:14px" data-act="result-edit-delete">' + ic("trash") + '删除这一项</button>';
    mount(shell("编辑识别结果", "第 " + (s.index + 1) + " 项 · 只影响本次记录", body,
      '<button class="btn" data-act="result-edit-back">返回</button><button class="btn primary" data-act="result-edit-save">保存这一项</button>', { wide: true }));
  }

  function activitySheet() {
    const s = App.ui.sheet;
    const d = Store.day(App.ui.date, false) || {};
    if (s.steps === undefined) s.steps = d.steps === null || d.steps === undefined ? "" : d.steps;
    if (s.watchKcal === undefined) s.watchKcal = d.watchKcal === null || d.watchKcal === undefined ? "" : d.watchKcal;
    if (!s.watchKind) s.watchKind = d.watchKind || "active";
    const body = '<div class="form-grid">' +
      '<div class="field"><label>今日步数</label><div class="input-group"><input class="input" id="act-steps" type="number" inputmode="numeric" value="' + esc(s.steps) + '" placeholder="例如 8200"><span class="unit">步</span></div></div>' +
      '<div class="field"><label>手表热量</label><div class="input-group"><input class="input" id="act-watch" type="number" inputmode="numeric" value="' + esc(s.watchKcal) + '" placeholder="例如 320"><span class="unit">kcal</span></div></div>' +
      '</div>' +
      '<div class="field" style="margin-top:12px"><label>手表显示的是哪种热量？</label>' +
        '<div class="seg"><button class="' + (s.watchKind === "active" ? "active" : "") + '" data-act="act-kind" data-kind="active">活动热量（不含静息）</button>' +
        '<button class="' + (s.watchKind === "total" ? "active" : "") + '" data-act="act-kind" data-kind="total">总消耗（含静息）</button></div>' +
      '</div>' +
      '<div class="ai-status" style="margin-top:14px">' + ic("info") + '<div><b>用途：估算活动系数</b>' +
        '<p>Apple 健身/华为运动健康里的「活动热量 / 动态热量」不含基础代谢，选「活动热量」；如果手表只显示「总消耗 / 总卡路里」，选「总消耗」。这些数据只用于长期估算，不会直接重复加进当天预算。</p></div></div>' +
      '<p class="tiny muted" style="margin:12px 0 0;line-height:1.7">建议连续记录 7–14 天，App 会用步数、手表热量和体重趋势估算你真实的活动系数，并给出目标摄入建议。</p>';
    mount(shell("活动与手表", U.fmt(App.ui.date) + " · 用于校准活动系数", body,
      '<button class="btn" data-act="close-sheet">取消</button><button class="btn primary" data-act="act-save">保存</button>', { wide: true }));
  }

  /* ================= 放纵餐 ================= */
  function cheatSheet() {
    const s = App.ui.sheet;
    const date = s.date || App.ui.date;
    const d = Store.day(date, false) || {};
    const rows = MEALS.map(function (m) {
      const cheat = Store.isCheatMeal(d, m);
      const items = (d.meals && d.meals[m]) || [];
      const kc = items.reduce(function (a, it) { return a + n(it.kcal); }, 0);
      const desc = cheat
        ? (items.length ? items.length + " 项记录保留 · 不参与当天统计" : "这顿不记录")
        : (items.length ? items.length + " 项 · " + kfmt(kc) + " kcal" : "未记录");
      return '<div class="cheat-meal' + (cheat ? " active" : "") + '">' +
        '<div class="meal-ico">' + ic(mealIcon(m)) + '</div>' +
        '<div class="cm-main"><b>' + mealName(m) + (cheat ? ' <span class="cheat-mini">' + ic("flag") + '放纵餐</span>' : '') + '</b><span>' + desc + '</span></div>' +
        '<button class="btn sm' + (cheat ? " danger" : "") + '" data-act="toggle-cheat" data-meal="' + m + '">' + (cheat ? "取消标记" : "设为放纵餐") + '</button>' +
      '</div>';
    }).join("");
    const body = '<div class="ai-status cheat-tip">' + ic("info") + '<div><b>放纵日不参与缺口和预测</b><p>标记后，这一天不计入热量缺口、近 14 天平均摄入和体脂预测；其他餐仍可正常记录。取消标记后恢复统计。</p></div></div>' +
      '<div class="cheat-meals">' + rows + '</div>' +
      '<p class="tiny muted" style="margin:12px 0 0;line-height:1.7">通常一顿就够了，也可以同时标记多顿。如果这顿之前已经记录过食物，记录会保留，但当天仍按放纵日处理。</p>';
    mount(shell("放纵餐", U.fmt(date) + " · 把某一顿设为放纵餐", body,
      '<button class="btn primary" data-act="close-sheet">完成</button>', { wide: true }));
  }

  /* ================= 饮食决策：问问能不能吃 ================= */
  function adviceResultHtml(r) {
    const nut = r.nutrition || {};
    const ctx = App.adviceContext();
    const rem = ctx.remaining;
    const rec = Math.max(0, Math.round(n(r.recommendedGrams)));
    const serve = Math.max(1, Math.round(n(r.servingGrams) || 100));
    const useRec = rec > 0;
    const factor = useRec ? rec / serve : 1;
    const use = {
      kcal: n(nut.kcal) * factor,
      protein: n(nut.protein) * factor,
      fat: n(nut.fat) * factor,
      carbs: n(nut.carbs) * factor,
      sodium: n(nut.sodium) * factor
    };
    const verdict = r.verdict || "limit";
    const label = verdict === "yes" ? "可以吃" : verdict === "limit" ? "可以吃，但要调整" : "今天不建议";
    const cls = verdict === "yes" ? "lime" : verdict === "limit" ? "amber" : "coral";
    const fmtVal = function (v, digits) {
      const x = n(v);
      return digits ? (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "") : kfmt(x);
    };
    const overText = function (v, unit, digits) {
      const x = n(v);
      return (x < 0 ? "超 " : "剩 ") + fmtVal(Math.abs(x), digits) + " " + unit;
    };
    const after = {
      kcal: n(rem.kcal) - use.kcal,
      protein: n(rem.protein) - use.protein,
      fat: n(rem.fat) - use.fat,
      carbs: n(rem.carbs) - use.carbs
    };
    const compareRow = function (labelText, used, remain, unit, digits) {
      const u = n(used), rv = n(remain);
      const ratio = rv > 0 ? Math.max(0, Math.min(100, u / rv * 100)) : (u > 0 ? 100 : 0);
      const over = rv < 0 || u > rv + (digits ? 0.05 : 0.5);
      return '<div class="advice-row' + (over ? " over" : "") + '"><div class="ar-top"><span>' + labelText + '</span><b>' + fmtVal(u, digits) + ' ' + unit + '</b><em>' +
        (rv < 0 ? "已超 " + fmtVal(-rv, digits) : "剩 " + fmtVal(rv, digits)) + ' ' + unit + '</em></div>' +
        '<div class="ar-bar"><i style="width:' + ratio.toFixed(1) + '%"></i></div></div>';
    };
    let html = '<div class="advice-result">' +
      '<div class="advice-result-head"><div><div class="advice-food">' + esc(r.food || "") + '</div>' +
        '<div class="advice-serving">一份估算：' + esc(r.serving || ("约 " + serve + "g")) + ' · ' + kfmt(n(nut.kcal)) + ' kcal</div></div>' +
        '<span class="badge ' + cls + '">' + label + '</span></div>' +
      '<div class="advice-headline">' + esc(r.headline || "") + '</div>';
    if (useRec) {
      html += '<div class="advice-portion"><b>建议吃：约 ' + rec + 'g</b><span>' +
        (rec >= serve * 0.98 ? "一份" : "一份的 " + Math.round(factor * 100) + "%") + ' · 约 ' + kfmt(use.kcal) + ' kcal</span></div>';
    } else {
      html += '<div class="advice-portion warn"><b>今天先不吃这一份</b><span>吃完会挤占后面的额度</span></div>';
    }
    html += '<div class="advice-compare"><div class="advice-compare-title">' + (useRec ? "建议份量 vs 距范围上限余量" : "一份吃完 vs 距范围上限余量") + '</div>' +
      compareRow("热量", use.kcal, rem.kcal, "kcal", false) +
      compareRow("蛋白质", use.protein, rem.protein, "g", true) +
      compareRow("脂肪", use.fat, rem.fat, "g", true) +
      compareRow("碳水", use.carbs, rem.carbs, "g", true) +
      compareRow("钠", use.sodium, rem.sodium, "mg", false) +
      '</div>';
    html += '<div class="advice-after"><span class="aa-label">' + (useRec ? "按建议份量吃完后" : "如果整份吃完") + '</span>' +
      '<span' + (after.kcal < 0 ? ' class="over"' : '') + '>热量 ' + overText(after.kcal, "kcal", false) + '</span>' +
      '<span' + (after.carbs < 0 ? ' class="over"' : '') + '>碳水 ' + overText(after.carbs, "g", true) + '</span>' +
      '<span' + (after.protein < 0 ? ' class="over"' : '') + '>蛋白 ' + overText(after.protein, "g", true) + '</span>' +
      '<span' + (after.fat < 0 ? ' class="over"' : '') + '>脂肪 ' + overText(after.fat, "g", true) + '</span>' +
      '</div>';
    if (r.reasons && r.reasons.length) {
      html += '<div class="advice-block"><div class="advice-block-title">为什么</div><ul class="advice-list">' +
        r.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul></div>';
    }
    if (r.tips && r.tips.length) {
      html += '<div class="advice-block"><div class="advice-block-title">怎么吃 / 怎么办</div><ul class="advice-list tips">' +
        r.tips.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul></div>';
    }
    if (r.alternatives && r.alternatives.length) {
      html += '<div class="advice-block"><div class="advice-block-title">更合适的替代</div><ul class="advice-list alt">' +
        r.alternatives.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul></div>';
    }
    if (useRec) {
      html += '<button class="btn primary wide" style="margin-top:14px" data-act="advice-log">' + ic("plus") + '按这份记入饮食</button>';
    }
    html += '<div class="tiny muted advice-footnote">' + (r.source === "ai" ? "AI 估算" : "本地食物库估算") +
      (r.confidence ? " · 置信度 " + Math.round(r.confidence * 100) + "%" : "") + ' · 仅供参考，可按实际份量修改</div></div>';
    return html;
  }

  function adviceSheet() {
    const s = App.ui.sheet;
    if (s.query === undefined) s.query = "";
    if (s.result === undefined) s.result = null;
    if (s.busy === undefined) s.busy = false;
    if (!s.aiError) s.aiError = "";
    const ctx = App.adviceContext();
    const rem = ctx.remaining;
    const budgetCell = function (label, v, unit, digits) {
      const x = n(v);
      const over = x < 0;
      const txt = digits ? (Math.round(Math.abs(x) * 10) / 10).toFixed(1).replace(/\.0$/, "") : kfmt(Math.abs(x));
      return '<div class="advice-budget-cell' + (over ? " over" : "") + '"><span>' + label + '</span><b>' + (over ? "已超 " : "") + txt + '</b><em>' + unit + '</em></div>';
    };
    let body = '<div class="advice-budget"><div class="ab-head"><b>今天距离范围上限的额度</b><span>' + U.fmt(U.today()) +
      ' · 已摄入 ' + kfmt(ctx.consumed.kcal) + ' / 可摄入 ' + kfmt(ctx.allowance) + ' kcal</span></div><div class="ab-grid">' +
      budgetCell("热量", rem.kcal, "kcal", false) +
      budgetCell("蛋白质", rem.protein, "g", true) +
      budgetCell("脂肪", rem.fat, "g", true) +
      budgetCell("碳水", rem.carbs, "g", true) +
      budgetCell("钠", rem.sodium, "mg", false) +
      '</div></div>' +
      '<div class="field advice-q-field"><label>想吃什么？随时问一句</label><div class="advice-q-wrap">' +
        '<div class="search-box advice-search">' + ic("search") + '<input class="input" id="advice-q" data-input="advice-q" value="' + esc(s.query) + '" placeholder="比如：豌杂面怎么样？" autocomplete="off"></div>' +
        '<button class="btn primary" data-act="advice-ask"' + (s.busy ? " disabled" : "") + '>' + ic("sparkles") + (AI.ready() ? "问 AI" : "本地估算") + '</button>' +
      '</div></div>' +
      '<div class="advice-chips">' + ["豌杂面", "奶茶", "炸鸡", "鸡蛋", "苹果", "酸奶"].map(function (q) {
        return '<button class="chip" data-act="advice-chip" data-q="' + esc(q) + '"' + (s.busy ? " disabled" : "") + '>' + q + '</button>';
      }).join("") + '</div>';
    if (!AI.ready()) {
      body += '<div class="ai-status warn">' + ic("info") + '<div><b>还没配置 AI 接口</b><p>现在只能用本地食物库估算，问「豌杂面」这类库里有记录的食物可以；自由描述的菜可能认不出来。配置接口后可用 AI 估算任意食物。</p><button class="btn sm" style="margin-top:8px" data-act="open-ai">去配置</button></div></div>';
    }
    body += '<div class="tiny muted advice-hint">会结合今天的碳蛋脂、钠范围和剩余热量判断；只发送问题、范围和剩余数值，不发送照片。</div>';
    if (s.busy) body += analyzingBlock("正在估算这份食物的营养，并对照今天的碳蛋脂和钠范围…");
    if (s.aiError) body += '<div class="ai-status warn">' + ic("info") + '<div><b>AI 调用失败</b><p>' + esc(s.aiError) + '</p></div></div>';
    if (s.error) body += '<div class="ai-status warn">' + ic("info") + '<div><b>无法判断</b><p>' + esc(s.error) + '</p></div></div>';
    if (s.result) body += adviceResultHtml(s.result);
    mount(shell("问问能不能吃", "结合今天的范围与上限，判断现在适不适合吃", body, "", { wide: true }));
  }

  async function runAdvice(query) {
    const s = App.ui.sheet;
    if (!s || s.type !== "advice" || s.busy) return;
    const q = String(query || "").trim();
    if (!q) { App.toast("先说说想吃什么", "error"); return; }
    const hasAI = AI.ready();
    s.query = q;
    s.busy = true;
    s.result = null;
    s.error = "";
    s.aiError = "";
    render();
    const ctx = App.adviceContext();
    if (!hasAI) {
      try {
        const local = Nutrition.localFoodAdvice(q, ctx);
        if (local) s.result = local;
        else s.error = "还没配置 AI，而且本地食物库没有匹配到「" + q + "」。可以到「我的计划 → AI 识别」配置接口，或换成更具体的食物名。";
      } catch (e) {
        s.error = "本地估算失败：" + (e && e.message ? e.message : e);
      }
      if (App.ui.sheet !== s) return;
      s.busy = false;
      render();
      return;
    }
    try {
      const res = await AI.adviseFood(q, ctx);
      if (App.ui.sheet !== s) return;
      s.result = res;
    } catch (e) {
      if (App.ui.sheet !== s) return;
      let local = null;
      try { local = Nutrition.localFoodAdvice(q, ctx); } catch (_) {}
      if (local) {
        s.result = local;
        s.aiError = (e && e.message ? e.message : String(e)) + "。已改用本地食物库估算。";
      } else {
        s.error = (e && e.message ? e.message : String(e)) + "。本地食物库也没有匹配到，请检查 AI 设置或换个说法。";
      }
    }
    if (App.ui.sheet !== s) return;
    s.busy = false;
    render();
  }

  function render() {
    const s = App.ui.sheet;
    if (!s) return;
    if (s.type === "food") foodSheet();
    else if (s.type === "exercise") exerciseSheet();
    else if (s.type === "weight") weightSheet();
    else if (s.type === "activity") activitySheet();
    else if (s.type === "cheat") cheatSheet();
    else if (s.type === "advice") adviceSheet();
    else if (s.type === "ai") aiSheet();
    else if (s.type === "edit") editSheet();
    else if (s.type === "result-edit") resultEditSheet();
    else if (s.type === "update") updateSheet();
  }

  /* ================= 引导 ================= */
  let onb = null;
  const ONB_DRAFT = "rm_onboard_draft_v1";

  function onboard() {
    const st = Store.get();
    const p = st.profile;
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(ONB_DRAFT) || "null"); } catch (e) { draft = null; }
    if (st.onboarded) { draft = null; localStorage.removeItem(ONB_DRAFT); }
    onb = Object.assign({
      step: 0,
      name: p.name || "",
      sex: p.sex || "male",
      age: p.age || 25,
      height: p.height || 175,
      weight: p.weight || 70,
      bodyFat: p.bodyFat || 18,
      activity: p.activity || 1.35,
      goalRate: p.goalRate === undefined ? 0.5 : p.goalRate,
      targetBodyFat: p.targetBodyFat || 15,
      proteinPerKg: p.proteinPerKg || 1.8,
      aiPreset: (st.settings.ai && st.settings.ai.preset) || "robowam",
      aiBase: (st.settings.ai && st.settings.ai.baseUrl) || AI.PRESETS.robowam.baseUrl,
      aiModel: (st.settings.ai && st.settings.ai.model) || AI.PRESETS.robowam.model,
      aiKey: (st.settings.ai && st.settings.ai.apiKey) || ""
    }, draft || {});
    onb.step = Math.min(3, Math.max(0, Number(onb.step) || 0));
    renderOnboard();
  }

  function collectOnboard() {
    if (!onb) return;
    const g = function (id) { const el = $("#" + id); return el ? el.value : undefined; };
    if (g("ob-name") !== undefined) onb.name = g("ob-name").trim();
    if (g("ob-age") !== undefined) onb.age = App.clamp(n(g("ob-age")), 12, 90);
    if (g("ob-height") !== undefined) onb.height = App.clamp(n(g("ob-height")), 120, 230);
    if (g("ob-weight") !== undefined) onb.weight = App.clamp(n(g("ob-weight")), 30, 250);
    if (g("ob-bf") !== undefined) onb.bodyFat = App.clamp(n(g("ob-bf")), 3, 60);
    if (g("ob-target") !== undefined) onb.targetBodyFat = App.clamp(n(g("ob-target")), 3, 60);
    if (g("ob-protein") !== undefined) onb.proteinPerKg = n(g("ob-protein")) || 1.8;
    if (g("ob-ai-preset") !== undefined) onb.aiPreset = g("ob-ai-preset");
    if (g("ob-ai-base") !== undefined) onb.aiBase = g("ob-ai-base").trim();
    if (g("ob-ai-model") !== undefined) onb.aiModel = g("ob-ai-model").trim();
    if (g("ob-ai-key") !== undefined) onb.aiKey = g("ob-ai-key").trim();
  }

  function saveOnbDraft() {
    if (!onb) return;
    try { localStorage.setItem(ONB_DRAFT, JSON.stringify(onb)); } catch (e) { }
  }

  function onboardPlan() {
    const bmr = Nutrition.bmr(onb, onb.weight, onb.bodyFat);
    const tdee = bmr * onb.activity;
    const deficit = onb.goalRate * 7700 / 7;
    const target = Math.max(onb.sex === "female" ? 1200 : 1500, Math.round(tdee - deficit));
    const weeklyFat = onb.goalRate;
    const bf = onb.bodyFat;
    const fatMass = onb.weight * bf / 100;
    const lean = onb.weight - fatMass;
    let weeks = null;
    if (onb.targetBodyFat < bf && weeklyFat > 0) {
      let fm = fatMass;
      for (let w = 1; w <= 104; w++) {
        fm -= weeklyFat;
        const wt = fm + lean;
        if (fm / wt * 100 <= onb.targetBodyFat) { weeks = w; break; }
        if (fm <= 1) break;
      }
    }
    return { bmr: bmr, tdee: tdee, target: target, weeks: weeks };
  }

  function renderOnboard() {
    if (!onb) return;
    saveOnbDraft();
    const root = $("#modal-root");
    const dots = [0, 1, 2, 3].map(function (i) { return '<i class="' + (i <= onb.step ? "on" : "") + '"></i>'; }).join("");
    let body = "";
    if (onb.step === 0) {
      body = '<h1>先认识一下你</h1><p class="sub">这些数据只用来计算基础代谢和每日预算，保存在本机。</p>' +
        '<div class="form-grid">' +
          '<div class="field full"><label>怎么称呼你</label><input class="input" id="ob-name" value="' + esc(onb.name) + '" placeholder="可留空"></div>' +
          '<div class="field"><label>性别</label><div class="seg"><button class="' + (onb.sex === "male" ? "active" : "") + '" data-act="onb-sex" data-sex="male">男</button><button class="' + (onb.sex === "female" ? "active" : "") + '" data-act="onb-sex" data-sex="female">女</button></div></div>' +
          '<div class="field"><label>年龄</label><div class="input-group"><input class="input" id="ob-age" type="number" value="' + onb.age + '"><span class="unit">岁</span></div></div>' +
          '<div class="field"><label>身高</label><div class="input-group"><input class="input" id="ob-height" type="number" value="' + onb.height + '"><span class="unit">cm</span></div></div>' +
          '<div class="field"><label>体重</label><div class="input-group"><input class="input" id="ob-weight" type="number" step="0.1" value="' + one(onb.weight) + '"><span class="unit">kg</span></div></div>' +
          '<div class="field full"><label>体脂率（不知道可以先估）</label><div class="input-group"><input class="input" id="ob-bf" type="number" step="0.1" value="' + one(onb.bodyFat) + '"><span class="unit">%</span></div></div>' +
        '</div>' +
        '<p class="tiny muted" style="margin-top:10px">男性 15–20%、女性 22–28% 属于常见范围。没有体脂秤可先用估算值。</p>';
    } else if (onb.step === 1) {
      body = '<h1>你平时动得多吗？</h1><p class="sub">这里只算日常活动，不含正式训练；训练会单独记录并加回预算。</p>' +
        [["1.2", "久坐少动", "办公室久坐，几乎不运动", "window"], ["1.35", "轻度活动", "每周 1–3 次轻运动，日常走动较多", "walk"], ["1.5", "中度活动", "每周 3–5 次训练，或工作需经常走动", "zap"], ["1.65", "高强度", "体力工作，或每周 6–7 次训练", "flame"]].map(function (x) {
          return '<button class="setting-row" style="width:100%;text-align:left;border-radius:14px;padding:13px;margin-bottom:8px;border:1px solid ' + (String(onb.activity) === x[0] ? "rgba(215,255,106,.4)" : "var(--line)") + ';background:' + (String(onb.activity) === x[0] ? "rgba(215,255,106,.07)" : "var(--panel-2)") + '" data-act="onb-activity" data-v="' + x[0] + '">' +
            '<div class="sl"><b>' + x[1] + ' <span style="color:var(--muted);font-weight:500">×' + x[0] + '</span></b><span>' + x[2] + '</span></div>' +
            (String(onb.activity) === x[0] ? '<span style="color:var(--lime)">' + ic("check") + '</span>' : '') + '</button>';
        }).join("");
    } else if (onb.step === 2) {
      const plan = onboardPlan();
      body = '<h1>设定你的目标</h1><p class="sub">推荐每周减 0.5kg 左右，兼顾速度和肌肉保留。</p>' +
        '<label style="font-size:calc(10.5px * var(--fs));color:var(--muted);font-weight:600">每周减重速度</label>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 16px">' +
          [[0, "维持"], [0.25, "−0.25 kg"], [0.5, "−0.5 kg"], [0.75, "−0.75 kg"]].map(function (x) {
            return '<button class="chip ' + (Number(onb.goalRate) === x[0] ? "active" : "") + '" data-act="onb-rate" data-v="' + x[0] + '">' + x[1] + '/周</button>';
          }).join("") + '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>目标体脂率</label><div class="input-group"><input class="input" id="ob-target" type="number" step="0.1" value="' + one(onb.targetBodyFat) + '"><span class="unit">%</span></div></div>' +
          '<div class="field"><label>蛋白质上限（最低 1.2 g/kg）</label><select class="select" id="ob-protein"><option value="1.6"' + (Number(onb.proteinPerKg) === 1.6 ? " selected" : "") + '>1.6 g/kg 轻松</option><option value="1.8"' + (Number(onb.proteinPerKg) === 1.8 ? " selected" : "") + '>1.8 g/kg 推荐</option><option value="2.0"' + (Number(onb.proteinPerKg) === 2.0 ? " selected" : "") + '>2.0 g/kg 高蛋白</option></select></div>' +
        '</div>' +
        '<div class="plan-preview">' +
          '<div class="plan-line"><span>基础代谢 BMR</span><b>' + kfmt(plan.bmr) + ' kcal</b></div>' +
          '<div class="plan-line"><span>每日总消耗 TDEE</span><b>' + kfmt(plan.tdee) + ' kcal</b></div>' +
          '<div class="plan-line"><span>每日目标摄入</span><b class="lime">' + kfmt(plan.target) + ' kcal</b></div>' +
          '<div class="plan-line"><span>预计达到目标体脂</span><b class="lime">' + (onb.goalRate === 0 ? "维持现状" : plan.weeks ? "约 " + plan.weeks + " 周" : "需更长时间") + '</b></div>' +
        '</div>';
    } else {
      const aiOptions = '<option value="">稍后配置</option>' + Object.keys(AI.PRESETS).map(function (k) {
        return '<option value="' + k + '"' + (onb.aiPreset === k ? " selected" : "") + '>' + AI.PRESETS[k].name + '</option>';
      }).join("");
      body = '<h1>配置拍照识别</h1><p class="sub">可选。填了以后就能拍照记一餐、识别训练截图；不填也能用文字/搜索记录。</p>' +
        '<div class="form-grid">' +
          '<div class="field full"><label>视觉模型预设</label><select class="select" id="ob-ai-preset" data-change="onb-ai-preset">' + aiOptions + '</select></div>' +
          '<div class="field full"><label>Base URL</label><input class="input" id="ob-ai-base" value="' + esc(onb.aiBase) + '" placeholder="https://.../v1"></div>' +
          '<div class="field full"><label>模型名称</label><input class="input" id="ob-ai-model" value="' + esc(onb.aiModel) + '" placeholder="如 glm-4v-plus / qwen-vl-max-latest"></div>' +
          '<div class="field full"><label>API Key</label><div style="display:flex;gap:8px"><input class="input" id="ob-ai-key" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(onb.aiKey) + '" placeholder="rk_... / sk-..."><button class="btn sm" style="flex:none" data-act="onb-paste-key">粘贴</button></div></div>' +
        '</div>' +
        '<div class="ai-status" style="margin-top:14px">' + ic("lock") + '<div><b>Key 只保存在本机</b><p>拍照识别需要兼容 OpenAI Chat Completions 的视觉模型；可以稍后在「我的计划 → AI 识别」里修改和测试连接。</p></div></div>' +
        '<p class="tiny muted" style="margin:12px 0 0;line-height:1.7">推荐：Robowam Relay、DeepSeek deepseek-flash、智谱 GLM-4V、阿里云 Qwen-VL。没有 Key 先跳过即可。</p>';
    }
    root.innerHTML = '<div class="onboard"><div class="onboard-card fade-up">' +
      '<div class="onboard-logo"><div class="brand-mark"><svg viewBox="0 0 32 32"><path d="M16 4c.6 4.6 2.3 6.8 4.6 9.2C23.2 15.8 25 18 25 21.2 25 26 21 29 16 29s-9-3-9-7.8c0-3.2 1.8-5.4 4.4-8C13.7 10.8 15.4 8.6 16 4Z" fill="currentColor"/><path d="M16 17c.3 2 1.2 3 2.3 4.1.9.9 1.5 1.7 1.5 2.8 0 1.9-1.7 3.1-3.8 3.1s-3.8-1.2-3.8-3.1c0-1.1.6-1.9 1.5-2.8C14.8 20 15.7 19 16 17Z" fill="#0b0d0c" opacity=".9"/></svg></div>' +
        '<div class="brand-text"><b>热量管家</b><span>CALORIE OS</span></div></div>' +
      '<div class="steps-dots">' + dots + '</div>' + body +
      '<div style="display:flex;gap:10px;margin-top:22px">' +
        (onb.step > 0 ? '<button class="btn" data-act="onb-prev" style="flex:0 0 90px">上一步</button>' : '') +
        '<button class="btn primary" style="flex:1" data-act="onb-next">' + (onb.step === 3 ? "开始使用" : "下一步") + ic("right") + '</button>' +
      '</div>' +
      '<p class="tiny muted" style="text-align:center;margin:14px 0 0">所有数据保存在本机 · 无需注册</p>' +
    '</div></div>';
  }

  function finishOnboard() {
    collectOnboard();
    const target = $("#ob-target");
    const protein = $("#ob-protein");
    if (target) onb.targetBodyFat = App.clamp(n(target.value), 3, 60);
    if (protein) onb.proteinPerKg = n(protein.value) || 1.8;
    const st = Store.get();
    st.profile = Object.assign(st.profile, {
      name: onb.name || "",
      sex: onb.sex,
      age: onb.age,
      height: onb.height,
      weight: onb.weight,
      bodyFat: onb.bodyFat,
      activity: onb.activity,
      goalRate: onb.goalRate,
      targetBodyFat: onb.targetBodyFat,
      proteinPerKg: onb.proteinPerKg
    });
    st.onboarded = true;
    if (onb.aiPreset) {
      st.settings.ai = {
        preset: onb.aiPreset,
        baseUrl: onb.aiBase || "",
        model: onb.aiModel || "",
        apiKey: onb.aiKey || ""
      };
    }
    Store.setBody(U.today(), onb.weight, onb.bodyFat);
    Store.save();
    onb = null;
    localStorage.removeItem(ONB_DRAFT);
    $("#modal-root").innerHTML = "";
    App.render();
    App.toast("计划已生成，开始记录吧");
  }

  /* ================= 文件读取 ================= */
  function readImage(file, maxSize) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error("没有选择图片"));
      if (!/^image\//.test(file.type)) return reject(new Error("请选择图片文件"));
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error("读取图片失败")); };
      reader.onload = function () {
        const img = new Image();
        img.onerror = function () { reject(new Error("图片格式不支持")); };
        img.onload = function () {
          const max = maxSize || 1100;
          let w = img.width, h = img.height;
          const scale = Math.min(1, max / Math.max(w, h));
          w = Math.round(w * scale); h = Math.round(h * scale);
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", 0.84));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ================= 动作 ================= */
  const actions = {
    "pick-gallery": function () {
      const s = App.ui.sheet;
      if (window.AndroidBridge && typeof AndroidBridge.pickImage === "function") {
        AndroidBridge.pickImage();
        return;
      }
      const id = s && s.type === "exercise" ? "train-photo-file" : "food-photo-file";
      const inp = document.getElementById(id);
      if (inp) inp.click();
    },
    "food-mode": function (el) {
      const s = App.ui.sheet;
      s.mode = el.dataset.mode;
      s.error = "";
      render();
    },
    "food-meal": function (el) {
      const s = App.ui.sheet;
      s.meal = el.dataset.meal;
      Store.get().settings.lastMeal = s.meal;
      render();
    },
    "food-remove-photo": function () {
      const s = App.ui.sheet;
      s.photo = null; s.items = []; s.error = "";
      render();
    },
    "food-del-item": function (el) {
      const s = App.ui.sheet;
      s.items.splice(+el.dataset.i, 1);
      render();
    },
    "food-edit-result": function (el) {
      const s = App.ui.sheet;
      const i = +el.dataset.i;
      const it = s.items[i];
      if (!it) return;
      App.openSheet("result-edit", {
        food: s,
        index: i,
        item: Object.assign({}, it),
        orig: { grams: n(it.grams), kcal: n(it.kcal), p: n(it.p), f: n(it.f), c: n(it.c), sodium: Nutrition.itemSodium(it) }
      });
    },
    "result-edit-back": function () {
      const s = App.ui.sheet;
      if (s && s.food) { App.ui.sheet = s.food; Sheets.render(); }
    },
    "result-edit-save": function () {
      const s = App.ui.sheet;
      if (!s || !s.food) return;
      const it = s.item;
      it.name = (($("#re-name") || {}).value || it.name).trim() || it.name;
      it.grams = App.clamp(n(($("#re-grams") || {}).value), 1, 3000);
      it.kcal = Math.max(0, Math.round(n(($("#re-kcal") || {}).value)));
      it.p = Math.max(0, n(($("#re-p") || {}).value));
      it.f = Math.max(0, n(($("#re-f") || {}).value));
      it.c = Math.max(0, n(($("#re-c") || {}).value));
      it.sodium = Math.max(0, Math.round(n(($("#re-sodium") || {}).value)));
      if (!it.kcal && (it.p || it.f || it.c)) it.kcal = Math.round(it.p * 4 + it.f * 9 + it.c * 4);
      s.food.items[s.index] = it;
      App.ui.sheet = s.food;
      Sheets.render();
      App.toast("已更新这一项");
    },
    "result-edit-delete": function () {
      const s = App.ui.sheet;
      if (!s || !s.food) return;
      s.food.items.splice(s.index, 1);
      App.ui.sheet = s.food;
      Sheets.render();
      App.toast("已删除这一项");
    },
    "food-analyze": async function () {
      const s = App.ui.sheet;
      const busy = s.busy;
      if (busy) return;
      s.error = "";
      if (s.mode === "photo" && !s.photo) { App.toast("请先选择一张照片", "error"); return; }
      if (s.mode === "photo" && AI.visionAvailable()) {
        const hintEl = $("#food-hint");
        if (hintEl) s.hint = hintEl.value || "";
      }
      if (s.mode === "text") {
        s.text = ($("#food-text") || {}).value || s.text;
        if (!s.text.trim()) { App.toast("先写点吃了什么", "error"); return; }
        if (!AI.ready()) {
          const local = Nutrition.parseText(s.text);
          s.items = local.items.map(withBase);
          s.unknown = local.unknown;
          s.error = local.items.length ? "" : "没有匹配到食物，试试「搜索」或「手动」添加";
          s.notes = "本地食物库估算，可修改份量";
          s.confidence = null;
          render();
          return;
        }
      }
      if (s.mode === "photo" && !AI.visionAvailable()) {
        s.error = "当前 AI 接口不可用于图片识别，请到设置中配置视觉模型";
        render(); return;
      }
      s.busy = true;
      s.items = [];
      s.notes = "";
      s.unknown = [];
      render();
      try {
        let res;
        if (s.mode === "photo") {
          s.hint = ($("#food-hint") || {}).value || s.hint;
          res = await AI.analyzeMealPhoto(s.photo, s.hint);
        } else {
          res = await AI.analyzeMealText(s.text.trim());
        }
        if (!res.items.length) throw new Error(res.error || "没有识别到食物，换张更清楚的照片试试");
        s.items = res.items.map(withBase);
        s.notes = res.notes || "";
        s.confidence = res.confidence;
        s.busy = false;
        render();
      } catch (e) {
        if (s.mode === "text") {
          const local = Nutrition.parseText(s.text);
          if (local.items.length) {
            s.items = local.items.map(withBase);
            s.unknown = local.unknown;
            s.error = "AI 调用失败：" + e.message + "（已改用本地食物库估算，可手动调整）";
          } else {
            s.error = e.message + (local.unknown.length ? "；没认出：" + local.unknown.join("、") : "");
          }
        } else {
          s.error = e.message;
        }
        s.busy = false;
        render();
      }
    },
    "food-pick": function (el) {
      const s = App.ui.sheet;
      const food = FOODS.find(function (f) { return f.id === el.dataset.id; });
      if (!food) return;
      const it = Nutrition.itemFromFood(food, food.portion);
      s.items.push(withBase(it));
      s.error = "";
      render();
    },
    "food-manual-add": function () {
      const s = App.ui.sheet;
      const name = ($("#m-name") || {}).value || "";
      if (!name.trim()) { App.toast("写一下食物名称", "error"); return; }
      const it = {
        name: name.trim(),
        grams: n(($("#m-grams") || {}).value) || 100,
        kcal: n(($("#m-kcal") || {}).value),
        p: n(($("#m-p") || {}).value),
        f: n(($("#m-f") || {}).value),
        c: n(($("#m-c") || {}).value),
        sodium: Math.round(n(($("#m-sodium") || {}).value)) || undefined,
        source: "manual"
      };
      if (!it.kcal && (it.p || it.f || it.c)) it.kcal = it.p * 4 + it.f * 9 + it.c * 4;
      if (!it.sodium) it.sodium = Nutrition.estimateSodium(it.name, it.kcal, it.grams);
      s.items.push(withBase(it));
      $("#m-name").value = "";
      $("#m-kcal").value = ""; $("#m-p").value = ""; $("#m-f").value = ""; $("#m-c").value = ""; $("#m-sodium").value = "";
      render();
    },
    "food-save": async function () {
      const s = App.ui.sheet;
      if (!s.items.length) return;
      const btn = document.querySelector("[data-act='food-save']");
      if (btn) btn.disabled = true;
      try {
        let pid = null;
        if (s.photo) {
          pid = "p" + U.uid();
          await Store.Photos.put(pid, s.photo);
        }
        const items = s.items.map(function (it) {
          return {
            name: it.name, grams: it.grams, kcal: it.kcal, p: it.p, f: it.f, c: it.c,
            sodium: it.sodium === undefined ? Nutrition.itemSodium(it) : Math.round(n(it.sodium)),
            source: it.source || "manual", photoId: pid, confidence: it.confidence || null
          };
        });
        Store.addItems(App.ui.date, s.meal, items);
        App.closeSheet();
        App.render();
        App.toast("已记录 " + items.length + " 项 · " + kfmt(items.reduce(function (a, x) { return a + x.kcal; }, 0)) + " kcal");
      } catch (e) {
        App.toast("保存失败：" + e.message, "error");
        if (btn) btn.disabled = false;
      }
    },

    "ex-mode": function (el) {
      const s = App.ui.sheet;
      s.mode = el.dataset.mode;
      s.error = "";
      render();
    },
    "ex-type": function (el) {
      const s = App.ui.sheet;
      s.exType = el.dataset.id;
      s.kcal = null;
      render();
    },
    "ex-remove-photo": function () {
      const s = App.ui.sheet;
      s.photo = null; s.workouts = []; s.error = "";
      render();
    },
    "ex-del-workout": function (el) {
      const s = App.ui.sheet;
      s.workouts.splice(+el.dataset.i, 1);
      render();
    },
    "ex-analyze": async function () {
      const s = App.ui.sheet;
      if (!s.photo || s.busy) return;
      if (!AI.visionAvailable()) { App.toast("请先配置支持视觉的 AI", "error"); return; }
      s.busy = true; s.error = ""; s.workouts = [];
      render();
      try {
        const res = await AI.analyzeTrainingPhoto(s.photo);
        if (!res.workouts.length) throw new Error(res.error || "没有识别到训练数据");
        s.workouts = res.workouts;
        s.busy = false;
        render();
      } catch (e) {
        s.busy = false;
        s.error = e.message;
        render();
      }
    },
    "ex-save-manual": function () {
      const s = App.ui.sheet;
      const t = Nutrition.METS.find(function (x) { return x.id === s.exType; }) || Nutrition.METS[0];
      const minutes = App.clamp(n(($("#ex-minutes") || {}).value), 1, 600);
      const kcal = n(($("#ex-kcal") || {}).value) || Nutrition.exerciseKcal(s.exType, minutes, Nutrition.currentBody().weight);
      Store.addExercise(App.ui.date, { name: t.name, type: t.name, minutes: minutes, kcal: Math.round(kcal), source: "manual" });
      App.closeSheet(); App.render();
      App.toast("已记录 " + t.name + " · " + Math.round(kcal) + " kcal");
    },
    "ex-save-ai": function () {
      const s = App.ui.sheet;
      if (!s.workouts.length) return;
      s.workouts.forEach(function (w) {
        Store.addExercise(App.ui.date, { name: w.type, type: w.type, minutes: w.minutes || 0, kcal: Math.round(w.kcal || 0), source: "ai", note: w.note || "" });
      });
      App.closeSheet(); App.render();
      App.toast("已记录 " + s.workouts.length + " 条训练");
    },

    "act-kind": function (el) {
      const s = App.ui.sheet;
      s.watchKind = el.dataset.kind;
      render();
    },
    "act-save": function () {
      const steps = ($("#act-steps") || {}).value;
      const watch = ($("#act-watch") || {}).value;
      const s = App.ui.sheet;
      Store.setActivity(App.ui.date, steps, watch, s.watchKind || "active");
      App.closeSheet();
      App.render();
      App.toast("活动数据已记录");
    },

    "toggle-cheat": function (el) {
      const s = App.ui.sheet;
      const date = (s && s.type === "cheat" && s.date) ? s.date : App.ui.date;
      const meal = el.dataset.meal;
      if (MEALS.indexOf(meal) < 0) return;
      const d = Store.day(date, false) || {};
      const on = !Store.isCheatMeal(d, meal);
      Store.setCheatMeal(date, meal, on);
      App.render();
      if (s && s.type === "cheat") render();
      App.toast(on ? mealName(meal) + "已设为放纵餐，当天不计缺口/预测" : mealName(meal) + "已取消放纵餐");
    },

    "advice-ask": function () {
      const s = App.ui.sheet;
      if (!s || s.busy) return;
      const q = (($("#advice-q") || {}).value || s.query || "").trim();
      runAdvice(q);
    },
    "advice-chip": function (el) {
      const s = App.ui.sheet;
      if (!s || s.busy) return;
      runAdvice(el.dataset.q || "");
    },
    "advice-log": function () {
      const s = App.ui.sheet;
      const r = s && s.result;
      if (!r || !(n(r.recommendedGrams) > 0)) return;
      const serve = Math.max(1, n(r.servingGrams));
      const grams = Math.round(n(r.recommendedGrams));
      const k = grams / serve;
      const nut = r.nutrition || {};
      const it = withBase({
        name: r.food || s.query || "食物",
        grams: grams,
        kcal: Math.round(n(nut.kcal) * k),
        p: +(n(nut.protein) * k).toFixed(1),
        f: +(n(nut.fat) * k).toFixed(1),
        c: +(n(nut.carbs) * k).toFixed(1),
        sodium: Math.round(n(nut.sodium) * k),
        source: r.source === "ai" ? "ai" : "manual",
        confidence: r.confidence || null
      });
      const meal = App.guessMeal();
      App.openSheet("food", { mode: "manual", meal: meal, items: [it] });
      App.toast("已带入建议份量，确认后保存到" + mealName(meal));
    },

    "w-save": function () {
      const w = App.clamp(n(($("#w-weight") || {}).value), 30, 250);
      const bf = App.clamp(n(($("#w-bf") || {}).value), 3, 60);
      Store.setBody(App.ui.date, w, bf);
      App.closeSheet(); App.render();
      App.toast("身体数据已记录");
    },

    "paste-key": function () {      const input = $("#ai-key");
      if (!input) return;
      const apply = function (text) {
        if (!text || !String(text).trim()) { App.toast("剪贴板为空，或系统限制了剪贴板读取", "error"); return; }
        input.value = String(text).trim();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        App.toast("已从剪贴板粘贴");
      };
      if (window.AndroidBridge && typeof AndroidBridge.getClipboard === "function") {
        apply(AndroidBridge.getClipboard());
        return;
      }
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(apply).catch(function () {
          App.toast("无法读取剪贴板，请长按输入框手动粘贴", "error");
        });
        return;
      }
      App.toast("请长按输入框手动粘贴", "error");
    },
    "ai-test": async function () {      const s = App.ui.sheet;
      if (s.testing) return;
      readAIForm();
      if (!AI.ready()) { s.testResult = "请先填写 Base URL、模型和 API Key"; render(); return; }
      s.testing = true; s.testResult = "";
      render();
      try {
        const r = await AI.test();
        s.testResult = "连接成功：" + r;
      } catch (e) {
        s.testResult = "连接失败：" + e.message;
      }
      s.testing = false;
      render();
    },
    "ai-save": function () {
      readAIForm();
      const cfg = Store.get().settings.ai;
      if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) {
        App.toast("三项都要填写才能使用", "error");
        return;
      }
      Store.save();
      App.closeSheet();
      App.render();
      App.toast("AI 配置已保存");
    },
    "ai-clear": function () {
      Store.get().settings.ai = { preset: "", baseUrl: "", model: "", apiKey: "" };
      Store.save();
      App.closeSheet(); App.render();
      App.toast("已清空 AI 配置");
    },

    "edit-save": function () {
      const s = App.ui.sheet;
      Store.updateItem(s.date, s.meal, s.item.id, {
        name: ($("#e-name") || {}).value || s.item.name,
        grams: n(($("#e-grams") || {}).value),
        kcal: Math.round(n(($("#e-kcal") || {}).value)),
        p: n(($("#e-p") || {}).value),
        f: n(($("#e-f") || {}).value),
        c: n(($("#e-c") || {}).value),
        sodium: Math.round(n(($("#e-sodium") || {}).value))
      });
      App.closeSheet(); App.render();
      App.toast("已更新");
    },
    "edit-delete": function () {
      const s = App.ui.sheet;
      Store.removeItem(s.date, s.meal, s.item.id);
      App.closeSheet(); App.render();
      App.toast("已删除");
    },

    "onb-sex": function (el) { collectOnboard(); onb.sex = el.dataset.sex; renderOnboard(); },
    "onb-paste-key": function () {
      const input = $("#ob-ai-key");
      if (!input) return;
      const apply = function (text) {
        if (!text || !String(text).trim()) { App.toast("剪贴板为空，或系统限制了剪贴板读取", "error"); return; }
        input.value = String(text).trim();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        App.toast("已从剪贴板粘贴");
      };
      if (window.AndroidBridge && typeof AndroidBridge.getClipboard === "function") {
        apply(AndroidBridge.getClipboard());
        return;
      }
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(apply).catch(function () {
          App.toast("无法读取剪贴板，请长按输入框手动粘贴", "error");
        });
        return;
      }
      App.toast("请长按输入框手动粘贴", "error");
    },    "onb-activity": function (el) { collectOnboard(); onb.activity = n(el.dataset.v); renderOnboard(); },
    "onb-rate": function (el) { collectOnboard(); onb.goalRate = n(el.dataset.v); renderOnboard(); },
    "onb-prev": function () { collectOnboard(); onb.step = Math.max(0, onb.step - 1); renderOnboard(); },
    "onb-next": function () {
      collectOnboard();
      if (onb.step === 0) {
        if (!(onb.age >= 12 && onb.age <= 90) || !(onb.height >= 120 && onb.height <= 230) || !(onb.weight >= 30 && onb.weight <= 250) || !(onb.bodyFat >= 3 && onb.bodyFat <= 60)) {
          App.toast("请检查年龄、身高、体重、体脂是否合理", "error");
          return;
        }
      }
      if (onb.step < 3) { onb.step++; renderOnboard(); }
      else finishOnboard();
    }
  };

  function readAIForm() {
    if (!document.getElementById("ai-base")) return;
    const cfg = Store.get().settings.ai;
    cfg.preset = ($("#ai-preset") || {}).value || "";
    cfg.baseUrl = (($("#ai-base") || {}).value || "").trim();
    cfg.model = (($("#ai-model") || {}).value || "").trim();
    cfg.apiKey = (($("#ai-key") || {}).value || "").trim();
    Store.save();
  }

  let aiSaveTimer = null;
  function scheduleAISave() {
    clearTimeout(aiSaveTimer);
    aiSaveTimer = setTimeout(function () {
      if (App.ui.sheet && App.ui.sheet.type === "ai") readAIForm();
    }, 400);
  }

  function persistAI() {
    if (App.ui.sheet && App.ui.sheet.type === "ai") readAIForm();
  }

  function onChange(el, e) {
    if (onb && el.id === "ob-ai-preset") {
      collectOnboard();
      const p = AI.PRESETS[onb.aiPreset];
      if (p) { onb.aiBase = p.baseUrl; onb.aiModel = p.model; }
      saveOnbDraft();
      renderOnboard();
      return;
    }
    if (onb && el.id && el.id.indexOf("ob-") === 0) { collectOnboard(); saveOnbDraft(); return; }
    const s = App.ui.sheet;
    if (!s) return;
    if (el.id === "food-photo-file" && el.files && el.files[0]) {
      readImage(el.files[0], 1100).then(function (data) {
        s.photo = data; s.items = []; s.error = "";
        render();
      }).catch(function (err) { App.toast(err.message, "error"); });
      el.value = "";
      return;
    }
    if (el.id === "train-photo-file" && el.files && el.files[0]) {
      readImage(el.files[0], 1300).then(function (data) {
        s.photo = data; s.workouts = []; s.error = "";
        render();
      }).catch(function (err) { App.toast(err.message, "error"); });
      el.value = "";
      return;
    }
    if (el.dataset.change === "food-grams") {
      const i = +el.dataset.i;
      const it = s.items[i];
      if (!it) return;
      reScale(it, el.value);
      const row = el.closest(".result-item");
      if (row) {
        row.querySelector(".ri-macros").textContent = one(it.p) + "P · " + one(it.f) + "F · " + one(it.c) + "C";
        row.querySelector(".ri-kcal").textContent = kfmt(it.kcal);
      }
      const t = totalOf(s.items);
      const tk = $("#food-total-kcal");
      if (tk) tk.innerHTML = kfmt(t.kcal) + ' <span class="tiny" style="color:var(--muted);font-weight:500">kcal</span>';
      const tm = $("#food-total-macro");
      if (tm) tm.textContent = "蛋白 " + one(t.p) + " · 脂肪 " + one(t.f) + " · 碳水 " + one(t.c) + " · 钠 " + Math.round(t.sodium) + "mg";
      const fk = $("#food-foot-kcal");
      if (fk) fk.textContent = kfmt(t.kcal) + " kcal";
      return;
    }
    if (el.dataset.change === "ex-ai-min") {
      const w = s.workouts[+el.dataset.i];
      if (w) { w.minutes = Math.round(n(el.value)); }
      return;
    }
    if (el.dataset.change === "ex-ai-kcal") {
      const w = s.workouts[+el.dataset.i];
      if (w) { w.kcal = Math.round(n(el.value)); }
      return;
    }
    if (el.dataset.change === "re-grams") {
      const g = n(el.value);
      const base = s.orig;
      if (base && g > 0) {
        const k = g / Math.max(1, base.grams);
        $("#re-kcal").value = Math.round(base.kcal * k);
        $("#re-p").value = one(base.p * k);
        $("#re-f").value = one(base.f * k);
        $("#re-c").value = one(base.c * k);
        $("#re-sodium").value = Math.round((base.sodium || 0) * k);
      }
      return;
    }
    if (el.dataset.change === "edit-grams") {
      const g = n(el.value);
      const it = s.item;
      const base = s.orig;
      if (base && g > 0) {
        const k = g / Math.max(1, base.grams);
        $("#e-kcal").value = Math.round(base.kcal * k);
        $("#e-p").value = one(base.p * k);
        $("#e-f").value = one(base.f * k);
        $("#e-c").value = one(base.c * k);
        $("#e-sodium").value = Math.round((base.sodium || 0) * k);
      }
      return;
    }
    if (el.id === "ai-preset") {
      const p = AI.PRESETS[el.value];
      if (p) {
        if (p.baseUrl) $("#ai-base").value = p.baseUrl;
        if (p.model) $("#ai-model").value = p.model;
        if (!$("#ai-key").value) $("#ai-key").placeholder = "填写 " + p.name + " 的 API Key";
      }
      readAIForm();
      return;
    }
  }

  function onInput(el) {
    if (onb && el.id && el.id.indexOf("ob-") === 0) { collectOnboard(); saveOnbDraft(); return; }
    if (el.id === "act-est-steps") {
      const steps = n(el.value) || 8000;
      const factor = Nutrition.stepFactor(steps) || 1.35;
      const body = Nutrition.currentBody();
      const tdee = Math.round(Nutrition.bmr(Store.get().profile, body.weight, body.bodyFat) * factor);
      const out = document.getElementById("act-est-result");
      if (out) out.textContent = "约 " + kfmt(steps) + " 步 → 系数 ×" + factor.toFixed(2) + " · TDEE 约 " + kfmt(tdee) + " kcal";
      return;
    }
    const s = App.ui.sheet;
    if (!s) return;
    if (el.id && el.id.indexOf("ai-") === 0) { scheduleAISave(); return; }
    if (el.id === "advice-q") {
      s.query = el.value;
      return;
    }
    if (el.id === "food-search") {
      s.search = el.value;
      updateSearch();
      return;
    }
    if (el.id === "ex-minutes") {
      const minutes = App.clamp(n(el.value), 0, 600);
      const kcal = Nutrition.exerciseKcal(s.exType, minutes, Nutrition.currentBody().weight);
      const out = $("#ex-kcal");
      if (out) out.value = kcal;
    }
  }

  function openEditItem(date, meal, id) {
    const d = Store.day(date, false);
    if (!d) return;
    const it = (d.meals[meal] || []).find(function (x) { return x.id === id; });
    if (!it) return;
    App.openSheet("edit", { date: date, meal: meal, item: Object.assign({}, it), orig: { grams: n(it.grams), kcal: n(it.kcal), p: n(it.p), f: n(it.f), c: n(it.c), sodium: Nutrition.itemSodium(it) } });
  }

  window.__nativePickImage = function (dataUrl) {
    const s = App.ui.sheet;
    if (!s || !dataUrl) return;
    if (s.type === "food") {
      s.photo = dataUrl;
      s.items = [];
      s.error = "";
    } else if (s.type === "exercise") {
      s.photo = dataUrl;
      s.workouts = [];
      s.error = "";
    } else {
      return;
    }
    if (window.Sheets) Sheets.render();
    if (window.App) App.toast("图片已选择，可以开始识别");
  };

  window.Sheets = {
    render: render,
    onboard: onboard,
    openEditItem: openEditItem,
    onChange: onChange,
    onInput: onInput,
    persistAI: persistAI
  };

  // 注册动作
  if (window.App) Object.assign(App.actions, actions);
  else setTimeout(function () { if (window.App) Object.assign(App.actions, actions); }, 0);
})();
