# TAOAS API 契约 v1

状态：**业务决策已由项目发起人确认，接口设计供实现与评审使用。**
本目录描述目标 API；当前应用仍包含示例服务。字段模型和校验已写入各模块
`schemas.py` 的新模型；目标 HTTP 操作尚未全部接入运行应用。

## 阅读顺序与交付边界

1. [公共约定](common.md)：权限、缺失值、来源、时间、错误、分页与版本。
2. [共享接口](shared.md)：trips、users、数据源设置与外部服务边界。
3. [M1 目的地](destination.md)、[M2 预算](budget.md)、
   [M3 行程](itinerary.md)、[M4 日志](journal.md)：各模块完整字段与验收规则。
4. [决策记录](decisions.md)：附件中的问题如何解决，以及数据库草稿需要相应调整的地方。
5. [目标 OpenAPI](openapi.json)：由模块内目标 Pydantic 模型生成的机器可读设计。

`../openapi.json` 继续记录**当前运行应用**；本目录的 `openapi.json` 记录**目标设计**。
二者不能混用。目标操作带有 `x-implementation-status`，导入 API 工具不代表服务已实现。
新增的模型与现有示例模型分开命名，模块实现目标 API 时再切换 router/service。

本次契约工作提供字段、类型、约束、HTTP 行为、跨模块公开函数、示例和契约测试。
尚未交付四个业务模块的持久化、照片存储服务、匿名分享 HTTP 服务或生产登录系统。
没有为这些功能建表或新增迁移。后续实现必须依照仓库规定添加模块内测试和单链迁移。

## 已确认的产品规则

| 范围 | 规则 |
| --- | --- |
| 草稿权限 | 项目发起人授权直接重定草稿契约，具体技术方案由本次设计决定 |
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
