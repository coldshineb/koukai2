# 大航海时代 II · HD-2D 复刻版（Uncharted Waters II Remake）

基于《大航海时代 II》（DOS 繁体中文版 `MAIN.EXE`）与《大航海时代 II 外传》（Windows 光盘版 `koukaigd.exe`）逆向还原打造，采用 **TypeScript + ES Modules + Vite + WebGL2 HD-2D / Canvas 2D + DOM** 架构，支持 **Web、Windows / macOS / Linux 桌面端**与 **Android**（`xyz.coldshine.unchartedwaters2`），包含**本篇 6 位主角**与**外传 2 位主角（米兰达、萨尔瓦多）**全套航海、贸易、海战、单挑、探索与剧情演出。

> - 分支说明：`main` 为 HD-2D 宽屏、外传双战役与现代 DOM 界面主线；`legacy` 为 DOS `640×400` VGA 像素基线分支。
> - 技术手册：[docs/RE_NOTES.md](docs/RE_NOTES.md) 收录 `MAIN.EXE` / `OPEN.EXE` / `END.EXE` / `FMDRV.COM` 的逆向公式、内存地址与文件格式规范。

---

## 核心特性

### 1. 16:9 宽屏渲染与 2D-HD / 原版材质切换
- **双材质模式实时切换**（`web/src/renderer/world.ts`、`hd2d_gl.ts`）：支持 **2D-HD 材质**与 **原版像素材质** 随时切换，港口与出海视角同步坐标、建筑入口与指引箭头。
- **HD-2D PBR 贴图与 WebGL2 着色**（`web/assets/art/hd/`、`web/assets/art/gaiden/hd/`）：包含 7 个文化圈港口地貌与建筑图集（`portchip_0..6`、`bld_style_0..6`）、补给港图块、高清角色/海船图集（含外传独占角色与要塞图集）与全球海面图块（`seachip`），附带法线（`_nrm`）与材质（`_mat`）贴图及水面波纹、阴影与原版 5 时段调色盘光照。
- **全场景与单挑多地貌渲染**（`renderer/title.ts`、`building.ts`、`ui/duel_hud.ts`）：
  - `1280×720` 港口（`96×96`）与全球无缝环绕海面（`2160×1080`），以及 `OPEN.EXE` 片头、标题界面、海战视口与上陆探索；
  - 单挑视口按战斗场景呈现 **海上甲板**（`duel_bg` + `deck_sea` + 船舷栏杆）、**港内石砖火把**（`g1_24` + `deck_port`）与 **外传山巅崖壁**（`ending_cliff` + `deck_cliff`）三种背景与舞台条带。

### 2. 本篇与《外传》双战役系统
- **双战役切换与资源叠层**（`core/art_registry.ts`、`model/campaign.ts`）：主菜单直接选择「大航海时代 II」或「大航海时代 II 外传」，外传叠加载入独占头像（`128..156`）、船只、港口标牌图块（256 块 `portchip`）、建筑及 7 套外传剑士动作图集（`iap1..2`、`iae2..6`）。
- **外传开篇、过场演出与海盗机制**：
  - **开篇动画与实景引航**（`gaiden_intro.ts`）：集成外传片头动画（`open.webm`）、经典开场航线、港口步行过场、黑屏居中白色字幕（`0x443A50`）、`EVENT.DAT` 事件 CG、`gd_call` 回调（海盗总部进贡晋爵、建筑场景切换）与 16 位拼合随机头像；
  - **洋上要塞海战**（`game/gaiden_fortress.ts`）：7 部位海盗要塞编队，全部 6 座炮台击毁后核心进入可受击状态；
  - **1:1 通关结局模拟器**（`game/ending.js`、`game/gaiden_ending.ts`）：本篇运行 `END.EXE` 模拟；外传依据 `koukaigd.exe` `DATA1.LZW[14]` 运行米兰达、萨尔瓦多胜利结局与海上遇难败北结局。

### 3. 现代羊皮纸 DOM 与多端触控交互系统
- **顶部控制栏与自适应布局**（`web/src/ui/shell.ts`、`theme.css`、`modals.ts`）：倍速控制（暂停 / `1×` / `2×` / `4×`）、BGM 与 SFX 独立静音/音量滑杆、图文《航海教程》（含外传教学）、可选「航海统筹」悬浮窗、存档管理与全屏幕切换；各弹窗与列表区自适应视口与容器高度，支持**按页签独立记忆滚动位置**与统一字体尺寸。
- **移动端安全区与触控优化**（`web/src/core/input.js`、`ui/shell.ts`、`battle_hud.ts`、`duel_hud.ts`、`MainActivity.java`）：
  - **屏幕刘海 / 挖孔安全区**：Android 端启用 `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES`，通过 `DisplayCutout` 物理边距实时换算为 `--uw2-safe-*` 与画布视口内缩，横屏正反旋转自动避让顶部控制栏、世界 HUD、海战/单挑面板、弹窗与虚拟按键；
  - **触控操作体验**：支持单指点选/拖拽航行、双指轻触与长按触发右键返回，底部附带放大版可选悬浮「方向盘」（`140px` / `156px`）与「右键 / 返回」胶囊按钮；屏蔽触摸默认焦点高亮，Android 实体返回键联动逐层退出弹窗或菜单；
  - **小屏界面适配**：响应式重构新建主人公卡片、海战右侧战况/操作四卡片与单挑界面，确保全按钮触手可及。
- **全建筑一体化工作台**（`web/src/ui/buildings/`）：
  - **交易所 / 造船厂 / 码头与补给港 / 酒馆（含二十一点、扑克骰子赌博）/ 旅馆 / 银行 / 道具店 / 教会 / 占卜师 / 王宫 / 事务所 / 住宅**；
  - 造船厂议价严格贴合原版会计规则：任命会计后提供「`按提示价`」快捷按钮（有会计技能时取真实底价，无技能时采用原版 `95%–104%` 估算提示价），并可自由 `-5%` / `原价` 微调；
  - 支持港内建筑直达（`PortMove`）、`←/→` 与 `A/D` 键切换页签、右键返回。
- **情报、海战与单挑界面**：
  - **情报与经营**（`info_hub.ts`、`info_maps.ts`、`info_modals.ts`、`fleet_panel.ts`、`gaiden_info.ts`）：舰队、舰船、人物、主公、积载分配、发现物、交互式海港/世界地图与航海日志；
  - **海战、单挑与探索**（`battle_hud.ts`、`duel_hud.ts`、`sea_modals.ts`）；
  - **航海统筹面板**（`expedition_window.ts`，在设置中开启）：提供港口传送（传送进港同步重整 HD 街道安全出生点并预留行走空间，避免 NPC 卡位打转）、未发现村落、主角与金币、航海家与舰队、船舰与积载编辑，支持 `←/→` 与 `A/D` 切换页签。
- **高阶剧本与简繁本地化**（`story_lifter.ts`、`story_runner.ts`、`scenario_host.ts`、`opencc-js`）：支持本篇 `story0..6.json` 与外传 `gaiden/scenario/story0..2.json`（`uw2-story-v1`）执行与简体中文显示/取名输入。

### 4. 三版本原声配乐与 FM / WAV 音效
- **BGM 实时切换**（`web/src/core/audio.js`、`web/assets/data/bgm.json`）：
  - **PS1 版**：全 27 首音轨（`web/bgm/ps1_01..27.mp3`）；
  - **30 周年 CD 版**：12 首官方重编曲目（`web/bgm/cd30/cd30_01..12.mp3`）配合其余 PS1 曲目；
  - **外传 CD 叠层**（`web/bgm/gaiden/`）：14 轨映射表（4 首外传独占曲目 `gd_01/02/12/13.mp3` + 10 首共用曲目）。
- **Android 原生 BGM 与双端容错**（`MainActivity.java`、`core/audio.js`）：Android 端通过 `window.uw2Bgm` 单线程串行调度原生 `MediaPlayer` 直接读取 APK `AssetFileDescriptor` 解码并无缝循环播放，避免 WebView `Range` 流式缓冲卡顿、停播与跳秒，联动 `onPause`/`onResume` 自动暂停与恢复；Web/桌面端支持 `loadedmetadata` 就绪后再定位重试。
- **OPL2 FM 与外传 WAV 音效**（`core/opl.js`、`sfx.js`、`sfx_worklet.js`、`web/bgm/gaiden/sfx/`）：`AudioWorklet` OPL2 实时合成航行/战斗音效，外传剧情与单挑搭配来自 `WAVES.K2` 的 14 个 WAV 音效与宿屋睡眠音效（优先经 `AudioContext` 解码缓冲播放）。

### 5. 双战役跨平台持久化存档与原版导入
- **跨端持久化存盘库**（`web/src/save/store.ts`、`storage_bridge.ts`、`ui/save_modal.ts`）：采用 `uw2-save-v2` JSON 格式（隔离保存本篇与外传 `1256B extBytes` 扩展状态），提供 1 个自动存档与可扩展手动槽位，支持单槽/整包导出（含可选剥离 `_compat`）与选槽导入：
  - **Windows / macOS / Linux 桌面端**：主存档与偏好文件原子写入各系统用户配置目录下的 `saves/`（`uw2_saves_v2.json`、`uw2_prefs_v1.json`），窗口底部显示实际路径，支持「打开存档目录」与原生保存对话框导出备份；
  - **Android 端**：持久化写入应用私有持久目录 `files/saves/`（清理系统缓存时保留，不依赖外置存储权限），通过系统文件选择器（SAF）导出 JSON 备份与导入 `.json` / `.DAT`；
  - **浏览器端**：采用 IndexedDB（`uw2-saves-db`）为主存储、`localStorage` 为备援，启动时自动与原生端双向校验同步。
- **原版旧存档导入**（`web/src/save/legacy_import.ts`）：支持导入本篇 DOS 版 `KOUKAI2.DAT`（内置示例档位于 `web/assets/save/KOUKAI2.DAT`）与外传 Windows 版 `KOUKAIGD.DAT`（`312,411B`）。

### 6. 全局设定与扩展开关（`web/src/core/prefs.ts`）
持久化保存于原生 `uw2_prefs_v1.json` 与 `localStorage["uw2.prefs.v1"]`：
- **规则扩展与可选开关（6 项）**：
  1. `unlock1552` — 1552 年底后继续航海。
  2. `unlockCashCap` — 随身现金上限设为 20 亿金币。
  3. `fixItemShopNight` — 道具店特殊夜市问候于凌晨 02:00–03:00 触发。
  4. `fixPalaceHeroCaptain` — 王宫船舶援助支持识别 0 号主角船长。
  5. `fixScoutSpeedArgs` — 侦察船速按真实风向与海流参数计算。
  6. `unlockTradeLogCap` — 航海日志全量记录并随现代存档保存。
- **画面与辅助偏好**：
  - `bgmPack`（默认 `"ps1"`）、`hdPortTextures`（默认开启）、`smoothPortMove`（默认开启）、`smoothSeaMove`（默认关闭）、`smoothCamera`（默认关闭）、`expeditionConsole`（默认关闭）。

---

## 快速开始

### 环境要求
- **Node.js**（18+）与 **npm**
- 可选：**Python 3**（运行 `test:prep` 或 `tools/` 下资源提取与 HD-2D 纹理构建脚本时需要）

### Web 开发与构建
```bash
cd uw2_remake
npm install
npm run dev
```
Windows 可直接双击根目录 [`start.bat`](start.bat)，默认入口为 `http://localhost:8080/`。

```bash
# 严格 TypeScript 检查与全量模块未定义符号校验
npx tsc --noEmit --noUnusedLocals && npm run typecheck

# 构建生产包到 dist/
npm run build

# 本地预览生产构建
npm run preview
```

### Electron 桌面端运行与多平台打包
```bash
# 启动 Electron 桌面窗口
npm run electron:dev

# Windows：打包绿色版目录包到 release_exe/win-unpacked/大航海时代 II.exe
npm run pack:win

# Linux：打包 AppImage 与 tar.gz 到 release_linux/（可执行名 uw2-remake）
npm run pack:linux

# macOS：在 macOS 上打包 DMG 与 ZIP（arm64 + x64）到 release_mac/
npm run pack:mac
```

### Android 打包（`xyz.coldshine.unchartedwaters2`）
环境要求：JDK 17+、Android SDK（API 35 / Build-Tools 35）及 Gradle 8.x。
```bash
# 仅准备离线 WebView 资源（dist/ + web/assets + web/bgm）到 android/app/src/main/assets/www/
npm run prepare:android

# 构建并输出 Debug 与签名 Release APK 到 release_android/
npm run pack:android
```
正式版签名支持 `android/keystore.properties`（字段 `storeFile` / `storePassword` / `keyAlias` / `keyPassword`）或环境变量 `UW2_KEYSTORE_FILE`、`UW2_KEYSTORE_PASS`、`UW2_KEY_ALIAS`、`UW2_KEY_PASS`。

---

## 测试套件

```bash
# 1. 外传双战役、扩展表、存档、音效、单挑背景、剧本演出与结局模拟单测（20 项）
npm run test:gaiden

# 2. 领域逻辑、偏好开关与二进制 JSON 解码单测（69 项）
npm run test:domain

# 3. 本篇剧本结构（story0..6.json，uw2-story-v1）与剧情虚拟机单测（20 项）
npm run test:story

# 4. 现代 JSON 存档、KOUKAI2.DAT / KOUKAIGD.DAT、跨端持久化、原生 BGM 与安全区测试（52 项）
npm run test:save

# 5. 世界初值编码 / 解码一致性测试
npm run test:prep
npm run test:data
```

---

## 目录结构

```text
uw2_remake/
├── package.json                 工程脚本与 electron-builder 配置
├── tsconfig.json                TypeScript 编译配置
├── vite.config.ts               Vite 配置（root=web, port=8080, outDir=dist）
├── start.bat                    Windows 一键启动脚本
├── electron/
│   ├── main.cjs                 Electron 主进程（uw2:// 自定义协议、跨平台窗口与原生存档/偏好 IPC）
│   └── preload.cjs              Preload 桥接（安全暴露 window.uw2Storage）
├── android/
│   ├── build.gradle / settings.gradle  纯 Android SDK 原生 WebView 工程
│   └── app/src/main/
│       ├── AndroidManifest.xml / res/  横屏沉浸式、刘海安全区（shortEdges）与应用图标资源
│       └── java/xyz/coldshine/unchartedwaters2/MainActivity.java  原生 MediaPlayer BGM 桥接、刘海安全区同步、ETag Range 服务、持久化存档与 SAF 导入导出
├── desktop/
│   ├── uw2.ico                  Windows 应用程序图标
│   └── icon.png                 macOS / Linux / Android 图标源文件（512×512）
├── docs/
│   └── RE_NOTES.md              DOS 原版完整逆向技术手册
├── web/
│   ├── index.html               页面入口
│   ├── bgm/                     PS1（27 首）、30 周年 CD 版（cd30/）与外传（gaiden/ 含 WAVES.K2 SFX）
│   ├── assets/
│   │   ├── art/                 普通/HD-2D 图集（含 hd/、gaiden/ 外传资源与 manifest.json）
│   │   ├── data/                世界、港口、航道、风向海流、BGM 映射、教程等 JSON
│   │   ├── font/                点阵字库与字符映射表（charmap.json）
│   │   ├── gaiden/              外传独占世界/开场/结局数据、剧本（story0..2.json）、文本与片头视频
│   │   ├── save/                示例原版存档 KOUKAI2.DAT
│   │   ├── scenario/            本篇底层剧本（snr0..6.json）与高阶剧本（story0..6.json）
│   │   └── text/                全部对白、道具与国情文本 JSON
│   └── src/
│       ├── main.js              引擎初始化、音频、存档桥与主循环
│       ├── core/                Screen/Palette/Sys/Input/Audio/BGM/OPL2/SFX/Prefs/ScenarioHost
│       ├── model/               强类型视图（schema_views.ts）、枚举（flags.ts）、战役与世界读写助手
│       ├── domain/              纯领域计算（经济物价、舰队载重与航速）
│       ├── decoders/            二进制 JSON 编解码与地图/头像/PNG 解码器
│       ├── renderer/            世界渲染（world.ts）、WebGL2 HD-2D 着色器（hd2d_gl.ts）、建筑/标题渲染
│       ├── save/                uw2-save-v2 读写、跨端原生存储桥（storage_bridge.ts）与 KOUKAI2.DAT / KOUKAIGD.DAT 导入器
│       ├── game/                时间循环、AI 舰队、月/年末结算、开场、标题、新建、剧本 VM、结局与外传模块
│       ├── scenes/              港口、出海、建筑分发、海战、单挑、上陆、谈判、各建筑场景与指令
│       └── ui/                  羊皮纸 DOM 工作台（buildings/）、HUD、情报、海战/单挑、存档、教程与统筹面板
└── tools/
    ├── extract*.py              原版及外传（extract_gaiden.py）美术、地图、数据、音频提取脚本
    ├── build_hd_*.py / paint_hd_*.py / prepare_hd_*.py  HD-2D 贴图、法线与图集生成管线
    ├── prepare_www.mjs / after_pack.cjs                 Electron 打包资源准备与 Windows 权限钩子
    ├── prepare_android.mjs / build_android.mjs          Android 离线资源拷贝与 APK 自动探测构建脚本
    ├── check_undef.mjs                                  全源码静态标识符与未定义引用校验脚本
    ├── snr2json.py / lift_stories.mjs                   原版剧本反编译与高阶结构提升
    ├── dis86.py / re/                                   x86 反汇编与逆向脚本
    ├── emu/                                             单元测试（gaiden / domain / story / save / platform_storage）与 DOS 差分套件
    └── work/                                            本地构建与分析临时产物（由 .gitignore 管理）
```

---

## 提交与校验

每次提交前建议运行：

```bash
npx tsc --noEmit --noUnusedLocals && npm run build && npm run test:gaiden && npm run test:domain && npm run test:story && npm run test:save
```
