# 大航海时代 II · 复刻版（Uncharted Waters II Remake）

基于《大航海时代 II》（DOS 繁体中文版 `MAIN.EXE`）与《大航海时代 II 外传》（Windows 版 `koukaigd.exe`）逆向重制，采用 **Godot 4.7.2（GDScript + GL Compatibility）** 架构，支持 **Windows、macOS、Linux、Android**。

- **文档**：[逆向笔记](docs/RE_NOTES.md) ｜ [现代 UI 规范](docs/UI_SPEC.md)

## 主要特性

- **双战役与高清重绘**：完整覆盖本篇 6 主角与外传双主角剧情演出（含片头、结局、洋上要塞海战及 360° 航海物理）；无缝手绘海陆材质、实时洋流波浪、港内全套高清角色、7 大文化圈港口与建筑、128 项本篇与 90 项外传发现物/道具，以及立绘对峙单挑界面。
- **现代交互与多端适配**：全建筑一体化工作台、上下双槽位剧情对话窗、全主角分章节预制剧本跳档、倍速/暂停、简体中文 Unicode 文本；桌面端与移动端自适应缩放，支持键鼠与触屏虚拟手柄。
- **音轨与跨端存档**：内置 PS1 / 30 周年 CD / 外传三套 BGM 实时切换与 WAV 音效；支持自动存档、多槽手动存档与 JSON 备份导入导出。
- **规则与体验设置**：现金上限 20 亿，1552 年底后可继续航海，原版已知逻辑缺陷默认修复；设置内可切换「海盗追踪与免战缓冲」「委任航线」、音轨包、UI 缩放、自动检查更新与「航海统筹」。

## 快速开始

### 环境要求

- **Godot 4.7.2**（含对应版本 Export Templates，用于多平台导出）
- 可选：**JDK 21 / Android SDK**（导出 Android APK 时需要）

### 本地运行与测试

直接用 Godot 4.7.2 打开根目录下的 `project.godot`，或通过命令行运行：

```bash
godot --path .                                                   # 启动游戏
godot --headless --path . --script res://tests/run_all.gd        # 运行全部单元测试
godot --headless --path . --script res://tools/build_presets.gd  # 重新生成预制剧本
```

### 多平台导出

```bash
godot --headless --path . --export-release "Windows Desktop" "release_exe/大航海时代 II.exe"
godot --headless --path . --export-release "macOS"           "release_mac/大航海时代 II.zip"
godot --headless --path . --export-release "Linux"           "release_linux/uw2-remake.x86_64"
godot --headless --path . --export-release "Android"         "release_android/uw2-remake-android.apk"
```

## 目录结构

```text
uw2_remake/
├── project.godot        Godot 工程配置
├── export_presets.cfg   Windows / macOS / Linux / Android 导出预设
├── AGENTS.md            开发与美术规范
├── icons/               桌面与 Android 图标资源
├── src/                 核心引擎、世界/海战/单挑/剧情系统、现代 UI 与平台适配
├── tests/               单元测试套件
├── assets/              美术图集、字体、视频、数据 JSON、外传与预制剧本
├── bgm/                 PS1 / CD30 / 外传音轨与 WAV 音效
├── docs/                技术笔记（RE_NOTES.md）与 UI 规范（UI_SPEC.md）
└── tools/               预制剧本生成与发布清单脚本
```
