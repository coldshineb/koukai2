# 大航海时代 II · 复刻版（Uncharted Waters II Remake）

基于《大航海时代 II》（DOS 繁体中文版 `MAIN.EXE`）与《大航海时代 II 外传》（Windows 版 `koukaigd.exe`）逆向重制，采用 **TypeScript + Vite + WebGL2 / Canvas 2D + DOM** 架构，支持 **Web、Windows / macOS / Linux、Android**。

- **分支**：`main` 为 16:9 高清主线（本篇 6 主角 + 外传双主角）；`legacy` 为原版 DOS `640×400` VGA 基线。
- **文档**：[逆向笔记](docs/RE_NOTES.md) ｜ [现代 UI 规范](docs/UI_SPEC.md)

## 主要特性

- **双战役与高清重绘**：完整覆盖本篇与外传剧情演出（含片头、结局、洋上要塞海战及 360° 航海物理）；无缝手绘海陆材质、实时洋流波浪推进、港内全套高清角色、7 大文化圈港口与建筑、128 项本篇与 90 项外传发现物/道具，以及立绘对峙单挑界面。
- **现代交互与多端适配**：全建筑一体化工作台、上下双槽位剧情对话窗、全主角分章节预制剧本跳档、倍速/暂停、原生 DPR 渲染与分项画质调节、4K UI 缩放、简体中文 Unicode 文本与标签页保活，支持键鼠与触屏虚拟手柄。
- **音轨与跨端存档**：内置 PS1 / 30 周年 CD / 外传三套 BGM 实时切换与 WAV 音效；支持自动存档、多槽手动存档、JSON 备份导入导出及多端存档同步。
- **规则与体验设置**：现金上限 20 亿，1552 年底后可继续航海，原版已知逻辑缺陷默认修复；设置内可切换「海盗追踪与免战缓冲」「委任航线」、分项画质、音轨包、UI 缩放、后台保活、自动检查更新与「航海统筹」。

## 快速开始

### 环境要求

- **Node.js 18+** 与 **npm**
- 可选：**Python 3**（资源与测试打包）；**JDK 17+ / Android SDK 35 / Gradle 8.x**（Android 打包）

### Web 开发与构建

```bash
cd uw2_remake
npm install
npm run dev      # Windows 可双击 start.bat，默认 http://localhost:8080/
```

```bash
npx tsc --noEmit --noUnusedLocals
npm run build    # 自动执行 prebuild（预制剧本重建与校验）与 typecheck
npm run preview
```

### 桌面端与 Android 打包

```bash
npm run electron:dev
npm run pack:win      # -> release_exe/
npm run pack:linux    # -> release_linux/
npm run pack:mac      # -> release_mac/（需 macOS）

npm run prepare:android
npm run pack:android  # -> release_android/（正式签名见 android/keystore.properties 或 UW2_KEYSTORE_*）
```

## 校验与测试

```bash
npm run typecheck        # 未定义符号、架构分层与 UI 规范检查
npm run test:ui          # 现代 UI 弹窗与全建筑工作台
npm run test:domain      # 经济、舰队与海上规则
npm run test:battle      # 海战结算与单挑回归
npm run test:story       # 本篇剧本、委托与全入口回放比对（改剧情后用 --update 更新基准）
npm run test:gaiden      # 外传战役、剧本、舰队布局、决斗与要塞
npm run test:save        # 存档兼容、跨端存储与平台桥接
npm run test:keepalive   # 标签页防休眠与紧急自动存档
npm run test:assets      # 战斗素材、舰队表与文本格式化
npm run test:prep && npm run test:data   # 世界初值编解码校验
```

## 目录结构

```text
uw2_remake/
├── package.json         工程脚本与打包配置
├── AGENTS.md            开发与美术规范
├── electron/            Electron 桌面端主进程与预加载
├── android/             Android WebView 工程
├── desktop/             桌面与 Android 图标资源
├── docs/                技术笔记（RE_NOTES.md）与 UI 规范（UI_SPEC.md）
├── web/
│   ├── index.html       页面入口
│   ├── bgm/             PS1 / CD30 / 外传音轨与 WAV 音效
│   ├── assets/          美术图集（art/）、数据 JSON、外传、预制剧本与剧情（scenario/）
│   └── src/             引擎核心、WebGL2 渲染器、存档、游戏流程、场景与现代 UI
└── tools/               静态校验、美术生成、预制剧本构建、打包与回归测试脚本
```