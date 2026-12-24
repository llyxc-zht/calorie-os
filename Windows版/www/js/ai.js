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
    "1. 只输出一个能被 JSON.parse 直接解析的 JSON 对象：以 { 开头、以 } 结尾；不要 markdown 代码块、不要注释、不要解释文字；字符串内不要出现未转义换行。",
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
    "只输出一个能被 JSON.parse 直接解析的 JSON 对象：以 { 开头、以 } 结尾；不要 markdown、不要注释、不要解释文字；字符串内不要出现未转义换行。",
    "kcal 优先读取「活动热量 / 动态热量 / Active Calories」；若没有，读取「总消耗 / Total Calories」，并在 note 中说明。",
    "如果有多条训练，全部列出。若无法识别，返回 {\"workouts\":[],\"error\":\"无法识别训练数据\"}。",
    '输出结构：{"workouts":[{"type":"力量训练","minutes":45,"kcal":280,"date":"2026-12-07","note":"活动热量"}],"confidence":0.8}'
  ].join("\n");

  const SYSTEM_ADVISOR = [
    "你是「热量管家」的饮食决策顾问。用户会问某种食物现在适不适合吃，你需要结合他今天剩余的碳水、蛋白质、脂肪、热量和钠来判断。",
    "规则：",
    "1. 先估算用户所问食物「一份」的典型份量（克）和营养：热量 kcal、蛋白质 g、脂肪 g、碳水 g、钠 mg。参考资料：《中国食物成分表（第 6 版）》和 USDA FoodData Central；复合菜按常见做法估算。如果用户明确说了份量（例如两碗、半份、200g），就按用户说的量作为这一份来估算，不要擅自改回一份。",
    "2. today.ranges 是各营养素的每日正常范围（最低–最高）；today.remaining 是距离范围上限的余量，负值表示已超。低于最低才算不足，在范围内算正常，超过上限才算超。脂肪、碳水、钠按上限约束；蛋白质略超上限通常可接受，但不能忽略总热量；如果蛋白质低于最低，优先建议补蛋白。",
    "3. verdict 只能是 yes（适合吃这一份）、limit（可以吃但要减量或调整）、no（今天不建议吃）。",
    "4. 如果能通过减量解决，给 recommendedGrams（克）；recommendedGrams=0 表示不建议吃。servingGrams 是一份的克数。",
    "5. headline 用一句中文直接回答；reasons 必须引用用户的具体剩余数字（至少一条）；tips 是可执行建议；alternatives 可以给 0–3 个更合适的替代。",
    "6. 如果剩余热量≤0，或主要营养素已经超出，不要机械建议「吃一点」，要直接说清楚。",
    "7. 营养数据是估算，不要编造精确来源；confidence 表示置信度 0–1。",
    "只输出一个能被 JSON.parse 直接解析的 JSON 对象：以 { 开头、以 } 结尾；不要 markdown 代码块、不要注释、不要解释文字；字符串内不要出现未转义换行。",
    "输出结构：",
    '{"food":"豌杂面","serving":"一碗（约450g）","servingGrams":450,"nutrition":{"kcal":720,"protein":30,"fat":24,"carbs":88,"sodium":1800},"recommendedGrams":225,"verdict":"limit","headline":"可以吃，但建议只吃半碗","reasons":["一碗约88g碳水，你今天只剩55g","脂肪24g，约为今日剩余的一半"],"tips":["面只吃一半，豌豆和肉臊正常吃","少放辣油、少喝汤","补一个鸡蛋提高蛋白质"],"alternatives":["半碗面 + 一份鸡胸"],"confidence":0.8}'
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
    if (typeof message === "string") return message;
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content)) {
      return message.content.map(function (x) {
        if (typeof x === "string") return x;
        if (x && typeof x.text === "string") return x.text;
        if (x && typeof x.content === "string") return x.content;
        return "";
      }).join("");
    }
    if (message.content && typeof message.content === "object" && typeof message.content.text === "string") return message.content.text;
    return "";
  }

  function parseSSE(text) {
    const out = { content: "", reasoning: "", finishReason: "", saw: false, error: "" };
    String(text || "").split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (line.indexOf("data:") !== 0) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      let obj = null;
      try { obj = JSON.parse(payload); } catch (e) { return; }
      out.saw = true;
      if (obj.error) { out.error = obj.error.message || JSON.stringify(obj.error); return; }
      const choice = obj.choices && obj.choices[0];
      if (!choice) return;
      const delta = choice.delta || choice.message || {};
      out.content += textOf(delta);
      const reason = delta.reasoning_content || delta.reasoning;
      if (typeof reason === "string") out.reasoning += reason;
      if (choice.finish_reason) out.finishReason = choice.finish_reason;
    });
    return out;
  }

  async function chatDetailed(messages, opts) {
    if (!ready()) throw new Error("尚未配置 AI 接口，请到「我的计划 → AI 识别」中填写");
    const c = cfg();
    const headers = {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + c.apiKey
    };
    const makeBody = function (jsonMode) {
      const b = {
        model: c.model,
        messages: messages,
        temperature: opts && opts.temperature !== undefined ? opts.temperature : 0.2,
        max_tokens: (opts && opts.maxTokens) || 4096,
        stream: false
      };
      if (jsonMode) b.response_format = { type: "json_object" };
      return b;
    };
    const send = async function (body) {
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
    };
    let jsonMode = !!(opts && opts.json);
    let res = await send(makeBody(jsonMode));
    if (jsonMode && (res.status === 400 || res.status === 422)) {
      // 有些 OpenAI 兼容接口不支持 response_format / json_object，自动退回普通输出。
      jsonMode = false;
      res = await send(makeBody(false));
    }
    let data = null;
    try { data = JSON.parse(res.body); } catch (e) { data = null; }
    if (!data) {
      const sse = parseSSE(res.body);
      if (sse.saw) {
        if (sse.error) throw new Error(sse.error);
        data = { choices: [{ message: { content: sse.content, reasoning_content: sse.reasoning }, finish_reason: sse.finishReason }] };
      }
    }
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
    let choice = data.choices && data.choices[0];
    if (!choice && data.data && data.data.choices) choice = data.data.choices[0];
    const message = choice && (choice.message || choice.delta);
    let content = textOf(message);
    if (!content && choice && typeof choice.text === "string") content = choice.text;
    if (!content && typeof data.output_text === "string") content = data.output_text;
    const reasoning = (message && (message.reasoning_content || message.reasoning)) ||
      (choice && (choice.reasoning_content || choice.reasoning)) || "";
    return {
      content: content,
      reasoning: typeof reasoning === "string" ? reasoning : "",
      finishReason: (choice && choice.finish_reason) || data.finish_reason || "",
      usage: data.usage || null
    };
  }

  async function chat(messages, opts) {
    const r = await chatDetailed(messages, opts);
    if (!r.content) {
      if (r.reasoning) throw new Error("模型只返回了思考内容，没有最终回答，请重试或换一个模型");
      throw new Error("模型没有返回内容，请更换模型试试");
    }
    return r.content;
  }

  function cleanJsonSource(text) {
    let s = String(text === undefined || text === null ? "" : text);
    s = s.replace(/^\uFEFF/, "")
      .replace(/[\u200B-\u200D\u2060]/g, "")
      .replace(/<think[\s\S]*?<\/think>/gi, "")
      .replace(/<thinking[\s\S]*?<\/thinking>/gi, "")
      .replace(/<reasoning[\s\S]*?<\/reasoning>/gi, "")
      .trim();
    return s.replace(/```[a-zA-Z0-9_-]*[ \t]*\r?\n?/g, "").replace(/```/g, "").trim();
  }

  function fixJsonControlChars(s) {
    let out = "", inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (esc) { out += c; esc = false; continue; }
        if (c === "\\") { out += c; esc = true; continue; }
        if (c === '"') { out += c; inStr = false; continue; }
        if (c === "\n") { out += "\\n"; continue; }
        if (c === "\r") { out += "\\r"; continue; }
        if (c === "\t") { out += "\\t"; continue; }
        if (c < " ") { out += " "; continue; }
        out += c;
      } else {
        if (c === '"') inStr = true;
        if (c < " " && c !== "\n" && c !== "\r" && c !== "\t") continue;
        out += c;
      }
    }
    return out;
  }

  function stripJsonTrailingCommas(s) {
    let out = "", inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        out += c;
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; out += c; continue; }
      if (c === ",") {
        let j = i + 1;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === "}" || s[j] === "]") continue;
      }
      out += c;
    }
    return out;
  }

  function repairJsonText(s, aggressive) {
    let r = stripJsonComments(fixJsonControlChars(s));
    r = stripJsonTrailingCommas(r);
    if (aggressive) r = r.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    return r;
  }

  function stripJsonComments(s) {
    let out = "", inStr = false, esc = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i], d = i + 1 < s.length ? s[i + 1] : "";
      if (inStr) {
        out += c;
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; out += c; continue; }
      if (c === "/" && d === "/") {
        i += 2;
        while (i < s.length && s[i] !== "\n" && s[i] !== "\r") i++;
        if (i < s.length) out += s[i];
        continue;
      }
      if (c === "/" && d === "*") {
        i += 2;
        while (i + 1 < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++;
        i++;
        continue;
      }
      out += c;
    }
    return out;
  }

  function balancedJsonCandidates(s) {
    const out = [];
    const n = s.length;
    for (let i = 0; i < n; i++) {
      const start = s[i];
      if (start !== "{" && start !== "[") continue;
      let depth = 0, inStr = false, esc = false;
      for (let j = i; j < n; j++) {
        const c = s[j];
        if (inStr) {
          if (esc) esc = false;
          else if (c === "\\") esc = true;
          else if (c === '"') inStr = false;
          continue;
        }
        if (c === '"') { inStr = true; continue; }
        if (c === "{" || c === "[") depth++;
        else if (c === "}" || c === "]") {
          depth--;
          if (depth === 0) {
            out.push(s.slice(i, j + 1));
            break;
          }
          if (depth < 0) break;
        }
      }
      if (out.length >= 200) break;
    }
    return out;
  }

  function tryParseJson(s) {
    const attempts = [s, repairJsonText(s, false), repairJsonText(s, true)];
    for (let i = 0; i < attempts.length; i++) {
      try {
        const v = JSON.parse(attempts[i]);
        if (typeof v === "string") continue;
        return { ok: true, value: v };
      } catch (e) {}
    }
    return { ok: false };
  }

  function extractJSON(text, depth) {
    depth = depth || 0;
    const s = cleanJsonSource(text);
    if (!s) throw new Error("AI 返回内容为空，无法解析");
    const whole = tryParseJson(s);
    if (whole.ok) return whole.value;
    const candidates = balancedJsonCandidates(s).sort(function (a, b) { return b.length - a.length; });
    for (let i = 0; i < candidates.length; i++) {
      const r = tryParseJson(candidates[i]);
      if (r.ok) return r.value;
    }
    // 有些接口把整段 JSON 再包成字符串，尝试多拆一层。
    if (depth < 2) {
      const quoted = s.match(/"((?:\\.|[^"\\])*)"\s*$/);
      if (quoted && /\\?"?\s*[\[{]/.test(quoted[1])) {
        try {
          const inner = JSON.parse('"' + quoted[1] + '"');
          return extractJSON(inner, depth + 1);
        } catch (e) {}
      }
    }
    throw new Error("AI 返回的内容不是合法 JSON（可能被截断或夹带说明文字）");
  }

  async function chatJSON(messages, opts) {
    const firstMax = (opts && opts.maxTokens) || 4096;
    const baseOpts = Object.assign({}, opts || {}, { json: true });
    let conversation = messages.slice();
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reqOpts = Object.assign({}, baseOpts, {
        maxTokens: firstMax,
        temperature: attempt === 0 ? (opts && opts.temperature !== undefined ? opts.temperature : 0.2) : 0.1
      });
      const r = await chatDetailed(conversation, reqOpts);
      const raw = r.content || "";
      let parsed = null;
      if (raw.trim()) {
        try { parsed = extractJSON(raw); } catch (e) { lastErr = e; }
      } else if (r.reasoning) {
        try { parsed = extractJSON(r.reasoning); } catch (e) { lastErr = e; }
      } else {
        lastErr = new Error("模型没有返回内容");
      }
      if (parsed !== null && parsed !== undefined) return parsed;
      if (attempt === 0) {
        const truncated = r.finishReason === "length";
        if (raw.trim()) {
          const keep = raw.length > 4000 ? raw.slice(0, 4000) + "\n…" : raw;
          conversation = messages.concat([
            { role: "assistant", content: keep },
            { role: "user", content: truncated
              ? "上面的输出被长度限制截断了，而且不是完整 JSON。请只输出一个完整、精简、合法的 JSON 对象，不要 Markdown、不要解释、不要思考过程。"
              : "上面的输出不是合法 JSON。请只输出一个合法的 JSON 对象，不要 Markdown、不要解释、不要注释；确保可以被 JSON.parse 直接解析。" }
          ]);
        } else {
          conversation = messages.concat([
            { role: "user", content: truncated
              ? "上一次输出因为长度限制被截断了。请只输出一个完整、精简、合法的 JSON 对象，不要 Markdown、不要解释、不要思考过程。"
              : "请只输出一个合法的 JSON 对象，不要 Markdown、不要解释、不要注释；确保可以被 JSON.parse 直接解析。" }
          ]);
        }
      }
    }
    const detail = lastErr && lastErr.message ? " " + lastErr.message : "";
    throw new Error("AI 返回无法解析为 JSON（已自动重试）。可能是输出被截断、夹带说明文字或模型不支持严格 JSON；可以换一个模型后重试。" + detail);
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
    return normalizeMeal(await chatJSON(messages, { maxTokens: 4096 }));
  }

  async function analyzeMealText(text) {
    const messages = [
      { role: "system", content: SYSTEM_MEAL },
      {
        role: "user",
        content: "请分析这餐吃了什么（文字描述）：\n" + text + "\n注意：把复合菜品拆成主要食材和烹饪油，估算熟重。"
      }
    ];
    return normalizeMeal(await chatJSON(messages, { maxTokens: 4096 }));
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
    return normalizeTraining(await chatJSON(messages, { maxTokens: 4096 }));
  }

  function normalizeAdvice(data, query) {
    if (!data || typeof data !== "object") throw new Error("AI 返回格式异常，请重试");
    if (Array.isArray(data)) data = data[0] || {};
    if (data.error) throw new Error(String(data.error));
    const nut = data.nutrition && typeof data.nutrition === "object" ? data.nutrition : data;
    function pick(obj, keys, fallback) {
      for (let i = 0; i < keys.length; i++) {
        if (obj[keys[i]] !== undefined && obj[keys[i]] !== null && obj[keys[i]] !== "") return obj[keys[i]];
      }
      return fallback;
    }
    const kcal = Math.round(num(pick(nut, ["kcal", "calories", "energy"], 0)));
    const protein = +num(pick(nut, ["protein", "p"], 0)).toFixed(1);
    const fat = +num(pick(nut, ["fat", "f"], 0)).toFixed(1);
    const carbs = +num(pick(nut, ["carbs", "carb", "carbohydrate", "c"], 0)).toFixed(1);
    const sodium = Math.round(num(pick(nut, ["sodium", "na"], 0)));
    if (!kcal && !protein && !fat && !carbs) throw new Error("AI 没有返回有效的营养估算，请换个说法重试");

    let servingGrams = num(pick(data, ["servingGrams", "servingWeight", "grams"], 0));
    if (!servingGrams) {
      const m = String(data.serving || "").match(/(\d+(?:\.\d+)?)\s*(?:g|克)/i);
      if (m) servingGrams = parseFloat(m[1]);
    }
    if (!servingGrams || servingGrams < 1) servingGrams = 100;
    servingGrams = Math.min(3000, Math.round(servingGrams));

    let recRaw = pick(data, ["recommendedGrams", "recommendGrams", "suggestedGrams"], undefined);
    let recGrams;
    if (recRaw !== undefined) {
      recGrams = num(recRaw);
    } else {
      const f = pick(data, ["recommendedFraction", "fraction", "portionFraction"], undefined);
      if (f !== undefined) recGrams = servingGrams * num(f);
    }

    let verdict = "";
    const v = String(data.verdict || "").toLowerCase().trim();
    if (["yes", "go", "eat", "fit", "ok"].indexOf(v) >= 0) verdict = "yes";
    else if (["limit", "caution", "reduce", "maybe", "small"].indexOf(v) >= 0) verdict = "limit";
    else if (["no", "avoid", "dont", "don't", "not"].indexOf(v) >= 0) verdict = "no";
    else if (/不建议|不适合|不能吃|别吃|不要吃|avoid|^no$/.test(v)) verdict = "no";
    else if (/适量|少吃|控制|减少|减量|一半|半份|半碗|只吃|limit|caution|reduce|small/.test(v)) verdict = "limit";
    else if (/可以|适合|yes|go|eat/.test(v)) verdict = "yes";

    if (recRaw === undefined && recGrams === undefined) {
      if (verdict === "yes") recGrams = servingGrams;
      else if (verdict === "limit") recGrams = servingGrams * 0.5;
      else recGrams = 0;
    } else if (!isFinite(recGrams) || recGrams < 0) {
      recGrams = 0;
    }
    if (!verdict) {
      if (recGrams <= 0) verdict = "no";
      else if (recGrams >= servingGrams * 0.98) verdict = "yes";
      else verdict = "limit";
    }
    if (verdict === "yes" && recGrams > 0 && recGrams < servingGrams * 0.98) verdict = "limit";
    if (verdict === "no") recGrams = 0;
    if (verdict === "yes" && recGrams <= 0) recGrams = servingGrams;
    if (verdict === "limit" && recGrams <= 0) recGrams = servingGrams * 0.5;
    recGrams = Math.max(0, Math.min(servingGrams * 1.5, Math.round(recGrams)));
    const fraction = recGrams / servingGrams;

    const list = function (x, max) {
      const arr = Array.isArray(x) ? x : (typeof x === "string" ? [x] : []);
      return arr.map(function (s) { return String(s).trim(); }).filter(Boolean).slice(0, max);
    };
    const food = String(data.food || data.name || query || "这份食物").trim();
    let headline = String(data.headline || data.summary || "").trim();
    if (!headline) {
      if (verdict === "yes") headline = "可以吃，这一份基本放得下";
      else if (verdict === "limit") headline = "可以吃，但建议只吃约 " + recGrams + "g（" + Math.round(fraction * 100) + "%）";
      else headline = "今天不建议吃这一份";
    }
    let confidence = null;
    if (data.confidence !== undefined && data.confidence !== null && data.confidence !== "") {
      const c = num(data.confidence);
      confidence = isFinite(c) ? Math.max(0, Math.min(1, c)) : null;
    }
    return {
      food: food,
      serving: String(data.serving || ("约 " + servingGrams + "g")),
      servingGrams: servingGrams,
      nutrition: { kcal: kcal, protein: protein, fat: fat, carbs: carbs, sodium: sodium },
      recommendedGrams: recGrams,
      recommendedFraction: fraction,
      verdict: verdict,
      headline: headline,
      reasons: list(data.reasons || data.reason, 3),
      tips: list(data.tips || data.advice, 3),
      alternatives: list(data.alternatives || data.alternative, 3),
      confidence: confidence
    };
  }

  async function adviseFood(query, ctx) {
    if (!ready()) throw new Error("尚未配置 AI 接口，请到「我的计划 → AI 识别」中填写");
    const q = String(query || "").trim();
    if (!q) throw new Error("请先输入想吃的食物");
    let ref = null;
    try {
      if (window.Nutrition && Nutrition.parseText) {
        const parsed = Nutrition.parseText(q);
        if (parsed.items && parsed.items.length) {
          ref = parsed.items.map(function (it) {
            return { name: it.name, grams: it.grams, kcal: it.kcal, protein: it.p, fat: it.f, carbs: it.c, sodium: it.sodium };
          });
        }
      }
    } catch (e) { ref = null; }
    const payload = { question: q, today: ctx || {} };
    if (ref) payload.localFoodReference = ref;
    const messages = [
      { role: "system", content: SYSTEM_ADVISOR },
      {
        role: "user",
        content: "请判断我现在吃这个适不适合。today.remaining 是 App 已经算好的今日精确剩余量，负值表示已超出；请严格按这些数字比较，不要自行重算剩余量。\n" +
          (ref ? "localFoodReference 是本地食物库对这句话的匹配，可作为常见份量参考；如果用户说明了不同份量，以用户说的为准。\n" : "") +
          JSON.stringify(payload, null, 2)
      }
    ];
    const res = normalizeAdvice(await chatJSON(messages, { maxTokens: 4096, temperature: 0.2 }), q);
    res.source = "ai";
    return res;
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
    adviseFood: adviseFood,
    extractJSON: extractJSON,
    chatJSON: chatJSON,
    normalizeAdvice: normalizeAdvice,
    normalizeMeal: normalizeMeal,
    normalizeTraining: normalizeTraining,
    test: test
  };
})();
