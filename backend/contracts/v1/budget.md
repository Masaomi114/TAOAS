# M2 预算 API 目标契约

状态：目标估算、分类预算和费用账本已在兼容前缀 `/api/budget/v1` 下实现；
原有运行时接口暂时保留。运行 OpenAPI 与目标契约分别维护。请求、响应和校验模型
定义于 `app/budget/schemas.py`。

## 业务规则

| 范围 | 规则 |
| --- | --- |
| 接口 | 使用原有目标路径；金额可空；未保存估算时 GET 返回 404；响应类型为 `BudgetEstimateSnapshot` |
| 计价 | `transport_price` 为全员往返总价；住宿按每房每晚计算，`rooms` 默认 1；首版不换汇 |
| 交通方式 | 仅在提供交通总价时可省略方式，否则必须传入；不默认使用 bus |
| 历史 | POST 保存输入和结果快照；GET 只读已保存结果；行程修改不改写历史估算 |

本文范围只包括往返交通和住宿；`total` 不包含餐饮、门票、购物和保险，前端应显示
“交通与住宿合计”，避免当作所有旅行支出。

## 已实现的兼容 API 扩展

以下接口位于 `/api/budget/v1`，在旧接口完成协调迁移之前用于本地模块开发：

| 方法及路径 | 用途 |
| --- | --- |
| `POST /api/budget/v1/{trip_id}/plan` | 保存成人、未成年人及交通/住宿/其他预算。 |
| `GET /api/budget/v1/{trip_id}/plan` | 读取分类预算。 |
| `POST /api/budget/v1/{trip_id}/expenses` | 添加收入或支出并关联日期、旅客姓名。 |
| `GET /api/budget/v1/{trip_id}/expenses` | 读取账本。 |
| `PATCH /api/budget/v1/{trip_id}/expenses/{expense_id}` | 编辑本行程账目的金额、说明、日期和旅客。 |
| `DELETE /api/budget/v1/{trip_id}/expenses/{expense_id}` | 删除本行程账目。 |
| `GET /api/budget/v1/{trip_id}/summary` | 汇总收入、支出、分类支出和剩余预算。 |

分类预算可输入总额或成人均摊金额。两者的换算只计入成人；剩余预算可以为负值，
用来表示超支。账目归属和修改权限仍以 trips 公共服务核验过的 trip 为界；旅客姓名
只是账目标签，不建立独立账号。
账目必须有交易日期；用户未提供时，服务使用请求接收时的 UTC 日期，并按交易日期
从新到旧显示。模块3通过 `ItineraryExpenseInput` 也可以传入本地交通或活动的交易日期。

目前没有交通票价、酒店或民宿提供器。未输入的价格以 unavailable 返回，不能用路线
时长或示例票价替代。真实推荐选项与选择后自动记账需要在 `app.integrations` 接入
相应提供器后完成。

## 所有权与访问控制

- `/api/budget` 只管理预算估算；共享行程资料只由 `/api/trips` 提供。
- 除 `GET /api/budget/ping` 外均使用 `Depends(get_current_user)`。未登录返回
  401，不能因为传入某个 `trip_id` 就访问结果。
- 路由先通过 trips 公开服务检查归属。目标 POST 使用已发布的
  `app.trips.service.get_trip_snapshot_for_user(session, trip_id, user_id)` 获取包含已解析
  timezone 的统一输入快照。既有
  历史读取和账本使用 `get_trip_for_user(session, trip_id, user_id)` 核验归属。
  行程不存在或不属于当前用户均返回 404 `{"detail":"Trip not found"}`。
- 估算详情必须同时匹配已授权的 `trip_id` 和 `estimate_id`。不能通过遍历估算 ID
  读取其他行程或用户的快照。
- `budget_` 表为模块私有，其他模块不能导入 `app.budget.models` 或查询其表。
  所有外部报价只能通过 `app.integrations` 获取，不能直接请求第三方接口。
- 现有 integrations 只有天气、地理编码、新闻、路线和语言模型，**没有交通票价、酒店价格
  或汇率提供器**。路线时长不是票价。真实价格提供器未接入且用户未输入价格时，
  按 unavailable 返回，不能用 Stub 固定价补全。

## HTTP 接口全表

下表描述 v1 契约路径的行为。当前持久化接口使用 `/api/budget/v1` 前缀，
保留原 POST `/estimate` 和 GET `/{trip_id}` 的旧版响应模型。

| 方法及路径 | 请求 | 成功响应 | 失败情形 |
| --- | --- | --- | --- |
| `GET /api/budget/ping` | 无，公开 | 200 `PingResponse` | 无业务数据查询 |
| `POST /api/budget/estimate` | `EstimateSnapshotRequest` | 200 `BudgetEstimateSnapshot`，保存一条新估算 | 401、行程 404、币种冲突 409、输入 422 |
| `GET /api/budget/{trip_id}` | 无 | 200 `BudgetEstimateSnapshot`，最新已保存估算 | 401、行程 404、尚无估算 404 |
| `GET /api/budget/{trip_id}/estimates` | `limit`、`cursor` 查询参数 | 200 `BudgetEstimatePage`；无历史时 `items: []` | 401、行程 404、分页参数 422 |
| `GET /api/budget/{trip_id}/estimates/{estimate_id}` | 无 | 200 `BudgetEstimateSnapshot`，指定历史估算 | 401、行程或估算 404、非法 ID 422 |

GET 不触发外部报价，不生成默认结果，也不改写估算。最新记录按
`estimated_at DESC, estimate_id DESC` 选取，后者解决同一时间戳的排序歧义。
POST 即使只获得部分报价，也保存并返回可解释的部分结果，外部服务不可用时不能判断
“预算充足”。相同请求再次 POST 仍创建新的估算，不暗含幂等保证。

## 通用字段约定

- 文中的 number 是有限 JSON 数字，拒绝 NaN、Infinity；不输出金额字符串。
- 主键和 `trip_id` 是大于 0 的 integer。时间戳使用带时区的 UTC ISO 8601，
  例如 `2026-11-09T02:00:00Z`；旅行日期使用 `YYYY-MM-DD`。
- 字段存在但未知与字段省略不同。响应中的可空字段仍返回键及 `null`。
- 目标字段在 `app/budget/schemas.py` 的独立类型中定义，并导出目标 OpenAPI；
  持久化行为由 HTTP 和数据库测试验证。

### `PingResponse`

保留现有 `{module: "budget", status: "ok"}`，两字段均为必填、不可空字符串。

### `EstimateSnapshotRequest`（目标请求，独立于运行中的 `EstimateRequest`）

| 字段 | 类型、默认值及可空性 | 约束和含义 |
| --- | --- | --- |
| `trip_id` | integer，必填，不可空 | 已授权的行程 ID |
| `transport_mode` | `"car" \| "bus" \| "train" \| "flight" \| "ferry" \| null`，可省略，默认 null | 保留既有枚举；价格未知时必须显式提供方式，不默认使用 bus |
| `transport_price` | number 或 null，可省略，默认 null | 非负；用户输入的全部旅客往返交通总价，不再乘人数或方向数 |
| `accommodation_price_per_night` | number 或 null，可省略，默认 null | 非负；每房每晚，币种为行程币种 |
| `rooms` | integer，可省略，默认 1，不可空 | 大于等于 1；不从人数推算房间数，不假定所有旅客可共享一间 |
| `expected_currency` | string（3 位大写字母）或 null，可省略，默认 null | 可选防过期校验字段；传入时须与当前行程币种一致，不一致返回 409；省略或 null 时沿用兼容行为，不写入 `BudgetInputSnapshot` |

`transport_price` 和 `accommodation_price_per_night` 的 0 是明确输入的零费用，
不能用真假值判断而丢弃。`null`/省略表示没有输入价格，需要提供器报价；不能表示免费。
即使提供器存在，也必须优先采用用户明确输入的价格。

如果 `transport_price` 与 `transport_mode` 都为 null，返回 422；
如果有 `transport_price`，方式可以未知，响应和快照中保留 null，不补默认交通方式。
所有用户输入价格都明确使用行程币种，不额外接收一个可能矛盾的请求币种。

### `BudgetEstimateSnapshot`（目标响应，独立于运行中的 `BudgetEstimate`）

| 字段 | 类型及可空性 | 含义 |
| --- | --- | --- |
| `estimate_id` | integer，不可空 | 新增，保存记录的稳定 ID |
| `trip_id` | integer，不可空 | 原字段，所属行程 |
| `currency` | string，不可空，3 位大写字母 | 原字段，估算时行程币种快照，不是读取时的新币种；目标约束只验证代码形状，不等于可提供该币种报价 |
| `budget` | number，不可空，非负 | 原字段，估算当时的预算，等于 `input_snapshot.trip.budget` 四舍五入到两位后的值 |
| `transport` | `BudgetTransportSnapshot`，不可空 | 原字段，交通费用及证据 |
| `accommodation` | `BudgetAccommodationSnapshot`，不可空 | 原字段，住宿费用及证据 |
| `total` | number 或 null | 原字段，目标类型可空；交通与住宿合计 |
| `total_status` | `"available" \| "unavailable"`，不可空 | 新增，与 total 同层 |
| `difference` | number 或 null | 原字段，目标类型可空；`budget - total` |
| `difference_status` | `"available" \| "unavailable"`，不可空 | 新增，与 difference 同层 |
| `over_budget` | boolean 或 null | 原字段，目标类型可空；`total > budget`，未知时不能返回 false |
| `over_budget_status` | `"available" \| "unavailable"`，不可空 | 新增，与 over_budget 同层 |
| `is_estimate` | boolean，不可空 | 新增，至少一个费用走估算途径时为 true；包括尚未取得的提供器报价 |
| `estimated_at` | UTC datetime，不可空 | 原字段，估算的输入快照及计算时间，读取时保持不变 |
| `input_snapshot` | `BudgetInputSnapshot`，不可空 | 新增，完整解释历史计算所需输入 |
| `calculation_version` | string，不可空 | 新增，如 `"budget-v1"`；区分未来公式变更 |

这里沿用易理解的既有字段名，但模型独立；nullable 和新字段不写入运行中的
`BudgetEstimate`。住宿位置复用既有 `Location`，其字段不变。
目标类型与运行 OpenAPI 分开导出，前端实现目标功能时使用相应生成类型及 unavailable 展示。

### `BudgetTransportSnapshot`

| 字段 | 类型及可空性 | 含义 |
| --- | --- | --- |
| `amount` | number 或 null，非负 | 原字段，目标类型可空；全员往返总额 |
| `amount_status` | `"available" \| "unavailable"`，不可空 | 新增，`amount == null` 当且仅当 unavailable |
| `is_estimate` | boolean，不可空 | 原字段；用户直接输入总价时 false，其余报价途径 true |
| `source` | 非空 string 或 null，键必填 | 原字段；有金额时必须为 `"user_input"` 或真实提供器标识；未知来源可显式 null，不得省略键 |
| `retrieved_at` | UTC datetime 或 null，键必填 | 新增；有金额时必有时间，用户输入用接收时间；未知获取/尝试时间显式 null |
| `details` | string，不可空 | 原字段，解释计费和未知原因，不放 API key |

提供器单价必须根据其明确的计价单位转换为往返总额，并记录转换解释；
汽车按车辆、票价按旅客计费，不能统一套用“单价×人数×2”。没有所需人数/车辆
或报价范围信息时，费用 unavailable。

### `BudgetAccommodationSnapshot`

| 字段 | 类型及可空性 | 含义 |
| --- | --- | --- |
| `amount` | number 或 null，非负 | 原字段，目标类型可空；每房每晚×rooms×nights |
| `amount_status` | `"available" \| "unavailable"`，不可空 | 新增，与 amount 一致 |
| `nights` | integer，不可空，非负 | 原字段，`end_date - start_date` 天数 |
| `rooms` | integer，不可空，大于等于 1 | 新增，估算请求的房间数 |
| `price_per_night` | number 或 null，非负 | 新增，估算使用的每房每晚单价；价格未知或无需住宿时可为 null |
| `price_per_night_status` | `"available" \| "unavailable"`，不可空 | 新增，与 price_per_night 一致 |
| `is_estimate` | boolean，不可空 | 原字段；用户提供单价或确定无住宿需求时 false，否则 true |
| `source` | 非空 string 或 null，键必填 | 原字段；有金额时必有用户输入、实际提供器或同日行程规则来源；来源未知显式 null |
| `retrieved_at` | UTC datetime 或 null，键必填 | 新增；有金额时必有价格获取/输入快照时间；时间未知显式 null |
| `location` | `Location` 或 null | 原字段；住宿位置未知时为 null |
| `location_status` | `"available" \| "unavailable"`，不可空 | 原字段，location 为 null 当且仅当 unavailable |

`Location` 保留不可空的 `name: string`、`lat: number [-90,90]`、
`lng: number [-180,180]`。有价格但没有酒店位置是合法状态：amount available，
location unavailable。酒店名称与坐标不足以构成完整位置时 location 为 null。

### `BudgetInputSnapshot`

所有字段均在每次 POST 计算开始时从 trips 公开的 `get_trip_snapshot_for_user()`
返回值和估算请求复制，之后不可变。预算模块不自行解析目的地时区。
这是一份数据副本，不是其他模块表的引用，也不授予任何跨表读取权限。

| 字段 | 类型及可空性 | 来源 |
| --- | --- | --- |
| `trip` | `app.trips.schemas.TripInputSnapshot`，不可空 | 全组统一的公开行程输入快照，见下文；不得包含用户私有字段 |
| `transport_mode` | 上述交通枚举或 null | 估算请求；不默认使用 bus |
| `transport_price` | number 或 null，非负 | 用户原始输入；不能用提供器结果回填 |
| `accommodation_price_per_night` | number 或 null，非负 | 用户原始输入；不能用提供器结果回填 |
| `rooms` | integer，不可空，大于等于 1 | 请求值或默认 1 |

`trip` 的必填字段为 `id`、`origin`、`destination`、`start_date`、`end_date`、
`travellers`、`budget`、`currency`、`interests`、`request_text`、`timezone` 和
`updated_at`。只有 `request_text` 可空；时区为 `Asia/Kuala_Lumpur` 或 `Asia/Kuching`，
代表已从马来西亚目的地目录解析的时区；updated_at 为 UTC。没有 `user_id` 或
`password_hash`。顶层 trip_id 必须等于 trip.id、currency 必须等于 trip.currency。

行程的预算、人数、日期、目的地或币种修改后，历史结果保持原样；用户再次 POST
才能生成新估算。GET 不将历史 `budget` 替换为当前行程预算，也不混合新旧币种。

## 可用性、价格来源与计算规则

1. 对每个可空费用/派生字段，`value is null` 当且仅当其同层 `_status` 为
   `"unavailable"`；available 可以是 0，不能反过来把 0 当未知。
2. 交通与住宿均 available 时，`total = transport.amount + accommodation.amount`，
   `difference = budget - total`，`over_budget = total > budget`。恰好等于预算时为 false。
3. 任一必需费用 unavailable 时，三项派生值全部为 null，对应三个 status 全部
   unavailable。不能把部分费用当 total，也不能将 over_budget 设为 false。
4. `nights == 0` 时，住宿 amount 为 0、amount_status 为 available、
   is_estimate 为 false；它是由日期确定的不需要住宿，不需要价格提供器成功。
   若没有用户单价，price_per_night 仍为 null/status unavailable；source 用
   `"trip_dates"`，时间取快照时间。用户明确输入单价时保留该输入及其 available 状态，
   source 用 `"user_input"`。`trip_dates` 只能证明住宿总额为 0，不能证明某个每晚单价；
   此来源要求 nights 为 0 且 price_per_night 必须为 null。
5. 用户价格来源 `"user_input"`，`is_estimate: false`。从提供器取得的价格仍是
   `is_estimate: true`，并包含真实 source 和 retrieved_at。不可用时来源写明尝试的
   提供器；完全未配置时 source 为 `"unconfigured"`，details 说明缺少报价来源。
   source 与 retrieved_at 必须成对：均已知或均为 null，两个键始终存在。
6. 首版不换汇。外部价币种与快照 currency 不一致、币种缺失或计价单位不明时，
   对应费用 unavailable；不能直接将其他币种价格贴上行程币种。现有 currency string
   运行接口保留现有接受范围，目标快照要求三位大写币种代码。
   首版目的地范围为马来西亚，不能因此把
   所有外部价格或既有行程币种改成 MYR。
7. 内部使用 `Decimal(str(value))`，以 `ROUND_HALF_UP` 保留两位。对用户单价先量化，
   再乘整数 rooms/nights；交通总价先量化，再计算 total 和 difference。JSON 仍输出
   number（可显示为 180 或 180.0），固定两位是界面格式要求，不保证 JSON 文本尾零。
8. 外部价格未知是部分数据结果，正常返回 200，不等同于请求无效或整个 API 500。
   捕获 integrations 的 `ExternalServiceError` 后转换为上述 unavailable；意外程序错误
   应按内部错误处理，不能统一转换为提供器缺失。

### 缺少一项费用的完整结果示例

这是新资源方案的**示意 JSON**，不是当前运行结果。交通票价没有配置来源，
用户住宿单价是每房每晚 180、2 房、4 晚；住宿已知不能推断总预算是否足够。

```json
{
  "estimate_id": 12,
  "trip_id": 7,
  "currency": "MYR",
  "budget": 2000,
  "transport": {
    "amount": null,
    "amount_status": "unavailable",
    "is_estimate": true,
    "source": "unconfigured",
    "retrieved_at": "2026-11-09T02:00:00Z",
    "details": "No bus fare provider is configured; no user total was supplied."
  },
  "accommodation": {
    "amount": 1440,
    "amount_status": "available",
    "nights": 4,
    "rooms": 2,
    "price_per_night": 180,
    "price_per_night_status": "available",
    "is_estimate": false,
    "source": "user_input",
    "retrieved_at": "2026-11-09T02:00:00Z",
    "location": null,
    "location_status": "unavailable"
  },
  "total": null,
  "total_status": "unavailable",
  "difference": null,
  "difference_status": "unavailable",
  "over_budget": null,
  "over_budget_status": "unavailable",
  "is_estimate": true,
  "estimated_at": "2026-11-09T02:00:00Z",
  "input_snapshot": {
    "trip": {
      "id": 7,
      "origin": "Kuala Lumpur",
      "destination": "Penang",
      "start_date": "2026-12-01",
      "end_date": "2026-12-05",
      "travellers": 3,
      "budget": 2000,
      "currency": "MYR",
      "interests": ["nature"],
      "request_text": null,
      "timezone": "Asia/Kuala_Lumpur",
      "updated_at": "2026-11-09T01:30:00Z"
    },
    "transport_mode": "bus",
    "transport_price": null,
    "accommodation_price_per_night": 180,
    "rooms": 2
  },
  "calculation_version": "budget-v1"
}
```

## 历史分页与错误

`BudgetEstimatePage` 的响应字段：

| 字段 | 类型及可空性 | 约定 |
| --- | --- | --- |
| `items` | `list[BudgetEstimateSnapshot]`，不可空 | 当前页记录，最新在前；没有记录时空数组 |
| `next_cursor` | string 或 null | 下一页的不透明游标，无后续页时 null |
| `has_more` | boolean，不可空 | 与 next_cursor 一致；存在后续页时 true，否则 false |

`limit` 默认 20，范围 1–100。`cursor` 可省略，格式错误、属于另一行程或不受支持
的游标返回 422。游标绑定行程及排序位置；授权仍在每次请求执行，不把游标当作权限。
第一页冻结 `(estimated_at, estimate_id)` 分页上界，之后游标同时携带该上界与
最后返回项的位置。同时间戳用 estimate_id 稳定分页，并发新建估算不会插入当前
遍历；刷新第一页才会看到新增结果，不会导致旧页中的记录重复出现。
记录在请求间被删除时不保证保留历史视图；删除所属行程后所有读取均返回行程 404。

| 状态码 | 响应约定 |
| --- | --- |
| 401 | 由现有认证依赖返回；不自创另一种登录协议 |
| 404 | `{"detail":"Trip not found"}`，不存在或未授权的行程 |
| 404 | `{"detail":"Budget estimate not found"}`，已授权行程无估算或指定估算不属于该行程 |
| 409 | `{"detail":"Trip currency changed. Reload the trip before saving."}`，`expected_currency` 与当前行程币种不一致 |
| 422 | FastAPI 验证错误结构 `{"detail":[{"loc":[...],"msg":"...","type":"..."}]}`；字段定位到 body/path/query |

错误不暴露 API key、数据库表名或他人记录是否存在。没有外部报价不是 404；
404 表示没有保存过估算，保存过的部分结果照常返回 200。

## 跨模块公开 Python 服务

当前公开服务保留 `get_latest_estimate(session: Session, trip: TripRead) -> BudgetEstimate`
供旧版调用者使用。v1 历史读取通过 `get_saved_estimate(session, trip, estimate_id=None)`
实现，接收已授权的 TripRead 并返回 BudgetEstimateSnapshot。行程当前内容不会改写快照。

```python
from sqlmodel import Session
from app.budget.schemas import BudgetEstimateSnapshot
from app.trips.schemas import TripInputSnapshot

def get_latest_estimate(session: Session, trip: TripInputSnapshot) -> BudgetEstimateSnapshot:
    """读取已授权行程最新保存结果；无记录抛出 BudgetEstimateNotFoundError。"""

def get_estimate(
    session: Session, trip: TripInputSnapshot, estimate_id: int
) -> BudgetEstimateSnapshot:
    """读取该行程指定结果；缺失或不属于该行程抛出 BudgetEstimateNotFoundError。"""
```

目标 `BudgetEstimateNotFoundError` 定义在 `app.budget.service`，继承 `LookupError`，
表示该已授权 trip 中不存在目标估算。HTTP 路由将其映射为上述估算 404；
跨模块调用者可捕获并显示“尚未生成预算”，不得触发自动估算。
异常没有携带另一行程/用户的资料。

历史调用者必须首先通过 `get_trip_for_user()` 获取属于当前用户的
`TripRead`，不能自行构造一个只含 ID 的对象绕过检查。返回值为 DTO，
不返回 ORM 实例。传入的 trip
用于授权范围，不用其当前预算/币种改写历史快照。无估算时抛具名异常，不能改为
返回 None 或重新计算，从而让调用方遗漏“尚未生成”状态。

## 当前本地推荐接口

本地实现另提供独立的 `POST /api/budget/v1/recommendations/transport` 和
`POST /api/budget/v1/recommendations/accommodation`。它们通过 `app.integrations`
中的报价接口查询。当前没有配置机票、火车或住宿报价服务，因此返回空列表、
`unavailable` 状态、`unconfigured` 来源和检索时间，不会生成示例价格。

交通请求支持 `price_asc`、`price_desc`、`departure_earliest`、
`departure_latest`、`return_earliest`、`return_latest`；住宿请求支持
`price_asc`、`price_desc`、`rating_highest`、`rating_lowest`。旧值 `price`、
`departure` 和 `rating` 为兼容别名。排序时没有对应值的选项排在最后。交通选项可提供
去程 `departure_time` / `arrival_time` 和返程 `return_departure_time` /
`return_arrival_time`；后两项无数据时返回 null 及 `unavailable` 状态。

预算页的行程信息卡通过公共 `PATCH /api/trips/{trip_id}` 更新出发地、目的地和日期，
用户输入出发日与行程天数后，返程日按含首尾日规则计算为
`start_date + duration - 1 day`。预算模块直接创建行程时通过公共
`POST /api/trips`，随后保存成人/未成年人数量和分类预算；旅行目标不在这里重复输入，
只展示或保留共享行程里由现有流程提供的数据。

Module 3 可调用 `app.budget.service.record_itinerary_expense(session, trip_id,
user_id, data)` 记录本地交通、门票或活动费用。此公开函数会检查行程所有权，
1000 字符为用户正文输入上限，系统来源前缀 `[Module 3] ` 在输入校验通过后添加，
因此持久化与读取结果的 `description` 可以长于 1000 字符；编辑账目时若未修改备注，
PATCH 请求可省略 `description`。调用方不得导入预算模块的 ORM 模型或直接操作预算表。

## 业务实现的验收场景

schema 校验测试位于 `backend/tests/budget/test_budget_snapshot_schemas.py`；它不访问数据库，
验证金额、快照、状态、来源和 UTC 等不变量。以下场景还需在 HTTP 和持久化实现中验证。

1. 未登录访问全部业务接口返回 401；ping 公开。其他用户的行程、估算、历史和游标
   不能获得内容；跨 trip 的 estimate_id 返回 404。
2. 交通 240、每房每晚 180、1 房、4 晚、预算 1500：total 960、difference 540、
   over_budget false。2 房时住宿 1440，不按旅客数再乘一次；用户价格 is_estimate false。
3. total 等于 budget 时 over_budget false；超预算时 difference 为负数。
4. 显式输入 0 保留为 available 0；同日旅行无报价也有 available 的住宿 0，
   不把未知每晚价格造为 0；交通未知则 total/difference/over_budget 仍全为 null。
5. 外部失败、异币种和未配置提供器分别保留原因与来源时间；任一成本缺失时，
   所有派生值/status 配对正确，不能返回部分合计或 false 比较结论。
6. 小数边界（例如 1.005、2.675）按 Decimal HALF_UP 得到 1.01、2.68；
   不出现二进制浮点累计造成的分差。拒绝负金额、非有限金额、rooms 为 0/null，
   拒绝未知 mode；无 mode 且无总价返回 422。
7. 从 POST 响应提取 estimate_id 后，GET 最新及指定历史返回同一快照；再次 POST
   产生新 ID。修改行程预算、日期、人数和币种后，旧估算完整不变，新估算使用新输入。
8. 未 POST 时，目标 GET 最新估算返回 404，历史列表返回空页。
   schema 验证与持久化行为测试分开维护。
9. 分页同时间戳仍稳定，limit 边界和非法 cursor 返回 422；不暴露其他 trip 的记录。
10. 通过 integrations 注入报价替身测试用户输入优先和失败路径，不访问真实网络；
    删除行程后读取结果为 404，不导入其他模块 models 或跨模块直接查表。

## 币种与迁移

分类预算和账目保存写入时的行程币种。编辑账目保留原币种。
`expected_currency` 是保存估算快照、创建账目和保存计划时的可选防过期字段，币种不一致返回 409；省略或传 `null` 的旧客户端保持原有行为，不受该币种变更检查保护。
汇总只包含当前行程币种，`excluded_entry_count` 表示未纳入的记录数。
预算币种不匹配或未知时，余额和推荐预算比较返回 unavailable。
迁移 `0009_budget_currency` 对历史记录保留空币种，响应提供
`currency_status: unavailable`。重新保存分类预算可确认当前币种，历史账目仍保留未知状态。
