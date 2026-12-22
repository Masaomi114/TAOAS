# 共享接口与集成边界：目标契约 v1

本文定义 trips、users、datasources 和 integrations 的共享接口。v1 使用马来西亚目的地目录、结果快照、历史版本和可撤销日志分享。当前运行接口见 [`../openapi.json`](../openapi.json)；目标 OpenAPI 单独维护，实施状态见各模块说明。

所有 trip 数据只通过 `/api/trips` 或下文公布的 trips service 函数取得。模块不得直接查询其他模块的数据表，也不得导入其他模块的 `models.py`。

## 1. 行程资料：trips

### 1.1 接口

所有接口要求当前登录用户。归属由认证上下文决定，客户端不能指定 `user_id`。不存在或属于其他用户的 trip 均返回 `404 {"detail":"Trip not found"}`。

| 方法与路径 | 请求 | 成功响应 | 错误 |
| --- | --- | --- | --- |
| `POST /api/trips` | `TripContractCreate` | `201 TripContractRead` | 401、422 |
| `GET /api/trips` | 无 | `200 list[TripContractRead]`，按 `id` 升序 | 401 |
| `GET /api/trips/{trip_id}` | 正整数路径参数 | `200 TripContractRead` | 401、404 |
| `PATCH /api/trips/{trip_id}` | `TripContractUpdate` | `200 TripContractRead` | 401、404、422 |
| `DELETE /api/trips/{trip_id}` | 正整数路径参数 | `204`，无响应体 | 401、404 |
| `GET /api/trips/ping` | 无 | `200 {"module":"trips","status":"ok"}` | 无需登录 |

不增加 `/api/destination/trips`、`/api/budget/trips` 等用于修改共享旅行资料的入口。模块结果接口中的 `trip_id` 仅用于关联结果及授权检查。

### 1.2 字段

目标模型均定义在 `app/trips/schemas.py`。日期格式为 `YYYY-MM-DD`；UTC 时间戳为 RFC 3339，使用 `Z` 或 `+00:00`。日期是目的地日历日期，不转换为 UTC 日期。

| 字段 | JSON 类型 | 创建请求 | 读取响应 | 约束与含义 |
| --- | --- | --- | --- | --- |
| `id` | integer | 不接收 | 必填 | 正整数，由服务端生成 |
| `user_id` | integer | 不接收 | 必填 | 正整数，当前用户；不进入结果输入快照 |
| `origin` | string | 必填 | 必填 | 去除首尾空白后非空 |
| `destination` | string | 必填 | 必填 | 去除首尾空白后非空；共享行程接口不限制目的地名单，具体模块在执行自身功能时校验支持范围 |
| `start_date` | string/date | 必填 | 必填 | 旅行第一天，包含当天 |
| `end_date` | string/date | 必填 | 必填 | 不早于 `start_date`，包含当天 |
| `travellers` | integer | 可省略，默认 `1` | 必填 | 至少 1 人 |
| `budget` | number | 必填 | 必填 | 有限值、非负，整次旅行的团队预算 |
| `currency` | string | 可省略，默认 `MYR` | 必填 | 三位大写货币代码，格式 `^[A-Z]{3}$`；服务验证是否支持该代码；不静默换汇 |
| `interests` | array[string] | 可省略，默认 `[]` | 必填 | 每项去除首尾空白后非空 |
| `request_text` | string 或 null | 可省略，默认 `null` | 必填，可为 null | 原始自由文字需求 |
| `timezone` | string 或 null | 可省略或为 null | 必填，不为 null | 可用值为 `Asia/Kuala_Lumpur` 或 `Asia/Kuching`；创建或更新时不根据目的地名单拒绝行程，也不强制改写用户提供的时区 |
| `created_at` | string/date-time | 不接收 | 必填 | UTC；不进入结果输入快照 |
| `updated_at` | string/date-time | 不接收 | 必填 | UTC；保存结果时记录该值用于过期判断 |

当前 DTO 校验货币代码格式；完整 ISO 4217 代码及目的地目录归属检查属于目标 service 验收项。不能把格式校验等同于已存在对应币种价格源。

`TripContractUpdate` 接收创建请求字段的任意子集。省略字段表示保持原值；只有 `request_text` 可以显式设为 `null`。`timezone: null`、`budget: null` 等返回 422。只更新一个日期时，要在 service 中用另一个已存日期检查整个区间。目的地目录和目的地对应时区由各业务模块按其功能需求负责，不属于共享 trips 创建或更新接口的校验范围。

用户请求的预算与金额继续作为 JSON number 传输；金额运算在业务实现中使用 Decimal 和统一舍入，展示时保留两位小数。响应 `1500` 和 `1500.00` 在 JSON 数值含义上相同。

### 1.3 输入快照

`TripInputSnapshot` 是由业务模块保存的不可变输入 DTO，字段为：

```text
id, origin, destination, start_date, end_date, travellers,
budget, currency, interests, request_text, timezone, updated_at
```

这些字段全部必填；仅 `request_text` 可为 `null`。不包含 `user_id`、`created_at`、邮箱或认证信息。模型拒绝额外字段，防止误将账号或数据库字段复制进业务结果。

生成结果前先检查 trip 归属，再保存当时的输入；之后更新 trip 不得回写旧分析、旧预算或历史行程版本。提供 `is_stale` 的目标结果中，该字段由当前旅行输入与保存的输入比较得出。读取历史记录不得用当前预算、当前目的地或当前外部景点信息替换旧输入。

当前公开服务入口保持：

```python
get_trip_for_user(
    session: Session,
    trip_id: int,
    user_id: int,
) -> TripRead | None
```

它返回公开旅行资料，trip 不存在或不属于用户时返回 `None`。其当前返回 DTO `TripRead` 没有 `timezone`，不能直接作为完整目标快照使用。

目标 v1 新增统一快照入口：

```python
get_trip_snapshot_for_user(
    session: Session,
    trip_id: int,
    user_id: int,
) -> TripInputSnapshot | None
```

该函数由 trips 模块实现归属检查和公开字段投影，找不到或不属于用户时返回 `None`。各模块从该入口取得完整快照，不自行查询 `trip_plan` 或读取 users 表。该 service 已在 `app.trips.service` 实现（同模块另发布 `is_supported_destination(destination)` 供各业务模块共用 95 个马来西亚目的地名称目录）。共享 `/api/trips` 创建/修改不因某个业务模块的目的地目录而拒绝行程；业务模块在执行自身分析时负责校验其支持的目的地。

### 1.4 更新与删除的影响

修改 trip 会使输入不同的旧结果成为过期结果，但保留其历史意义。重新生成行程时，如果已锁定活动无法放入修改后的旅行日期，生成接口返回 409，不静默删除锁定活动。

删除 trip 时删除其模块私有结果，并使所有相关日志分享链接和照片访问失效。各模块顶层表通过 `trip_plan.id` 的级联删除及文件清理流程完成清理；模块只能操作自身数据表。删除文件失败不得恢复分享访问，文件清理可以重试。数据库和文件生命周期纳入后续实施验收。

## 2. 用户身份：users

用户模块拥有 `user_account` 表，发布本人资料接口及登录/注册/退出基础设施接口（见 `../users.md`）。

| 方法与路径 | 请求 | 成功响应 | 错误 |
| --- | --- | --- | --- |
| `GET /api/users/me` | 无 | `200 UserRead` | 401 |

`UserRead` 定义在 `app/users/schemas.py`，字段为 `id: integer`、`name: string`、`email: string`、`created_at: date-time`。不得返回 `password_hash`、认证 token 或数据库连接信息。

公开 service 函数（完整签名见 `../users.md`）：

```python
get_user(session: Session, user_id: int) -> UserRead | None
ensure_builtin_accounts(session: Session) -> None
ensure_test_user(session: Session) -> None
```

`get_user` 用于取得公开账号资料；后两者仅由应用启动与集成负责人脚本（如 `seed_demo.py`）使用，用于补建缺失的团队账号与固定演示账号（ID 1），绝不覆盖已有不同账号的数据。

登录由 `POST /api/users/login` 完成（签名的 HttpOnly cookie，密码以加盐 PBKDF2 哈希保存），`POST /api/users/logout` 退出；未登录时 `/api/users/me` 返回 401。`POST /api/users/register` 注册新账号（只检查邮箱格式，不发验证邮件，注册后直接登录，不是管理员）。已移除 `FAKE_AUTH`：每次启动补建团队账号和 demo 账号 `test@taoas.local`（密码 123456），没有任何跳过登录的方式。数据库内角色表尚未引入，管理员由 `ADMIN_EMAILS` 配置。目标 OpenAPI 从运行应用继承上述基础设施路由：`/login`、`/register`、`/logout` 标记 `x-authentication: public`，受保护业务路由统一标记 `x-authentication: get_current_user`。

## 3. 数据源设置：datasources

数据源设置属于集成负责人基础设施。所有接口使用 `require_admin`：未登录返回 401，不属于 `ADMIN_EMAILS` 的普通登录用户返回 403。业务模块不能修改数据源设置来绕过集成负责人配置。

| 方法与路径 | 请求 | 成功响应 | 错误 |
| --- | --- | --- | --- |
| `GET /api/datasources` | 无 | `200 list[DataSourceRead]` | 403 |
| `PATCH /api/datasources/{service_name}` | `DataSourceUpdate` | `200 DataSourceRead` | 400、403、404、422 |
| `POST /api/datasources/{service_name}/test` | 无 | `200 ConnectionTestResult` | 403、404 |

`service` 取 `weather | geocoding | news | routes`。所有请求、响应字段继续采用 `app/datasources/schemas.py`，详见 [现有完整字段表](../datasources.md)。不得增加票价、酒店或汇率服务名称并声称已有实现。

配置解析优先级为：已保存的加密设置 → 环境变量 → 默认 mock。每次请求通过 registry 取得当前 provider；设置变更清除相应缓存。无法使用的 provider 会返回可读警告并降级到明确标注的 mock；它不是生产真实来源。

`DataSourceUpdate` 只接受 `provider`、只写 `api_key` 和 `clear_api_key`。省略字段保持不变；空 key、同时提供 key 与清除、未实现 provider、选择缺 key 的 provider、删除当前 provider 必需的 key 均返回 422。

密钥只来自环境变量或集成负责人保存的加密设置。保存 key 需要有效 `SETTINGS_ENCRYPTION_KEY`；缺失时返回 400。响应最多包含是否已设置和末四位提示，不返回原 key；422 错误也不得回显提交的 key。解密失败保留 `api_key_set: true`，将 hint 设为 null 并给出说明，不能崩溃或回显密文。

连接测试失败仍为 `200 {"ok": false, ...}`，它表示测试执行成功而供应商连接失败；不能把外部失败错误包装成成功数据。`sample_summary` 只是脱敏说明。

唯一公开解析函数：

```python
resolve_setting(session: Session, service: str) -> ResolvedSetting
```

它仅供 `app.integrations.registry` 使用；业务模块调用下文 registry，不直接取得解密 key。

## 4. 外部服务：integrations

集成层只有 Python 接口，不是新增 HTTP API。业务模块只能从自己 `service.py` 中调用集成层，不能自行使用 httpx、requests 或外部 SDK 访问天气、新闻、路线等服务。

| 取得 provider | 调用方法 | 返回 |
| --- | --- | --- |
| `get_weather_provider(session)` | `get_forecast(lat, lng, start_date, end_date)` / `get_climate_normals(...)` | `list[DailyWeather]` / `list[DailyClimateNormal]` |
| `get_geocoding_provider(session)` | `geocode(place_name)` | `GeocodingResult` 或 `None` |
| `get_news_provider(session)` | `search(location, from_date, to_date)` | `list[NewsArticle]` |
| `get_route_provider(session)` | `get_route(origin_lat, origin_lng, dest_lat, dest_lng, mode)` | `RouteResult` |
| `get_language_provider()` | `complete(messages, response_format, temperature, max_tokens)` | `str`（模型回复文本） |

provider 工厂位于 `app.integrations.registry`；类型、异常和缓存的现有完整契约见 [integrations.md](../integrations.md)。每次请求重新取得 provider，不将其存为全局常驻对象。

目标业务响应在序列化时要明确补齐集成数据语义：

- 缺失值为 `null`，使用相邻的 `<field>_status: "unavailable"`；不得填 0 或默认好天气。集成层的聚合状态在适配到目标业务字段时需要拆成对应字段的状态。
- 来源和采集/发布时间与数据一起保存。外部请求失败时，记录尝试的来源和时间；从未取得值的元数据可为空，不能伪造供应商时间。
- 估算包含 `is_estimate: true` 和来源。路线估算、mock、人工目录均必须如实区分。新闻的 `verified` 只表示出版方通过来源审核，不表示文章事实已独立核验。
- 查询成功但没有新闻是 `news: []` 且状态可用；查询失败是 `news: []` 且状态不可用。
- 超出天气预报范围的日期仍返回当天记录，数值与状态明确不可用。不能用一天天气当作整个旅行期间都有天气数据。
- 捕获 `ExternalServiceError` 并形成业务不可用结果；不能把外部失败变为伪造的有效分数或价格。

目前没有真实交通票价、酒店价格和汇率 provider。目标预算只接受用户已知金额或可追溯的真实报价；没有来源时返回不可用。默认固定示例价格只属于当前示例服务，不是目标正式预算契约的隐含 fallback。

## 5. 跨模块发布清单与验收

| 发布模块 | 消费方 | 允许取得的数据 |
| --- | --- | --- |
| trips | destination、budget、itinerary、journal | 已授权的公开旅行资料和输入快照所需字段 |
| users | 认证基础设施、集成脚本 | `UserRead`；测试用户初始化仅限开发 |
| destination | itinerary | 已保存目的地分析摘要与逐日天气，见 [destination](destination.md) |
| budget | itinerary | 最新已保存预算快照，见 [budget](budget.md) |
| itinerary | journal | 当前或历史活动软关联状态，见 [itinerary](itinerary.md) |
| datasources | integrations.registry | 当前设置；密钥不流向业务模块 |

契约交接验收至少包括：

1. trip 归属检查覆盖 GET、PATCH、DELETE 和所有模块结果读取；他人 trip 返回统一 404。
2. 创建请求不能伪造 owner；输入快照不包含账号字段；JSON 金额仍为 number。
3. 日历日期保持当地含义，时间戳要求 UTC aware，马来西亚目的地可以解析半岛或东马时区。
4. PATCH 区分省略与显式 null，单日期修改结合已存值验证，旧快照不被 trip 更新重算。
5. 外部数据的空结果、请求失败和 mock 来源均可区分；密钥不会进入业务响应、日志或错误。
6. 删除 trip 后，其公开分享和照片访问失效；模块之间没有直接模型导入或跨表查询。

`tests/trips/test_target_schemas.py` 已验证目标 DTO 的金额、日期、时区、字段权限和 PATCH 语义。归属、目录解析、数据库级联和生产认证需要各负责人的实现及接口测试，不能仅凭 DTO 测试认为已经完成。
