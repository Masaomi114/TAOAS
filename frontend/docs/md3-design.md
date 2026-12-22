# TAOAS 前端换用 Material Design 3 —— 全组指南

> 适用对象：所有前端贡献者和编码代理（Claude、Codex 等）。
> 负责人与最终决定：集成负责人。
> 状态：**已完成（`v1.0.0` 全站桌面 Material Design 3 统一交付）**，实施记录见[迁移时间线与落地状态](#3-迁移时间线与状态)。

## 1. 为什么要换

现在的前端有两套设计风格：

- 登录页和注册页用的是 **Material Design 3（MD3）**。
- 其余页面（My Trips、行程详情、M1–M4 四个模块、Data Sources、`/design`）用的是 **Apple HIG** 风格的 token 和组件。

两套风格放在一起，界面显得不统一。所以全站统一换成 MD3，包括颜色角色、字型、形状、高度、状态层、动效和自适应导航。亮色和暗色两套主题都要支持。

## 2. 已经确定的设计决策

| 项目 | 决定 |
| --- | --- |
| 种子色 | **日落橙 `#8B5000`**。全套亮/暗配色由它生成（Material Color Utilities，Tonal Spot 方案），登录页也一起换色 |
| 主题 | 亮色、暗色、跟随系统，三种都要支持（沿用现有的主题切换） |
| 字体 | **Roboto Flex**，打包进应用（`@fontsource-variable/roboto-flex`）；中文回落系统字体 |
| 导航 | 顶部 **Top App Bar**。行程里的四个模块：窗口宽度小于 600px 用底部 **Navigation Bar**，600px 及以上用左侧 **Navigation Rail** |
| 组件命名 | 全部改成 MD3 命名，例如 `FilledButton`、`ListItem`、`TopAppBar`（对照表见第 6 节） |
| 估算和警告 | 用单独的 **caution（琥珀黄）** 颜色，加图标和文字，不和主色橙混淆，也不只靠颜色表达 |
| 错误 | MD3 标准的 error 红色 |
| 图标 | 继续用 `lucide-react`，默认 24px |
| 不引入 | `@material/web` 或其他任何 UI 库；全部用自己的 React 组件和 CSS Modules 实现 |

效果预览：用浏览器打开 [md3-preview.html](md3-preview.html)，可以看到组件的各个状态（默认、悬停、焦点、按下、禁用），以及日志页在手机和平板上的布局。页面顶部可以切换亮色和暗色。预览里的颜色是近似值，正式值以 `tokens.css`（PR 1 合并后）为准。

## 3. 迁移时间线与状态

全站桌面 MD3 统一改造已按模块化集成节奏在 **`v1.0.0`** 全部合并完成，每个阶段均通过 GitHub Actions Ubuntu 与 Windows `"Frontend checks"` 双平台矩阵与对比度/禁硬编码色值回归测试：

| 阶段 | 实际落地分支 / PR | 内容 | 状态 |
| --- | --- | --- | --- |
| 0 | `feature/md3-docs` ([#28](https://github.com/Masaomi114/TAOAS/pull/28)) | 本指南、预览页，以及 `AGENTS.md` 和各 `README` 的规范说明 | **已合并 (#28)** |
| 1 | `feature/md3-trip-shell` ([#33](https://github.com/Masaomi114/TAOAS/pull/33)) | `tokens.css` 完整 `--md-sys-*` 日落橙 `#8B5000` 亮/暗角色、Roboto Flex、`PenangIllustration`、`/design` 与对比度单测 | **已合并 (#33)** |
| 2 | `feature/trip-routing` ([#34](https://github.com/Masaomi114/TAOAS/pull/34))、`feature/trip-shared-state` ([#35](https://github.com/Masaomi114/TAOAS/pull/35)) | 64px Top App Bar、左侧行程四模块 Navigation Rail、单行行程摘要头与共享草稿/预算状态 | **已合并 (#34, #35)** |
| 3 | `feature/destination-catalog` ([#36](https://github.com/Masaomi114/TAOAS/pull/36))、`fix/destination-analysis-parity` ([#38](https://github.com/Masaomi114/TAOAS/pull/38))、[#47](https://github.com/Masaomi114/TAOAS/pull/47)–[#49](https://github.com/Masaomi114/TAOAS/pull/49) | M1 旅游助手桌面双栏、马来西亚 95 名称目录、`/trips/new` 核对页及已建旅行分析/多地对比/换地确认 `<dialog>` | **已合并 (#36, #38, #47–#49)** |
| 4 | `fix/pr39-budget-guardrails` ([#40](https://github.com/Masaomi114/TAOAS/pull/40)) | M2 预算试算快照、分类预算与 `Expense Ledger` 桌面 MD3 视图 | **已合并 (#40)** |
| 5 | `feature/itinerary-desktop-replan-v7` ([#44](https://github.com/Masaomi114/TAOAS/pull/44)) | M3 桌面双栏时间轴、互斥工作面板、顶部共享预算摘要条与冲突锁释放 `replan` 面板（含 `125%` DPI 断点优化） | **已合并 (#44)** |
| 6 | `feature/journal-community-sharing` ([#42](https://github.com/Masaomi114/TAOAS/pull/42))、`feature/journal-overview-integration-v7` ([#45](https://github.com/Masaomi114/TAOAS/pull/45)) | M4 三日并列 `TripOverviewPanel`、三口径预算卡、5 版文案 History + 连续 Undo、`Travel Moments` 社区与 `TripShare` 相册融合 | **已合并 (#42, #45)** |
| 7 | `feature/md3-desktop-unification-v7` ([#46](https://github.com/Masaomi114/TAOAS/pull/46)) | 14 个共享原语组件（`Button`、`Card`、`Field`、`Badge`、`AccountMenu` 等）彻底清除旧 Apple HIG 变量与毛玻璃，统一 M1 `1366×768` 首屏全景密度及 M4 `Moments`/`TripShare` 网格，`noHardcodedColors` + `tokens` 全绿 | **已合并 (#46)** |

## 4. 队友须知（请务必读）

1. **你的模块由集成负责人安排迁移**，你不用自己改样式。轮到你的模块（PR 5–8）期间，请**暂停改该模块的 CSS 和组件结构**。业务逻辑可以照常开发；有冲突时，先在群里说一声。
2. **PR 1 合并后**，新写的 CSS 一律用 `--md-sys-*` token，不要再新用 `--color-*`、`--text-*`、`--radius-*`、`--shadow-*`。
3. **PR 2 合并后**，新写的页面一律用新组件（见第 6 节），不要再新用 `Button`、`Card`、`GroupedList` 等旧组件。旧组件在 PR 9 前还能用，但 PR 9 会把它们删掉。
4. **规则不变**：不能硬编码颜色、字号和间距；每个新组件要配 `<Name>.test.tsx`；缺失数据、估算值、外部信息继续用 `UnavailableValue`、`EstimatedBadge`、`SourceInfo`；只通过 `src/api/client.ts` 调后端；不能 import 其他模块的文件夹。
5. 看不懂某个 token 或组件该用哪个时，先查第 5、6 节的对照表，还不确定就问集成负责人。

## 5. Token 对照表（旧 → 新）

所有新 token 都以 `--md-sys-` 开头，定义在 `src/styles/tokens.css`（PR 1 起）。

### 5.1 颜色

MD3 的颜色是**成对使用**的：背景用 `X`，放在它上面的文字和图标用 `on-X`。例如 `primary` 上用 `on-primary`，`primary-container` 上用 `on-primary-container`。

| 旧 token | 新 token | 说明 |
| --- | --- | --- |
| `--color-label` | `--md-sys-color-on-surface` | 正文 |
| `--color-secondary-label` | `--md-sys-color-on-surface-variant` | 次要文字、说明 |
| `--color-tertiary-label` | `--md-sys-color-outline` | 只用于图标、占位提示，不用于正文 |
| `--color-system-background` | `--md-sys-color-surface` | 页面背景 |
| `--color-secondary-system-background` | `--md-sys-color-surface-container` | 区块背景 |
| `--color-tertiary-system-background` | `--md-sys-color-surface-container-high` | 更高一层的区块 |
| `--color-grouped-background` | `--md-sys-color-surface` | 列表所在页面 |
| `--color-secondary-grouped-background` | `--md-sys-color-surface-container-low` | 卡片、列表行 |
| `--color-fill` | `--md-sys-color-surface-container-highest` | 输入框、轨道等填充 |
| `--color-fill-pressed` | 状态层（见 5.5） | 不再单独定义按下色 |
| `--color-separator` | `--md-sys-color-outline-variant` | 分隔线 |
| `--color-segment-thumb` | `--md-sys-color-secondary-container` | SegmentedButton 选中段 |
| `--color-nav-material` / `--color-nav-solid` | `--md-sys-color-surface-container` | Top App Bar、Navigation Bar（不再半透明） |
| `--color-skeleton` / `--color-skeleton-highlight` | `--md-sys-color-surface-container-high` / `--md-sys-color-surface-container` | 骨架屏 |
| `--color-accent` / `--color-accent-fill` | `--md-sys-color-primary` | 主操作填充 |
| `--color-accent-fill-pressed` | 状态层（见 5.5） | |
| `--color-on-accent` | `--md-sys-color-on-primary` | 主色上的文字 |
| `--color-accent-text` | `--md-sys-color-primary` | 链接、文本按钮 |
| `--color-accent-tint` | `--md-sys-color-secondary-container` | 次要操作、选中状态背景 |
| `--color-accent-on-tint` | `--md-sys-color-on-secondary-container` | 上述背景上的文字 |
| `--color-focus-ring` | `--md-sys-color-secondary` | 键盘焦点环（3px） |
| `--color-success` / `--color-success-text` | `--md-sys-color-success` | 扩展色：成功 |
| — | `--md-sys-color-success-container` / `--md-sys-color-on-success-container` | 成功提示背景和文字 |
| `--color-warning` / `--color-warning-text` | `--md-sys-color-caution` | 扩展色：警告、估算 |
| `--color-warning-tint` | `--md-sys-color-caution-container`（文字用 `--md-sys-color-on-caution-container`） | Estimated 徽章、警告背景 |
| `--color-danger` / `--color-danger-text` | `--md-sys-color-error` | 错误 |
| `--color-danger-tint` | `--md-sys-color-error-container`（文字用 `--md-sys-color-on-error-container`） | 错误提示背景 |
| `--m3-*`（登录页） | 同名的 `--md-sys-*` | 例如 `--m3-primary` → `--md-sys-color-primary` |

另外新增的颜色角色还有：`secondary`、`tertiary` 两组（各带 `on-`、`-container`、`on-…-container`），`surface-dim`、`surface-bright`、`surface-container-lowest`，`inverse-surface`、`inverse-on-surface`、`inverse-primary`（用于 Snackbar），以及 `scrim`（对话框遮罩）。

### 5.2 字型

字型的 token 格式是 `--md-sys-typescale-<角色>-<大小>-<属性>`，属性有 `size`、`line`、`tracking`、`weight` 四种。字体族统一用 `--md-sys-typescale-font`。

| 旧 token | 新 token |
| --- | --- |
| `--text-large-title-*` | `--md-sys-typescale-headline-large-*` |
| `--text-title1-*` | `--md-sys-typescale-headline-medium-*` |
| `--text-title2-*` | `--md-sys-typescale-title-large-*` |
| `--text-title3-*` | `--md-sys-typescale-title-medium-*` |
| `--text-headline-*` | `--md-sys-typescale-title-small-*` |
| `--text-body-*` | `--md-sys-typescale-body-large-*` |
| `--text-callout-*` | `--md-sys-typescale-body-medium-*` |
| `--text-subheadline-*` | `--md-sys-typescale-label-large-*` |
| `--text-footnote-*` | `--md-sys-typescale-body-small-*` |
| `--text-caption-*` | `--md-sys-typescale-label-small-*` |
| `--font-family` | `--md-sys-typescale-font` |
| `--font-weight-*` | 每个字型自带的 `…-weight`（MD3 只用 400 和 500） |

`global.css` 里的文字类（如 `.text-title2`）会在 PR 1 增加对应的 MD3 类，例如 `.md-title-large`。

### 5.3 形状（圆角）

| 旧 token | 新 token | 数值 |
| --- | --- | --- |
| — | `--md-sys-shape-corner-extra-small` | 4px（文本框） |
| `--radius-control` | `--md-sys-shape-corner-small` | 8px（Chip、小控件） |
| `--radius-row` / `--radius-card` | `--md-sys-shape-corner-medium` | 12px（卡片） |
| — | `--md-sys-shape-corner-large` | 16px（FAB、大卡片） |
| `--radius-sheet` | `--md-sys-shape-corner-extra-large` | 28px（对话框、底部面板） |
| `--radius-pill` | `--md-sys-shape-corner-full` | 全圆（按钮、导航指示器） |

### 5.4 高度（阴影）

MD3 主要用 **surface-container 的不同层级**表示前后关系，阴影只在必须浮起来的元素上使用。

| 旧 token | 新 token |
| --- | --- |
| `--shadow-floating` | `--md-sys-elevation-level2`（菜单）或 `--md-sys-elevation-level3`（对话框、FAB） |
| `--shadow-thumb` | `--md-sys-elevation-level1` |

### 5.5 状态层、动效与布局

| 旧 token | 新 token / 做法 |
| --- | --- |
| `--color-fill-pressed`、`--color-accent-fill-pressed`、`--press-scale` | 状态层：在内容颜色上叠加透明层，悬停 `--md-sys-state-hover-opacity`（8%）、焦点 `--md-sys-state-focus-opacity`（10%）、按下 `--md-sys-state-pressed-opacity`（10%）、拖动 `--md-sys-state-dragged-opacity`（16%）。共享组件已实现，页面里不用自己写 |
| — | 禁用：内容 38%（`--md-sys-state-disabled-content-opacity`），容器 12%（`--md-sys-state-disabled-container-opacity`） |
| `--ease-out` | `--md-sys-motion-easing-standard`、`--md-sys-motion-easing-emphasized` |
| `--duration-fast` / `--duration-normal` / `--duration-slow` | `--md-sys-motion-duration-short`、`-medium`、`-long`（开启 reduced motion 时都为 0） |
| `--hit-target`（44px） | `--md-sys-touch-target`（**48px**） |
| `--hairline` | 分隔线统一 1px，颜色用 `--md-sys-color-outline-variant` |
| `--nav-height` | 由 Top App Bar 组件决定（64px） |
| `--space-*`、`--content-max-width`、`--content-narrow-width`、`--page-gutter` | **保持不变**（MD3 同样是 4/8 间距体系） |

窗口尺寸类：compact 小于 600px，medium 为 600–839px，expanded 为 840px 及以上。

## 6. 组件对照表（旧 → 新）

所有新组件都从 `src/components` 导入（PR 2 起），例如 `import { FilledButton, ListItem } from '../../components'`。

| 旧组件 | 新组件 | 什么时候用 |
| --- | --- | --- |
| `Button variant="primary"` | `FilledButton` | 一屏**只有一个**的最主要操作，例如"Save" |
| `Button variant="secondary"` | `FilledTonalButton` | 重要但不是最主要的操作，例如"Try again" |
| — | `OutlinedButton` | 中等重要的操作，例如"Share" |
| `Button variant="plain"` | `TextButton` | 次要操作，例如"Cancel"，以及对话框里的按钮 |
| — | `ElevatedButton` | 需要和带图案的背景分开时才用（少用） |
| `ButtonLink` | 各按钮对应的 `…Link`，例如 `FilledButtonLink` | 点了跳到别的页面 |
| `IconButton` | `IconButton`（standard / filled / tonal / outlined） | 只有图标的按钮，必须写 `label` |
| — | `Fab`、`ExtendedFab` | 页面上最主要的"新建"操作，例如新建日志 |
| `Card` | `ElevatedCard` / `FilledCard` / `OutlinedCard` | 一般内容用 `FilledCard`；需要强调边界用 `OutlinedCard` |
| `GroupedList` + `GroupedListRow` | `List` + `ListItem` | 列表和详情行（一行、两行、三行，左右可放图标或操作） |
| `TextField` / `TextArea` / `NumberField` / `DateField` / `OutlinedTextField` | `OutlinedTextField`、`FilledTextField`（都支持 number、date、multiline） | 表单默认用 `OutlinedTextField` |
| `SegmentedControl` | `SegmentedButton` | 2–5 个互斥选项的切换 |
| `Badge`（可点击） | `AssistChip` / `FilterChip` | 筛选、快捷操作 |
| `Badge`（只显示状态） | `Badge` | 状态标签 |
| `Spinner` | `CircularProgress` / `LinearProgress` | 加载进度 |
| `LargeTitleHeader` + `NavBar` | `TopAppBar`（small / medium / large） | 页面顶部标题和操作 |
| 行程页的 `SegmentedControl` | `NavigationBar`（手机）/ `NavigationRail`（平板、桌面） | 四个模块之间切换，外壳自动处理 |
| — | `Divider`、`Menu`、`Dialog`、`Snackbar` | 分隔、菜单、对话框、短暂提示 |

名字不变、只换样式的语义组件：`UnavailableValue`、`EstimatedBadge`、`SourceInfo`、`Money`、`EmptyState`、`ErrorState`、`LoadingState`、`RequireAuth`。

## 7. MD3 设计规则（白话版）

- **颜色成对用**：背景是 `X`，上面的文字和图标就用 `on-X`。不要自己挑颜色搭配。
- **主色要省着用**：`primary`（橙色）只给最主要的操作、选中项和链接。大面积背景用 `surface` 和各级 `surface-container`。
- **用层级代替阴影**：卡片、导航栏靠 `surface-container-low`、`surface-container`、`surface-container-high` 的深浅区分前后；只有菜单、对话框、FAB 这类浮起来的元素才用阴影。
- **状态层由组件负责**：悬停、焦点、按下的效果已经写在共享组件里，页面里不要自己改按钮的背景色。
- **形状**：按钮和导航指示器是全圆，卡片 12px，FAB 16px，对话框 28px，文本框 4px。
- **触控目标至少 48px**：所有能点的东西，高和宽都不小于 48px（`--md-sys-touch-target`）。
- **字型只用 400 和 500 两种字重**，文字大小只用第 5.2 节的 typescale token。
- **估算和警告**：用 `EstimatedBadge`，它是琥珀黄色块加图标加 "Estimated" 文字，不能只用颜色表达。
- **缺失数据**：用 `UnavailableValue`，是中性的灰色，既不用红色也不用绿色。
- **错误**：用 `ErrorState`，或 `error-container` 背景加 `on-error-container` 文字，并给出重试按钮。
- **动效**：用 MD3 的缓动曲线和时长 token；开启"减少动态效果"时动画必须关掉（token 会自动变成 0）。
- **图标**：`lucide-react`，默认 24px；只有图标的按钮必须有 `label`。
- **无障碍**：每个输入框都要有 label，标题按 `h1`、`h2`、`h3` 的顺序使用，键盘 Tab 时焦点环必须看得见。

## 8. 如何使用 `/material-3` 技能

集成负责人和编码代理用 Claude Code 插件 `material-3`（hamen/material-3-skill）辅助迁移。安装方法：

```powershell
claude plugin marketplace add hamen/material-3-skill
```

```powershell
claude plugin install material-3@material-3-skill
```

技能有四种模式：

| 模式 | 用途 | 示例 |
| --- | --- | --- |
| `audit` | 检查哪里不符合 MD3，不改代码 | `/material-3 audit frontend/src/modules/journal` |
| `theme` | 生成配色和 token | `/material-3 theme 以 #8B5000 生成亮暗两套颜色角色` |
| `component` | 做或改一个组件 | `/material-3 component 做 FilledTonalButton，支持 loading 和 icon` |
| `scaffold` | 做页面框架和导航 | `/material-3 scaffold 行程页：手机底部导航栏，平板导航轨` |

这个技能默认面向 Jetpack Compose，所以**每次调用都要把下面的约束一起贴上**：

```text
项目：React 19 + Vite + CSS Modules。约束：不引入 @material/web 或其他 UI 库；颜色、字号、间距、圆角、阴影只用 tokens.css 的 --md-sys-* 变量（noHardcodedColors 测试会查）；亮暗两套都要可用；每个新组件配 <Name>.test.tsx；缺失/估算/外部数据继续用 UnavailableValue / EstimatedBadge / SourceInfo；代码要初学者可读（类型、注释、不用花哨写法）；只经 src/api/client.ts 调后端。
```

## 9. 提交前自检清单

在 `frontend/` 目录下：

- [ ] `npm run lint`、`npm test -- --run`、`npm run build` 全部通过。
- [ ] 打开 `/design` 和你改过的页面，**亮色、暗色、跟随系统**三种模式都看一遍。
- [ ] 窗口宽度 **375px、768px、1280px** 都看一遍。手机宽度要显示底部导航栏，平板和桌面宽度要显示左侧导航轨。
- [ ] 只用键盘按 Tab 走一遍，每个可点的元素都看得见焦点环。
- [ ] 开启系统的"减少动态效果"后，动画都关掉了。
- [ ] 新的 CSS 里没有旧 token（`--color-*`、`--text-*`、`--radius-*`、`--shadow-*`），也没有硬编码颜色。
