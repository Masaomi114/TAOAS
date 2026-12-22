# 仓库文档与分支审计（2026-11-14）

> [!NOTE]
> **历史审计归档（基线：`1150c6c`，2026-11-14）**：本文保留当次文档核对与已合并分支清理的原始记录，不随后续功能开发回写。文中第 45–49 行列出的“当时尚未实现项”（如四模块业务持久化、`get_trip_snapshot_for_user`、真实密码登录与注册、新闻/路线/语言模型数据源以及 `0004`–`0012_journal_album` 迁移与桌面 Material Design 3 统一）此后已在 `v1.0.0` 正式版本全部落地；最新架构与版本状态请以根 [README.md](../README.md)、[Versions.md](../Versions.md)、[CHANGELOG.md](../CHANGELOG.md) 和 [数据库设计指南](../backend/docs/database-design.md) 为准。

审计基线：`origin/dev` 的 `1150c6c7febcdc0feb43b93f2f889950ea12535c`。
范围：当时 Git 跟踪的全部 26 份 Markdown、打包用户说明
`packaging/README-FIRST.txt`，以及依赖清单、两套 OpenAPI、生成类型和 CI 配置。
本次整理不修改业务代码、API 字段、表结构、数据库或分支保护规则。

## 文档核对结果

| 文档 | 代码依据与处理 |
| --- | --- |
| `AGENTS.md` | Oracle 11g、模块边界与 PR 规则已更新；保留原规则。 |
| `README.md` | 对照 app 版本、路由、服务及 PR #15/#16；区分 dev 新内容与原 EA zip，修正契约导航和测试范围。 |
| `CHANGELOG.md` | Unreleased 原为空；补录已合并的 Oracle 支持、开发启动器、目标契约和数据库规范。历史发行条目保留。 |
| `backend/README.md` | 对照 core/db、db_types、oracle_setup、dev、迁移及 CI；删除重复的 SQLite/PostgreSQL 新开发指引，更新三表/迁移 head、Oracle 验收和契约切换步骤；旧测试数字标明历史提交。 |
| `frontend/README.md` | 对照 package scripts、Vite 与 dev 启动器；改为 npm ci 和 Oracle 联合启动，保留双终端方式及两套类型生成说明。 |
| `backend/contracts/README.md` | 当前/目标 OpenAPI 区分正确；同步清理后的历史讨论说明。 |
| `backend/contracts/users.md` | 对照 users router/service/schema 和 core/auth，当前用户、假认证和公开服务说明一致。 |
| `backend/contracts/trips.md` | 对照 trips router/service/schema，CRUD、排序、PATCH 和归属说明一致。 |
| `backend/contracts/datasources.md` | 对照 datasources router/service/schema、catalog、registry，配置优先级、密钥与连接测试说明一致。 |
| `backend/contracts/integrations.md` | 对照 registry 及四类 provider，方法、返回结构与 mock 状态一致；补齐天气示例缺失的 schema import。 |
| `backend/contracts/destination.md` | 对照当前 service，固定分数/天气/新闻与不保存说明正确；移除已被 v1 决策取代的提问，澄清旧状态字段与目标规则区别。 |
| `backend/contracts/budget.md` | 对照 service，示例票价、真实合计与 GET 重算说明正确；澄清当前 Python round 与目标 Decimal 舍入差异，历史问题改为目标契约入口。 |
| `backend/contracts/itinerary.md` | 对照 service，固定景点、交通估算和每次重建版本说明正确；历史问题改为目标契约入口。 |
| `backend/contracts/journal.md` | 对照 router/service，补充 ID-only 操作无持久归属链、分享返回 owner DTO 含 notes、无匿名读取/撤销的限制；保留固定 ID 与 xfail 说明。 |
| `backend/contracts/v1/README.md` | 对照 export_target_openapi 及目标 DTO，正确标注业务待实现；链接更新后的存储指南。 |
| `backend/contracts/v1/common.md` | 对照 core/contract_types 和目标 DTO/导出，时间、状态、分页及目标语义保持有效。 |
| `backend/contracts/v1/shared.md` | 对照 trips/users/datasources schemas 和 services，目标快照函数、真实认证等仍未实现，原文已明确。 |
| `backend/contracts/v1/destination.md` | 对照目标 DTO、示例 JSON 和契约测试；分析/天气/比较为目标而非现有路由，保留。 |
| `backend/contracts/v1/budget.md` | 对照目标 DTO、示例 JSON 和契约测试；rooms、Decimal、缺失金额与历史要求保持有效，保留。 |
| `backend/contracts/v1/itinerary.md` | 对照目标 DTO、示例 JSON 和契约测试；版本、锁定、时区与软关联为待实现验收要求，保留。 |
| `backend/contracts/v1/journal.md` | 对照目标 DTO、示例 JSON 和契约测试；私有照片与公开白名单仍是目标，保留。 |
| `backend/contracts/v1/decisions.md` | 决策仍有效；将“数据库草稿需要更新”改为存储实施要求并链接更新指南。 |
| `backend/docs/database-design.md` | 旧草稿落后：relevance 类型、nullable 金额、rooms、版本快照、分享 token/快照、文件清理、迁移编号/CI 状态均需更新；重写为现有三表与目标存储要求，未擅自创建业务表。 |
| `docs/demo-setup.md` | 源码路线原默认 SQLite；改为 dev + Oracle。明确连接测试通过不代表目的地 stub 已使用实时天气。 |
| `docs/releases/v0.1.0-ea.md` | 属于版本历史，不把今天的 Oracle/目标契约能力写回原发布说明；加历史范围说明与当前入口。 |
| `packaging/README.md` | 对照 launcher、spec、build_windows 和 workflow；补充环境变量优先级、Oracle Client 非捆绑依赖及 reset 的本地目录边界。 |
| `packaging/README-FIRST.txt` | 默认 SQLite 发布包操作仍适用；注明 reset 不删除外部数据库，避免新构建配置 Oracle 时误解。 |

## 尚未实现，不应误报为“文档过时”

- 四个业务模块的持久化、真实目录和正式业务算法。
- `get_trip_snapshot_for_user` 等目标公开服务、目标路由及完整归属检查。
- 真实票价/酒店/汇率提供器；目的地 stub 尚未调用真实天气提供器。
- 生产登录、照片文件存储、匿名分享、撤销及公开内容白名单。
- 真实 Oracle 11g CI。现有 CI 包括 SQLite 回归、Ubuntu PostgreSQL 和 Oracle 离线检查；不能代替真实 Oracle 验收。

## 已合并分支清理清单

清理前 GitHub 开放 PR 查询为空。以下远端分支均已通过
`git merge-base --is-ancestor <tip> origin/dev` 核实：全部提交已包含在
审计基线中。删除时使用原 tip 的 lease 校验，若远端新增提交则拒绝删除。
保留 `main`、`dev`、标签及本次修复分支；提交历史仍可从 dev/合并 PR 追溯。

| 远端分支 | 清理前 tip |
| --- | --- |
| `feature/api-contract-design` | `6ec1bbbefc4bd0e9f4f382e7003a5f330b467028` |
| `feature/api-contracts` | `e9796293c52b67ff288927f59edbe9d65a7391df` |
| `feature/database-design-draft` | `97fc101283bacf02d349f3d9ab9505cf8461f01a` |
| `feature/fake-auth` | `ec2f54eeb55cfc0e5eaa6efa68450b77ef425723` |
| `feature/frontend-skeleton` | `f789616e803f1e947c8cbb5ecd74757f72b785f8` |
| `feature/integrations-data-sources` | `3034b7ee41d43c958998e5d7947b52d6650ed349` |
| `feature/oracle-development-policy` | `76504237ae4131ba75c00a5080ae5222febfadd5` |
| `feature/oracle-support` | `cec26446439e83a415645f00a169f94524567efd` |
| `feature/protect-main-rules` | `ac3cbd2fd1e16816c9d7504dee74010adfce0fa3` |
| `feature/release-0.1.0-ea` | `45a9b2d9743afae0c6a0bf4f0b9eef0bd937f5e2` |
| `feature/sync-main-to-dev` | `6766d53b7259fe3aff17ec85cff8cf5ca6ab4f9b` |
| `feature/trips-api` | `0902a41e33ebdac24bde3c1b0c438b04aecd917a` |
| `fix/agents-md-protection-wording` | `715730973f9cc32efb46a250863de6ee62f9e0a7` |
| `fix/sqlite-fk-and-migration-chain` | `1fb766175eb41eda0f7bdf022e6126915f3e18bb` |

本地旧分支 `feature/mysql-support` 和 `feature/oracle-development-policy`
均无未提交改动且 tip 已进入 dev。清理只将其工作区停留在原提交的 detached HEAD，
保留原目录和文件，然后删除本地分支名；不删除工作区、不移动主分支。

## 验证

- 后端回归：445 passed、2 skipped、1 xfailed。两个跳过为未配置的真实数据库测试；原日志 stub 的预期失败保留。
- 前端：30 个测试文件、118 项测试通过；lint 和生产构建通过。
- 当前运行 OpenAPI 与 `app.openapi()` 完全一致；目标 OpenAPI `--check` 通过。
- 两套前端类型重新生成后均无差异。
- 目标契约内 8 个完整 JSON 示例通过对应 Pydantic DTO 校验。
- 全部 27 份 Markdown（含本报告）的本地链接目标存在；`git diff --check` 通过。
- Alembic 恰好一个 head：`0003_datasources_setting`。

本次不连接或修改开发/测试 Oracle schema，不将回归通过视作真实数据库验收。
Backend tests 和 Frontend checks 的 Ubuntu/Windows PR 检查仍须在合并前全部通过。
