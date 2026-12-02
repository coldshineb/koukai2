# 《大航海时代 II》DOS 原版 1:1 复刻基线版（`legacy` 分支）

基于《大航海时代 II》（DOS 繁体中文版）完整逆向分析打造，采用 **TypeScript + ES Modules + Vite + 原生 VGA 12h 像素帧缓冲渲染管线**，支持 **Electron Windows 桌面打包**，逐像素、逐字节还原原版 DOS 画面与运行逻辑，并配备自研 16 位 x86 + VGA 模拟器差分回归测试套件。

> - **分支说明**：`legacy` 为原版 `640×400` VGA 像素画面与 DOS 耗时节奏基线分支；`main` 为 HD-2D 宽屏与现代羊皮纸 DOM 界面分支。
> - **技术手册**：[docs/RE_NOTES.md](docs/RE_NOTES.md) 收录 `MAIN.EXE` / `OPEN.EXE` / `END.EXE` / `FMDRV.COM` 的逆向公式、内存地址、指令剧本与文件格式规范。

---

## 与 `main` 分支对比

| 维度 | `legacy` 分支（本分支） | `main` 分支 |
| --- | --- | --- |
| **显示与渲染** | 单一 `<canvas>` 模拟 VGA Mode 12h（`640×400` 游戏区 + 上下 40 行黑边，`640×480` 4:3 等比锐利缩放），4 位平面图块解码 + 6-bit DAC 调色盘 LUT | 16:9 宽屏视口 + WebGL2 HD-2D / PBR 着色 + 原版材质实时切换 |
| **UI 交互层** | `LegacyGameUI` / `LegacyScenarioHost`，原版点阵字控制台（`1.pat`/`2.pat` + BIOS `8×8`→`8×16`）、像素边框窗口与键鼠菜单 | 现代羊皮纸 DOM 工作台、HUD 控制栏、统筹修改器、可视化存档/教程/情报面板 |
| **资源格式** | 直接加载原版二进制平面/压缩包（`GRAPH.DAT`、`KAO.LZW`、`MESSAGE.DAT`、`portchip.bin` 等），前端实时解压解码 | 离线预提取图集、HD-2D PBR 贴图包与文本 JSON（`web/assets/art/`） |
| **剧情虚拟机** | `Scenario` VM 解释执行底层反编译剧本 `snr0..6.json`（搭配 `ScenarioMemoryAdapter` 对接 `DS` 地址空间） | 高阶结构化剧本 `story0..6.json`（`uw2-story-v1`） |
| **运行节奏** | `cpucost.js` 虚拟时钟耗时记帐，还原 DOSBox `cycles=10500` 指令耗时与延迟画面呈现 | 现代帧率驱动循环 + 多倍速切换与平滑移动选项 |
| **背景音乐** | PS1 版 MP3 音轨（`web/bgm/ps1_01..27.mp3`） | PS1 版 + 30 周年 CD 版（`cd30/`）双音源实时切换 |
| **存档存储** | `uw2-save-v2` JSON（`localStorage["uw2.saves.v2"]`，1 自动 + 10 手动槽位） | `uw2-save-v2` JSON（IndexedDB 主存储，1 自动 + 无限手动槽位 + 选槽导入导出） |
| **桌面打包** | `npm run pack:exe` 输出至 `release_exe_legacy/`（经典蓝海标题图标） | `npm run pack:exe` 输出至 `release_exe/` |
| **开发工具** | 保留 `web/dev/` 查看器/沙盒及 `test:fast` / `test:all` DOS 差分回归 | 以领域、剧本与存档纯 JS/TS 单测为主 |

---

## 核心特性

### 1. 原版 VGA 12h 像素渲染与实时二进制解码
- **原版显存模型**（`web/src/core/screen.js`、`palette.js`、`font.js`）：`640×400` 4-bit 索引帧缓冲 + `Y_OFFSET=40` 上下黑边输出至 `640×480` 画布；包含原版时段/天候调色盘渐变、全角 `14×14` 点阵（`1.pat` / `2.pat`）与半角 `8×16` 字体渲染，以及 `OPEN.EXE` 片头与 `END.EXE` 结局演出。
- **前端原生解码器**（`web/src/core/ls11.js`、`web/src/gfx/`）：实时解压 LS11 与平面图形（`GRAPH.DAT` / `GRAPH2.DAT` / `EVENT*.DAT`、`KAO.LZW` 头像拼合、`worldmap.bin` 世界地图、海战与单挑动画帧）。

### 2. 强类型状态层与业务/UI 协议解耦
- **状态视图与纯领域层**（`web/src/model/`、`web/src/domain/`）：以 `world.json` 与 `schema.json` 编码生成原版 `0x8074` 字节状态快照（`DS:0CA4..8D18`），通过 `schema_views.ts` 与 `flags.ts` 提供具名偏移访问，并将银行/物价/航速公式抽离至 `economy.ts`、`fleet.ts`。
- **解耦接口**（`web/src/ui/protocol.ts`、`legacy_presenter.ts`、`game/scenario_adapter.ts`）：业务场景与底层 `snr0..6.json` 剧本虚拟机通过 `IGameUI` 与 `ScenarioMemoryAdapter` / `IScenarioHost` 运行。

### 3. DOS 耗时记帐模型与参数控制
- **DOSBox 周期模拟**（`web/src/core/cpucost.js`、`cpucost_table.js`）：按指令周期表模拟 DOSBox `cycles=10500` 耗时、IRQ0 音乐中断占用及画面快照延后刷新。支持 URL 参数 `?cycles=0` 关闭耗时模拟或 `?cycles=N` 指定基准速率。
- **港内直达**：支持港内移动（`scenes/portmove.js`），可通过 `?portmove=0` 关闭。

### 4. OPL2 FM 音效与 PS1 版音乐
- **BGM 播放**（`web/src/core/audio.js`、`web/assets/data/bgm.json`）：按原版曲目表映射至 `web/bgm/ps1_01..27.mp3`。
- **OPL2 FM 音效**（`core/opl.js`、`sfx.js`、`sfx_worklet.js`）：通过 Web Audio `AudioWorklet` 实时合成航行、暴风雨与战斗音效，支持 `?sfxvol=N` 调节增益。

### 5. 现代 JSON 存档与原版存档迁移
- **结构化 `uw2-save-v2` 存档库**（`web/src/save/format.ts`、`store.ts`）：保存至浏览器 `localStorage["uw2.saves.v2"]`，包含 1 个自动存档槽与 10 个手动槽位，支持保留或剥离 `_compat` 字段。
- **自动迁移与控制台接口**（`web/src/save/legacy_import.ts`、`web/src/main.js`）：首次启动自动导入旧版 `localStorage["uw2.KOUKAI2.DAT"]` 或 `web/assets/save/KOUKAI2.DAT`；全局暴露 `UW2Save`（`list()`、`exportJson()`、`downloadJson()`、`importFile()`）。

---

## 快速开始

### 环境要求
- **Node.js**（18+）与 **npm**
- 可选：**Python 3**（运行 `test:prep`、DOS 差分回归或重提取原版资源时需要）

### Web 开发与构建
本分支源码混用 `.ts` 与 `.js` 模块，需通过 Vite 开发服务器或构建后运行：

```bash
cd uw2_remake
npm install
npm run dev
```
Windows 可直接双击根目录 [`start.bat`](start.bat)，默认入口：
- 游戏入口：`http://localhost:8080/`
- 资源查看器：`http://localhost:8080/dev/viewer.html`
- UI 沙盒：`http://localhost:8080/dev/ui_test.html`
- 数据查看器：`http://localhost:8080/dev/data.html`

```bash
# TypeScript 类型检查
npm run typecheck

# 构建生产包到 dist/
npm run build

# 本地预览生产构建
npm run preview
```

### Electron 桌面端运行与打包
```bash
# 启动 Electron 桌面窗口
npm run electron:dev

# 打包 Windows 绿色版到 release_exe_legacy/win-unpacked/大航海时代 II.exe
npm run pack:exe
```

---

## 测试与 DOS 差分回归套件

### 1. 纯 JS/TS 单元测试
```bash
# 领域公式、ScenarioMemoryAdapter 与编解码单测（42 项）
npm run test:domain

# uw2-save-v2 与 KOUKAI2.DAT 往返一致性测试（36 项）
npm run test:save

# 准备前置数据并校验世界/存档初值（12 项）
npm run test:prep
npm run test:data
```

### 2. x86 + VGA 模拟器差分回归测试
需将原版 DOS 程序副本置于 `tools/work/sea2/`（由 `.gitignore` 忽略）：

```bash
# 核心子系统快速回归（20 条路线）
npm run test:fast

# 全部回归路线
npm run test:all

# 按关键字筛选路线
node tools/emu/run_regress.js --filter port,market
```

---

## 目录结构

```text
uw2_remake/
├── package.json                 工程脚本与 electron-builder 配置
├── tsconfig.json                TypeScript 编译检查配置
├── vite.config.ts               Vite 配置（root=web, port=8080, outDir=dist）
├── start.bat                    Windows 一键启动脚本
├── electron/
│   └── main.cjs                 Electron 主进程（uw2:// 自定义协议与窗口配置）
├── desktop/
│   └── uw2.ico                  Windows 应用程序图标（原版经典蓝海标题图标）
├── docs/
│   └── RE_NOTES.md              DOS 原版完整逆向技术手册
├── web/
│   ├── index.html               4:3 原版像素画布入口
│   ├── bgm/                     PS1 版背景音乐 MP3（ps1_01..27.mp3）
│   ├── dev/                     开发辅助页（viewer / ui_test / data）
│   ├── assets/
│   │   ├── data/                世界、港口、航道、风向海流、BGM 映射等数据
│   │   ├── font/                原版点阵字体 1.pat / 2.pat 及 charmap.json
│   │   ├── gfx/                 GRAPH.DAT、KAO.LZW、片头/结局/单挑及图块包
│   │   ├── raw/                 提取出的原始二进制数据表（DATA1/DATA2）
│   │   ├── save/                示例原版存档 KOUKAI2.DAT
│   │   ├── scenario/            反编译底层指令剧本（snr0..6.json 与 vm.json）
│   │   └── text/                MESSAGE.DAT、menu.json 及剧情文本 JSON
│   └── src/
│       ├── main.js              启动链（OPEN → MAIN → END）、虚拟时钟与 UW2Save 桥
│       ├── core/                Screen/Palette/Font/Sys/Input/Audio/OPL2/SFX/CPUCost/LS11
│       ├── model/               强类型视图（schema_views.ts）与枚举常量（flags.ts）
│       ├── domain/              纯 TS 领域计算（economy.ts、fleet.ts）
│       ├── gfx/                 原版二进制图形解码器（GRAPH、KAO、WorldMap、DuelAnim）
│       ├── save/                uw2-save-v2 编解码、LocalStorage 存储与 KOUKAI2.DAT 导入器
│       ├── game/                主时间循环、AI、开场/标题/新航程/结局与剧本 VM（scenario_adapter.ts）
│       ├── scenes/              港口、出海、海战、单挑、上陆、谈判、建筑模块与港内移动
│       └── ui/                  原版像素控制台/窗口/菜单/列表与 IGameUI 协议适配器
└── tools/
    ├── extract*.py              原版资产与剧本提取脚本（总入口 extract.py）
    ├── gen_model.py             根据 schema.json 自动生成 schema_views.ts
    ├── uw2lib.py / gamedata.py  LS11 解压、平面图形与数据结构定义
    ├── build_charmap.py         原版字码 ↔ Unicode 映射表生成器
    ├── prepare_www.mjs / after_pack.cjs  Electron 打包资源准备与精简钩子
    ├── snr2json.py / mml2json.py 剧本与 MML 音乐反编译脚本
    ├── dis86.py / re/           自研 16 位 x86 反汇编器与逆向脚本
    ├── emu/                     x86 + VGA 模拟器、差分回归路由及单测脚本
    └── work/                    本地工作产物与原版副本目录（.gitignore 忽略）
```

---

## 资源重提取与提交校验

```bash
# 从原版 DOS 程序目录提取资源到 web/assets/
python tools/extract.py <sea2目录> web/assets

# 根据 schema.json 重新生成 web/src/model/schema_views.ts
python tools/gen_model.py

# 提交前建议校验
npm run typecheck && npm run build && npm run test:domain && npm run test:save
```
