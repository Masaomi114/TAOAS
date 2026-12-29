# TAOAS 版本演进记录（基于历史 Pull Request）

本文件以仓库真实合并到主干的全部历史 **Pull Request（PR #1 – #62+）** 为唯一依据，按语义化版本（SemVer）逐个 PR 建立完整的版本号台账（`0.0.1-ea` → `1.1.0`），汇总各版本的提交哈希、负责成员、核心变更、模块完成度与数据库迁移演进。英文变更详情见 [CHANGELOG.md](CHANGELOG.md)，已发布的 GitHub Release 说明见 [docs/releases/](docs/releases/)（`v0.1.0-ea`、`v0.2.0-beta`、`v0.8.4-beta`、`v1.0.0`、`v1.0.1` 与 `v1.1.0`）。

## 1. 版本编号与同步机制

- **逐 PR 语义化版本规则（`0.MINOR.PATCH-<tag>`）**：
  - **`0.0.1-ea` – `0.0.10-ea`（PR #1 – #11）**：首个发布版前的底座构建期，按合并时间顺序逐 PR 递增；
  - **`0.1.0-ea`（PR #12，已打标签 `v0.1.0-ea`）**：首个公开 Early Access 基础发布版；
  - **`0.2.x-ea` – `0.7.4-ea`（PR #13 – #29）**：每当新的**核心架构能力或独立业务模块**合入（`#13` Oracle 11g、`#15` v1 目标契约、`#20` M1 目的地、`#21` M4 日志、`#24` M3 行程、`#25` 真实密码登录）时升级**次版本号（Minor）**；同一模块内的后续增强、缺陷修复、分支同步与文档治理 PR 升级**修订号（Patch）**；
  - **`0.7.5-beta`（PR #30，GitHub Release 标签 `v0.2.0-beta`）起转入 `-beta` 阶段**；PR #33 起落地 Material Design 3 桌面壳与新架构（`0.8.x-beta`，含 Release `v0.8.4-beta`）；PR #40–#50 完成四大模块持久化闭环、跨模块联调与全站桌面 MD3 统一，正式晋升至稳定里程碑 **`1.0.0`**（GitHub Release 标签 `v1.0.0`）。
  - *(注：GitHub 上的 PR `#7`、`#23`、`#39`、`#41` 为已替代或未合并关闭分支，由后续正式 PR 承接。)*
- **代码中的版本单一事实来源（CI 强校验）**：
  - 后端：[`backend/app/__init__.py`](backend/app/__init__.py) 的 `__version__ = "1.1.0"`（驱动 `/health`、`/docs`、桌面启动横幅与 `openapi.json`）；
  - 前端：[`frontend/package.json`](frontend/package.json)（及 `package-lock.json`）的 `"version": "1.1.0"`（驱动右上角账户菜单 `"TAOAS v1.1.0"` 与打包脚本 `packaging/build_windows.ps1`）；
  - 测试：[`backend/tests/core/test_version.py`](backend/tests/core/test_version.py) 强制校验前后端与运行期 OpenAPI 的版本号完全一致。
- **每次版本递增的同步命令**：更新 `__version__` 与 `npm version <ver> --no-git-tag-version` 后，在 `backend/` 运行 `python scripts/export_openapi.py` 和 `python scripts/export_target_openapi.py`，在 `frontend/` 运行 `npm run gen:api` 和 `npm run gen:api:target`，并登记到本文件与 [CHANGELOG.md](CHANGELOG.md)。

---

## 2. 全量 PR 版本演进总表（`0.0.1-ea` → `1.1.0`）

| 版本号 | 展示名 | 合并日期 | 对应 PR | 分支名 | 合并提交 | 主要贡献者 | Alembic Head（表数） | 核心变更摘要 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`1.1.0`** | **v1.1.0** *(Release `v1.1.0`)* | 2026-12-29 | [#59](https://github.com/Masaomi114/TAOAS/pull/59)+ | `feature/m3-custom-places-kanban` | tag `v1.1.0` | Masaomi114 / 全组 | `0013`（23 业务表） | **M3 自定义地点与多日看板交互升级发行版**：新增迁移 `0013_itinerary_custom_places`（`itin_custom_place` + `itin_custom_place_seq`）、行程级自定义地点库与马来西亚可选地理编码、`PUT /api/itinerary/{trip_id}/schedule` 原子排程保存与 **Smart Auto-Reflow**、3 日并列 Kanban 看板与时间轴切换、内联 `QuickAddBar`（`A`/`/`/`Ctrl+K` 一键回车建点）、`±15m` 微调与全键盘快捷键、多步 `Ctrl+Z`/`Ctrl+Y` 撤销重做，以及首次启动自动安装 20 篇精选马来西亚 `Travel Moments` 图文故事（`#59`），升级版本号与发行包至 `1.1.0`（`TAOAS-v1.1.0-windows-x64.zip`） |
| **`1.0.1`** | **v1.0.1** *(Release `v1.0.1`)* | 2026-12-25 | [#54](https://github.com/Masaomi114/TAOAS/pull/54)–[#61](https://github.com/Masaomi114/TAOAS/pull/61) | `fix/v1.0.1-supervisor-review` | `68f2f63` *(tag `v1.0.1`)* | Masaomi114 / Canderla-Lin | `0012`（22 业务表） | **Supervisor 审阅同步补丁发行版**：合入共享行程原地编辑与预算草稿保留（`#57`）、M1 目标不匹配评分/组合方案确认保存/DeepSeek 60s 超时与等待提示（`#54`–`#56`）、M2 `Cost snapshot` 精简交互（`#58`），修复 M3 顶栏独立显示 `Recorded expenses`（`TC-09`）、M4 手动编辑单步合并撤销（`TC-14`）及目录外目的地边界提示与一键修复入口（`TC-03`），升级版本号与发行包至 `1.0.1`（`TAOAS-v1.0.1-windows-x64.zip`） |
| **`1.0.0`** | **v1.0.0** *(Release `v1.0.0`)* | 2026-12-22 | [#50](https://github.com/Masaomi114/TAOAS/pull/50)+ | `feature/release-1.0.0` | `85d94d2`+ *(tag `v1.0.0`)* | Masaomi114 / 全组 | `0012`（22 业务表） | **正式里程碑发行版**：通过 Oracle 11g Thick 双库（`TAOAS_TEST` + `TAOAS_DEV`）`AC-01`–`AC-25` 全流程终验，合入 `main` 并升级版本号与发行文档至 `1.0.0`（`TAOAS-v1.0.0-windows-x64.zip`） |
| `0.9.8-rc` | v0.9.8 RC | 2026-12-22 | [#49](https://github.com/Masaomi114/TAOAS/pull/49) | `feature/apply-destination-choice` | `43b046b` | Canderla-Lin | `0012`（22 业务表） | M1 已保存行程确认更换高分候选目的地 MD3 `<dialog>`，自动衔接预算重算与行程重排提示 |
| `0.9.7-rc` | v0.9.7 RC | 2026-12-22 | [#48](https://github.com/Masaomi114/TAOAS/pull/48) | `feature/destination-comparison` | `fd82a0a` | Canderla-Lin | `0012`（22 业务表） | M1 完成目标评估后按需发起固定日期多目的地横向评分对比（`POST /api/destination/consult/compare`） |
| `0.9.6-rc` | v0.9.6 RC | 2026-12-22 | [#47](https://github.com/Masaomi114/TAOAS/pull/47) | `fix/saved-trip-goal-confirmation` | `72a86b9` | Canderla-Lin | `0012`（22 业务表） | M1 已保存行程页免除重复目的地填写表，直接基于当前行程一键检查目标 |
| `0.9.5-rc` | v0.9.5 RC | 2026-12-22 | [#46](https://github.com/Masaomi114/TAOAS/pull/46) | `feature/md3-desktop-unification-v7` | `b75a97e` | Masaomi114 | `0012`（22 业务表） | 全站 14 个共享原语组件去 HIG 化、M1 `1366×768` 槟城全景横幅紧凑首屏及 M4 `Moments`/`TripShare` 桌面 MD3 统一 |
| `0.9.4-rc` | v0.9.4 RC | 2026-12-21 | [#45](https://github.com/Masaomi114/TAOAS/pull/45) | `feature/journal-overview-integration-v7` | `64184f8` | Masaomi114 | `0012`（22 业务表） | M4 `TripOverviewPanel` 三日并列总览、`>3` 天跳日、三口径预算卡、按站日志与仅传 `order` 的排序无损融合至 `#42` |
| **`0.9.3-beta`** | **v0.9.3 BETA** | 2026-12-21 | [#42](https://github.com/Masaomi114/TAOAS/pull/42) | `feature/journal-community-sharing` | `13d801c` | lingengping | `0012`（22 业务表） | **M4 社区与相册上线**：`0010`–`0012` 七张新表、5 版文案 History 与连续 `undoStack`、`Travel Moments` 公开社区、整趟相册 `Share Entire Trip` |
| `0.9.2-beta` | v0.9.2 BETA | 2026-12-21 | [#44](https://github.com/Masaomi114/TAOAS/pull/44) | `feature/itinerary-desktop-replan-v7` | `69d1c69` | Masaomi114 | `0009`（15 业务表） | 共享持久化预算只读适用性层（`savedBudget.ts`）+ M3 桌面双栏时间轴与冲突释放重排 UI |
| `0.9.1-beta` | v0.9.1 BETA | 2026-12-21 | [#43](https://github.com/Masaomi114/TAOAS/pull/43) | `fix/trip-integration-v6` | `329accf` | Masaomi114 | `0009`（15 业务表） | Trips 同值 PATCH 防误过期、M1 去假 stub/过滤无日期公告、M3 跨城冲突锁拦截与 `/replan`、M4 站点归属写前核验 |
| **`0.9.0-beta`** | **v0.9.0 BETA** | 2026-12-17 | [#40](https://github.com/Masaomi114/TAOAS/pull/40) | `fix/pr39-budget-guardrails` | `4661c7a` | Canderla-Lin / Masaomi114 | `0009`（15 业务表） | **M2 预算模块上线**：`0008`–`0009` 三张表、持久化交通住宿估算快照、分类预算、Expense Ledger 账本与换币 `409` 保护 |
| `0.8.5-beta` | v0.8.5 BETA | 2026-12-15 | [#38](https://github.com/Masaomi114/TAOAS/pull/38) | `fix/destination-analysis-parity` | `85906a5` | Canderla-Lin | `0007`（12 张） | 恢复已保存行程页的 M1 目标咨询面板并适配 MD3 控件 |
| **`0.8.4-beta`** | **v0.8.4 BETA** *(Release `v0.8.4-beta`)* | 2026-12-15 | [#37](https://github.com/Masaomi114/TAOAS/pull/37) | `feature/release-0.8.4-beta` | `14b8413` *(tag `v0.8.4-beta`)* | JI TIANJIAO | `0007`（12 张） | **Demo 发行版**：新增 `TAOAS.exe` 启动前独立 DeepSeek API 图形配置弹窗（`launcher_setup.py`，支持保存/跳过/`--skip-setup`/`--setup-only`），版本号与发行说明同步至 `0.8.4-beta` |
| `0.8.3-beta` | v0.8.3 BETA | 2026-12-15 | [#36](https://github.com/Masaomi114/TAOAS/pull/36) | `feature/destination-catalog` | `75a9b93` | JI TIANJIAO | `0007`（12 张） | **B01–B04 落地**：马来西亚 16 区 67 标准名/28 别名目录选择器、助手对话与共享草稿双向接线、`/trips/new` 核对创建页、`TripDestinationPage` 已建旅行分析页与 `DraftSuggestions` |
| `0.8.2-beta` | v0.8.2 BETA | 2026-12-15 | [#35](https://github.com/Masaomi114/TAOAS/pull/35) | `feature/trip-shared-state` | `50e7f1b` | JI TIANJIAO | `0007`（12 张） | **A03 落地**：`tripDraft.ts` / `tripBudget.ts` 共享内存状态、`TripDraftProvider`、按账号与旅行隔离的预算状态及公共测试宿主 `tripHost.tsx` |
| `0.8.1-beta` | v0.8.1 BETA | 2026-12-15 | [#34](https://github.com/Masaomi114/TAOAS/pull/34) | `feature/trip-routing` | `3150f5e` | JI TIANJIAO | `0007`（12 张） | **A02 落地**：登录后默认落点旅行助手 `/destination`、旅行页左侧四项导航轨、单行摘要头与 `AssistantLayout` |
| **`0.8.0-beta`** | **v0.8.0 BETA** | 2026-12-15 | [#33](https://github.com/Masaomi114/TAOAS/pull/33) | `feature/md3-trip-shell` | `1017122` | JI TIANJIAO | `0007`（12 张） | **A01 落地（MD3 桌面架构）**：日落橙 `#8B5000` MD3 系统令牌（`--md-sys-*`）、Roboto Flex、64px 桌面顶栏、`PenangIllustration` 与 `/design` 样本 |
| `0.7.7-beta` | v0.7.7 BETA | 2026-12-15 | [#32](https://github.com/Masaomi114/TAOAS/pull/32) | `feature/deepseek-reasoning-effort` | `ad66c75` | JI TIANJIAO | `0007`（12 张） | 为 DeepSeek 语言模型集成新增 `DEEPSEEK_REASONING_EFFORT` 配置项（`none`/`low`/`high`/`max`） |
| `0.7.6-beta` | v0.7.6 BETA | 2026-12-15 | [#31](https://github.com/Masaomi114/TAOAS/pull/31) | `fix/sync-docs-with-dev` | `56957f0` | JI TIANJIAO | `0007`（12 张） | 补齐基于历史 PR 的全套版本号与 `Versions.md`，对齐全仓落后文档、环境注释与 `v1/openapi.json` |
| **`0.7.5-beta`** | **v0.7.5 BETA** *(Release `v0.2.0-beta`)* | 2026-12-14 | [#30](https://github.com/Masaomi114/TAOAS/pull/30) | `feature/release-0.2.0-beta` | `e0b3139` *(tag `v0.2.0-beta`)* | JI TIANJIAO | `0007`（12 张） | **首个公开 Beta 发行版**（`TAOAS-v0.2.0-beta-windows-x64.zip`）：进入 Beta 阶段，新增 [`docs/releases/v0.2.0-beta.md`](docs/releases/v0.2.0-beta.md) 发布说明与打包登录提示 |
| `0.7.4-ea` | v0.7.4 EA | 2026-12-14 | [#29](https://github.com/Masaomi114/TAOAS/pull/29) | `fix/readme-feature-status` | `e70d01b` | JI TIANJIAO | `0007`（12 张） | 根 `README.md` 增加 `Status on dev` 列，补录 M1、M4 与本地化日期的 Changelog |
| `0.7.3-ea` | v0.7.3 EA | 2026-12-14 | [#28](https://github.com/Masaomi114/TAOAS/pull/28) | `feature/md3-docs` | `a6fae18` | JI TIANJIAO | `0007`（12 张） | 发布前端 Material Design 3 迁移指南（日落橙 `#8B5000`、10-PR 路线）与视觉预览页 |
| `0.7.2-ea` | v0.7.2 EA | 2026-12-14 | [#27](https://github.com/Masaomi114/TAOAS/pull/27) | `fix/destination-standalone-route` | `fc1c429` | JI TIANJIAO | `0007`（12 张） | 为目的地 AI 顾问新增独立顶栏入口与 `/destination` 路由，支持一键带入 `/trips/new` |
| `0.7.1-ea` | v0.7.1 EA | 2026-12-14 | [#26](https://github.com/Masaomi114/TAOAS/pull/26) | `feature/sign-up-and-remove-fake-auth` | `608d1ef` | JI TIANJIAO | `0007`（12 张） | 新增 `/register` 两步注册页与接口、补全四名组员内置账号与管理员名单、彻底移除 `FAKE_AUTH` |
| `0.7.0-ea` | v0.7.0 EA | 2026-12-14 | [#25](https://github.com/Masaomi114/TAOAS/pull/25) | `feature/dev-login-accounts` | `e2516bd` | JI TIANJIAO | `0007`（12 张） | **真实密码登录上线**：MD3 `/login` 页、PBKDF2 密码哈希、签名 HttpOnly Cookie 与全模块跨账号数据隔离 |
| `0.6.0-ea` | v0.6.0 EA | 2026-12-14 | [#24](https://github.com/Masaomi114/TAOAS/pull/24) | `feature/itinerary-module` | `49a548f` | JI TIANJIAO | `0007`（12 张） | **M3 行程规划全面上线**：`0007` 四张表、全国 95 目的地 435 景点目录、版本快照/手动增删改、openrouteservice 路线、共享目的地列表与 M1 目录评分 |
| `0.5.1-ea` | v0.5.1 EA | 2026-12-14 | [#22](https://github.com/Masaomi114/TAOAS/pull/22) | `feature/journal-caption-sharing` | `11eb5b5` | lingengping | `0006`（8 张） | M4 日志增强：`0005` WebP 照片上传（每帖最多 9 张）、ZIP 打包下载、DeepSeek 社交文案生成、`0006` 可撤销单帖公开分享链接 |
| `0.5.0-ea` | v0.5.0 EA | 2026-12-14 | [#21](https://github.com/Masaomi114/TAOAS/pull/21) | `feature/journal-basics` | `3fa8358` | lingengping | `0004`（5 张） | **M4 旅行日志基础持久化**：`0004` 创建 `journal_book` 与 `journal_entry`，支持单行程单日志、关联地点发帖、编辑排序与删除 |
| `0.4.0-ea` | v0.4.0 EA | 2026-12-13 | [#20](https://github.com/Masaomi114/TAOAS/pull/20) | `feature/destination-analysis` | `b34bf3b` | Canderla-Lin | `0003`（3 张） | **M1 目的地分析与 AI 顾问**：接入 DeepSeek、多轮咨询/重算/替代方案/权重建议/翻译、`gdelt` 与美国国务院旅行警告、Open-Meteo 历史气候常态、`get_trip_snapshot_for_user` |
| `0.3.4-ea` | v0.3.4 EA | 2026-12-13 | [#19](https://github.com/Masaomi114/TAOAS/pull/19) | `fix/localized-date-format` | `67126fc` | Canderla-Lin | `0003`（3 张） | 本地化日期输入与展示（英文 `dd/mm/yyyy`，中文 `yyyy/mm/dd`） |
| `0.3.3-ea` | v0.3.3 EA | 2026-12-05 | [#18](https://github.com/Masaomi114/TAOAS/pull/18) | `fix/agents-rules` | `9699d86` | JI TIANJIAO | `0003`（3 张） | 在 `AGENTS.md` 明确 Oracle 实库验收条件、行程读取边界及契约导出同步规则 |
| `0.3.2-ea` | v0.3.2 EA | 2026-11-14 | [#17](https://github.com/Masaomi114/TAOAS/pull/17) | `fix/repository-docs-cleanup` | `b119026` | JI TIANJIAO | `0003`（3 张） | 全仓 26 份文档与 Oracle / v1 契约首轮对齐，清理 14 个已合并远端分支（`docs/documentation-audit.md`） |
| `0.3.1-ea` | v0.3.1 EA | 2026-11-14 | [#16](https://github.com/Masaomi114/TAOAS/pull/16) | `feature/oracle-development-policy` | `1150c6c` | JI TIANJIAO | `0003`（3 张） | 确立 Oracle 11g 为唯一后端开发与验收数据库（取消 MySQL 适配），完善 `start-dev.cmd` 流程 |
| `0.3.0-ea` | v0.3.0 EA | 2026-11-14 | [#15](https://github.com/Masaomi114/TAOAS/pull/15) | `feature/api-contract-design` | `5c11be9` | Masaomi Kepler | `0003`（3 张） | **v1 目标 API 契约体系**：`backend/contracts/v1/`、目标 Snapshot DTO、`export_target_openapi.py` 与 `target-schema.d.ts` |
| `0.2.1-ea` | v0.2.1 EA | 2026-11-09 | [#14](https://github.com/Masaomi114/TAOAS/pull/14) | `feature/sync-main-to-dev` | `758f475` | Masaomi114 | `0003`（3 张） | 将 `main` 分支上的 Oracle 11g 支持同步回 `dev` 分支 |
| `0.2.0-ea` | v0.2.0 EA | 2026-11-09 | [#13](https://github.com/Masaomi114/TAOAS/pull/13) | `feature/oracle-support` | `6766d53` | JI TIANJIAO | `0003`（3 张） | **Oracle 11g Thick 模式支持**：`oracledb==3.4.2`、跨库存储类型、Sequence 主键、NCLOB 绑定、`scripts.oracle_setup` 与 `start-dev.cmd` |
| **`0.1.0-ea`** | **v0.1.0 EA** | 2026-10-30 | [#12](https://github.com/Masaomi114/TAOAS/pull/12) | `feature/release-0.1.0-ea` | `d2ece83` *(tag `v0.1.0-ea`)* | Masaomi114 | `0003`（3 张） | **首个公开 Early Access 发行版**：`app.launcher`、`TAOAS.exe` 打包、`seed_demo`、Ubuntu+Windows CI 矩阵与自动发布工作流 |
| `0.0.10-ea` | v0.0.10 EA | 2026-10-30 | [#11](https://github.com/Masaomi114/TAOAS/pull/11) | `feature/database-design-draft` | `b8652ca` | Masaomi114 | `0003`（3 张） | 新增面向各模块负责人的初版数据库设计草案 `backend/docs/database-design.md` |
| `0.0.9-ea` | v0.0.9 EA | 2026-10-30 | [#10](https://github.com/Masaomi114/TAOAS/pull/10) | `feature/integrations-data-sources` | `038c3b4` | Masaomi114 | `0003`（3 张） | 外部集成层（Open-Meteo 天气/地理编码、30 分钟缓存）、`0003` 数据源表（Fernet 加密 API Key）与前端 Data Sources 设置页 |
| `0.0.8-ea` | v0.0.8 EA | 2026-10-30 | [#9](https://github.com/Masaomi114/TAOAS/pull/9) | `fix/sqlite-fk-and-migration-chain` | `c1df929` | Masaomi114 | `0002`（2 张） | 强制开启 SQLite 外键约束，新增 Alembic 单一 head 与版本号唯一性校验测试 |
| `0.0.7-ea` | v0.0.7 EA | 2026-10-30 | [#8](https://github.com/Masaomi114/TAOAS/pull/8) | `feature/frontend-skeleton` | `09fcbbc` | Masaomi114 | `0002`（2 张） | React + TypeScript + Vite 前端骨架、亮暗主题设计系统、`/design` 画廊、行程列表/创建页与四模块占位页 |
| `0.0.6-ea` | v0.0.6 EA | 2026-10-30 | [#6](https://github.com/Masaomi114/TAOAS/pull/6) | `feature/api-contracts` | `4dea0c4` | Masaomi114 | `0002`（2 张） | M1–M4 初版运行契约（`backend/contracts/*.md`、`openapi.json`）、四个模块的可运行 Stub 端点与契约测试 |
| `0.0.5-ea` | v0.0.5 EA | 2026-10-30 | [#4](https://github.com/Masaomi114/TAOAS/pull/4) | `feature/trips-api` | `7f11a2a` | Masaomi114 | `0002`（2 张） | 共享行程接口 `/api/trips`、`0002_trip_plan` 建表、用户归属校验与公开函数 `get_trip_for_user()` |
| `0.0.4-ea` | v0.0.4 EA | 2026-10-30 | [#5](https://github.com/Masaomi114/TAOAS/pull/5) | `fix/agents-md-protection-wording` | `4086e1f` | Masaomi114 | `0001`（1 张） | 明确 `main` 分支保护由团队流程强制执行（早于 PR #4 合入） |
| `0.0.3-ea` | v0.0.3 EA | 2026-10-29 | [#3](https://github.com/Masaomi114/TAOAS/pull/3) | `feature/protect-main-rules` | `d8af1c1` | Masaomi114 | `0001`（1 张） | 在 `AGENTS.md` 增加 `main` 分支保护与禁止直接推送/改写历史规则 |
| `0.0.2-ea` | v0.0.2 EA | 2026-10-29 | [#2](https://github.com/Masaomi114/TAOAS/pull/2) | `feature/fake-auth` | `d7335d4` | Masaomi114 | `0001`（1 张） | 临时假认证（`FAKE_AUTH`）、`0001_user_account` 建表、`GET /api/users/me` 与 PostgreSQL CI 测试 |
| `0.0.1-ea` | v0.0.1 EA | 2026-10-29 | [#1](https://github.com/Masaomi114/TAOAS/pull/1) | `dev`（含初始提交 `2398517`） | `b0d4f5a` | JI TIANJIAO | 无表 | FastAPI 后端初始骨架（`/health`、各模块 `/ping`）与 `AGENTS.md` Git 分支协作规范 |

> **发行包说明**：GitHub Releases 历史与当前预编译 Windows 安装包包括：`v0.1.0-ea`（PR #12）、`v0.2.0-beta`（PR #30）、`v0.8.4-beta`（PR #37）、`v1.0.0`（PR #52）、`v1.0.1`（PR #61）与最新正式稳定版 **`v1.1.0`**（`TAOAS-v1.1.0-windows-x64.zip`）；当前代码版本号统一为 **`1.1.0`**。

---

## 3. 八大版本阶段（`0.1` – `1.0.0`）核心里程碑详解

### `0.8.x-beta` – `1.0.0` 阶段（PR #32 – #52）：M2 预算持久化、M4 社区与相册、跨模块联调与全站桌面 MD3 统一

- **`0.8.0-beta` – `0.8.5-beta`（PR #32 – #38）**：落地日落橙 `#8B5000` MD3 系统令牌、桌面侧边行程导航轨、共享旅行草稿（手改优先）、马来西亚 16 州/直辖区 67 标准名/28 别名选择器、`TAOAS.exe` 启动前独立 DeepSeek API 配置弹窗（`launcher_setup.py`，发布 `v0.8.4-beta`）及已建旅行目标咨询面板。
- **`0.9.0-beta`（PR #40）**：M2 预算模块正式持久化（`0008_budget_saved_estimates` 与 `0009_budget_currency`），上线不可变交通+住宿成本快照、分类预算规划、独立 `Expense Ledger` 实际支出账本及换币 `409` 乐观并发保护。
- **`0.9.1-beta` – `0.9.2-beta`（PR #43 – #44）**：完成 Trips 同值 `PATCH` 微秒级 `updated_at` 防误过期、M1 已建旅行去假 stub 与无日期官方公告过滤、M3 跨目的地锁定冲突 `409` 拦截与显式确认 `POST /api/itinerary/{trip_id}/replan` 重排、M4 站点归属写前核验与关联状态投影（`current` / `historical` / `missing` / `unlinked`），以及共享持久化预算只读层（`savedBudget.ts`）与 M3 桌面双栏时间轴 UI。
- **`0.9.3-beta` – `0.9.5-rc`（PR #42、#45、#46）**：M4 上线 5 版 AI 文案 `History` 与连续多次 `undoStack`、`Travel Moments` 公开社区（`/moments` 游客只读浏览、会员幂等点赞与评论）、按 MYT 日期分组的 `Share Entire Trip` 整趟相册（`0010`–`0012` 七张新表），无损融合三天并列 `TripOverviewPanel`、三口径独立预算卡与仅传 `order` 的安全排序，并完成全站 14 个共享原语组件及各模块桌面 MD3 统一（`1366×768`、`1920×1080` 及 `125%` DPI 零横向溢出）。
- **`0.9.6-rc` – `1.0.0`（PR #47 – #52）**：M1 已保存行程页支持免二次填表一键检查目标、按需发起固定日期多目的地横向评分对比（`POST /api/destination/consult/compare`）及 MD3 模态框确认更换目的地；全栈通过 Oracle 11g Thick 双库（`TAOAS_TEST` + `TAOAS_DEV`）25 项 `P0` 终验后合入 `main` 并升级至 **`1.0.0`**。

### `0.7.x-ea` 阶段（PR #25 – #31）：真实身份认证、独立顾问入口、MD3 设计规范与全仓对齐

- **`0.7.0-ea`（PR #25）**：落地 `POST /api/users/login`、`/logout` 与 Material 3 风格 `/login` 页，采用加盐 PBKDF2-SHA256 密码哈希与签名 HttpOnly Cookie（`taoas_session`），补齐跨 `trips` / `destination` / `budget` / `itinerary` / `journal` 的多账号数据隔离测试，并同步更新 Windows 打包冒烟测试登录流程。
- **`0.7.1-ea`（PR #26）**：新增两步式 `/register` 注册页与 `POST /api/users/register`（校验邮箱格式，注册后自动登录且不赋予管理员权限）；内置完整四名组员账号（Ji Tianjiao、Lin Huajian、Lin Genping 为管理员，Jin Leyan 为普通成员）与固定演示账号 `test@taoas.local`（ID=1，初始密码均为 `123456`）；**彻底移除 `FAKE_AUTH`**。
- **`0.7.2-ea`（PR #27）**：将 M1 AI 旅游顾问独立为顶栏 **Destination** 导航页 `/destination`，可在创建行程前先对话评估目标可行性，确认后一键跳转 `/trips/new` 自动填入目的地、日期与偏好。
- **`0.7.3-ea`（PR #28）**：发布 [`frontend/docs/md3-design.md`](frontend/docs/md3-design.md) 与 [`frontend/docs/md3-preview.html`](frontend/docs/md3-preview.html)，确定全站换用 Material Design 3（种子色日落橙 `#8B5000`、Roboto Flex、自适应底栏/侧边导航轨）的 10 个 PR 迁移时间线与 Token/组件对照表。
- **`0.7.4-ea`（PR #29）、`0.7.5-beta`（PR #30 / Release `v0.2.0-beta`）与 `0.7.6-beta`（PR #31）**：发布首个 Beta 桌面安装包与 [`docs/releases/v0.2.0-beta.md`](docs/releases/v0.2.0-beta.md)；全面更新根 `README.md`、`backend/README.md`、`frontend/README.md`、`database-design.md`、各模块运行与 v1 契约文档、`export_target_openapi.py`（补出 M3 `POST/DELETE items` 等已上线操作并修正公开鉴权标记）、打包说明及演示指南，并建立本 `Versions.md` 逐 PR 版本档案。

### `0.6.0-ea` 阶段（PR #24）：M3 行程规划模块与全马来西亚景点目录

- 按 v1 契约完整实现 `0007_itinerary_snapshot`（新增 `itin_itinerary`、`itin_activity`、`itin_version`、`itin_version_item` 4 张表，全库达 12 张表），每次生成与增删改均在单事务内生成不可变版本并校验 `expected_version`。
- 构建覆盖 **95 个马来西亚目的地名称**（州、直辖区、城市、海岛、高原，含英文与马来文名称）的 **435 处景点目录**（槟城岛人工维护 100 处 + 各区域人工精选 `CURATED_ATTRACTIONS_BY_REGION` 108 处 + `scripts/build_malaysia_catalog.py` 从 OpenStreetMap/Wikidata 构建并逐州人工复核的 227 处），支持 OSM 标签提醒（`reminder_notes`）。
- 支持锁定活动保留、优先级排程、`overflow: "unschedule"` 超额候补列表、手动增删改活动、分页版本历史、`resolve_item_reference()` 日志软关联解析及含 `outside_day_window` 在内的五类冲突提示。
- 接入 HeiGIT `openrouteservice` 真实路网时间 provider，提供 `test-ors.cmd` 与 `test-oracle.cmd` 一键实测脚本；同时在 `trips` 发布 `is_supported_destination()` 并为 M1 提供基于真实目录的 `natural_attractions` / `cultural_sites` 评分。

### `0.5.x-ea` 阶段（PR #21 – #22）：M4 旅行日志持久化、相册、AI 文案与快照分享

- **`0.5.0-ea`（PR #21）**：迁移 `0004_journal_posts` 建立 `journal_book` 与 `journal_entry`，实现每行程单本日志自动初始化、必填游览地点的帖子创建（可从该行程已排景点中建议）、编辑排序与二次确认删除。
- **`0.5.1-ea`（PR #22）**：迁移 `0005_journal_photos` 与 `0006_journal_share_snapshots` 落地每帖最多 9 张照片上传（服务端剥离元数据并转存为展示级 WebP）、单帖照片 ZIP 下载（`/entries/{entry_id}/photos.zip`）、DeepSeek AI 社交媒体文案生成（支持撤销与复制前改字）及可随时撤销的单帖只读公开快照链接（`/api/journal/shared/{code}`，完全隔离私人 `notes`）。

### `0.4.0-ea` 阶段（PR #20）：M1 目的地分析、DeepSeek 顾问与实时天气/新闻情报源

- 在 `app.integrations` 新增 DeepSeek 语言模型（`get_language_provider`），上线无状态多轮目的地咨询（`POST /api/destination/consult`）、低分目标剔除重算（`/consult/recalculate`）、仅返回严格更高分方案的改期/换地建议（`/consult/alternatives`）、权重建议（`/suggest-weights`）、因子目录（`GET /factors`）与中英展示翻译（`/translate`）。
- 扩展两个免 Key 真实新闻/安全数据源：`gdelt`（GDELT DOC API）和 `us-travel-advisories`（美国国务院旅行警告），并为 Open-Meteo 增加超 14 天预报期的历史同季气候常态估算（`get_climate_normals`）；在 `trips` 实现 `get_trip_snapshot_for_user()`。

### `0.2.x-ea` – `0.3.x-ea` 阶段（PR #13 – #19）：Oracle 11g 架构统一与 v1 目标 API 契约

- **`0.2.0-ea` – `0.2.1-ea`（PR #13 – #14）**：完成 Oracle 11g Thick 模式（`oracledb==3.4.2`）全套存储层与基础迁移分支改造，提供 `scripts.oracle_setup` 和一键联合启动器 `start-dev.cmd`。
- **`0.3.0-ea` – `0.3.4-ea`（PR #15 – #19）**：冻结全组 [`backend/contracts/v1/`](backend/contracts/v1/README.md) 目标 API 契约、Pydantic Snapshot DTO 与双轨 OpenAPI/TS 类型生成流程；正式确立 Oracle 11g 唯一开发库规范（取消 MySQL 适配），完成首轮全仓文档与分支审计，并实现中英本地化日期输入组件。

### `0.0.1-ea` – `0.1.0-ea` 阶段（PR #1 – #12）：全栈底座与首个 Windows 单机发行版

- 从零搭建 FastAPI 后端、`user_account` / `trip_plan` / `datasource_setting` 三张基础表、Open-Meteo 天气与地理编码集成、Data Sources 加密管理页、M1–M4 初版运行契约与 Stub、React + Vite 前端外壳及 PyInstaller Windows 免安装包（`TAOAS-v0.1.0-ea-windows-x64.zip`）。

---

## 4. 模块与基础设施跨版本完成度矩阵

| 模块 / 基础设施 | `0.1.0-ea` (#12) | `0.2`–`0.3` (#13–#19) | `0.4.0-ea` (#20) | `0.5.1-ea` (#22) | `0.6.0-ea` (#24) | `1.0.0`（当前 `main` & `dev`） |
| --- | --- | --- | --- | --- | --- | --- |
| **M1 目的地** | Stub 固定分数 | 新增 v1 目标契约 | DeepSeek 咨询/权重/翻译 + 实时天气与新闻接入 `/consult` | 同左 | `/analyze` 自然/人文因子接入 M3 真实景点目录评分 | 桌面双入口首页 + 共享草稿 + 95 名称马来西亚目录、已建旅行免二次表单检查、固定日期多地对比与弹窗确认换地、无日期公告过滤（零假 stub） |
| **M2 预算** | Stub 单价 + 真实合计 | 新增 v1 目标契约 | 同左 | 同左 | 同左 | **完整持久化**（`0008`–`0009` 三张表）：`/api/budget/v1/*` 交通住宿快照、分类预算、`Expense Ledger` 账本、换币 `409` 保护与 M3/M4 共享三口径摘要卡 |
| **M3 行程** | Stub 固定示例日程 | 新增 v1 目标契约 | 同左 | 同左 | **完整实现（v1 契约）**：`0007` 四张表、435 景点 / 95 目的地、版本与增删改、openrouteservice | 同左 + `0013` 自定义地点库与可选地理编码 + 3 日并列 Kanban 拖拽 **Smart Auto-Reflow** + 内联搜索快加/全键盘微调/`Ctrl+Z` 撤销重做 + 跨城 `/replan` |
| **M4 日志** | Stub 固定 ID 日志 | 新增 v1 目标契约 | 同左 | **完整持久化**：`0004`–`0006` 五张表、9 张 WebP 图、AI 文案、单帖快照分享、ZIP 下载 | 与 M3 `resolve_item_reference` 联动 | **全功能闭环**（+`0010`–`0012` 共 12 张日志表）：三日并列总览、写前核验站点关联、5 版文案 History + 手改分组 Undo、`Travel Moments` 社区（含 20 篇内置精选故事）、MYT 整趟相册与独立撤销 |
| **Trips 共享行程** | 真实 CRUD（SQLite） | Oracle 11g + v1 快照 DTO | 实现 `get_trip_snapshot_for_user` | 同左 | 扩展至 95 个目的地时区解析 + `is_supported_destination` | 同左 + 同值 `PATCH` 微秒级 `updated_at` 不变保护（防误标下游过期） |
| **Users & 认证** | `FAKE_AUTH` 假登录 | Oracle 11g 支持 | 同左 | 同左 | 同左 | **真实认证**（#25–#26）：`/login`、`/register`、`/logout`、`?next=` 回跳、移除 `FAKE_AUTH`、`ADMIN_EMAILS` 鉴权与 `optional_user` 公开社区支持 |
| **Integrations & 数据源** | Open-Meteo 天气/地点；新闻/路线 Mock | Oracle 11g 支持 | 新增 DeepSeek、`gdelt`、`us-travel-advisories`、历史气候常态 | M4 复用 DeepSeek | 新增 `openrouteservice` 真实路线与 `test-ors.cmd` | 同左 + `DEEPSEEK_REASONING_EFFORT` 配置与 `TAOAS.exe` 启动前 DeepSeek 图形配置向导 |
| **数据库与迁移** | 3 张表（`0001`–`0003`） | Oracle 11g 唯一开发库 + `start-dev.cmd` | 3 张表 | 8 张表（+`0004`–`0006`） | **12 张表**（+`0007`）+ `test-oracle.cmd` | **23 张业务表 + `alembic_version`（14 个 Oracle Sequence）**，单一 head `0013_itinerary_custom_places` |
| **前端与设计系统** | Apple HIG 风格 + 亮暗主题 | `target-schema.d.ts` + 本地化日期 (#19) | M1 顾问聊天交互 | M4 相册、文案与分享 UI | M3 景点选择、排程编辑与历史版本 UI | **全站桌面 Material Design 3 统一完成**（日落橙 `#8B5000`、`--md-sys-*`、14 个共享原语组件去 HIG 化、`1366×768`/`1920×1080` 及 `125%` DPI 亮暗双主题） |

---

## 5. 数据库迁移单链与引入 PR 对照表

| Revision ID | 引入版本（对应 PR） | 所属模块 | 数据表 | Oracle Sequence / 主键方案 |
| --- | --- | --- | --- | --- |
| `0001_user_account` | `0.0.2-ea`（PR #2；PR #13 补 Oracle 分支） | `users` | `user_account` | `user_account_seq`（从 2 起，ID=1 留给默认演示账号） |
| `0002_trip_plan` | `0.0.5-ea`（PR #4；PR #13 补 Oracle 分支） | `trips` | `trip_plan` | `trip_plan_seq` |
| `0003_datasources_setting` | `0.0.9-ea`（PR #10；PR #13 补 Oracle 分支） | `datasources` | `datasource_setting` | `datasource_setting_seq` |
| `0004_journal_posts` | `0.5.0-ea`（PR #21） | `journal` | `journal_book`, `journal_entry` | `journal_book_seq`, `journal_entry_seq` |
| `0005_journal_photos` | `0.5.1-ea`（PR #22） | `journal` | `journal_photo` | 32 位十六进制字符串主键 |
| `0006_journal_share_snapshots` | `0.5.1-ea`（PR #22） | `journal` | `journal_post_share`, `journal_shared_photo` | 43 位随机 `code` 主键 / `(share_code, position)` 复合主键 |
| `0007_itinerary_snapshot` | `0.6.0-ea`（PR #24） | `itinerary` | `itin_itinerary`, `itin_activity`, `itin_version`, `itin_version_item` | `itin_itinerary_seq`, `itin_activity_seq`, `itin_version_seq`, `itin_version_item_seq` |
| `0008_budget_saved_estimates` | `0.9.0-beta`（PR #40） | `budget` | `budget_estimate_snapshot`, `budget_plan`, `budget_expense` | `budget_est_snap_seq`, `budget_plan_seq`, `budget_expense_seq` |
| `0009_budget_currency` | `0.9.0-beta`（PR #40） | `budget` | *(为 `budget_plan` / `budget_expense` 增加原币种列)* | 复用 `0008` 序列 |
| `0010_journal_moments` | `0.9.3-beta`（PR #42） | `journal` | `journal_moment`, `journal_like` | 外键 `entry_id` / `(entry_id, user_id)` 复合主键 |
| `0011_journal_community` | `0.9.3-beta`（PR #42） | `journal` | `journal_public_moment`, `journal_comment` | `journal_comment_seq`（总第 13 个序列） |
| `0012_journal_album` | `0.9.3-beta`（PR #42） | `journal` | `journal_album`, `journal_album_post`, `journal_album_photo` | 高熵随机 `code` 主键与复合位置主键 |
| `0013_itinerary_custom_places` *(head)* | `1.1.0` | `itinerary` | `itin_custom_place` | `itin_custom_place_seq`（总第 14 个序列，共 23 张业务表 + `alembic_version`） |

---

## 6. `v1.0.0` 正式里程碑交付状态与工程范围说明

1. **全站桌面 Material Design 3 已完成交付**：`--md-sys-*` 系统令牌、14 个共享原语组件、桌面顶栏与左侧行程导航轨，以及 M1–M4 全部桌面页面已完成统一改造并通过无硬编码色值与对比度自动化测试（`tokens.test.ts`、`noHardcodedColors.test.ts`）。
2. **四大业务模块单一 `tripId` 闭环**：M1（双入口选地、多轮咨询、固定日期多地对比与换地确认）、M2（`/api/budget/v1/*` 持久化估算快照、分类预算、`Expense Ledger` 与换币保护）、M3（435 景点排程、SDG 12 提醒、版本历史与跨城冲突 `/replan`）及 M4（三日并列总览、写前核验按站日志、5 版 AI 文案连续 Undo、`Travel Moments` 公开社区与 MYT 整趟相册）已在 Oracle 11g Thick 环境下完成跨模块终验。
3. **Windows 免安装单机包自动构建发布**：发布 `v1.0.0` GitHub Release 时，由 `.github/workflows/windows-app.yml` 自动构建、启动冒烟校验 `/health.version == "1.0.0"` 并挂载 `TAOAS-v1.0.0-windows-x64.zip`。
