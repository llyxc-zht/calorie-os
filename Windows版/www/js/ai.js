/* AI 识别：OpenAI 兼容接口 + 桌面/安卓原生代理 */
(function () {
  const PRESETS = {
    robowam: { name: "Robowam Relay（图文）", baseUrl: "https://deepseek.robowam.com:8443/relay/v1", model: "DeepSeek-V4.1-Flash-1017", vision: true },
    zhipu: { name: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4v-plus", vision: true },
    dashscope: { name: "阿里云百炼", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-vl-max-latest", vision: true },
    siliconflow: { name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-VL-72B-Instruct", vision: true },
    moonshot: { name: "月之暗面 Kimi", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k-vision-preview", vision: true },
    openai: { name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", vision: true },
    gemini: { name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash", vision: true },
    openrouter: { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "google/gemini-2.0-flash-001", vision: true },
    deepseek: { name: "DeepSeek Flash（图文）", baseUrl: "https://api.deepseek.com", model: "deepseek-flash", vision: true },
    custom: { name: "自定义接口", baseUrl: "", model: "", vision: true }
  };

  const SYSTEM_MEAL = [
    "你是「热量管家」的营养分析引擎，精通中国食物成分表和常见中式烹饪。",
    "你的任务：把一餐拆解成食物条目，估算份量并计算这一份的营养。",
    "规则：",
    "1. 只输出一个 JSON 对象，不要 markdown 代码块、不要解释文字。",
    "2. 根据餐具、手掌、盘子、食物体积估算熟重（克）。中式炒菜一份按 200-250g，一碗米饭 200g，一碗面 350-450g，一个鸡蛋 50g。",
    "3. 炒菜要计入烹饪油，但不要默认 10–15g：按可见油光、菜量和做法估算。清炒蔬菜 200g 通常 5–8g 油，75g 小份通常 2–3g；用户说少油时按 2–3g。红烧/糖醋计入糖，勾芡计入淀粉，汤类不要忽略油。",
    "4. protein/fat/carbs/kcal 都是「该份量」的总量，不是每 100g；sodium 是该份量钠的毫克数（mg）。",
    "5. 数值需自洽：kcal 约等于 4×protein + 9×fat + 4×carbs（允许 ±10%）。1g 盐约含 400mg 钠，酱油、腌制品、汤、火锅、卤味要计入钠。",
    "6. 不确定的食物给出最可能估计，不要留空。confidence 表示整体置信度 0-1。",
    "7. 如果图片不是食物，返回 {\"items\":[],\"error\":\"图片里没有识别到食物\"}。",
    "8. 营养数据必须优先参考权威数据库：中国食物成分表（第 6 版）和 USDA FoodData Central（https://fdc.nal.usda.gov/）。按每 100g 可食部数据换算到实际份量，不要凭空编造。",
    "9. 参考值（每 100g 可食部）：西兰花 35 kcal / 2.4P / 0.4F / 7.2C；熟鸡胸 165 / 31 / 3.6 / 0；熟米饭 116 / 2.6 / 0.3 / 25.9；鸡蛋 144 / 13.3 / 8.8 / 2.8；食用油 899 / 0 / 99.9 / 0。",
    "10. 在 notes 中写明数据来源与关键假设（例如「按 USDA 熟西兰花 + 3g 油」）；不确定时给最可能的中位值并降低 confidence。",
    "输出结构：",
    '{"items":[{"name":"米饭","grams":200,"kcal":232,"protein":5.2,"fat":0.6,"carbs":51.8,"sodium":4}],"confidence":0.78,"notes":"按一碗米饭估算"}'
  ].join("\n");

  const SYSTEM_TRAIN = [
    "你是运动消耗识别引擎。读取用户上传的运动 App 或智能手表截图，提取训练记录。",
    "只输出一个 JSON 对象，不要 markdown、不要解释。",
    "kcal 优先读取「活动热量 / 动态热量 / Active Calories」；若没有，读取「总消耗 / Total Calories」，并在 note 中说明。",
    "如果有多条训练，全部列出。若无法识别，返回 {\"workouts\":[],\"error\":\"无法识别训练数据\"}。",
    '输出结构：{"workouts":[{"type":"力量训练","minutes":45,"kcal":280,"date":"2026-12-07","note":"活动热量"}],"confidence":0.8}'
  ].join("\n");

  let seq = 0;
  const pending = new Map();
  let bridgeReady = false;
  let androidSeq = 0;
  const androidPending = new Map();
  let androidAsyncReady = false;

  function initAndroidAsync() {
    if (androidAsyncReady) return;
    androidAsyncReady = true;
    window.__nativeHttpResult = function (id, raw) {
      const p = androidPending.get(id);
      if (!p) return;
      androidPending.delete(id);
      clearTimeout(p.timer);
      let res;
      try { res = JSON.parse(raw); } catch (e) { p.reject(new Error("原生返回数据异常")); return; }
      if (res.error) p.reject(new Error(res.error));
      else p.resolve({ status: res.status, body: res.body });
    };
  }

  function initBridge() {
    if (bridgeReady) return;
    bridgeReady = true;
    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.addEventListener("message", function (ev) {
        const d = ev.data;
        if (!d || d.type !== "http-response") return;
        const p = pending.get(d.id);
        if (!p) return;
        pending.delete(d.id);
        clearTimeout(p.timer);
        if (d.error) p.reject(new Error(d.error));
        else p.resolve({ status: d.status, body: d.body });
      });
    }
  }

  function hasBridge() {
    initBridge();
    return !!(window.chrome && window.chrome.webview);
  }

  function timeout(ms) {
    return new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error("请求超时，请检查网络")); }, ms);
    });
  }

  async function httpPost(url, headers, bodyObj) {
    const body = JSON.stringify(bodyObj);
    if (hasBridge()) {
      const id = "r" + (++seq);
      const p = new Promise(function (resolve, reject) {
        const timer = setTimeout(function () {
          pending.delete(id);
          reject(new Error("请求超时，请检查网络"));
        }, 120000);
        pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      });
      window.chrome.webview.postMessage({ type: "http", id: id, url: url, headers: headers, body: body });
      return p;
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.requestAsync === "function") {
      initAndroidAsync();
      const id = "a" + (++androidSeq);
      return new Promise(function (resolve, reject) {
        const timer = setTimeout(function () {
          androidPending.delete(id);
          reject(new Error("请求超时，请检查网络"));
        }, 120000);
        androidPending.set(id, { resolve: resolve, reject: reject, timer: timer });
        try {
          window.AndroidBridge.requestAsync(JSON.stringify({ id: id, url: url, headers: headers, body: body }));
        } catch (e) {
          androidPending.delete(id);
          clearTimeout(timer);
          reject(new Error("原生网络请求失败：" + (e && e.message ? e.message : e)));
        }
      });
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.request === "function") {
      let raw;
      try {
        raw = window.AndroidBridge.request(JSON.stringify({ url: url, headers: headers, body: body }));
      } catch (e) {
        throw new Error("原生网络请求失败：" + (e && e.message ? e.message : e));
      }
      let res;
      try { res = JSON.parse(raw); } catch (e) { throw new Error("原生返回数据异常"); }
      if (res.error) throw new Error(res.error);
      return { status: res.status, body: res.body };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, 90000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: headers,
        body: body,
        signal: ctrl.signal
      });
      const text = await res.text();
      return { status: res.status, body: text };
    } catch (e) {
      if (e.name === "AbortError") throw new Error("请求超时，请检查网络");
      throw new Error("网络请求失败：" + (e.message || e) + "（浏览器模式可能被 CORS 拦截，建议使用桌面版或安卓版）");
    } finally {
      clearTimeout(timer);
    }
  }

  function cfg() {
    return Store.get().settings.ai || {};
  }

  function ready() {
    const c = cfg();
    return !!(c.apiKey && c.baseUrl && c.model);
  }

  function visionAvailable() {
    const c = cfg();
    if (!ready()) return false;
    const p = PRESETS[c.preset];
    if (p && p.vision === false) return false;
    return true;
  }

  function endpoint() {
    const c = cfg();
    let base = (c.baseUrl || "").trim().replace(/\/+$/, "");
    if (/\/chat\/completions$/.test(base)) return base;
    return base + "/chat/completions";
  }

  function textOf(message) {
    if (!message) return "";
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content)) {
      return message.content.map(function (x) { return typeof x === "string" ? x : (x.text || ""); }).join("");
    }
    return "";
  }

  async function chat(messages, opts) {
    if (!ready()) throw new Error("尚未配置 AI 接口，请到「我的计划 → AI 识别」中填写");
    const c = cfg();
    const body = {
      model: c.model,
      messages: messages,
      temperature: opts && opts.temperature !== undefined ? opts.temperature : 0.2,
      max_tokens: (opts && opts.maxTokens) || 4096
    };
    const headers = {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + c.apiKey
    };
    const res = await (async function () {
      let last = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        last = await httpPost(endpoint(), headers, body);
        if (last.status === 502 || last.status === 503 || last.status === 504) {
          if (attempt === 0) await new Promise(function (r) { setTimeout(r, 900); });
          continue;
        }
        return last;
      }
      return last;
    })();
    let data = null;
    try { data = JSON.parse(res.body); } catch (e) { data = null; }
    if (res.status >= 400) {
      let msg = (data && data.error && (data.error.message || data.error.code)) || res.body || ("HTTP " + res.status);
      if (res.status === 401 || res.status === 403) msg = "API Key 无效或没有权限（" + msg + "）";
      else if (res.status === 404) msg = "接口地址或模型名不正确（" + msg + "）";
      else if (res.status === 429) msg = "请求太频繁或额度不足（" + msg + "）";
      else if (res.status === 502 || res.status === 503 || res.status === 504) msg = "上游服务暂时不可用（HTTP " + res.status + " Bad Gateway）。通常是 Relay/模型服务商网关连不上上游，不是你的数据问题；等 1–2 分钟重试，或切换到别的模型。原始信息：" + msg;
      throw new Error(msg);
    }
    if (!data) throw new Error("接口返回的不是 JSON，请检查 Base URL 是否正确");
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
    const choice = data.choices && data.choices[0];
    const content = textOf(choice && choice.message);
    if (!content) throw new Error("模型没有返回内容，请更换模型试试");
    return content;
  }

  function extractJSON(text) {
    let s = String(text || "").trim();
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const start = s.indexOf("{");
    const end = s.lastIndexOf("}");
    if (start >= 0 && end > start) s = s.slice(start, end + 1);
    try { return JSON.parse(s); } catch (e) {
      const repaired = s.replace(/,\s*([}\]])/g, "$1").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
      try { return JSON.parse(repaired); } catch (e2) {
        throw new Error("AI 返回格式无法解析，请重试或换一个模型");
      }
    }
  }

  function num(v) {
    const x = Number(String(v === undefined || v === null ? "" : v).replace(/[^\d.\-]/g, ""));
    return isFinite(x) ? x : 0;
  }

  function normalizeMeal(data) {
    let list = [];
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.items)) list = data.items;
    else if (data && Array.isArray(data.foods)) list = data.foods;
    else if (data && Array.isArray(data.result)) list = data.result;
    const items = list.map(function (it) {
      if (typeof it === "string") it = { name: it };
      const name = String(it.name || it.food || it.dish || "未命名食物").slice(0, 40);
      let grams = num(it.grams || it.weight || it.amount);
      if (!grams || grams < 1) grams = 100;
      grams = Math.min(3000, Math.round(grams));
      let p = num(it.protein !== undefined ? it.protein : it.p);
      let f = num(it.fat !== undefined ? it.fat : it.f);
      let c = num(it.carbs !== undefined ? it.carbs : it.carb !== undefined ? it.carb : it.c);
      let kcal = num(it.kcal !== undefined ? it.kcal : it.calories !== undefined ? it.calories : it.energy);
      let na = num(it.sodium !== undefined ? it.sodium : it.na);
      if (!kcal && (p || f || c)) kcal = p * 4 + f * 9 + c * 4;
      if (!na) na = Nutrition.estimateSodium(name, kcal, grams);
      if (kcal && !p && !f && !c) {
        // 只有热量时不做宏量拆分
      }
      const macroKcal = p * 4 + f * 9 + c * 4;
      if (macroKcal > 0 && kcal > 0 && Math.abs(macroKcal - kcal) / kcal > 0.25) {
        kcal = macroKcal;
      }
      return {
        name: name,
        grams: grams,
        kcal: Math.round(kcal),
        p: +p.toFixed(1),
        f: +f.toFixed(1),
        c: +c.toFixed(1),
        sodium: Math.round(na),
        source: "ai",
        confidence: data && data.confidence ? +data.confidence : null,
        note: it.note || ""
      };
    }).filter(function (it) { return it.kcal > 0 || it.p > 0 || it.f > 0 || it.c > 0; });

    const total = items.reduce(function (a, it) {
      a.kcal += it.kcal; a.p += it.p; a.f += it.f; a.c += it.c; a.sodium += it.sodium; return a;
    }, { kcal: 0, p: 0, f: 0, c: 0, sodium: 0 });

    return {
      items: items,
      total: { kcal: Math.round(total.kcal), p: +total.p.toFixed(1), f: +total.f.toFixed(1), c: +total.c.toFixed(1), sodium: Math.round(total.sodium) },
      confidence: data && data.confidence !== undefined ? +data.confidence : null,
      notes: (data && (data.notes || data.note)) || "",
      error: data && data.error ? String(data.error) : ""
    };
  }

  function normalizeTraining(data) {
    let list = [];
    if (data && Array.isArray(data.workouts)) list = data.workouts;
    else if (data && Array.isArray(data.items)) list = data.items;
    else if (Array.isArray(data)) list = data;
    const workouts = list.map(function (w) {
      const type = String(w.type || w.name || w.sport || "力量训练").slice(0, 30);
      let minutes = num(w.minutes || w.duration || w.time);
      if (minutes > 1000) minutes = Math.round(minutes / 60);
      let kcal = num(w.kcal || w.calories || w.activeKcal || w.active_calories || w.energy || w.totalKcal);
      return {
        type: type,
        minutes: Math.round(minutes) || 0,
        kcal: Math.round(kcal) || 0,
        date: w.date || U.today(),
        note: w.note || ""
      };
    }).filter(function (w) { return w.kcal > 0 || w.minutes > 0; });
    return {
      workouts: workouts,
      confidence: data && data.confidence !== undefined ? +data.confidence : null,
      notes: (data && (data.notes || data.note)) || "",
      error: data && data.error ? String(data.error) : ""
    };
  }

  async function analyzeMealPhoto(dataUrl, hint) {
    if (!visionAvailable()) {
      throw new Error("当前 AI 配置不支持图片识别，请更换为支持视觉的模型");
    }
    const userText = "请分析这张餐食照片，估算每种食物的份量和营养。" + (hint ? "\n用户补充说明：" + hint : "");
    const messages = [
      { role: "system", content: SYSTEM_MEAL },
      {
        role: "user",
        content: [
          { type: "text", text: userText },
          { type: "image_url", image_url: { url: dataUrl, detail: "high" } }
        ]
      }
    ];
    const raw = await chat(messages, { maxTokens: 4096 });
    return normalizeMeal(extractJSON(raw));
  }

  async function analyzeMealText(text) {
    const messages = [
      { role: "system", content: SYSTEM_MEAL },
      {
        role: "user",
        content: "请分析这餐吃了什么（文字描述）：\n" + text + "\n注意：把复合菜品拆成主要食材和烹饪油，估算熟重。"
      }
    ];
    const raw = await chat(messages, { maxTokens: 4096 });
    return normalizeMeal(extractJSON(raw));
  }

  async function analyzeTrainingPhoto(dataUrl) {
    if (!visionAvailable()) {
      throw new Error("当前 AI 配置不支持图片识别，请更换为支持视觉的模型");
    }
    const messages = [
      { role: "system", content: SYSTEM_TRAIN },
      {
        role: "user",
        content: [
          { type: "text", text: "请读取这张运动/手表截图里的训练记录和消耗热量。" },
          { type: "image_url", image_url: { url: dataUrl, detail: "high" } }
        ]
      }
    ];
    const raw = await chat(messages, { maxTokens: 2400 });
    return normalizeTraining(extractJSON(raw));
  }

  async function test() {
    const raw = await chat([
      { role: "system", content: "你是连通性测试助手，只回复 OK。" },
      { role: "user", content: "回复 OK" }
    ], { maxTokens: 10, temperature: 0 });
    return String(raw).trim().slice(0, 60);
  }

  window.AI = {
    PRESETS: PRESETS,
    cfg: cfg,
    ready: ready,
    visionAvailable: visionAvailable,
    analyzeMealPhoto: analyzeMealPhoto,
    analyzeMealText: analyzeMealText,
    analyzeTrainingPhoto: analyzeTrainingPhoto,
    normalizeMeal: normalizeMeal,
    normalizeTraining: normalizeTraining,
    test: test
  };
})();
