# 大航海时代 II · HD-2D 复刻版（Uncharted Waters II Remake）

基于《大航海时代 II》（DOS 繁体中文版）完整逆向分析打造的复刻版，采用 **TypeScript + ES Modules + Vite + WebGL2 HD-2D / Canvas 2D + DOM** 混合架构，并支持 **Electron Windows 桌面打包**，保留原版航海、贸易、海战、单挑、探索与七位主角全剧情逻辑。

> - 分支说明：`main` 为 HD-2D 宽屏与现代 DOM 界面主线；`legacy` 为 DOS `640×400` VGA 像素基线分支。
> - 技术手册：[docs/RE_NOTES.md](docs/RE_NOTES.md) 收录 `MAIN.EXE` / `OPEN.EXE` / `END.EXE` / `FMDRV.COM` 的逆向公式、内存地址与文件格式规范。

---

## 核心特性

### 1. 16:9 宽屏渲染与 2D-HD / 原版材质切换
- **双材质模式实时切换**（`web/src/renderer/world.ts`、`hd2d_gl.ts`）：支持 **2D-HD 材质**（默认开启）与 **原版像素材质** 随时切换，港口与出海视角无缝同步坐标、建筑入口与指引箭头。
- **HD-2D PBR 贴图与 WebGL2 着色**（`web/assets/art/hd/`）：包含 7 个文化圈港口地貌与建筑图集（`portchip_0..6`、`bld_style_0..6`）、补给港图块、高清角色/海船图集与全球海面图块（`seachip`），附带法线（`_nrm`）与材质（`_mat`）贴图及水面波纹、阴影与原版 5 时段调色盘光照。
- **全场景覆盖**（`renderer/title.ts`、`building.ts`）：`1280×720` 港口（`96×96`）与全球无缝环绕海面（`2160×1080`），以及 `OPEN.EXE` 片头、标题界面、海战视口、单挑甲板、上陆探索与 `END.EXE` 结局演出。

### 2. 现代羊皮纸 DOM 交互系统
- **顶部控制栏**（`web/src/ui/shell.ts`）：倍速控制（暂停 / `1×` / `2×` / `4×`）、BGM 与 SFX 独立静音/音量滑杆、图文《航海教程》（含外传教学）、可选「航海统筹」悬浮窗、存档管理及全屏幕切换。
- **全建筑一体化工作台**（`web/src/ui/buildings/`）：
  - **交易所 / 造船厂 / 码头与补给港 / 酒馆（含二十一点、扑克骰子赌博）/ 旅馆 / 银行 / 道具店 / 教会 / 占卜师 / 王宫 / 事务所 / 住宅**。
  - 支持港内建筑直达（`PortMove`）、`←/→` 与 `A/D` 键切换页签、右键快捷返回。
- **情报、海战与单挑界面**：
  - **情报与经营**（`info_hub.ts`、`info_maps.ts`、`info_modals.ts`、`fleet_panel.ts`）：舰队、舰船、人物、主公、积载分配、发现物、交互式海港/世界地图与航海日志。
  - **海战、单挑与探索**（`battle_hud.ts`、`duel_hud.ts`、`sea_modals.ts`）。
  - **航海统筹面板**（`expedition_window.ts`，需在设置中开启）：提供港口传送、未发现村落、主角与金币、航海家与舰队、船舰与积载编辑，支持 `←/→` 与 `A/D` 切换页签。
- **高阶剧本与简繁本地化**（`story_lifter.ts`、`story_runner.ts`、`scenario_host.ts`、`opencc-js`）：结构化剧本 `story0..6.json`（`uw2-story-v1`）与简体中文显示/取名输入。

### 3. 双版本音乐包与 FM 音效
- **BGM 实时切换**（`web/src/core/audio.js`、`web/assets/data/bgm.json`）：
  - **PS1 版**：全 27 首音轨（`web/bgm/ps1_01..27.mp3`）。
  - **30 周年 CD 版**：12 首官方重编曲目（`web/bgm/cd30/cd30_01..12.mp3`），其余曲目自动回退 PS1 版。
- **OPL2 FM 音效合成**（`core/opl.js`、`sfx.js`、`sfx_worklet.js`）：通过 `AudioWorklet` 实时合成航行、暴风雨与战斗音效。

### 4. 现代 JSON 存档与原版存档导入
- **IndexedDB 无限槽位存盘库**（`web/src/save/store.ts`、`format.ts`、`ui/save_modal.ts`）：以 IndexedDB（`uw2-saves-db`）为主存储、`localStorage` 为备援，采用 `uw2-save-v2` JSON 格式，包含 1 个自动存档与不限数量手动槽位，支持单槽/整包 JSON 导出（可选剥离 `_compat`）与自由选槽导入。
- **原版 DOS 存档导入**（`web/src/save/legacy_import.ts`）：支持只读导入 `KOUKAI2.DAT`（内置示例档位于 `web/assets/save/KOUKAI2.DAT`）。

### 5. 全局设定与扩展开关（`web/src/core/prefs.ts`）
持久化保存于 `localStorage["uw2.prefs.v1"]`：
- **规则扩展与原版缺陷修复（6 项，默认全关）**：
  1. `unlock1552` — 解除 1552 年底强制结档限制。
  2. `unlockCashCap` — 将随身现金上限由 6 亿提升至 20 亿金币。
  3. `fixItemShopNight` — 道具店特殊夜市问候改为凌晨 02:00–03:00 触发。
  4. `fixPalaceHeroCaptain` — 修复王宫船舶援助中空船位初值 `0` 误判约翰已任船长。
  5. `fixScoutSpeedArgs` — 修复侦察船速计算时风向风力与海流参数传反的顺序问题。
  6. `unlockTradeLogCap` — 解除原版 48 笔航海日志上限限制并随现代存档保存。
- **画面与辅助偏好**：
  - `bgmPack`（默认 `"ps1"`）、`hdPortTextures`（默认开启）、`smoothPortMove`（默认开启）、`smoothSeaMove`（默认关闭）、`smoothCamera`（默认关闭）、`expeditionConsole`（默认关闭）。

---

## 快速开始

### 环境要求
- **Node.js**（18+）与 **npm**
- 可选：**Python 3**（仅运行 `test:prep` 或执行 `tools/` 下提取与 HD-2D 纹理构建脚本时需要）

### Web 开发与构建
```bash
cd uw2_remake
npm install
npm run dev
```
Windows 可直接双击根目录 [`start.bat`](start.bat)，默认入口为 `http://localhost:8080/`。

```bash
# 严格 TypeScript 检查
npx tsc --noEmit --noUnusedLocals

# 构建生产包到 dist/
npm run build

# 本地预览生产构建
npm run preview
```

### Electron 桌面端运行与打包
```bash
# 启动 Electron 桌面窗口
npm run electron:dev

# 打包 Windows 绿色版可执行文件到 release_exe/win-unpacked/大航海时代 II.exe
npm run pack:exe
```

---

## 测试套件

```bash
# 1. 领域逻辑、偏好开关与二进制 JSON 解码单测（69 项）
npm run test:domain

# 2. 7 位主角剧本结构（uw2-story-v1）与剧情虚拟机单测（20 项）
npm run test:story

# 3. 现代 JSON 存档（uw2-save-v2）与原版 KOUKAI2.DAT 往返测试（36 项）
npm run test:save

# 4. 世界初值编码 / 解码一致性测试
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
│   └── main.cjs                 Electron 主进程（uw2:// 自定义协议与窗口配置）
├── desktop/
│   └── uw2.ico                  Windows 应用程序图标
├── docs/
│   └── RE_NOTES.md              DOS 原版完整逆向技术手册
├── web/
│   ├── index.html               页面入口
│   ├── bgm/                     PS1（ps1_01..27.mp3）与 30 周年 CD 版（cd30/）音轨
│   ├── assets/
│   │   ├── art/                 普通/HD-2D 图集（含 hd/buildings、hd/sheets 及 manifest.json）
│   │   ├── data/                世界、港口、航道、风向海流、BGM 映射、教程等 JSON
│   │   ├── font/                点阵字库与字符映射表（charmap.json）
│   │   ├── save/                示例原版存档 KOUKAI2.DAT
│   │   ├── scenario/            底层指令剧本（snr0..6.json）与高阶剧本（story0..6.json）
│   │   └── text/                全部对白、道具与国情文本 JSON
│   └── src/
│       ├── main.js              引擎初始化、音频、存档桥与主循环
│       ├── core/                Screen/Palette/Sys/Input/Audio/BGM/OPL2/SFX/Prefs/ScenarioHost
│       ├── model/               强类型视图（schema_views.ts）、枚举（flags.ts）、世界读写助手
│       ├── domain/              纯领域计算（经济物价、舰队载重与航速）
│       ├── decoders/            二进制 JSON 编解码与地图/头像/PNG 解码器
│       ├── renderer/            世界渲染（world.ts）、WebGL2 HD-2D 着色器（hd2d_gl.ts）、建筑/标题渲染
│       ├── save/                uw2-save-v2 读写、IndexedDB 存储与 KOUKAI2.DAT 导入器
│       ├── game/                时间循环、AI 舰队、月/年末结算、片头、标题、新建、剧本 VM、结局
│       ├── scenes/              港口、出海、建筑分发、海战、单挑、上陆、谈判、各建筑场景与指令
│       └── ui/                  羊皮纸 DOM 工作台（buildings/）、HUD、情报、存档、教程、统筹面板
└── tools/
    ├── extract*.py              原版 LZW / LS11 美术、地图、数据、音频提取脚本
    ├── build_hd_*.py / paint_hd_*.py / prepare_hd_*.py  HD-2D 贴图、法线与图集生成管线
    ├── prepare_www.mjs / after_pack.cjs                 Electron 打包资源准备与精简钩子
    ├── snr2json.py / lift_stories.mjs                   原版剧本反编译与高阶结构提升
    ├── dis86.py / re/                                   x86 反汇编与逆向脚本
    ├── emu/                                             单元测试与 DOS 模拟器差分测试套件
    └── work/                                            本地构建与分析临时产物（.gitignore 忽略）
```

---

## 提交与校验

每次提交前建议运行：

```bash
npx tsc --noEmit --noUnusedLocals && npm run build && npm run test:domain && npm run test:story && npm run test:save
```
