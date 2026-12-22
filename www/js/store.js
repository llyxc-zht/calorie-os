/* 本地存储、日期工具、照片库 */
(function () {
  const KEY = "rm_state_v1";
  const MEALS = ["breakfast", "lunch", "dinner", "snack"];
  const MEAL_NAMES = { breakfast: "早餐", lunch: "午餐", dinner: "晚餐", snack: "加餐" };

  const U = {
    pad: function (n) { return String(n).padStart(2, "0"); },
    iso: function (d) { return d.getFullYear() + "-" + U.pad(d.getMonth() + 1) + "-" + U.pad(d.getDate()); },
    today: function () { return U.iso(new Date()); },
    parse: function (s) { const p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2], 12, 0, 0); },
    add: function (s, n) { const d = U.parse(s); d.setDate(d.getDate() + n); return U.iso(d); },
    diff: function (a, b) { return Math.round((U.parse(b) - U.parse(a)) / 86400000); },
    weekday: function (s) { return "日一二三四五六"[U.parse(s).getDay()]; },
    fmt: function (s, withYear) {
      const d = U.parse(s);
      return (withYear ? d.getFullYear() + "年" : "") + (d.getMonth() + 1) + "月" + d.getDate() + "日";
    },
    fmtShort: function (s) { const d = U.parse(s); return (d.getMonth() + 1) + "/" + d.getDate(); },
    monthDay: function (s) { const d = U.parse(s); return (d.getMonth() + 1) + "." + d.getDate(); },
    rel: function (s) {
      const n = U.diff(U.today(), s);
      if (n === 0) return "今天";
      if (n === -1) return "昨天";
      if (n === 1) return "明天";
      if (n === -2) return "前天";
      return U.fmt(s);
    },
    uid: function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  };

  function defaultState() {
    return {
      version: 1,
      onboarded: false,
      profile: {
        name: "",
        sex: "male",
        age: 25,
        height: 175,
        weight: 70,
        bodyFat: 18,
        scaleBmr: null,
        activity: 1.35,
        goalRate: 0.5,
        targetBodyFat: 15,
        targetWeight: null,
        proteinPerKg: 1.8
      },
      logs: {},
      favorites: [],
      settings: {
        theme: "dark",
        fontScale: 1,
        ai: { preset: "", baseUrl: "", model: "", apiKey: "" },
        lastMeal: "lunch"
      },
      meta: { createdAt: Date.now() }
    };
  }

  function emptyDay() {
    return {
      meals: { breakfast: [], lunch: [], dinner: [], snack: [] },
      exercises: [],
      weight: null,
      bodyFat: null,
      steps: null,
      watchKcal: null,
      watchKind: "active",
      cheatMeals: [],
      note: "",
      water: 0
    };
  }

  function merge(base, extra) {
    if (!extra || typeof extra !== "object") return base;
    Object.keys(extra).forEach(function (k) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") return;
      const v = extra[k];
      if (v === undefined) return;
      if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) &&
          v && typeof v === "object" && !Array.isArray(v)) {
        base[k] = merge(base[k], v);
      } else {
        base[k] = v;
      }
    });
    return base;
  }

  let state = null;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      state = raw ? merge(defaultState(), JSON.parse(raw)) : defaultState();
    } catch (e) {
      console.warn("state load failed", e);
      state = defaultState();
    }
    if (!state.logs) state.logs = {};
    if (state.profile) {
      const pp = Number(state.profile.proteinPerKg);
      if (!isFinite(pp) || pp < 1.2) state.profile.proteinPerKg = 1.8;
      else if (pp > 2) state.profile.proteinPerKg = 2;
    }
    return state;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("state save failed", e);
    }
  }

  function get() { return state || load(); }

  function day(date, create) {
    const s = get();
    if (!s.logs[date] && create !== false) s.logs[date] = emptyDay();
    const d = s.logs[date];
    if (d) {
      if (!d.meals) d.meals = emptyDay().meals;
      MEALS.forEach(function (m) { if (!Array.isArray(d.meals[m])) d.meals[m] = []; });
      if (!Array.isArray(d.exercises)) d.exercises = [];
      if (d.steps === undefined) d.steps = null;
      if (d.watchKcal === undefined) d.watchKcal = null;
      if (!d.watchKind) d.watchKind = "active";
      if (!Array.isArray(d.cheatMeals)) d.cheatMeals = [];
    }
    return d;
  }

  function mealKcal(d, m) {
    return (d.meals[m] || []).reduce(function (a, it) { return a + (Number(it.kcal) || 0); }, 0);
  }

  function dailyIntake(d) {
    if (!d) return 0;
    return MEALS.reduce(function (a, m) { return a + mealKcal(d, m); }, 0);
  }

  function dailyBurn(d) {
    if (!d) return 0;
    return (d.exercises || []).reduce(function (a, e) { return a + (Number(e.kcal) || 0); }, 0);
  }

  function isCheatMeal(d, meal) {
    return !!(d && MEALS.indexOf(meal) >= 0 && Array.isArray(d.cheatMeals) && d.cheatMeals.indexOf(meal) >= 0);
  }

  function isCheatDay(d) {
    return !!(d && Array.isArray(d.cheatMeals) && d.cheatMeals.length > 0);
  }

  function setCheatMeal(date, meal, on) {
    if (MEALS.indexOf(meal) < 0) return false;
    const d = day(date);
    const list = Array.isArray(d.cheatMeals) ? d.cheatMeals.slice() : [];
    const i = list.indexOf(meal);
    if (on && i < 0) list.push(meal);
    if (!on && i >= 0) list.splice(i, 1);
    d.cheatMeals = list;
    save();
    return on;
  }

  function latestBody() {
    const s = get();
    const dates = Object.keys(s.logs).sort().reverse();
    for (let i = 0; i < dates.length; i++) {
      const d = s.logs[dates[i]];
      if (d && (d.weight || d.bodyFat)) {
        return {
          date: dates[i],
          weight: Number(d.weight) || Number(s.profile.weight),
          bodyFat: d.bodyFat !== null && d.bodyFat !== undefined && d.bodyFat !== "" ? Number(d.bodyFat) : Number(s.profile.bodyFat)
        };
      }
    }
    return { date: null, weight: Number(s.profile.weight), bodyFat: Number(s.profile.bodyFat) };
  }

  function logged(date) {
    const d = get().logs[date];
    if (!d) return false;
    return isCheatDay(d) || dailyIntake(d) > 0 || (d.exercises && d.exercises.length > 0) || !!d.weight || !!d.bodyFat || !!d.steps || !!d.watchKcal;
  }

  function streak() {
    let n = 0;
    let d = U.today();
    if (!logged(d)) d = U.add(d, -1);
    while (logged(d)) { n++; d = U.add(d, -1); }
    return n;
  }

  function addItems(date, meal, items) {
    const d = day(date);
    items.forEach(function (it) {
      d.meals[meal].push(Object.assign({ id: U.uid(), createdAt: Date.now() }, it));
    });
    save();
  }

  function removeItem(date, meal, id) {
    const d = day(date, false);
    if (!d) return;
    d.meals[meal] = d.meals[meal].filter(function (it) { return it.id !== id; });
    save();
  }

  function updateItem(date, meal, id, patch) {
    const d = day(date, false);
    if (!d) return;
    const it = d.meals[meal].find(function (x) { return x.id === id; });
    if (it) { Object.assign(it, patch); save(); }
  }

  function addExercise(date, ex) {
    const d = day(date);
    d.exercises.push(Object.assign({ id: U.uid(), createdAt: Date.now() }, ex));
    save();
  }

  function removeExercise(date, id) {
    const d = day(date, false);
    if (!d) return;
    d.exercises = d.exercises.filter(function (e) { return e.id !== id; });
    save();
  }

  function setActivity(date, steps, watchKcal, watchKind) {
    const d = day(date);
    d.steps = (steps === null || steps === undefined || steps === "") ? null : Number(steps);
    d.watchKcal = (watchKcal === null || watchKcal === undefined || watchKcal === "") ? null : Number(watchKcal);
    d.watchKind = watchKind || "active";
    save();
  }

  function setBody(date, weight, bodyFat) {    const d = day(date);
    if (weight !== null && weight !== undefined && weight !== "") d.weight = Number(weight);
    if (bodyFat !== null && bodyFat !== undefined && bodyFat !== "") d.bodyFat = Number(bodyFat);
    const p = get().profile;
    // 只有记录的是最新日期时才更新当前身体数据，避免编辑历史记录把今天的数据改掉
    const dates = Object.keys(get().logs).sort();
    const latest = dates[dates.length - 1];
    if (!latest || date >= latest) {
      if (d.weight) p.weight = Number(d.weight);
      if (d.bodyFat) p.bodyFat = Number(d.bodyFat);
    }
    p.bodyFat = p.bodyFat || 18;
    save();
  }

  /* ---------------- 照片库 ---------------- */
  const Photos = (function () {
    let dbPromise = null;
    const cache = new Map();

    function open() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise(function (resolve, reject) {
        const req = indexedDB.open("rm_photos_v1", 1);
        req.onupgradeneeded = function () {
          const db = req.result;
          if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
      return dbPromise;
    }

    async function put(id, dataUrl) {
      cache.set(id, dataUrl);
      const db = await open();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction("photos", "readwrite");
        tx.objectStore("photos").put({ id: id, data: dataUrl, ts: Date.now() });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    }

    async function get(id) {
      if (!id) return null;
      if (cache.has(id)) return cache.get(id);
      const db = await open();
      return new Promise(function (resolve) {
        const tx = db.transaction("photos", "readonly");
        const req = tx.objectStore("photos").get(id);
        req.onsuccess = function () {
          const v = req.result ? req.result.data : null;
          if (v) cache.set(id, v);
          resolve(v);
        };
        req.onerror = function () { resolve(null); };
      });
    }

    async function all() {
      const db = await open();
      return new Promise(function (resolve) {
        const tx = db.transaction("photos", "readonly");
        const req = tx.objectStore("photos").getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { resolve([]); };
      });
    }

    async function clear() {
      cache.clear();
      const db = await open();
      return new Promise(function (resolve) {
        const tx = db.transaction("photos", "readwrite");
        tx.objectStore("photos").clear();
        tx.oncomplete = function () { resolve(true); };
      });
    }

    return { put: put, get: get, all: all, clear: clear, cache: cache };
  })();

  async function exportData() {
    const s = get();
    const photos = [];
    const seen = new Set();
    Object.keys(s.logs).forEach(function (dt) {
      MEALS.forEach(function (m) {
        (s.logs[dt].meals[m] || []).forEach(function (it) {
          if (it.photoId && !seen.has(it.photoId)) {
            seen.add(it.photoId);
            const p = Photos.cache.get(it.photoId);
            if (p) photos.push({ id: it.photoId, data: p });
          }
        });
      });
    });
    if (photos.length < seen.size) {
      const all = await Photos.all();
      const map = new Map(all.map(function (p) { return [p.id, p.data]; }));
      seen.forEach(function (id) {
        if (!photos.find(function (p) { return p.id === id; }) && map.has(id)) {
          photos.push({ id: id, data: map.get(id) });
        }
      });
    }
    return { app: "calorie-os", version: 1, exportedAt: new Date().toISOString(), state: s, photos: photos };
  }

  async function importData(obj) {
    if (!obj || !obj.state) throw new Error("备份文件格式不正确");
    state = merge(defaultState(), obj.state);
    save();
    if (Array.isArray(obj.photos)) {
      for (let i = 0; i < obj.photos.length; i++) {
        await Photos.put(obj.photos[i].id, obj.photos[i].data);
      }
    }
  }

  function reset() {
    state = defaultState();
    save();
  }

  window.U = U;
  window.MEALS = MEALS;
  window.MEAL_NAMES = MEAL_NAMES;
  window.Store = {
    init: load,
    get: get,
    save: save,
    day: day,
    emptyDay: emptyDay,
    intake: dailyIntake,
    burn: dailyBurn,
    mealKcal: mealKcal,
    isCheatMeal: isCheatMeal,
    isCheatDay: isCheatDay,
    setCheatMeal: setCheatMeal,
    latestBody: latestBody,
    logged: logged,
    streak: streak,
    addItems: addItems,
    removeItem: removeItem,
    updateItem: updateItem,
    addExercise: addExercise,
    removeExercise: removeExercise,
    setActivity: setActivity,
    setBody: setBody,
    exportData: exportData,
    importData: importData,
    reset: reset,
    Photos: Photos
  };
})();
