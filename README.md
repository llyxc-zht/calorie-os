# 热量管家 · Calorie OS

一个本地优先的减脂记录工具：三餐拍照/文字识别、训练消耗、体重体脂、每日热量缺口与体脂预测。Windows + Android，数据保存在本机，不需要注册账号。

## 下载

- [GitHub Release v1.1.4](https://github.com/llyxc-zht/calorie-os/releases/tag/v1.1.4)（Windows 完整包 / APK / EXE）
- [Gitee 国内更新源（APK / latest.json）](https://gitee.com/zhanght0313/calorie-os)
- [Windows 版（CalorieOS.exe）](Windows版/CalorieOS.exe)
- [安卓安装包（Android 7.0+）](安卓版/热量管家.apk)
- [使用说明（AI 配置、数据备份、常见问题）](使用说明.md)

> 拍照与训练截图识别需要自备兼容 OpenAI Chat Completions 的视觉模型接口（Robowam Relay、DeepSeek、智谱 GLM、阿里云百炼、OpenAI 等）。App 不内置公共 Key。

## 技术说明

### 技术栈

- 纯前端：HTML + CSS + 原生 JavaScript，无框架、无第三方运行时依赖。
- 图表：Canvas 2D 手写折线/面积/虚线预测与环形进度。
- 数据：`localStorage`（结构化记录）+ `IndexedDB`（餐食照片）。
- Windows 壳：.NET 8 WinForms + WebView2（约 1.6 MB，不含 www），原生 HTTP 代理与保存对话框。
- 安卓壳：单 Activity WebView，`https://calorie.local` 由 `shouldInterceptRequest` 从 assets 提供，保证 localStorage/IndexedDB 在安全源下工作；`@JavascriptInterface` 提供同步 HTTP 代理与下载保存。
- 网络：兼容 OpenAI `/chat/completions` 的多模态接口，支持自定义 Base URL / 模型。

### 目录

```
www/
  index.html
  css/app.css
  js/foods.js      食物库（约 345 条，每 100g 数据 + 默认份量）
  js/store.js      localStorage / IndexedDB / 备份
  js/nutrition.js  BMR、TDEE、文本解析、MET、体脂预测
  js/ai.js         AI 接口、JSON 解析、桌面/安卓原生代理
  js/charts.js     Canvas 图表
  js/app.js        路由、四个页面、事件
  js/sheets.js     记餐/训练/体重/AI/引导弹层
  assets/          图标
windows/
  CalorieOS.csproj
  Program.cs
  MainForm.cs      WebView2 宿主 + 原生 HTTP + 保存
  app.manifest
android/
  AndroidManifest.xml
  src/com/calorieos/app/MainActivity.java
  res/
  build_android.ps1
```

## 构建 Windows

要求：.NET 8 SDK。构建工具不随交付包提供；本机放在
`D:\AI workspace\deepseek\个人\热量管家-buildtools`（内含 `dotnet`、`jdk`、`android-sdk`）。

```powershell
dotnet publish windows\CalorieOS.csproj -c Release -r win-x64 --self-contained false -o Windows版
```

如果只改了 `www` 静态文件，可以直接用最新的 `www` 覆盖 `Windows版\www`，不必重新编译 exe。

调试时给 exe 加 `--debug`，会开放 `http://127.0.0.1:9333` 供 DevTools 连接（发布版不加）。

## 构建安卓

要求：JDK 17、Android SDK（platform 35 + build-tools 35.0.0 + platform-tools）。

```powershell
# 路径里有中文时 aapt2 需要 ASCII 盘符；构建工具目录用 -ToolsRoot 指定
subst R: "C:\Users\Administrator\Desktop\热量管家"
subst S: "D:\AI workspace\deepseek\个人\热量管家-buildtools"
powershell -ExecutionPolicy Bypass -File android\build_android.ps1 -ProjectPath R:\android -ToolsRoot S:\
```

脚本流程：`aapt2 compile → aapt2 link → javac → d8 → 追加 classes.dex → zipalign → apksigner`。
APK 使用 `android/debug.keystore` 自签名（storepass/keypass 均为 `android`）。

> 若 aapt2 / apksigner 报“拒绝访问”，通常是构建进程只被允许写入当前会话工作区：
> 把工程和输出放到会话工作区（如 `D:\AI workspace\...`），再用 `subst` 映射成 ASCII 盘符构建即可。

## 关键数据

- `rm_state_v1`：`{ profile, logs, settings, favorites }`
- `rm_photos_v1`：IndexedDB，`photos` store，key 为 `id`，value 为 JPEG dataURL。
- 备份 JSON：`{ app, version, exportedAt, state, photos[] }`。

## 计算口径

- BMR：Katch-McArdle（体脂可用）`370 + 21.6 × LBM`；否则 Mifflin-St Jeor。
- TDEE：`BMR × activity + exercise`。
- 「问问能不能吃」：AI 估算食物一份的营养后，与今日剩余热量/蛋白质/脂肪/碳水/钠逐项对比；未配置 AI 或调用失败时用本地食物库兜底。
- 宏量营养素和钠按「最低–最高」范围显示：低于最低为不足，区间内为正常，高于最高为超；蛋白质最低 1.2 g/kg、最高按所选上限（1.6–2.0 g/kg），脂肪 20–30% 能量，碳水 40–60% 能量并做能量平衡校验，钠 1500–2000mg。
- 放纵餐：可把某顿标记为放纵餐；当天仍保留记录，但不计入热量缺口、近 14 天平均摄入和体脂预测，取消标记后恢复统计。
- AI 返回解析：优先请求 `response_format=json_object`（接口不支持时自动降级），支持 Markdown 代码块、前后说明文字、数组、尾逗号、注释、思考标签、SSE 和 `reasoning_content`；解析失败自动重试一次。
- 目标摄入：`max(1200/1500, TDEE − goalRate×7700/7)`。
- 缺口：`TDEE + exercise − intake`。
- 预测：逐日模拟，体脂下降后 BMR 自动降低；达到目标或健康下限（男 8% / 女 16%）后冻结。
- 文本解析：最长别名匹配 + 中文数字/单位换算；复合菜整份匹配。

## 已知边界

- 中餐油量、勾芡、糖量差异大，AI 与本地库均为估算；保存前可逐项修改。
- 体脂秤绝对值有偏差，趋势比绝对值可靠。
- AI 模型名称/可用性随服务商变化，404 时需在控制台换模型。
- 安卓壳使用 debug 签名，不用于应用商店分发。
