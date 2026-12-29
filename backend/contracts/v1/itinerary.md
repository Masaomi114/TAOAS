# M3 行程规划 API 契约 v1

> 状态：全部端点与公开函数已实现（含版本列表、历史版本读取和 `resolve_item_reference`）。
> 实现说明见[现有契约](../itinerary.md)。
> 目标模型定义于 `app/itinerary/schemas.py`，由独立目标 OpenAPI 导出。

## 1. 范围与规则

M3 负责景点目录、日程生成、手动调整、版本历史、路线时间与冲突提示。
行程主体只从 `/api/trips` 或 trips 公布的 service 获取。
景点由 M3 拥有，不通过导入其他模块的 `models.py` 获取数据。
本文不规定表的物理结构。

| 决策 | v1 规则 |
| --- | --- |
| 保存结果 | generate、有效 PATCH、新增活动（POST items）和删除活动（DELETE items）都保存完整不可变快照；旧版本保留；`change_kind` 标明该版本由哪种操作产生 |
| GET 行为 | 只读已保存结果；从未生成返回 404，不隐式生成或调用收费服务 |
| 版本 | 首版为 1；每次有效生成或编辑递增；请求必须携带 expected_version |
| 锁定活动 | 重新生成保留锁定项；无法同时满足锁定条件时原子地返回 409 |
| 地区 | 仅马来西亚；单目的地、单时区；由目的地目录（州、直辖区及城市/海岛别名）解析 Asia/Kuala_Lumpur 或 Asia/Kuching |
| 景点来源 | 槟城采用 M3 人工维护的 100 处目录；其他州和直辖区结合 `CURATED_ATTRACTIONS_BY_REGION` 人工精选补充与离线脚本从 OpenStreetMap（ODbL）和 Wikidata（CC0）生成并标注“pending verification”的目录（见第 5 节第 8 条）；运行时不调用外部景点服务 |
| PATCH 显式 null | day/start_time/locked 为 null 视为不修改，保持既有输入语义 |
| 每日活动阈值 | 超过 4 项提示 too_many_activities，不自动删除活动；仅当请求显式 `overflow: "unschedule"` 时，生成器把放不下的低优先级选择列入 `unscheduled`（见第 5 节第 6 条） |
| 只修改 day | 保留开始时间和游览时长，不自动挑选空档；返回重新计算的冲突 |
| 重复景点选择 | 同一 generate 请求重复 attraction_id 返回 422，不自动解释为重复游览；POST items 新增当前版已有的景点返回 409 |
| 手动新增/删除 | 新增的活动自动锁定；当天超过 4 项照常保存并返回 conflicts；锁定活动也可删除；删除的景点不进入 `unscheduled` |

`ItinerarySnapshot` 定义目标响应，与当前示例服务使用的 `Itinerary` 分开。
目标接口保留原有字段名称和 JSON 类型，并增加来源、输入快照、估算和并发约束。

## 2. 鉴权与数据边界

- 除 ping 外，所有 HTTP 路径使用 `Depends(get_current_user)`。
- 先用 `get_trip_for_user(session, trip_id, current_user.id)` 验证所有权；
  所有目标业务读写通过目标公开函数 `get_trip_snapshot_for_user(session, trip_id, current_user.id)`
  获取带已解析时区的完整 `TripInputSnapshot`，
  再访问本模块数据。不存在与不属于当前用户的 trip 均返回 404 `Trip not found`。
- 当前开发鉴权与未来真实登录共用现有依赖，不在本契约中增加登录接口或假设 JWT 已存在。
- 景点目录查询也携带 `trip_id`：按授权后的 trip.destination 过滤，
  不接受前端提供 owner、任意外部 URL 或别的模块表名。
- 外部路线、地理信息及未来 places 查询只走 `app.integrations`，不在模块中直接请求第三方 API。
- journal 只能调用本文公布的 service 函数解析软关联；不能读取 itinerary 表。
- 删除 trip 后其本模块快照不可再读取；日志软关联的保存和清理由 journal 的契约决定。

## 3. HTTP 端点

所有路径均以 `/api/itinerary` 开头。表内 401 表示未认证，404 同时用于隐藏其他用户的数据。

| 方法与路径 | 输入 | 成功响应 | 其他响应 |
| --- | --- | --- | --- |
| `GET /ping` | 无 | 200 `PingResponse` | 公共可用性检查，不访问外部服务 |
| `GET /attractions`（新增） | `trip_id`、可选 `limit/cursor` | 200 `AttractionPage` | 401、404 trip、422 query/cursor |
| `POST /generate` | `GenerateSnapshotRequest` | 200 `ItinerarySnapshot` | 401、404 trip、409 版本或锁定冲突（含异地锁定站）、422 输入/景点不属于目录 |
| `POST /{trip_id}/replan`（新增） | `ReplanSnapshotRequest` | 200 `ItinerarySnapshot` | 401、404 trip/行程、409 版本冲突/trip 时间戳过期/应释放不兼容锁集合不匹配、422 输入/景点不属于目录 |
| `GET /{trip_id}` | 正整数路径 ID | 200 `ItinerarySnapshot`，当前已保存版 | 401、404 trip、404 未生成 |
| `PATCH /{trip_id}/items/{item_id}` | `ItemSnapshotUpdate` | 200 `ItinerarySnapshot`，编辑后的当前版 | 401、404 trip/行程/当前活动、409 版本冲突、422 日期或时间非法 |
| `POST /{trip_id}/items`（新增） | `ItemSnapshotCreate` | 200 `ItinerarySnapshot`，新增活动后的当前版 | 401、404 trip/行程、409 版本冲突/trip 已变更/景点已在行程中、422 景点不在目录/日期或时间非法 |
| `DELETE /{trip_id}/items/{item_id}`（新增） | query `expected_version >= 1`（必填） | 200 `ItinerarySnapshot`，删除活动后的当前版 | 401、404 trip/行程/当前活动、409 版本冲突/trip 已变更、422 缺少 expected_version |
| `PUT /{trip_id}/schedule`（新增） | `ScheduleSaveRequest` | 200 `ItinerarySnapshot`，拖拽重排或批量微调后的当前版（`change_kind="schedule_updated"`） | 401、404 trip/行程、409 版本冲突/trip 已变更/官方目录景点重复、422 日期或时间非法 |
| `GET /{trip_id}/custom-places`（新增） | 路径 `trip_id` | 200 `list[CustomPlaceRead]` | 401、404 trip |
| `POST /{trip_id}/custom-places`（新增） | `CustomPlaceCreate` | 201 `CustomPlaceRead` | 401、404 trip、422 字段校验 |
| `POST /{trip_id}/custom-places/geocode`（新增） | `CustomPlaceGeocodeRequest` | 200 `CustomPlaceGeocodeResponse`（未匹配或异常时诚实返回 `coordinates_status="unavailable"`） | 401、404 trip、422 字段校验 |
| `PATCH /{trip_id}/custom-places/{place_id}`（新增） | `CustomPlaceUpdate` | 200 `CustomPlaceMutationResponse`（含同步后的当前日程快照） | 401、404 trip/自定义地点、409 版本冲突、422 字段校验 |
| `DELETE /{trip_id}/custom-places/{place_id}`（新增） | 路径 `trip_id/place_id` | 204 | 401、404 trip/自定义地点 |
| `GET /{trip_id}/versions`（新增） | 可选 `limit/cursor` | 200 `ItineraryVersionPage` | 401、404 trip、422 query/cursor；尚未生成时返回空页 |
| `GET /{trip_id}/versions/{version}`（新增） | `version >= 1` | 200 `ItinerarySnapshot`，指定历史快照 | 401、404 trip/版本、422 路径参数 |

`POST /generate` 保留现有 200，不改为 201。新静态路由 `/attractions` 应在整数 trip 路由前注册。
不存在独立的“读取任意用户活动”HTTP 接口；日志使用经过 trip 授权的公开 service。

### 分页

- `limit: int = 20`，范围 1..100。`cursor: str | null = null`，不透明。
- 响应统一为 `{items, next_cursor, has_more}`。
- `has_more: false` 时 `next_cursor` 必须为 null；true 时必须为非空字符串。
- 版本按 version 降序；景点按稳定的 `(name, attraction_id)` 顺序，名称比较规则由目录固定。
- 初页冻结排序上界和查询上下文，后续 cursor 带回该上界；并发新增不挤入正在遍历的结果。
  景点目录若允许改名，应保存该次目录查询的排序快照或目录修订号，避免分页重复或遗漏。
- cursor 必须绑定 trip、查询条件及首次上界，校验内容完整性；不得把另一 trip 的 cursor 用于当前查询。
  无效、篡改或不匹配的 cursor 返回 422，不返回内部 SQL、表名或未授权信息。
- cursor 不是鉴权凭据；每一页重新执行 trip 所有权检查。

## 4. 类型与字段

下列字段描述独立 v1 目标 DTO。所有模型位于本模块 schemas.py；
共享输入类型 TripInputSnapshot 位于 trips.schemas，UTC 原语位于 core.contract_types。

- `Date`：ISO `YYYY-MM-DD`。
- `Time`：不含时区的目的地当地 `HH:MM:SS`；不接受带 UTC 偏移的 time。
- `UTCDateTime`：带时区的 ISO 8601 datetime，响应统一输出 UTC，例如 `2026-12-01T01:00:00Z`。
- `PositiveID`：正的 JSON integer；不使用位置序号充当全局 ID。
- `FiniteNumber`：JSON number，排除 NaN 和 Infinity。
- 所有 list 使用 JSON array；响应中的 list 非 null，允许空数组的地方另有说明。
- “默认”用于未提供字段的情况；null 是否允许单独列出，不能混淆两者。

### 4.1 PingResponse

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| module | literal `"itinerary"` | 否；默认同值 | 保留现有返回值 |
| status | literal `"ok"` | 否；默认同值 | 仅表示 router 可用 |

### 4.2 GenerateSnapshotRequest / SnapshotAttractionChoice

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| trip_id | integer | 否；必填 | trip 身份与所有权由服务验证 |
| attractions | `list[SnapshotAttractionChoice]` | 否；必填 | 可传 `[]` 让服务选择；非空时按用户选择生成 |
| expected_version | integer | 否；必填 | >=0；0 表示调用者期待尚无当前版 |
| preserve_locked | literal true | 否；默认 true | 必须保留当前版锁定项；false 返回 422，用户须先 PATCH 解锁 |
| day_start_time | Time | 否；默认 `09:00:00` | 可选新增字段；生成器每天最早安排的当地时间 |
| day_end_time | Time | 否；默认 `18:00:00` | 可选新增字段；必须晚于 day_start_time，否则 422 |
| travel_mode | enum string | 否；默认 `driving` | 可选新增字段；driving / walking / cycling / transit；路线提供方不支持的方式返回 unavailable 交通时间 |
| overflow | enum string | 否；默认 `keep` | 可选新增字段；`keep`：全部安排并返回 conflicts（原行为）；`unschedule`：放不下的低优先级选择列入 `unscheduled`；其他值 422 |

四个可选新增字段同样保存在 `ItineraryGenerationInput` 中，便于复现该版本的生成条件。

`SnapshotAttractionChoice`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| attraction_id | string | 否；必填 | 非空；来源于目录 API，保留字符串类型 |
| user_priority | integer | 是；默认 null | 1=high，2=medium，3=low；null/省略由服务决定 |

所选 ID 必须属于 trip 目的地的有效目录，未知 ID 返回 422，不能合成名称、坐标或营业时间。
同一请求重复同一个 attraction_id 返回 422。若以后产品要求重复游览，
应另加 occurrence 标识，不能凭重复 ID 猜测用户意图。

### 4.3 ItemSnapshotUpdate

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| day | Date | 是；默认 null | 非 null 时必须在当前 trip 的日期范围内 |
| start_time | Time | 是；默认 null | 非 null 时保持游览时长；不得产生跨午夜或零/负时长活动 |
| locked | boolean | 是；默认 null | true 只限制生成器；主人仍可显式编辑 |
| expected_version | integer | 否；必填 | >=1；必须匹配当前版 |

原有 `day/start_time/locked` 显式 null 与省略均视为不修改。
保留此语义以减少调用方迁移，不对这些字段收紧 null。
仅携带有效 `expected_version` 而不修改业务字段，或业务值与原记录完全一致时，返回当前版，不制造空版本。
`{}` 缺少必填版本号，返回 422；版本号不匹配仍返回 409。
不能通过 PATCH 写 `end_time`、`item_id`、`trip_id`、来源或版本；结束时间由服务计算。
只改 day 不自动改变 start_time。

### 4.3a ItemSnapshotCreate（新增）

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| expected_version | integer | 否；必填 | >=1；必须匹配当前版 |
| attraction_id | string | 否；必填 | 非空；必须属于 trip 目的地目录，否则 422（loc `body.attraction_id`）；已在当前版时 409 `Attraction is already in the itinerary` |
| day | Date | 是；默认 null | 非 null 时必须在 trip 日期内；null 表示由服务挑选最合适的一天 |
| start_time | Time | 是；默认 null | 需要同时给出 day，否则 422；不得跨午夜；null 表示由服务在当天找空档 |
| user_priority | integer | 是；默认 null | 1=high，2=medium，3=low；null 由服务按兴趣决定 |

没有 start_time 时，服务在生成时的每日窗口和已知营业时间内找空档；找不到空档时放在最空闲那天最后一项之后，
并通过 conflicts 提示，不拒绝请求。新增活动 `locked=true`，获得新的逻辑 ID；
若该景点在起始版本的 `unscheduled` 中，则从新版本的 `unscheduled` 移除。

`DELETE /{trip_id}/items/{item_id}?expected_version=N` 删除当前版的一个活动（含锁定活动），保存为新版本。
被删除的逻辑 ID 不再复用，journal 解析为 historical。删除的景点不会被加入 `unscheduled`。
与 PATCH 相同，trip 输入已变更时返回 409 `Trip changed; regenerate the itinerary before editing`。

### 4.4 OpeningHoursSnapshot / AttractionSnapshot

`OpeningHoursSnapshot`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| open_time | Time | 否；必填 | 当地营业开始时间 |
| close_time | Time | 否；必填 | 同日营业结束时间 |

本模型只表示可以可信确定的同日营业窗口。复杂分段、每周例外或跨午夜营业在首版不能准确表达时，
返回 `opening_hours: null`、`opening_hours_status: "unavailable"`，不简化为虚构的全天营业。

`AttractionSnapshot`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| attraction_id | string | 否；必填 | 非空、稳定的目录 ID；不是承诺与物理表主键同类型 |
| name | string | 否；必填 | 景点真实名称；不得用输入目的地拼出未验证景点 |
| type | enum string | 否；必填 | cultural / historical / natural / protected_area / wildlife / market / other |
| lat | FiniteNumber | 否；必填 | -90..90 |
| lng | FiniteNumber | 否；必填 | -180..180 |
| opening_hours | OpeningHoursSnapshot | 是；必填 | unavailable 时必须 null |
| opening_hours_status | enum string | 否；必填 | available / unavailable；必须与 opening_hours 一致 |
| visit_duration_min | integer | 否；必填 | >0；典型游览时长 |
| source | string | 否；必填 | 可追踪的目录/外部来源，不能写成“真实 API”掩饰示例数据 |
| retrieved_at | UTCDateTime | 否；必填 | 该来源信息的采集或目录核验时间 |
| visit_duration_estimate | DurationEstimate | 否；必填 | 估算的典型时长须标记来源；minutes 等于 visit_duration_min |

既有 lat/lng 不能直接改成 nullable；无法得到可信坐标的景点不进入可排程目录。
未来确需返回无坐标候选，另增候选类型，或经团队批准升级类型。
所有目标景点快照必须填写 source/retrieved_at。旧 DTO 可暂缺这些字段，
但不能因此省略目标模型的来源。

### 4.5 DurationEstimate / ItineraryItemSnapshot

新增 `DurationEstimate` 放在本模块 `schemas.py`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| minutes | integer | 否；必填 | >=0；游览时长场景另要求 >0 |
| is_estimate | literal true | 否；默认 true | 明确为估算值 |
| source | string | 否；必填 | 非空，名称明确；人工目录或距离算法也必须如实注明 |
| retrieved_at | UTCDateTime | 否；必填 | 采集/计算该估算的时间 |

`ItineraryItemSnapshot`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| item_id | integer | 否；必填 | 全局唯一稳定逻辑 ID，规则见第 6 节 |
| attraction | AttractionSnapshot | 否；必填 | 本版本采用的景点信息快照 |
| start_time | Time | 否；必填 | 当地开始时间 |
| end_time | Time | 否；必填 | 同日结束时间且严格晚于开始 |
| travel_time_from_previous_min | integer | 是；必填 | >=0；首项和无法估算时为 null |
| travel_time_status | enum string | 否；必填 | available / unavailable / not_applicable |
| travel_time_source | string | 是；必填 | available 时非空；其他状态为 null |
| priority | enum string | 否；必填 | high / medium / low |
| locked | boolean | 否；必填 | 是否被生成器固定 |
| reminders | list[string] | 否；必填 | 可空；historical/protected_area/wildlife 必须有相应负责任旅行提醒 |
| travel_time_estimate | DurationEstimate | 是；必填 | available 时填充，minutes 与旧分钟字段一致；其他状态 null |
| reminder_notes | list[ReminderNote] | 否；默认 `[]` | 可选新增字段；非空时与 reminders 文本逐条相同、顺序相同，并给出每条的来源 |

`ReminderNote`（可选新增类型）：`text`（非空 string）与 `source`（非空 string）。
来源为 M3 按景点类型给出的负责任旅行建议，或该事实所依据的 OpenStreetMap 标签（例如 `fee=no`、`wheelchair=limited`）。
只使用景点实际带有的标签；没有标签不会产生提醒，也不编写数据中没有的具体景点事实。每个活动最多 5 条。

三种交通状态：

| 情况 | travel_time_status | 分钟 | source / estimate |
| --- | --- | --- | --- |
| 当天首项 | not_applicable | null | 均 null |
| 获得可信路线估算 | available | >=0 | 均非 null，estimate.is_estimate=true |
| 无路线、未知模式、供应商失败 | unavailable | null | 均 null；不得用 0 假装无需旅行 |

保留旧平铺分钟、来源和状态，新增结构提供明确的 `is_estimate` 与时间戳。
服务从同一个值构造两种表达，禁止两处数字或来源不一致。
外部提供者异常不导致整份行程失败：相关路线返回 unavailable，其他活动照常返回。
不自动用直线距离替换失败路线并称为真实路线；若以后提供独立的距离估算模式，
必须显式命名算法、标记估算并向用户说明其用途。

### 4.6 ItineraryDaySnapshot / Conflict

`ItineraryDaySnapshot`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| date | Date | 否；必填 | 按本版本的 trip 日期快照解释 |
| items | list[ItineraryItemSnapshot] | 否；必填 | 可空；按 `(start_time, item_id)` 升序 |

`Conflict`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| type | enum string | 否；必填 | overlap / insufficient_travel_time / too_many_activities / outside_opening_hours / outside_day_window |
| item_ids | list[integer] | 否；必填 | 必须指向当前响应的活动 |
| message | string | 否；必填 | 可读解释，不包含 API 密钥或内部数据库信息 |

- overlap 检查同一天所有重叠区间，不能仅比较相邻开始时间而漏掉跨越多个短活动的长活动。
- insufficient_travel_time 只检查当天相邻活动之间已知的路线时间。
- outside_opening_hours 只依据已知营业窗口判断。
- outside_day_window：活动早于 generation_input.day_start_time 开始或晚于 day_end_time 结束（例如 overflow 为 keep 时放不下而接在当天最后的景点，或被用户移到晚上的景点）。只提醒，不自动移动。
- too_many_activities 暂沿用每天 >4 项；这是提醒，不强制删掉用户活动。
- 缺失营业/路线信息不产生“正常”结论，也不生成对应冲突；仍由值旁的 unavailable 状态提示未知。
- 提醒与冲突由已保存快照在读取时确定性计算，不以当前外部数据改写历史版本。

### 4.7 TripInputSnapshot / ItineraryGenerationInput / ItinerarySnapshot

共享 `TripInputSnapshot` 定义于 `app.trips.schemas`，通过 trips 的公开 service 获取，
不是跨模块读表的许可。所有字段均必填，只有 request_text 的值可为 null：

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| id | PositiveID | 所属 trip |
| origin / destination | string | 非空，生成时采用的地点 |
| start_date / end_date | Date | end_date >= start_date |
| travellers | integer | >=1 |
| budget | FiniteNumber | >=0；生成时预算 |
| currency | string | 3 位大写 ISO 币种形状；M3 不自行换汇 |
| interests | list[string] | 可空 |
| request_text | string 或 null | 原始需求 |
| timezone | enum string | Asia/Kuala_Lumpur / Asia/Kuching，由目的地目录解析 |
| updated_at | UTCDateTime | 生成时获取的 trip 更新时间 |

`ItineraryGenerationInput` 保存原始生成输入，含必填 attractions、默认 true 的
preserve_locked 以及 day_start_time/day_end_time/travel_mode，类型、重复 ID 规则同 GenerateSnapshotRequest；
不包含 trip_id/expected_version。
PATCH 新版本沿用最初该日程的生成输入，活动快照记录编辑结果。

`ItinerarySnapshot`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| trip_id | PositiveID | 否；必填 | 等于 input_snapshot.id |
| version | integer | 否；必填 | >=1；每次有效修改严格递增 |
| days | list[ItineraryDaySnapshot] | 否；必填 | 从输入 start_date 到 end_date，每天恰好一项，按日升序 |
| conflicts | list[Conflict] | 否；必填 | 无冲突时 []；引用本版活动 ID |
| generated_at | UTCDateTime | 否；必填 | 本版本生成/编辑提交时间，不因 GET 改变 |
| timezone | enum string | 否；必填 | Asia/Kuala_Lumpur / Asia/Kuching；等于 input_snapshot.timezone |
| input_snapshot | TripInputSnapshot | 否；必填 | 该版本采用的完整 trip 输入 |
| generation_input | ItineraryGenerationInput | 否；必填 | 原始景点选择和锁定保留规则 |
| is_stale | boolean | 否；必填 | 当前 trip.updated_at 与 input_snapshot.updated_at 不同时为 true |
| unscheduled | list[UnscheduledAttraction] | 否；默认 `[]` | 可选新增字段；仅 `overflow: "unschedule"` 时可能非空；景点不重复，且不在本版 days 中 |
| change_kind | enum string | 否；默认 `generated` | 可选新增字段；`generated`（POST generate）/ `item_updated`（PATCH）/ `item_added`（POST items）/ `item_removed`（DELETE items） |

`UnscheduledAttraction`（可选新增类型）：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| attraction | AttractionSnapshot | 否；必填 | 用户选择但未安排的目录景点 |
| priority | enum string | 否；必填 | high / medium / low，按生成时决定的优先级 |
| reason | enum string | 否；必填 | `no_room`：每日窗口、已知营业时间和每日 4 项上限内都没有空档 |
| message | string | 否；必填 | 给旅行者的说明 |

GET 当前版返回当时已保存的日期快照；用户修改 trip 日期不会自动重排活动。
`is_stale` 是读取时派生的状态，不重写历史内容；用户可明确重新生成以采用新 trip。
PATCH 前若 trip 输入已变更，返回 409
`Trip changed; regenerate the itinerary before editing`，
避免在不同日期快照间隐式搬运活动。

### 4.8 分页与版本摘要

新增 `ItineraryVersionSummary`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| trip_id | integer | 否；必填 | 授权 trip |
| version | integer | 否；必填 | >=1 |
| generated_at | UTCDateTime | 否；必填 | 该版提交时间 |
| is_current | boolean | 否；必填 | 返回此页时是否为当前版；全 trip 至多一版为 true |
| change_kind | enum string | 否；默认 `generated` | 可选新增字段；含义同 ItinerarySnapshot.change_kind |

新增 `AttractionPage` / `ItineraryVersionPage`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| items | list[AttractionSnapshot] / list[ItineraryVersionSummary] | 否；必填 | 可空；长度不超过 limit |
| next_cursor | string | 是；必填 | 无下一页时 null |
| has_more | boolean | 否；必填 | 与 next_cursor 一致 |

### 4.9 ItemReference（供 journal 调用）

新增类型定义于 `app.itinerary.schemas`：

| 字段 | 类型 | nullable / 默认 | 约束 |
| --- | --- | --- | --- |
| item_id | integer | 是；必填 | unlinked 时 null；其他状态保留请求的逻辑 ID |
| version | integer | 是；必填 | current/historical 时对应版本号；missing/unlinked 时 null |
| day | Date | 是；必填 | current/historical 时该版本的日期；missing/unlinked 时 null |
| status | enum string | 否；必填 | current / historical / missing / unlinked |

查找先限制为授权 trip。当前版存在则 current；否则取包含该逻辑 ID 的最高历史版，
返回 historical；不存在或 ID 实际属于其他 trip 均返回 missing；输入 null 返回 unlinked。
本状态描述软关联，不是外部值可用性，不使用 available/unavailable 代替。
无论状态如何，journal 都保留已存的日志与关联 ID，不级联删除日志，也不把 ID 改成别的活动。

## 5. 时间和生成规则

1. 每份 trip 只采用一个目的地时区，仅支持马来西亚。由目录解析
   `Asia/Kuala_Lumpur` 或 `Asia/Kuching`，沙巴和砂拉越采用后者；
   不根据客户端电脑时区猜目的地时区，也不假设两者因当前偏移相同即可互换。
2. 日期和 Time 表达该时区的墙上时间；UTCDateTime 表达真实时刻。不能把当天 09:00 存成“09:00 UTC”。
3. 首版活动必须在同一当地日内，结束时间严格晚于开始且时长等于 visit_duration_min。
   23:30 加 120 分钟返回 422，不得截成 23:59 或缩短时长。
4. 马来西亚当前没有夏令时；全球、多目的地、多时区、跨午夜行程不在本 v1 支持范围。
5. 空 attractions 请求只能从有效目录选择；目录无可用景点时返回 200 的空日程和正确日期，
   不制造景点或坐标。界面可据空 items 告知暂无可排程景点。
6. 生成按 priority、营业窗口、已知路线和锁定项合理排程；未知路线/营业信息不等于零交通或全天营业。
   当请求包含超过可行日程容量的活动时，不自动丢弃选择；默认（`overflow: "keep"`）保留并返回 conflicts。
   只有请求显式传 `overflow: "unschedule"` 时，生成器才在每日窗口、已知营业时间和每日 4 项上限内
   按优先级从高到低安排，放不下的用户选择以 `unscheduled` 列出（不静默丢弃，锁定项始终保留）；
   服务自动挑选的景点放不下时不列出。PATCH 和 DELETE items 不重新排程，沿用起始版本的 `unscheduled`。
7. 生成器不能依赖旧示例的 Penang 坐标来服务其他目的地；示例数据只能在明确的测试/演示模式使用，来源必须如实标注。
8. 目的地目录：trip.destination 取第一个逗号前的部分（小写、合并空格）查表。州和直辖区（含英文/马来文名）对应整个地区；
   城市、海岛和高原对应所在州内以其中心为圆心、给定半径内的景点，附近少于 5 个时改用整个州。
   查不到的名称不支持（不猜测地点或时区）。槟城以外地区的景点由 `catalog_data.py` 中的手工精选补充条目（覆盖 OSM 缺少 Wikidata 标签的著名地标、海岛、高原及小州）与 `scripts/build_malaysia_catalog.py` 离线生成的 `catalog_malaysia.py` 合并提供：
   自动生成部分只收录在 OpenStreetMap 中带 Wikidata 链接、达到最低维基百科语种门槛的地点，按维基百科语言版本数排序，每个地区最多 25 个；
   营业时间只采用每天相同的单一时段，其余为 unavailable；游览时长按地点类型估算并标为估算值；
   每条景点均按实际来源保留各自 `source`（手工精选目录或 OpenStreetMap ODbL + Wikidata CC0，均标注“pending verification”）与 `retrieved_at`。
   人工核对清单见 `backend/docs/m3-catalog-review.md`。

## 6. 版本、逻辑 ID、锁定与原子提交

- 当前行程首次成功生成 version=1。之后成功生成、有效 PATCH、新增或删除活动都创建 version+1 的不可变快照。
  同一次变更多个字段只增加一次。历史版本不再接受 PATCH。
- `item_id` 是稳定逻辑活动 ID，不是“当天第几个”或可重用的位置编号。
  不同 trip、同景点重复游览和删除后重新创建的活动都获得新 ID。
  跨快照保留下来的同一活动沿用逻辑 ID；快照行自己的主键属于模块私有实现。
- 移动时间、修改日期、设置锁定均保留逻辑 ID。
  生成器保留同一已有活动时也沿用逻辑 ID，尤其锁定项；不能仅按 attraction_id
  合并多次访问。已移除 ID 永不分配给无关活动。
- 默认 preserve_locked=true：当前版锁定项即使未出现在 attractions 中也保留，
  保留日期、起止时间、优先级和 ID。服务只能在空档安排未锁定活动。
- preserve_locked 只能是 true。需要重新安排锁定活动时，用户先显式 PATCH locked=false，
  再以新 version 调用生成；不能在一次生成中悄悄绕过锁定。
- 两个锁定项无法同时保留、锁定项超出更新后的 trip 日期，或已不能满足同日时间约束时，
  generate 返回 409，不自动解锁、不删活动、不提交半份新版本。
- 主人可以手动 PATCH 锁定项；locked 限制生成器，不剥夺用户编辑权。
  手动编辑造成普通重叠时，按现有设计返回 200 与 conflicts，让用户继续调整，
  不把所有提醒都升级为 409。
- expected_version 必填，将它与事务中读取到的当前版比较；没有当前版按 0 比较。
  不相等返回 409，不执行变更。不得在事务外比较后再无条件写入。
- target 请求拒绝 expected_version=null 或缺失。仍必须串行化同一 trip 的版本分配，
  确保版本不重复且恰好一个当前版。旧运行 DTO 不受本规则改动。
- 分配新版本、保存完整快照、切换当前版在一个事务里完成。失败全部回滚，旧当前版保持可读。
- GET、版本列表、历史读取和日志引用查询都不能产生新版本或触发重新生成。

## 7. 错误契约

沿用现有 FastAPI 格式，不替换为新的全局响应包裹。

| HTTP | detail / 说明 |
| --- | --- |
| 401 | 沿用 get_current_user 的认证错误 |
| 404 | `Trip not found`：trip 不存在或不属于当前用户 |
| 404 | `Itinerary not found`：有 trip，但没有已保存行程 |
| 404 | `Itinerary item not found`：当前版没有该活动，包含只存在于历史版的 ID |
| 404 | `Itinerary version not found`：授权 trip 没有该历史版 |
| 409 | `Itinerary version conflict`：expected_version 不匹配 |
| 409 | `Locked itinerary items cannot fit the trip`：生成器不能保留全部锁定条件 |
| 409 | `Trip changed; regenerate the itinerary before editing`：输入快照与当前 trip 已不同 |
| 409 | `Attraction is already in the itinerary`：POST items 新增的景点已在当前版中 |
| 422 | `{"detail":[{"loc": [...], "msg": "...", "type": "..."}]}`；每项仅包含这三个安全字段，不含 input、ctx 或原始输入 |

业务错误示例：`{"detail":"Itinerary version conflict"}`。
422 的 loc 精确指向 day/start_time/attractions/query cursor 等字段。
外部路线服务失败不返回假数据，也不以 500 中断整份行程；相关值变为 null/unavailable。
数据库或编程错误按内部错误处理，不转换为 404 或 unavailable。

## 8. 公开 Python service（已实现）

所有函数与返回模型分别位于本模块 `service.py` / `schemas.py`。
调用者必须先通过 trips 的公开 service 得到当前用户有权访问的 `TripInputSnapshot`。
Session 是调用者传入的 `sqlmodel.Session`；不得传 ORM trip 模型或由请求正文拼装的 TripInputSnapshot 绕过鉴权。

```python
def get_itinerary(session: Session, trip: TripInputSnapshot) -> ItinerarySnapshot:
    """读取当前已保存版；无记录时抛 ItineraryNotFoundError。"""

def get_itinerary_version(
    session: Session, trip: TripInputSnapshot, version: int
) -> ItinerarySnapshot | None:
    """读取该 trip 的指定快照；不存在时返回 None。"""

def resolve_item_reference(
    session: Session, trip: TripInputSnapshot, item_id: int | None
) -> ItemReference:
    """在授权 trip 内解析 current/historical/missing/unlinked 软关联。"""

def list_destination_attractions(destination: str) -> list[AttractionSnapshot]:
    """目的地的景点目录（与行程页相同的数据，含 type、source、retrieved_at）；未知目的地返回 []。"""

def find_conflicts(days: list[ItineraryDay]) -> list[Conflict]:
    """仅依据传入快照计算冲突，不访问其他模块或外部服务。"""

def refresh_travel_times(day: ItineraryDay) -> None:
    """保留既有 helper 签名；仅用于本模块内部，不是跨模块数据入口。"""
```

get_itinerary 返回 ItinerarySnapshot。
没有行程时按契约抛出异常，不返回可空结果。
新增具名 `ItineraryNotFoundError` 由 HTTP router 转换成 404；跨模块调用者必须按契约处理该异常。
`resolve_item_reference()` 查不到也返回明确状态，不因失效软关联报错。
`find_conflicts/refresh_travel_times` 曾列在现有契约的公开函数栏；保留签名以兼容既有调用，
新模块只应依赖 get_itinerary、get_itinerary_version 和 resolve_item_reference 获取 M3 数据。
以上为契约签名。生成接口已通过 `app.trips.service.get_trip_snapshot_for_user()` 取得快照；
读取类函数另外也接受 `TripRead`（由 `get_trip_for_user()` 返回），两者都只能是调用者已鉴权的 trip。
若路线刷新需要 Session/模式参数，应新增内部函数，不破坏既有 refresh_travel_times 签名。

## 9. 示例

以下示例采用目标请求和响应模型。
假定 trip 12 的目的地时区已确认为 Asia/Kuala_Lumpur，且目录真实存在该景点。

首次生成请求：

```http
POST /api/itinerary/generate
Content-Type: application/json

{
  "trip_id": 12,
  "attractions": [{"attraction_id": "penang-state-museum", "user_priority": 1}],
  "expected_version": 0,
  "preserve_locked": true
}
```

200 响应：

```json
{
  "trip_id": 12,
  "version": 1,
  "days": [{
    "date": "2026-12-01",
    "items": [{
      "item_id": 1042,
      "attraction": {
        "attraction_id": "penang-state-museum",
        "name": "Penang State Museum",
        "type": "cultural",
        "lat": 5.419,
        "lng": 100.336,
        "opening_hours": null,
        "opening_hours_status": "unavailable",
        "visit_duration_min": 90,
        "source": "M3 curated catalog (illustrative example)",
        "retrieved_at": "2026-11-01T00:00:00Z",
        "visit_duration_estimate": {
          "minutes": 90,
          "is_estimate": true,
          "source": "M3 curated visit-duration estimate (illustrative example)",
          "retrieved_at": "2026-11-01T00:00:00Z"
        }
      },
      "start_time": "09:00:00",
      "end_time": "10:30:00",
      "travel_time_from_previous_min": null,
      "travel_time_status": "not_applicable",
      "travel_time_source": null,
      "priority": "high",
      "locked": false,
      "reminders": [],
      "travel_time_estimate": null
    }]
  }],
  "conflicts": [],
  "generated_at": "2026-11-09T02:00:00Z",
  "timezone": "Asia/Kuala_Lumpur",
  "input_snapshot": {
    "id": 12,
    "origin": "Kuala Lumpur",
    "destination": "Penang",
    "start_date": "2026-12-01",
    "end_date": "2026-12-01",
    "travellers": 2,
    "budget": 1000,
    "currency": "MYR",
    "interests": ["culture"],
    "request_text": null,
    "timezone": "Asia/Kuala_Lumpur",
    "updated_at": "2026-11-09T01:00:00Z"
  },
  "generation_input": {
    "attractions": [{"attraction_id":"penang-state-museum","user_priority":1}],
    "preserve_locked": true,
    "day_start_time": "09:00:00",
    "day_end_time": "18:00:00",
    "travel_mode": "driving"
  },
  "is_stale": false
}
```

随后提交：

```http
PATCH /api/itinerary/12/items/1042
Content-Type: application/json

{"start_time":"10:00:00","locked":true,"expected_version":1}
```

返回 version=2、item_id=1042、10:00 至 11:30、locked=true。
读取 `/api/itinerary/12/versions/1` 仍是 09:00 至 10:30，且 generated_at 不改变。
另一个页面继续提交 expected_version=1 则得到 409；当前版保持 2。

历史列表响应示例：

```json
{
  "items": [
    {"trip_id":12,"version":2,"generated_at":"2026-11-09T02:05:00Z","is_current":true},
    {"trip_id":12,"version":1,"generated_at":"2026-11-09T02:00:00Z","is_current":false}
  ],
  "next_cursor": null,
  "has_more": false
}
```

日志引用示例：活动仍在当前版时返回
`{"item_id":1042,"version":2,"day":"2026-12-01","status":"current"}`。
若后续明确移除活动，则返回该活动所在的最高历史版并标记 historical；
不能把 1042 重新分配给另一景点来维持表面关联。

## 10. 实施后的验收点

DTO 校验由 `backend/tests/itinerary/test_itinerary_snapshot_schemas.py` 覆盖；持久化、HTTP、
并发、版本与引用验收由 `test_itinerary_api.py`、`test_itinerary_versions.py`、`test_itinerary_logic.py`
和 `test_itinerary_migration.py` 覆盖。这些测试运行在 SQLite 上。真实 Oracle 验收（`python -m scripts.oracle_setup test`，
`tests/core/test_oracle_live.py` 中的 `exercise_itinerary`）覆盖迁移升降级、生成、版本冲突、
编辑、版本分页、引用解析、过期判断和级联删除；2026-12-05 在 Oracle 11.2.0.2.0 上通过。

- 现有运行字段、类型、ping 与函数不变；独立目标 DTO 的必填字段和 CAS 约束正确。
- 未登录 401；他人 trip、历史版、活动和分页 cursor 都不能泄漏数据。
- 未生成 GET 404；POST 后 GET 精确回读保存结果；GET 不增加版本、不更改时间。
- PATCH 保存，重读仍存在；空修改不增加版本，两个字段同次更新只增加一次。
- 两个请求用同一 expected_version 并发提交时只有一个成功，另一个 409；无重复版本或双当前版。
- 生成失败/锁定冲突回滚，不丢旧版；正常重新生成保留锁定逻辑 ID 和时间。
- 旧版读取不被新 trip 日期、最新目录信息或新路线结果改写；输入变化清楚显示 is_stale。
- 全局逻辑 ID 不碰撞、不复用；日志解析严格限于 trip，且四种引用状态均覆盖。
- 已知 0 分钟可表示 available；未知路线为 null/unavailable；首项保留 not_applicable。
- 估算值带 is_estimate=true/source/retrieved_at，兼容字段与新增估算对象数值一致。
- 外部服务失败和目录缺失不产生伪造坐标或零交通；测试不请求真实第三方服务。
- 重叠测试包含一个长活动跨越多个短活动；未知路线/营业时间不产生对应假冲突。
- 当地时间与 UTC 时间分清；跨午夜输入拒绝，不截断结束时间；仅接受支持的马来西亚目录时区。
- 每日 >4 项、仅移动 day 保留开始时间、显式 null 视为不修改均有明确验收。
- 历史和目录翻页固定首次上界；并发新增时不重复不跳过，cursor 不跨 trip 复用。
- 最终开发时更新本模块 schemas、导出 OpenAPI 并重新生成前端类型；
  若确有数据库结构改动，再按仓库规则新增且只新增该次模块变更所需的 Alembic 迁移。
