/* 营养计算 · 文本解析 · 体脂预测 */
(function () {
  const KCAL_PER_KG_FAT = 7700;
  const SODIUM_MIN = 1500;
  const SODIUM_TARGET = 2000;

  function n(v) { const x = Number(v); return isFinite(x) ? x : 0; }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function estimateSodium(name, kcal, grams) {
    const g = n(grams) || 100;
    const nm = String(name || "");
    let per100 = 60;
    if (/盐|酱油|榨菜|腌|火腿|培根|香肠|腊|午餐肉|方便面|泡面|薯片|辣条/.test(nm)) per100 = 800;
    else if (/汤|火锅|麻辣|红烧|卤|酱|烤鱼|水煮/.test(nm)) per100 = 400;
    else if (/炒|家常|盖饭|饺|包|饼/.test(nm)) per100 = 250;
    else if (/米饭|白饭|糙米饭|粥/.test(nm)) per100 = 3;
    else if (/面条|乌冬|米粉|粉丝|河粉|米线/.test(nm)) per100 = 120;
    else if (/水果|苹果|香蕉|橙|葡萄|西瓜|草莓|梨|桃/.test(nm)) per100 = 2;
    else if (/蔬菜|西兰花|生菜|菠菜|黄瓜|番茄|萝卜|白菜/.test(nm)) per100 = 30;
    return Math.round(per100 * g / 100);
  }

  function itemSodium(it) {
    if (it && it.sodium !== undefined && it.sodium !== null && it.sodium !== "") return n(it.sodium);
    return estimateSodium(it && it.name, it && it.kcal, it && it.grams);
  }

  function bmr(profile, weight, bodyFat) {
    const w = n(weight) || n(profile.weight) || 70;
    const measured = n(profile && profile.scaleBmr);
    if (measured >= 800 && measured <= 4000) return measured;
    const bf = n(bodyFat);
    if (bf > 3 && bf < 60) {
      const lbm = w * (1 - bf / 100);
      return 370 + 21.6 * lbm;
    }
    const base = 10 * w + 6.25 * (n(profile.height) || 175) - 5 * (n(profile.age) || 25);
    return base + (profile.sex === "female" ? -161 : 5);
  }

  function currentBody() {
    const s = Store.get();
    const b = Store.latestBody();
    return {
      weight: n(b.weight) || n(s.profile.weight) || 70,
      bodyFat: n(b.bodyFat) || n(s.profile.bodyFat) || 18,
      date: b.date
    };
  }

  function targets(profile, date) {
    const s = Store.get();
    const body = currentBody();
    const b = bmr(profile || s.profile, body.weight, body.bodyFat);
    const tdee = b * (n((profile || s.profile).activity) || 1.35);
    const rate = n((profile || s.profile).goalRate);
    const planned = rate * KCAL_PER_KG_FAT / 7;
    const minIntake = (profile || s.profile).sex === "female" ? 1200 : 1500;
    let intake = Math.max(minIntake, tdee - planned);
    const targetKcal = Math.round(intake);
    const dayData = date ? Store.day(date, false) : null;
    const exercise = dayData ? Store.burn(dayData) : 0;
    // 范围口径：
    // 蛋白质：1.2 g/kg（减重期最低） —— 上限按用户选的 1.6–2.0 g/kg（常见高蛋白上限 2.0）
    // 脂肪：DRIs 2023 建议 20%–30% 总能量
    // 碳水：40%–60% 总能量，并用蛋白质/脂肪范围做能量平衡校验
    // 钠：DRIs 2023 适宜摄入量 1500mg——WHO/中国指南上限 2000mg
    const pPerKg = clamp(n((profile || s.profile).proteinPerKg) || 1.8, 1.2, 2.0);
    const proteinMin = Math.round(body.weight * 1.2);
    const proteinMax = Math.max(proteinMin, Math.round(body.weight * pPerKg));
    const fatMin = Math.max(0, Math.round(targetKcal * 0.20 / 9));
    const fatMax = Math.max(fatMin, Math.round(targetKcal * 0.30 / 9));
    const carbsMinByBalance = Math.ceil((targetKcal - proteinMax * 4 - fatMax * 9) / 4);
    const carbsMaxByBalance = Math.floor((targetKcal - proteinMin * 4 - fatMin * 9) / 4);
    const carbsMin = Math.max(Math.round(targetKcal * 0.40 / 4), carbsMinByBalance);
    const carbsMax = Math.max(carbsMin, Math.min(Math.round(targetKcal * 0.60 / 4), carbsMaxByBalance));
    const protein = proteinMax;
    const fat = fatMax;
    const carbs = carbsMax;
    return {
      bmr: Math.round(b),
      tdee: Math.round(tdee),
      plannedDeficit: Math.round(planned),
      targetIntake: targetKcal,
      exercise: Math.round(exercise),
      allowance: Math.round(targetKcal + exercise),
      protein: protein,
      fat: fat,
      carbs: carbs,
      proteinMin: proteinMin,
      proteinMax: proteinMax,
      fatMin: fatMin,
      fatMax: fatMax,
      carbsMin: carbsMin,
      carbsMax: carbsMax,
      sodiumMin: SODIUM_MIN,
      sodiumMax: SODIUM_TARGET,
      sodium: SODIUM_TARGET
    };
  }

  function rangeStatus(value, min, max) {
    const v = n(value), lo = n(min), hi = n(max);
    if (v < lo) return { key: "below", label: "不足", diff: lo - v };
    if (v > hi) return { key: "over", label: "超", diff: v - hi };
    return { key: "ok", label: "正常", diff: 0 };
  }

  function itemFromFood(food, grams) {
    const g = n(grams) || food.portion;
    const k = g / 100;
    return {
      name: food.name,
      foodId: food.id,
      grams: Math.round(g),
      kcal: Math.round(food.kcal * k),
      p: +(food.p * k).toFixed(1),
      f: +(food.f * k).toFixed(1),
      c: +(food.c * k).toFixed(1),
      sodium: Math.round((window.foodSodium ? window.foodSodium(food) : 0) * k),
      source: "local"
    };
  }

  function sumItems(items) {
    return (items || []).reduce(function (a, it) {
      a.kcal += n(it.kcal); a.p += n(it.p); a.f += n(it.f); a.c += n(it.c); a.grams += n(it.grams); a.sodium += itemSodium(it);
      return a;
    }, { kcal: 0, p: 0, f: 0, c: 0, grams: 0, sodium: 0 });
  }

  /* -------------- 中文食物文本解析 -------------- */
  const CN_NUM = { "零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };

  function cnNum(str) {
    if (!str) return NaN;
    if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str);
    if (str === "半") return 0.5;
    if (str.indexOf("十") >= 0) {
      const p = str.split("十");
      const left = p[0] === "" ? 1 : (CN_NUM[p[0]] !== undefined ? CN_NUM[p[0]] : NaN);
      const right = p[1] === "" || p[1] === undefined ? 0 : (CN_NUM[p[1]] !== undefined ? CN_NUM[p[1]] : NaN);
      return left * 10 + right;
    }
    if (str.indexOf("百") >= 0) {
      const p = str.split("百");
      const left = p[0] === "" ? 1 : (CN_NUM[p[0]] !== undefined ? CN_NUM[p[0]] : NaN);
      return left * 100 + (p[1] ? (CN_NUM[p[1]] || 0) : 0);
    }
    return CN_NUM[str] !== undefined ? CN_NUM[str] : NaN;
  }

  const UNIT_WEIGHT = {
    "克": 1, "公克": 1, "g": 1, "G": 1, "千克": 1000, "公斤": 1000, "kg": 1000, "KG": 1000,
    "毫升": 1, "ml": 1, "ML": 1, "升": 1000, "l": 1, "L": 1, "两": 50
  };
  const COUNT_UNITS = ["个", "只", "根", "片", "块", "碗", "杯", "份", "勺", "盒", "袋", "瓶", "罐", "串", "把", "张", "条", "颗", "粒", "寸"];
  const QTY_RE = /(\d+(?:\.\d+)?|[零一二两三四五六七八九十百半]+)\s*(千克|公斤|kg|KG|公克|克|g|G|毫升|ml|ML|升|L|l|个|只|根|片|块|碗|杯|份|勺|盒|袋|瓶|罐|串|把|张|条|颗|粒|寸|两)/;

  function extractQty(segment, food) {
    const m = segment.match(QTY_RE);
    if (m) {
      const num = cnNum(m[1]);
      if (isFinite(num)) {
        const unit = m[2];
        if (UNIT_WEIGHT[unit] !== undefined) {
          return num * UNIT_WEIGHT[unit];
        }
        if (COUNT_UNITS.indexOf(unit) >= 0) {
          return num * (food.portion || 100);
        }
      }
    }
    if (segment.indexOf("半") >= 0) return (food.portion || 100) * 0.5;
    return null;
  }

  function splitSegments(text) {
    return String(text || "")
      .replace(/我(今天|中午|晚上|早上|午饭|晚饭|早饭)?(吃了|喝了|吃的是|喝的是)/g, "")
      .replace(/[；;。\n\r]+/g, "，")
      .split(/[，,、+＋]|(?:还有|以及|外加|再加上|配上|配了|和|跟|加)/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; });
  }

  function parseText(text) {
    const parts = splitSegments(text);
    const items = [];
    const unknown = [];
    const seen = new Set();
    parts.forEach(function (part) {
      let hit = null;
      for (let i = 0; i < FOOD_INDEX.length; i++) {
        if (part.indexOf(FOOD_INDEX[i].key) >= 0) { hit = FOOD_INDEX[i]; break; }
      }
      if (!hit) { unknown.push(part); return; }
      const food = hit.food;
      const grams = extractQty(part, food) || food.portion;
      if (grams <= 0 || grams > 5000) { unknown.push(part); return; }
      const key = food.id + ":" + Math.round(grams);
      if (seen.has(key)) return;
      seen.add(key);
      const it = itemFromFood(food, grams);
      it.matched = hit.key;
      items.push(it);
    });
    return { items: items, unknown: unknown, text: text };
  }

  /* -------------- 训练消耗 -------------- */
  const METS = [
    { id: "strength", name: "力量训练", met: 5.0, icon: "dumbbell" },
    { id: "run", name: "跑步", met: 9.8, icon: "zap" },
    { id: "walk", name: "快走", met: 4.3, icon: "walk" },
    { id: "bike", name: "骑行", met: 7.5, icon: "bike" },
    { id: "swim", name: "游泳", met: 8.0, icon: "drop" },
    { id: "hiit", name: "HIIT", met: 8.0, icon: "flame" },
    { id: "badminton", name: "羽毛球", met: 5.5, icon: "zap" },
    { id: "basketball", name: "篮球", met: 6.5, icon: "zap" },
    { id: "rope", name: "跳绳", met: 10.0, icon: "zap" },
    { id: "yoga", name: "瑜伽", met: 3.0, icon: "heart" },
    { id: "elliptical", name: "椭圆机", met: 5.0, icon: "bike" },
    { id: "row", name: "划船机", met: 7.0, icon: "bike" },
    { id: "stairs", name: "爬楼", met: 8.8, icon: "arrow-up" }
  ];

  function exerciseKcal(type, minutes, weight) {
    const m = METS.find(function (x) { return x.id === type || x.name === type; }) || METS[0];
    const w = n(weight) || 70;
    return Math.round(m.met * 3.5 * w / 200 * n(minutes));
  }

  /* -------------- 历史缺口 -------------- */
  function recentDeficit(days) {
    const s = Store.get();
    const profile = s.profile;
    let sum = 0, cnt = 0, intakeSum = 0, exSum = 0, cheatDays = 0;
    for (let i = 0; i < (days || 14); i++) {
      const dt = U.add(U.today(), -i);
      const d = s.logs[dt];
      if (!d) continue;
      if (Store.isCheatDay && Store.isCheatDay(d)) { cheatDays++; continue; }
      const intake = Store.intake(d);
      if (intake <= 0) continue;
      const tdee = bmr(profile, d.weight || profile.weight, d.bodyFat || profile.bodyFat) * profile.activity;
      const deficit = tdee + Store.burn(d) - intake;
      sum += deficit; intakeSum += intake; exSum += Store.burn(d); cnt++;
    }
    return {
      days: cnt,
      avgDeficit: cnt ? sum / cnt : null,
      avgIntake: cnt ? intakeSum / cnt : null,
      avgExercise: cnt ? exSum / cnt : 0,
      cheatDays: cheatDays
    };
  }

  /* -------------- 活动系数评估 -------------- */
  function stepFactor(steps) {
    const s = n(steps);
    if (s <= 0) return null;
    if (s < 4000) return 1.2;
    if (s < 6000) return 1.3;
    if (s < 8000) return 1.4;
    if (s < 10000) return 1.5;
    if (s < 12500) return 1.6;
    if (s < 15000) return 1.7;
    return 1.8;
  }

  function activityEstimate(days) {
    const s = Store.get();
    const p = s.profile;
    const body = currentBody();
    const totalDays = days || 28;
    let sum = 0, count = 0, stepsSum = 0, stepsDays = 0, watchSum = 0, watchDays = 0, tdeeSum = 0;
    const rows = [];
    for (let i = 0; i < totalDays; i++) {
      const dt = U.add(U.today(), -i);
      const d = s.logs[dt];
      if (!d) continue;
      const steps = n(d.steps);
      const watch = n(d.watchKcal);
      if (!steps && !watch) continue;
      const weight = n(d.weight) || body.weight;
      const bf = (d.bodyFat !== null && d.bodyFat !== undefined && d.bodyFat !== "") ? n(d.bodyFat) : body.bodyFat;
      const b = bmr(p, weight, bf);
      const ex = Store.burn(d);
      let factor = null;
      let dayTdee = 0;
      if (watch > 0) {
        if (d.watchKind === "total") {
          factor = (watch - ex) / b;
          dayTdee = watch;
        } else {
          factor = (b * 1.15 + watch - ex) / b;
          dayTdee = b * 1.15 + watch;
        }
        watchSum += watch;
        watchDays++;
      } else if (steps > 0) {
        factor = stepFactor(steps);
        dayTdee = b * factor + ex;
      }
      if (factor === null || !isFinite(factor) || !dayTdee) continue;
      factor = clamp(factor, 1.05, 2.2);
      if (steps > 0) { stepsSum += steps; stepsDays++; }
      sum += factor;
      tdeeSum += dayTdee;
      count++;
      rows.push({ date: dt, steps: steps, watch: watch, factor: factor, tdee: dayTdee });
    }
    if (!count) return null;
    const avg = sum / count;
    const current = n(p.activity) || 1.35;
    const currentBmr = bmr(p, body.weight, body.bodyFat);
    const avgTdee = tdeeSum / count;
    const tdee = avgTdee;
    const planned = n(p.goalRate) * KCAL_PER_KG_FAT / 7;
    const minIntake = p.sex === "female" ? 1200 : 1500;
    const recommendedIntake = Math.max(minIntake, Math.round(avgTdee - planned));
    const currentIntake = targets(p).targetIntake;
    const delta = avg - current;
    let advice;
    if (count < 3) {
      advice = "数据还少（" + count + " 天）。至少记录 3–7 天的步数和手表热量，评估才可靠。";
    } else if (delta > 0.08) {
      advice = "你的实际活动量比当前设置更高。建议把活动系数调到 ×" + avg.toFixed(2) + "，目标摄入可增加约 " + Math.max(0, recommendedIntake - currentIntake) + " kcal。";
    } else if (delta < -0.08) {
      advice = "你的实际活动量比当前设置更低。建议把活动系数调到 ×" + avg.toFixed(2) + "，目标摄入应减少约 " + Math.max(0, currentIntake - recommendedIntake) + " kcal。";
    } else {
      advice = "当前活动系数 ×" + current.toFixed(2) + " 与最近数据基本匹配，暂时不用调整。";
    }
    if (stepsDays > 0 && stepsSum / stepsDays < 6000) {
      advice += " 另外日均步数约 " + Math.round(stepsSum / stepsDays) + "，可以逐步增加到 8000 步左右，缺口会更稳定。";
    }
    return {
      days: count,
      stepsDays: stepsDays,
      watchDays: watchDays,
      avgSteps: stepsDays ? Math.round(stepsSum / stepsDays) : 0,
      avgWatch: watchDays ? Math.round(watchSum / watchDays) : 0,
      factor: +avg.toFixed(2),
      current: +current.toFixed(2),
      bmr: Math.round(currentBmr),
      tdee: Math.round(tdee),
      recommendedIntake: recommendedIntake,
      currentIntake: currentIntake,
      advice: advice,
      rows: rows
    };
  }

  /* -------------- 预测 -------------- */
  function forecast(options) {
    const opts = options || {};
    const days = opts.days || 120;
    const s = Store.get();
    const profile = s.profile;
    const body = currentBody();
    const recent = recentDeficit(14);
    const t = targets(profile);
    const useActual = recent.days >= 4;
    const plannedDeficit = t.plannedDeficit;
    let dailyDeficit = useActual ? recent.avgDeficit : plannedDeficit;
    dailyDeficit = clamp(dailyDeficit, -800, 1200);
    const baseIntake = useActual ? recent.avgIntake : t.targetIntake;
    const avgExercise = useActual ? recent.avgExercise : 0;

    let weight = body.weight;
    let bf = body.bodyFat;
    let fm = weight * bf / 100;
    let lm = weight - fm;
    const series = [{ date: U.today(), weight: weight, bf: bf, fm: fm, lm: lm }];
    let eta = null;
    const targetBf = n(profile.targetBodyFat);
    const targetWeight = n(profile.targetWeight);
    const floorBf = profile.sex === "female" ? 16 : 8;
    const goalBf = targetBf && targetBf >= floorBf ? targetBf : floorBf;
    let reached = !!(targetBf && body.bodyFat <= targetBf) ||
      !!(targetWeight && body.weight <= targetWeight);

    for (let i = 1; i <= days; i++) {
      if (reached) {
        series.push({ date: U.add(U.today(), i), weight: weight, bf: bf, fm: fm, lm: lm, deficit: 0 });
        continue;
      }
      const b = bmr(profile, weight, bf);
      const tdee = b * profile.activity + avgExercise;
      const deficit = tdee - baseIntake;
      const fatLoss = deficit / KCAL_PER_KG_FAT;
      fm = Math.max(1.5, fm - fatLoss);
      if (deficit > tdee * 0.3) lm = Math.max(20, lm - Math.abs(fatLoss) * 0.15);
      weight = fm + lm;
      bf = fm / weight * 100;

      const hitBf = targetBf && targetBf < body.bodyFat && bf <= goalBf;
      const hitWeight = targetWeight && targetWeight < body.weight && weight <= targetWeight;
      if (hitBf || hitWeight) {
        if (hitBf) bf = goalBf;
        fm = weight * bf / 100;
        lm = Math.max(20, weight - fm);
        reached = true;
      } else if (bf <= floorBf) {
        bf = floorBf;
        fm = weight * bf / 100;
        lm = Math.max(20, weight - fm);
        reached = true;
      }

      const item = { date: U.add(U.today(), i), weight: weight, bf: bf, fm: fm, lm: lm, deficit: deficit };
      series.push(item);
      if (!eta && reached) eta = item;
    }

    // 若目标已经达成
    if (!eta) {
      if ((targetBf && targetBf >= body.bodyFat) || (targetWeight && targetWeight >= body.weight)) {
        eta = { date: U.today(), weight: weight, bf: bf };
      }
    }

    const weeklyLoss = (series[0].weight - series[Math.min(7, series.length - 1)].weight);
    const bfDelta4w = series[Math.min(28, series.length - 1)].bf - series[0].bf;
    return {
      series: series,
      eta: eta,
      weeklyLoss: weeklyLoss,
      bfDelta4w: bfDelta4w,
      dailyDeficit: dailyDeficit,
      baseIntake: baseIntake,
      avgExercise: avgExercise,
      basis: useActual ? "actual" : "plan",
      targetBf: targetBf,
      targetWeight: targetWeight,
      goalBf: goalBf,
      floorBf: floorBf,
      reached: reached
    };
  }

  function fmt(v, d) {
    if (!isFinite(v)) return "—";
    return (Math.round(v * Math.pow(10, d === undefined ? 0 : d)) / Math.pow(10, d === undefined ? 0 : d)).toFixed(d === undefined ? 0 : d);
  }

  /* -------------- 本地「能不能吃」估算（未配置 AI / AI 失败时兜底） -------------- */
  function localFoodAdvice(query, ctx) {
    const parsed = parseText(query);
    if (!parsed.items || !parsed.items.length) return null;
    const total = sumItems(parsed.items);
    const servingGrams = Math.max(1, Math.round(total.grams));
    const nutrition = {
      kcal: Math.round(total.kcal),
      protein: +total.p.toFixed(1),
      fat: +total.f.toFixed(1),
      carbs: +total.c.toFixed(1),
      sodium: Math.round(total.sodium)
    };
    const raw = (ctx && ctx.remaining) || {};
    const rem = {
      kcal: n(raw.kcal),
      protein: n(raw.protein),
      fat: n(raw.fat),
      carbs: n(raw.carbs),
      sodium: n(raw.sodium)
    };
    function ratio(remVal, nutVal) {
      if (nutVal <= 0) return 1;
      if (remVal <= 0) return 0;
      return remVal / nutVal;
    }
    let fit = Math.min(1, ratio(rem.kcal, nutrition.kcal), ratio(rem.fat, nutrition.fat), ratio(rem.carbs, nutrition.carbs), ratio(rem.sodium, nutrition.sodium));
    if (!isFinite(fit) || fit < 0) fit = 0;
    let verdict = "no";
    let recGrams = 0;
    if ((rem.kcal > 0 || nutrition.kcal <= 5) && fit > 0) {
      if (fit >= 0.98) {
        verdict = "yes";
        recGrams = servingGrams;
      } else if (fit >= 0.25) {
        const frac = Math.max(0.25, Math.floor(fit * 20) / 20);
        verdict = "limit";
        recGrams = Math.max(1, Math.floor(servingGrams * frac));
      }
    }
    const fraction = recGrams / servingGrams;
    const rec = {
      kcal: Math.round(nutrition.kcal * fraction),
      protein: +(nutrition.protein * fraction).toFixed(1),
      fat: +(nutrition.fat * fraction).toFixed(1),
      carbs: +(nutrition.carbs * fraction).toFixed(1),
      sodium: Math.round(nutrition.sodium * fraction)
    };
    const span = function (v) { return fmt(Math.abs(v), 1); };
    let headline;
    if (verdict === "yes") headline = "可以吃，这一份基本放得下";
    else if (verdict === "limit") headline = "可以吃，但建议只吃约 " + recGrams + "g（" + Math.round(fraction * 100) + "%）";
    else headline = "今天不建议吃这一份";

    const reasons = [];
    if (verdict === "no") {
      reasons.push("这一份约 " + nutrition.kcal + " kcal、碳水 " + fmt(nutrition.carbs, 1) + "g、脂肪 " + fmt(nutrition.fat, 1) + "g。");
      const over = [];
      if (rem.kcal < 0) over.push("热量已超 " + Math.round(Math.abs(rem.kcal)) + " kcal");
      else if (nutrition.kcal > rem.kcal) over.push("热量超 " + Math.round(nutrition.kcal - rem.kcal) + " kcal");
      if (rem.carbs < 0) over.push("碳水已超 " + span(rem.carbs) + "g");
      else if (nutrition.carbs > rem.carbs) over.push("碳水超 " + span(nutrition.carbs - rem.carbs) + "g");
      if (rem.fat < 0) over.push("脂肪已超 " + span(rem.fat) + "g");
      else if (nutrition.fat > rem.fat) over.push("脂肪超 " + span(nutrition.fat - rem.fat) + "g");
      if (rem.sodium < 0) over.push("钠已超 " + Math.round(Math.abs(rem.sodium)) + "mg");
      else if (nutrition.sodium > rem.sodium) over.push("钠超 " + Math.round(nutrition.sodium - rem.sodium) + "mg");
      if (over.length) reasons.push(over.join("，") + "。");
    } else {
      if (verdict === "limit") reasons.push("整份约 " + nutrition.kcal + " kcal；按当前剩余，吃约 " + recGrams + "g 更稳。");
      else {
        const afterKcal = Math.round(rem.kcal - nutrition.kcal);
        reasons.push("整份约 " + nutrition.kcal + " kcal，" + (afterKcal >= 0 ? "吃完后今日热量还剩 " + afterKcal + " kcal。" : "今日热量已超出 " + Math.abs(afterKcal) + " kcal。"));
      }
      const compared = verdict === "limit" ? rec : nutrition;
      const rows = [["热量", compared.kcal, rem.kcal], ["碳水", compared.carbs, rem.carbs], ["脂肪", compared.fat, rem.fat], ["钠", compared.sodium, rem.sodium]];
      const tight = rows.filter(function (x) { return x[2] > 0; }).sort(function (a, b) { return b[1] / b[2] - a[1] / a[2]; })[0];
      if (tight) reasons.push(tight[0] + "是最紧的一项，约占今日剩余的 " + Math.round(tight[1] / tight[2] * 100) + "%。");
      if (rem.protein > 0 && nutrition.protein > rem.protein) {
        reasons.push("蛋白质会超过范围上限 " + span(nutrition.protein - rem.protein) + "g，通常不必担心，但要看总热量。");
      }
    }

    const tips = [];
    if (verdict === "limit" && recGrams > 0) tips.push("按约 " + recGrams + "g 吃，剩下的留到下一餐或和人分。");
    if (verdict === "no") {
      tips.push("今天先选高蛋白、低脂、低碳的食物，例如鸡胸、鱼虾、鸡蛋或豆腐配蔬菜。");
      tips.push("实在想吃，留到明天中午，点小份并少油少汤。");
    }
    if (verdict !== "no" && rem.protein > 15 && numOr0(rec.protein) < 12) {
      tips.push("蛋白质只有 " + fmt(rec.protein, 1) + "g，建议再搭配 1 个鸡蛋或 100g 鸡胸。");
    }
    const use = verdict === "no" ? nutrition : rec;
    if (use.sodium > 700) tips.push("钠偏高，少喝汤、少放酱油和辣椒油。");
    if (rem.fat > 0 && use.fat > rem.fat * 0.75) tips.push("脂肪占比偏高，选少油做法，避开油炸和重油浇头。");
    if (rem.carbs > 0 && use.carbs > rem.carbs * 0.8) tips.push("碳水偏多，可以先吃蔬菜和蛋白质，再吃主食。");
    if (!tips.length) tips.push("记录下来后可以随时回来问我，调整下一餐的份量。");

    return {
      food: parsed.items.map(function (it) { return it.name; }).join(" + "),
      serving: "约 " + servingGrams + "g",
      servingGrams: servingGrams,
      nutrition: nutrition,
      recommendedGrams: recGrams,
      recommendedFraction: +fraction.toFixed(3),
      verdict: verdict,
      headline: headline,
      reasons: reasons.slice(0, 3),
      tips: tips.slice(0, 3),
      alternatives: [],
      confidence: null,
      source: "local"
    };
  }

  function numOr0(v) {
    const x = Number(v);
    return isFinite(x) ? x : 0;
  }

  window.Nutrition = {
    KCAL_PER_KG_FAT: KCAL_PER_KG_FAT,
    SODIUM_MIN: SODIUM_MIN,
    SODIUM_TARGET: SODIUM_TARGET,
    bmr: bmr,
    targets: targets,
    rangeStatus: rangeStatus,
    itemFromFood: itemFromFood,
    sumItems: sumItems,
    itemSodium: itemSodium,
    estimateSodium: estimateSodium,
    parseText: parseText,
    METS: METS,
    exerciseKcal: exerciseKcal,
    recentDeficit: recentDeficit,
    forecast: forecast,
    currentBody: currentBody,
    stepFactor: stepFactor,
    activityEstimate: activityEstimate,
    localFoodAdvice: localFoodAdvice,
    fmt: fmt
  };
})();
