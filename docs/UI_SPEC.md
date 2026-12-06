# 《大航海时代 II · HD-2D 复刻版》现代 UI 设计与工程规范（强约束）

本文档为 `web/src/ui/` 下所有现代 DOM/CSS 界面的**强制规范**。所有样式令牌与锁定尺寸统一定义在 `web/src/ui/theme.css`，并由构建脚本 `tools/check_ui_spec.mjs`（随 `npm run build` / `npm run typecheck` 自动执行）做静态门禁校验。

---

## 1. 核心原则

1. **禁止在 TS/JS 中覆写组件尺寸**：所有按钮、页签、滑块、胶囊标签的高度、内边距、字号、圆角、边框与配色必须直接复用 `theme.css` 的标准类名，严禁通过 `.style.padding`、`.style.height`、`.style.fontSize` 或 `.style.cssText` 局部微调。
2. **同类同尺寸**：同一栏/同一操作区的按钮必须视觉等高、基准对齐，不允许主按钮用大尺寸而取消/次级按钮混用 `.uw2-step-btn` 或自定义高度。
3. **禁止原生浏览器控件直出**：所有 `<input type="range">` 必须使用自定义黄铜滑轨风格（附带 `uw2-slider` 类），严禁使用浏览器默认蓝色滑块或手写 `accent-color`。
4. **禁止生肉 DOS 文本倾倒**：现代情报页/详情卡必须拆分为结构化键值行（`.uw2-kv-row`）、KPI 网格（`.uw2-fleet-kpi-grid`）或技能/属性徽章（`.uw2-pill` / `.uw2-skill-pill`），只使用原版游戏真实术语与数值，不得直接整行拼装带冒号/空格对齐瑕疵的 DOS 控制台文本。

---

## 2. 按钮系统（Locked Tokens）

| 场景 | 允许类名 | 锁定尺寸（桌面端） | 用途说明 |
|---|---|---|---|
| 顶部全局栏按钮 | `#uw2-topbar .uw2-btn`（可叠加 `.uw2-btn-primary` / `.uw2-btn-exp` / `.uw2-btn-icon` / `.active`） | `height: 28px`, `padding: 0 10px`, `font-size: 12px`, `border-radius: 5px` | 暂停/倍速、音量静音、教程/统筹/存档/设置/返回标题/全屏 |
| 弹窗标题栏按钮 | `.uw2-modal-header .uw2-btn` | `height: 30px`, `padding: 0 12px`, `font-size: 12.5px`, `border-radius: 5px` | 关闭 / 返回按钮 |
| 弹窗主次操作按钮 | `.uw2-btn` / `.uw2-btn.uw2-btn-primary` / `.uw2-btn.uw2-btn-danger` | `height: 36px`, `padding: 0 18px`, `font-size: 13.5px`, `border-radius: 7px` | 确认/取消/委任/放大海域/卖出/买入/删除/读取/出航等一切常规动作 |
| 弹窗紧凑操作按钮 | `.uw2-btn.uw2-btn-sm`（可叠加 `.uw2-btn-primary` / `.uw2-btn-danger`） | `height: 30px`, `padding: 0 12px`, `font-size: 12.5px`, `border-radius: 6px` | 工具条返回、画布选取浮动取消、战斗顶部「完成/返回」等紧凑区域 |
| 弹窗方形图标按钮 | `.uw2-btn.uw2-btn-icon-sq`（或叠加 `.uw2-btn-sm`） | `36×36px`（紧凑版 `30×30px`） | 关闭图标 `×`、单字符符号按钮 |
| 数值步进微调按钮 | `.uw2-step-btn` | `height: 30px`, `min-width: 30px`, `padding: 0 10px`, `font-size: 12.5px`, `border-radius: 6px` | **仅限** `-10 / -1 / +1 / +10 / MAX / 满 / 原价 / +50 / +100` 等数值增减控制行，严禁用作独立确认/取消/返回/删除操作按钮 |
| 页签切换 / 工具栏按钮 | `.uw2-tab-btn`（激活态 `.active`） / `.uw2-modal-toolbar .uw2-btn`（可叠加 `.uw2-btn-primary`） | `height: 32px`, `padding: 0 12px`, `font-size: 12.5px`, `border-radius: 6px` | `.uw2-modal-toolbar` / `.uw2-tabs` 页签栏（未选中白底、激活态深海蓝底金字、主行动用金色渐变） |
| 世界 HUD 主指令 | `.uw2-btn.uw2-hud-cmdbtn` | `height: 42px`, `min-width: 102px`, `padding: 0 18px`, `font-size: 15px` | 右下角「情报 / 经营 / 随身物」（移动端/矮屏由对应 `@media` 统一缩比；弹窗/对话阻塞期间统一随 `data-uw2-hud-locked="1"` 置灰禁点） |
| 世界 HUD 海上快捷栏 | `.uw2-btn.uw2-hud-seabtn`（情境条 `.uw2-hud-seactx` 上置，可叠加 `.is-context` / `.is-active`） | 固定核心键 `width: 68px`, `height: 32px`, `padding: 0 8px`, `font-size: 13px`；情境键 `width: auto` | 核心条「停船 / 起航 / 委任 / 侦察 / 交涉 / 战斗」保持恒定宽度；角标 `.uw2-hud-badge` 绝对定位 `height: 16px`, `line-height: 1`，严禁随日夜/遇敌撑宽按钮；`靠港` / `登陆` 置入上方 `.uw2-hud-seactx` 避免挤压核心操作 |
| 世界 HUD 图标快捷钮 | `.uw2-hud-icon-btn` | `height: 36px`, `padding: 0 13px`, `font-size: 13.5px` | 左下角「航海图 / 测位」 |
| 世界 HUD 状态条与动作钮 | `.uw2-hud-status-pill` + `.uw2-hud-status-act` | 外胶囊 `height: 30px`, `padding: 0 12px`（含动作钮右内距 `4px`）；内动作钮 `height: 22px`, `padding: 0 10px`, `font-size: 11.5px`, `line-height: 1` | 左上状态条「自动航行 · 取消」「已停船 · 起航」「灾患 · 使用道具」 |
| 海战 / 单挑指令卡 | `.uw2-battle-cmd-btn` | 海战自适应网格；`.uw2-duel-moves` 下锁定 `height: 40px`, `padding: 0 26px` | 右侧海战动作卡与甲板单挑出招按钮 |

**硬禁令**：
- 严禁给按钮赋 `.style.padding`、`.style.height`、`.style.fontSize`，或包含 `padding` / `height` / `font-size` 的 `.style.cssText`（仅允许 `alignSelf`、`marginLeft`、`display` 等纯定位/显隐属性）。
- 全屏视频遮罩（`ui/modern/gaiden_intro_player.ts`）因脱离游戏壳层主题，列为唯一显式豁免项。

---

## 3. 滑块系统（`<input type="range">`）

- 所有 `<input type="range">` 在 `theme.css` 中统一重写原生外观（`appearance: none`），使用 `6px` 羊皮纸凹槽轨道与 `16px` 圆形磨砂金滑钮（顶部 `#uw2-topbar .uw2-slider-wrap .uw2-slider` 使用紧凑 `13px` 滑钮与半透明金轨道）。
- TS 代码中创建 `<input type="range">` 时必须同步设置 `className` 包含 `"uw2-slider"`（必要时在紧凑横排中补充 `style.width = "120px"` 或 `style.flex = "1"`，不得修改滑块高度或 `accent-color`）。
- `.uw2-order-slider` 等辅助类仅可声明 `width: 100%`，禁止设置会截断滑钮的固定 `height`。

---

## 4. 状态徽章与结构化排版（Pills / KV / KPI）

- **状态胶囊 `.uw2-pill`**：
  - 在深色顶栏/弹窗头使用深底金字（`.uw2-pill` / `.ok` / `.err`）。
  - 在羊皮纸 `.uw2-modal-body` 内自动切换为浅暖棕边框可读配色（`.uw2-modal-body .uw2-pill`，支持 `.ok` / `.err` / `.is-gold`）。
- **键值对列表 `.uw2-kv-list` + `.uw2-kv-row`**：左 `.uw2-kv-label`、右 `.uw2-kv-val`（等宽数字 `tabular-nums`，支持 `.is-gold` / `.is-warn` / `.is-danger` 与次级灰字 `.uw2-kv-sub`）。
- **摘要指标网格 `.uw2-fleet-kpi-grid` + `.uw2-fleet-kpi`**：用于舰队/总览类 2–3 列紧凑卡片。
- **技能徽章 `.uw2-skill-pills` + `.uw2-skill-pill`**：已习得使用 `.is-owned` 翠绿高亮显示 `✓`。

---

## 5. 弹窗尺寸契约与自适应高度（`.uw2-modal`）

- 常规工作台弹窗使用 `.uw2-modal-wide` / `.uw2-modal-md` + `.uw2-modal-toolbar` 时，由 `theme.css` 通过 `:not(.uw2-land-hub):not(.uw2-order-menu):has(...)` 固定外框高度并让 `.uw2-modal-body` `flex: 1 1 0` 内部滚动。
- 内容驱动的自适应高度弹窗（如 `uw2-land-hub` 登陆面板、`uw2-order-menu`）使用 `height: auto !important` 与 `flex: 0 1 auto`；新增同类 `auto` 高度弹窗时**必须**将类名加入上述 `:not(...)` 排除列表，防止 `.uw2-modal-body` 被 `flex: 1 1 0` 压成 0 高度。

---

## 6. HUD 输入隔离契约

- 所有世界 HUD 控件必须通过 `bindHudInteractive` 拦截 `pointerdown`、`mousedown` 与 `click` 的冒泡（`stopPropagation()`）。
- HUD/快捷按钮触发场景动作只能通过 `scene.pendingCmd` / `scene.pmTarget` 投递并清理 `sys.mouse.lastClick = null`，**严禁调用 `sys.pushKey(0, 0)`**（否则 `sys.getKey()` 会将其转译为 `0xFF` 鼠标左键海面转向/港内点击，直接打断委任航行或误触走向）。
- 在 `port.js` / `sea.js` 中须防御性忽略键盘读取通道意外出现的 `0xFF` 哨兵码，并在 `sea.js:runSeaCmd` 进入及退出时清空 `sys.mouse.lastClick`。
