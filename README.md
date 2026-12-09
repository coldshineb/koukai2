# 大航海时代 II · HD-2D 复刻版（Uncharted Waters II Remake）

基于《大航海时代 II》（DOS 繁体中文版 `MAIN.EXE`）与《大航海时代 II 外传》（Windows 光盘版 `koukaigd.exe`）逆向还原打造，采用 **TypeScript + Vite + WebGL2 / Canvas 2D + DOM** 架构，支持 **Web、Windows / macOS / Linux 与 Android**，完整涵盖**本篇 6 位主角**与**外传 2 位主角（米兰达、萨尔瓦多）**的航海、贸易、海战、单挑、探索与剧情演出。

> - 分支说明：`main` 为 HD-2D 宽屏、外传双战役与现代界面主线；`legacy` 为 DOS `640×400` VGA 基线分支。
> - 开发文档：[docs/RE_NOTES.md](docs/RE_NOTES.md)（逆向公式、内存布局与文件格式）｜[docs/UI_SPEC.md](docs/UI_SPEC.md)（现代 UI 设计规范）。

---

## 核心特性

### 1. 16:9 宽屏与全高清 HD-2D 渲染
- **全场景高清重绘**：主线全程使用高清重绘美术资产与现代宽屏呈现，覆盖港口、全球海面、海战、上陆、宽屏片头动画及本篇/外传高清结局演出（含对齐表情立绘、高清插画与矢量品牌标志）；如需原版 DOS `640×400` 像素体验，请切换至 `legacy` 分支。
- **HD-2D 光照、地貌与 360° 航海**：涵盖 7 个文化圈港口与建筑高清图集、全套本篇（128 项）与外传（90 项）高清发现物/道具插画、法线/材质贴图、水面波纹、原版 5 时段调色盘与 360° 连续航海物理引擎；单挑按海面、港口、山巅崖壁切换专属舞台与重绘 UI。

### 2. 本篇与《外传》双战役
- **双战役入口与资源叠层**：主菜单可选本篇或《外传》，外传完整加载独占头像、船只、港口标牌、建筑与剑士动作图集。
- **外传专属机制与演出**：集成片头动画、开场航线与步行过场、海盗洋上要塞 7 部位海战、海盗总部与高清胜利/败北结局。

### 3. 现代交互界面与多端适配
- **全局工具与工作台**：提供倍速/暂停、独立音量控制、UI 缩放（含 4K 自适应）、《航海教程》、存档管理及交易所、造船厂、码头、酒馆（含赌博）、王宫、银行等全建筑界面，支持港内建筑直达与键鼠/触屏虚拟手柄操作。
- **情报、战斗与辅助工具**：包含舰队/人物/海图/航海日志、自适应海战与单挑界面、原版繁体文本自动简中化显示（并兼容简/繁体输入）、标签页防休眠保活，以及可选「航海统筹」面板（快速传送与舰队/角色排查）。

### 4. 三版本原声配乐与音效
- **BGM 切换**：内置 **PS1 版**、**30 周年纪念 CD 版** 与 **外传音轨**，支持设置中实时切换。
- **统一音效引擎**：集成 OPL2 FM 合成音效与归一化后的本篇/外传 WAV 音效。

### 5. 跨平台存档与旧档兼容
- **持久化存盘**：支持自动存档、多槽手动存盘与 JSON 导入导出，自动保存于各端本地目录（桌面用户目录 / Android 应用私有存储 / 浏览器 IndexedDB）。
- **原版存档导入**：支持直接导入 DOS 版 `KOUKAI2.DAT`（内置示例档）与外传 Windows 版 `KOUKAIGD.DAT`。

### 6. 可选扩展与修复设定
可在游戏设定中按需切换：
- **默认关闭（忠实原版行为）**：
  1. `unlock1552` — 1552 年底后继续无限年航海
  2. `unlockCashCap` — 随身现金上限提升至 20 亿金币
  3. `fixItemShopNight` — 道具店特殊夜市问候于凌晨 02:00–03:00 触发
  4. `fixPalaceHeroCaptain` — 王宫船舶援助识别 0 号主角船长
  5. `fixScoutSpeedArgs` — 侦察船速按真实风向与海流计算
  6. `unlockTradeLogCap` — 航海日志全量记录
- **默认开启（体验与缺陷修复，可随时关闭还原）**：
  7. `fixPirateChase` — 防止海盗蹲守港外并修正撤离/脱战后的追踪免疫缓冲
  8. `fixDelegateRoute` — 优化委任起航朝向并就近择泊位直接靠港
  9. `fixSupplyMorale` — 修复跨船借用补给时的士气结算，阻止士气 ≥ 20 时水手逃亡公式下溢清零

另有音轨包（`bgmPack`）、UI 缩放（`uiScale`）、后台标签页保活（`keepTabAlive`）、自动检查更新（`autoCheckUpdate`）与「航海统筹」开关（`expeditionConsole`）。

---

## 快速开始

### 环境要求
- **Node.js**（18+）与 **npm**
- 可选：**Python 3**（资源提取 / HD 图集构建 / `test:prep`）
- 可选（Android 打包）：**JDK 17+**、**Android SDK**（API 35）与 **Gradle 8.x**

### Web 开发与构建
```bash
cd uw2_remake
npm install
npm run dev
```
Windows 可直接双击 [`start.bat`](start.bat) 启动开发服务器（`http://localhost:8080/`）。

```bash
# 类型与静态检查
npx tsc --noEmit --noUnusedLocals && npm run typecheck

# 生产构建与本地预览
npm run build
npm run preview
```

### 桌面端与 Android 打包
```bash
# Electron 桌面运行与打包
npm run electron:dev
npm run pack:win      # release_exe/
npm run pack:linux    # release_linux/
npm run pack:mac      # release_mac/（需在 macOS 运行）

# Android 打包（release_android/）
npm run prepare:android
npm run pack:android
```
Android 正式版签名可通过被忽略的 `android/keystore.properties` 或环境变量 `UW2_KEYSTORE_FILE`、`UW2_KEYSTORE_PASS`、`UW2_KEY_ALIAS`、`UW2_KEY_PASS` 指定。

---

## 测试

```bash
npm run test:gaiden      # 外传战役、剧本、舰队布局、决斗与要塞
npm run test:domain      # 经济、舰队与海上规则
npm run test:story       # 本篇剧本与王室／公会委托
npm run test:story:sweep # 两个战役各剧本入口的读档一致性
npm run test:save        # 存档兼容、跨端存储与平台桥接
npm run test:save      # 存档兼容、跨端存储与平台桥接测试（69 项）
npm run test:keepalive # 标签页防休眠与紧急自动存档测试（3 项）
npm run test:prep && npm run test:data   # 世界初值编解码校验
```

---

## 目录结构

```text
uw2_remake/
├── package.json         工程脚本与打包配置
├── AGENTS.md            仓库开发与美术规范
├── electron/            Electron 桌面端主进程与预加载桥接
├── android/             Android 原生 WebView 工程
├── desktop/             桌面端与 Android 图标资源
├── docs/                逆向技术笔记（RE_NOTES.md）与 UI 规范（UI_SPEC.md）
├── web/
│   ├── index.html       页面入口
│   ├── bgm/             PS1 / CD30 / 外传音轨与 WAV 音效
│   ├── assets/          分类扁平化美术图集（art/）、数据 JSON、字库、外传、剧本与存档
│   └── src/             纯 TypeScript 引擎核心、渲染器、存档、游戏流程、场景与现代 UI
└── tools/               静态架构/UI 校验、资源提取、HD 纹理管线、打包与测试脚本
```
