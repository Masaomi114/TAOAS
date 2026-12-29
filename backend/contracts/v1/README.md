# TAOAS API 契约 v1

本目录定义 v1 API 的字段、权限、错误码和跨模块接口。
模型与校验位于各模块的 `schemas.py`；业务接口的实施状态见模块文档及 OpenAPI 的
`x-implementation-status` 字段。

## 目录

1. [公共约定](common.md)：权限、缺失值、来源、时间、错误、分页与版本。
2. [共享接口](shared.md)：trips、users、数据源设置与外部服务边界。
3. [M1 目的地](destination.md)、[M2 预算](budget.md)、
   [M3 行程](itinerary.md)、[M4 日志](journal.md)：各模块完整字段与验收规则。
4. [决策记录](decisions.md)：业务规则、技术方案及数据库设计调整。
5. [目标 OpenAPI](openapi.json)：由模块内目标 Pydantic 模型生成的机器可读设计。

`../openapi.json` 继续记录**当前运行应用**；本目录的 `openapi.json` 记录**目标设计**。
二者不能混用。目标操作带有 `x-implementation-status`，导入 API 工具不代表服务已实现。
新增的模型与现有示例模型分开命名，模块实现目标 API 时再切换 router/service。

在 `v1.0.0` 中：M3（行程，`0007`）已按 v1 快照契约上线全部排程、版本增删改与 `/replan` 端点；M2（预算，`0008`–`0009`）已在 `/api/budget/v1/*` 下完成不可变试算快照、分类预算、`Expense Ledger` 账本与换币 `409` 保护持久化；M4（日志，`0004`–`0006`、`0010`–`0012`）已完成日志、WebP 照片、写前核验站点关联、`Travel Moments` 公开社区及单篇/整趟 MYT 相册快照持久化；M1（目的地）已完成多轮咨询、固定日期多地横向对比、目录真实评分及无日期公告过滤。
现有 23 张业务表（`0001`–`0013_itinerary_custom_places`）与各模块存储对齐说明见
[数据库设计指南](../../docs/database-design.md)；后端开发和验收使用 Oracle 11g。

## 业务规则

| 范围 | 规则 |
| --- | --- |
| 地区 | 首版马来西亚；目的地和景点分别由所属模块维护审核目录 |
| 预算 | 交通为全体旅客往返总价；住宿每房每晚 × 房间数 × 晚数；默认一间；不自动换汇 |
| 保存 | 分析与预算保存输入和结果快照；GET 只读已保存结果，无结果 404 |
| 行程 | 生成和有效编辑都生成版本；保留锁定项；锁定项无法适配新日期时 409 |
| 日志 | 每行程一本；重复创建 409；删除旅行时所属业务数据一起失效 |
| 分享 | 匿名随机链接、可撤销、只分享选中条目的创建时快照；私人 notes 永不公开 |
| 照片 | 首版后端私有本地目录；接口控制访问；数据库仅记录存储 key 和元数据 |

## 重新生成与验证

在 `backend/` 执行：

```bash
python scripts/export_target_openapi.py
python scripts/export_target_openapi.py --check
python -m pytest
```

运行应用的导出命令仍是 `python scripts/export_openapi.py`。将来切换运行契约时，
同时导出实际 OpenAPI，并按仓库规则重新生成前端类型、验证 Ubuntu/Windows CI。

前端目录执行 `npm run gen:api:target`，生成 `src/api/target-schema.d.ts`，供实现目标接口时引用。
`npm run gen:api` 仍为运行接口生成 `src/api/schema.d.ts`，两个文件不能混用。

各模型测试位于 `backend/tests/<module>/test_*schemas.py`。
设计文件测试验证目标文件与模型同步、引用完整、公开分享不携带私人模型，
并防止目标路由被误当成已经实现。
