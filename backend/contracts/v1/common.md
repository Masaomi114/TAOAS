# 公共约定

适用于 [v1 目标契约](README.md)。产品选择见 [决策记录](decisions.md)。
除特别写明外，业务字段、成功响应和错误规则都是目标实现必须满足的要求。

## 模块与访问边界

| 所有者 | HTTP 前缀 | 私有表前缀 | 其他模块的读取方式 |
| --- | --- | --- | --- |
| trips | `/api/trips` | `trip_` | HTTP 或 `get_trip_for_user` / `get_trip_snapshot_for_user` |
| users | `/api/users` | `user_` | 鉴权依赖或已公布 service 函数 |
| destination | `/api/destination` | `dest_` | HTTP 或目的地契约中的公开函数 |
| budget | `/api/budget` | `budget_` | HTTP 或预算契约中的公开函数 |
| itinerary | `/api/itinerary` | `itin_` | HTTP 或行程契约中的公开函数 |
| journal | `/api/journal` | `journal_` | HTTP 或日志契约中的公开函数 |
| datasources | `/api/datasources` | `datasource_` | 仅 integrations registry 解析设置 |

禁止导入其他模块的 `models.py`，禁止直接查询其他模块表。可以引用另一个模块的
公开 `schemas.py` 类型。HTTP 和 Python service 使用同一份公开 DTO；Python 调用
不会绕过权限约定。所有跨模块行程读取只通过 `/api/trips` 或它公布的
`get_trip_for_user(session, trip_id, user_id)`；目标业务快照使用同属 trips 的
`get_trip_snapshot_for_user(session, trip_id, user_id)`，返回带目录时区的授权输入。

外部网络访问只通过 `app.integrations`。模块不能自建 HTTP 客户端访问天气、新闻、
路线或价格提供方。现有集成没有票价、酒店和汇率数据源；不能把默认示例价格用于正式估算。
API key 只来自环境变量或集成负责人保存的加密设置；写入字段只写不读，响应和错误不包含密钥。
密钥解析和存储边界见共享接口说明。

## 权限与资源归属

- 业务接口使用 `get_current_user`。未登录 401；不存在和不属于当前用户的资源均 404，
  错误不能暴露另一个用户是否拥有该资源。
- 读取子资源时必须验证整条归属链：当前用户 → trip → 顶层业务资源 → 子资源。
  路径内的 `trip_id`、`analysis_id`、`entry_id` 等必须互相匹配。
- 数据源设置仅集成负责人可管理；普通用户 403。
- `/health`、各模块 `/ping` 和持有效分享凭证的匿名读取除外。
- 已移除 `FAKE_AUTH`：每次启动补建团队账号和 demo 账号；所有页面都需要登录，任何人都可以注册账号。
  v1 沿用 `get_current_user` 身份边界，不新增或假装实现登录、注册和令牌签发。

## 字段、缺失与来源

JSON 使用 snake_case。日期 `YYYY-MM-DD`；ID 是正整数，景点公开 ID 是稳定字符串。
JSON 金额保持有限 number；内部计算用十进制，展示层负责固定两位小数。
可省略与可为 `null` 是两个不同属性，以模块模型为准。

外部值缺失时必须同时返回 `null` 和 `unavailable`，不能用 0、空字符串或示例值补齐。
分组缺失字段可以使用明确命名的组状态；逐字段状态命名去掉单位，例如
`travel_time_from_previous_min` 配 `travel_time_status`。
`not_applicable` 仅用于确实无此项的情形，例如每日首项没有“从上一景点出发”的路线。
它不代表数据查询失败。

```json
{
  "amount": null,
  "amount_status": "unavailable",
  "is_estimate": true,
  "source": null,
  "retrieved_at": null
}
```

上例表示尚无可用报价的估算项；`is_estimate: true` 不表示数值存在，客户端以
`amount_status` 判断可用性。若存在估算值，必须为 true 并给出来源和获取时间。
用户输入金额使用 `source: "user_input"`、`is_estimate: false`。
来源不得暗示 mock/stub 是实时外部数据。新闻的来源时间使用 `published_at`。
查询成功但结果为空与查询失败必须可区分，例如 `news=[]` 配 available/unavailable。

## 时间、快照与版本

审计、来源、创建、获取和发布时间必须是带时区的 UTC ISO 8601 时间，推荐以 `Z` 结尾。
新契约的 `UtcDatetime` 拒绝无时区时间和非 UTC 偏移。
行程的 `day` 和 `HH:MM:SS` 是目的地当地日期与时间，必须搭配 IANA `timezone`。
马来西亚目录使用 `Asia/Kuala_Lumpur` 或 `Asia/Kuching`；不是把 time 字段当作 UTC。
首版单目的地、单时区、活动不跨午夜。

每次分析、预算和行程版本保留输入快照、计算/算法版本及当时来源。
`TripInputSnapshot` 由 trips 模块定义，不含 user_id 等不必要的账户信息。
行程更新后旧结果保持原样；提供 `is_stale` 的响应由快照相关输入与当前 trip 比较得出，不能静默重算。
具体比较字段见各模块。读取历史时不能用最新外部数据覆盖当时的快照。

版本分配、保存新版本和切换当前版本必须在同一事务内完成。
有 `expected_version` 的写操作先检查版本；不符 409，整个请求不生效。
一个请求失败不得保存半份结果。GET 没有创建资源的副作用。
同步 POST 在保存成功后才返回成功；v1 不引入异步任务和 202 轮询协议。

## 分页

新增列表统一 `limit=20`，范围 1..100；`cursor` 是可省略的不透明字符串。
响应统一 `{items, next_cursor, has_more}`；没有后续页时 `next_cursor=null, has_more=false`。
不允许 `has_more=true` 却没有 cursor。

分析/预算按时间降序，再按资源 ID 降序；行程版本按 version 降序。
游标绑定用户、trip、筛选条件、排序和第一页的快照上界，不能跨资源复用。
错误、篡改或与查询不匹配的 cursor 返回 422，不包含其他用户信息。
翻页期间新增结果不进入本次分页序列，重新开始分页才会看到。
列表为空返回 200 空页；“latest/current”单资源不存在返回 404。
现有 `GET /api/trips` 的数组响应保持原有形状，不被强行改成分页对象。

## HTTP 与错误

| 状态 | 使用场景 | 响应形状 |
| --- | --- | --- |
| 200 | 读取、计算型 POST、PATCH | 对应模块响应 DTO |
| 201 | 创建日志、条目、照片、分享 | 对应模块响应 DTO |
| 204 | 删除或撤销成功 | 无响应体 |
| 401 | 身份不可用 | `{"detail":"Not authenticated"}`，具体消息沿用鉴权实现 |
| 403 | 已认证但缺少管理权限 | `{"detail":"..."}` |
| 404 | 资源不存在或不归用户 | `{"detail":"... not found"}` |
| 409 | 重复单例资源、版本竞争、无法保留锁定项 | `{"detail":"..."}`，模块规定具体文案 |
| 413 | 上传过大 | `{"detail":"Photo exceeds upload size limit"}` |
| 415 | 不支持或无法识别的图片 | `{"detail":"Unsupported image type"}` |
| 422 | 请求字段、组合、cursor 等校验失败 | FastAPI 的 `{"detail":[{"loc":[],"msg":"...","type":"..."}]}` |

保持 FastAPI 的既有错误形状，不额外套一层自定义 envelope。
不在错误里回显 API key、完整分享 token 或上传的私有路径。
外部服务失败不是输入 422，也不能直接转换成假数据；可返回部分成功快照并明确 unavailable。
数据库等内部写入失败返回 5xx，不能给出“已保存”的响应。

## 生命周期与测试

删除 trip 后，顶层业务记录和所属子记录失效；数据库外键通过表名连接，禁止借此跨模块查询。
数据库 CASCADE 只处理记录，照片物理文件由 journal 负责清理。
日志对行程项是软关联，活动失效不删除日志。分享撤销和 trip 删除必须同时阻断公开图片读取。

每个模块实现时要测试：未登录、跨用户、跨父资源 ID、合法和非法输入、缺失外部数据、
来源时间、历史不变、并发冲突、失败请求无部分写入，以及模块文档列出的业务验收点。
模型契约测试通过不等于持久化和 HTTP 权限已经实现。
