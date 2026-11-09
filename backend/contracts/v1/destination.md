# M1 目的地分析 API 契约 v1

> **已确认的目标契约，当前运行接口尚未实现本契约。** 用户已授权重新定稿草稿，并采纳结果快照、
> 版本历史及马来西亚目录方案；评分和天气的技术细节按本稿确定。
> 当前 stub 仍以 `../destination.md` 及应用自身的 OpenAPI 为准。
> 新目标 DTO 追加在 `app/destination/schemas.py`，由独立目标 OpenAPI 导出；本次不实施持久化业务或建表。

本契约覆盖目的地权重、评分、逐日天气、新闻、历史和替代推荐。预算的确认口径属于 M2，
日志分享属于 M4；M1 不通过这些模块的私有表取得信息。

## 1. 模块边界与权限

- M1 拥有分析、因子、逐日天气、新闻、候选目录及推荐比较；未来私有表使用 `dest_` 前缀。
- 目标输入通过 `/api/trips` 或将来发布的
  `app.trips.service.get_trip_snapshot_for_user(session, trip_id, user_id)` 取得。
  返回 `TripInputSnapshot | None`；None 表示不存在或无权访问。
  现有 `get_trip_for_user(...)->TripRead | None` 仍用于当前 stub，不冒充已实现的目标函数。
- 模块不导入其他模块的 `models.py`，不查询其他模块的表；可导入其公开 schema。
- 天气、地理编码、新闻等外部请求只经过 `app.integrations.registry`。API key 不进入业务请求、响应或日志。
- 全部业务接口使用 `Depends(get_current_user)`；`GET /api/destination/ping` 继续公开。
- 历史分析、比较和游标均绑定当前用户的 trip。缺失与其他用户的数据统一 404，不根据 ID 单独读取。
- 保留原有字段的名称和类型，例如 `relevance` 仍是 0..1 number；本次重定的是目标行为，
  不会使运行中的 stub 突然开始保存结果。部署业务实现时应整体切换并同步生成前端类型。

## 2. 路径与响应

路径前缀为 `/api/destination`。所有 ID 参数为正整数。

| 方法与路径 | 请求/查询 | 成功响应 | 目标行为 |
| --- | --- | --- | --- |
| `GET /ping` | 无 | 200 `PingResponse` | 公开探活 |
| `GET /factors` | 无 | 200 `FactorCatalog` | 推荐因子、默认权重与算法版本 |
| `POST /suggest-weights` | `SuggestWeightsRequest` | 200 `SuggestWeightsResponse` | 解释性权重建议；不保存或覆盖用户输入 |
| `POST /analyze` | `AnalysisCreate` | 200 `AnalysisSnapshot` | 创建新的不可变分析快照 |
| `GET /{trip_id}/analyses` | `limit`, `cursor` | 200 `AnalysisPage` | 分页读取分析摘要 |
| `GET /{trip_id}/analyses/{analysis_id}` | 无 | 200 `AnalysisSnapshot` | 指定历史快照 |
| `GET /{trip_id}/summary` | 无 | 200 `DestinationSummarySnapshot`；无分析 404 | 当前 trip 信息及匹配的最新分析天气 |
| `GET /{trip_id}/weather` | 可选 `analysis_id` | 200 `TripWeatherSnapshot` | 指定或最新分析的逐日天气 |
| `POST /alternatives` | `AlternativeComparisonRequest` | 200 `AlternativeComparisonSnapshot` | 同一因子基础上的马来西亚目的地比较 |
| `GET /{trip_id}/analyses/{analysis_id}/alternatives` | `limit`, `cursor` | 200 `AlternativeComparisonPage` | 指定分析的推荐比较历史 |

静态路径应先注册，避免把 `factors` 等解析成 trip_id。没有新增另一套共享 trip API。
POST 保留现有成功状态码 200；成功表示快照已完整提交，数据库提交失败不得返回伪造的成功 ID。

## 3. 类型、可空与分页约定

除明确写“可省略”的请求字段和 `is_estimate` 默认值之外，目标响应字段均必填。
`T | null` 表示字段必须出现但允许 null；`[]` 是有意义的空列表，不能代替未知数值。
所有目标 DTO 使用 `extra="forbid"`，拒绝字段拼写错误。所有 number 为有限数值，禁止 NaN/Infinity。

| 类型 | 定义 |
| --- | --- |
| `DataStatus` | `available` 或 `unavailable` |
| `FactorCategory` | `natural`、`cultural`、`weather`、`news`、`other` |
| `Score` | number，0..1 |
| `UTCDateTime` | 明确 UTC 偏移的 ISO 8601 datetime，例如 `2026-11-09T02:00:00Z`；拒绝无时区和非零偏移 |
| `LocalDate` | `YYYY-MM-DD`，按快照的目的地 IANA 时区解释，不先转 UTC 再改变日期 |
| 非空 string | 长度至少 1；因子名称另拒绝全空白 |
| 估算标记 | `is_estimate: true`；目标 schema 默认 true 且不接受 false |

分页 query：`limit: integer = 20`，范围 1..100；`cursor: string | null = null`，
有值时非空、长度不超过 2048。游标是不透明值，客户端原样回传。

`AnalysisPage` / `AlternativeComparisonPage` 的字段：

| 字段 | 类型、约束 |
| --- | --- |
| `items` | `AnalysisListItem[]` / `AlternativeComparisonSnapshot[]`，可为空但不可 null |
| `next_cursor` | `string | null`；无下一页为 null |
| `has_more` | boolean，必须等于 `next_cursor != null` |

分析按 `(analyzed_at DESC, analysis_id DESC)`，比较按 `(compared_at DESC, comparison_id DESC)`。
使用 keyset 游标，绑定 trip、接口、过滤条件、第一页结果上界和上一页末记录；并发新增不插入正在遍历的历史。
时间相同以 ID 打破平局。格式错误、篡改、跨 trip 或跨接口游标返回 422。

## 4. 因子目录和输入权重

`FactorCatalog`：`algorithm_version: string` 非空、`factors: FactorDefinition[]` 至少一个。
`FactorDefinition` 的全部字段必填：

| 字段 | 类型、约束 |
| --- | --- |
| `name` | 非空 string，目录内唯一，区分大小写 |
| `category` | `FactorCategory` |
| `description` | 非空 string，说明原始证据、归一化规则及高分含义 |
| `default_weight` | `Score`，全目录默认权重之和为 1 |
| `supported` | boolean，算法是否实现该因子；不保证某次外部资料可用 |

首版推荐目录：`natural_attractions`、`cultural_sites`、`weather`、`safety_news`，
分别归 natural/cultural/weather/news，默认各 0.25。目录条目不是外部事实，不能直接作为目的地评分。
每个具体评分算法的归一化规则必须随 `algorithm_version` 固定；stub 固定分数不是有效评分标准。

`SuggestWeightsRequest` 保留 `request_text: string` 必填、长度至少 1。
`SuggestWeightsResponse` 保留 `factors: SuggestedFactor[]`；每项为：
`name: string`、`category: FactorCategory`、`suggested_weight: Score`、`matched_keywords: string[]`。
名称唯一，建议权重和为 1。匹配依据为空时可返回默认权重；用户必须能修改权重。
该能力只提出建议，不自动发起分析，也不覆盖 trip 的 request_text。

`AnalysisCreate`：

| 字段 | 类型、约束 |
| --- | --- |
| `trip_id` | integer >0 |
| `factors` | `AnalysisFactorWeight[]`，至少一个，名称唯一，保持输入顺序 |

`AnalysisFactorWeight`：`name: string` 必填、非空且不能全空白；`weight: Score` 必填。
权重之和与 1 的差不超过 0.01，按十进制判断并包含边界。重复名称返回 422，不合并或双重计权。
目录名称区分大小写；未知名称被接受，但对应分析结果为 unavailable，不能映射为另一个因子。
输入权重原样保存在快照，计算时再归一化。

## 5. 分析快照

### 5.1 输入快照与顶层字段

`AnalysisInputSnapshot` 两个字段均必填：

- `trip: TripInputSnapshot`：共享公开快照，定义在 trips.schemas，包含 id、origin、destination、
  start_date、end_date、travellers、budget、currency、interests、request_text、timezone、updated_at。
  不含 owner ID、邮箱、密码或凭证；马来西亚时区为已解析的 `Asia/Kuala_Lumpur` 或 `Asia/Kuching`。
- `factors: AnalysisFactorWeight[]`：保留请求原顺序及权重，使用与 AnalysisCreate 相同校验。

`AnalysisSnapshot`：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `analysis_id` | integer >0 |
| `trip_id` | integer >0，等于 input_snapshot.trip.id |
| `destination` | 非空 string，等于快照目的地 |
| `input_snapshot` | `AnalysisInputSnapshot` |
| `algorithm_version` | 非空 string，例如 `weighted-v1` |
| `total_score` | `Score | null`；无正权重可用因子时为 null |
| `total_score_status` | `DataStatus`，与 total_score 一致 |
| `available_weight` | `Score`，可用正权重占全部输入权重的比例 |
| `factors` | `AnalysisFactorResult[]`，逐项保留输入名称、权重、顺序 |
| `weather_summary` | `DestinationWeatherSummary | null` |
| `weather_summary_status` | `DataStatus`，与 summary 一致 |
| `weather_days` | `DestinationWeatherDay[]`，覆盖快照的每个日期，按日期升序 |
| `weather_coverage` | `WeatherCoverage`，与逐日行一致 |
| `news` | `DestinationNewsItem[]`，可为空；配合 news_status 区分失败 |
| `news_status` | `DataStatus` |
| `news_source` | `string | null`，查询 provider；不代替文章出版方 |
| `news_retrieved_at` | `UTCDateTime | null`，成功完成查询时间 |
| `source` | 非空 string，算法来源，例如 `TAOAS weighted-v1` |
| `is_estimate` | true，默认 true |
| `analyzed_at` | `UTCDateTime`，该快照创建时间 |

每次 POST 创建新快照，旧记录不因重新分析、目录变化、trip 修改而更新。
“最新”按 `(analyzed_at DESC, analysis_id DESC)`，不依赖额外布尔标记。
算法变化使用新的 algorithm_version，旧结果保留旧版本含义。M1 v1 不新增未发布的成本评分因子。

### 5.2 因子结果和计算

`AnalysisFactorResult`：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `name` | 非空 string，与输入同名 |
| `category` | `FactorCategory`；未知因子为 other |
| `weight` | `Score`，输入原始权重 |
| `effective_weight` | `Score`，计算时实际使用的权重；不参与时为 0 |
| `normalized_score` | `Score | null` |
| `status` | `DataStatus`，保留原有含义 |
| `normalized_score_status` | `DataStatus`，同层字段状态，与 status 必须一致 |
| `source` | `string | null`；available 时非空，unavailable 时 null |
| `retrieved_at` | `UTCDateTime | null`；available 时有值，unavailable 时 null |
| `explanation` | 非空 string；说明分数依据或不可用原因，不泄露 provider 原始异常 |
| `is_estimate` | true，默认 true |

令 `A` 为 status=available 且原始 weight>0 的因素集合：

```text
W_total = sum(w_i)
W_available = sum(w_i for i in A)
available_weight = W_available / W_total
effective_weight_i = w_i / W_available, i in A；其他为 0
total_score = sum(effective_weight_i * normalized_score_i for i in A)
```

`W_available=0` 时 total_score=null、total_score_status=unavailable、available_weight=0。
最后一个 0 是资料覆盖权重，不是目的地得分。真实资料得 0 分时 score=0 且 status=available。
零权重因素即使取得数据也不能创造总分。内部不提前舍入，公开 score 最后使用十进制 half-up 保留两位小数。
覆盖比例和有效权重不限制两位，以免多个权重相加偏离 1。

### 5.3 历史摘要

`AnalysisListItem` 全部必填：`analysis_id: integer >0`、`trip_id: integer >0`、
`destination: string` 非空、`analyzed_at: UTCDateTime`、`algorithm_version: string` 非空、
`total_score: Score | null`、`total_score_status: DataStatus`、`available_weight: Score`。
total_score 只有在 available_weight>0 时有值。历史列表不含原始自由文本和完整新闻/天气。
尚无分析时列表为 200 空页；指定不存在或不属于该 trip 的 analysis_id 为 404。

## 6. 逐日天气和全程摘要

`DestinationWeatherDay` 全部字段必填。每个可空值的 status 与该值是否 null 严格对应：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `date` | `LocalDate`，目的地当地日期 |
| `condition` / `condition_status` | `string | null` / `DataStatus` |
| `temp_min_c` / `temp_min_status` | `number | null` / `DataStatus`，摄氏度 |
| `temp_max_c` / `temp_max_status` | `number | null` / `DataStatus`，两温度可用时 min≤max |
| `precipitation_mm` / `precipitation_status` | `number | null` / `DataStatus`，有值时 ≥0 |
| `warnings` / `warnings_status` | `string[] | null` / `DataStatus`；已检查无警报为 []，无法检查为 null |
| `source` | `string | null`，至少一个指标可用时必须非空 |
| `retrieved_at` | `UTCDateTime | null`，有资料时必须有值；与 source 同时存在/缺失 |
| `is_estimate` | true，预测资料，默认 true |

状态名去掉 `_c`、`_mm` 单位；temp_min 的 min 是“最低”，不是分钟单位。
同一行的一些指标可用，不代表其余指标可用。provider 若需混合多个来源，适配器须统一返回可追溯的
来源说明与保守时间，不能制造单一来源或隐藏旧资料。日期超出 forecast horizon 仍返回该日的 null/status，
不复制其他日期或把气候均值冒充预报。

`WeatherCoverage` 全部必填：

| 字段 | 类型、约束 |
| --- | --- |
| `total_days` | integer≥1，旅行日期闭区间天数 |
| `available_days` | integer，0..total_days，至少一个温度指标可用的日期数 |
| `temperature_days` | integer，0..available_days，最低与最高气温均可用的日期数 |
| `warning_days` | integer，0..total_days，warnings_status=available 的日期数 |
| `ratio` | `Score`，available_days / total_days |

`DestinationWeatherSummary` 全部必填：`condition: string` 非空、`temperature_c: number`、
`warnings: string[]`、`source: string` 非空、`retrieved_at: UTCDateTime`、`coverage: WeatherCoverage`、
`is_estimate: true`（默认 true）。summary 定义为**全程已取得资料的摘要**：

1. 只有最低、最高气温均可用的日期参与 `(min+max)/2`，再对这些日期等权平均。
2. 没有完整温度日时整个 summary=null、status=unavailable，逐日资料仍保留。
3. condition 为可解释的全程摘要；warnings 对可用日期警报去重，coverage 明示可检查的 warning_days。
4. source 列出实际参与资料的来源，retrieved_at 取参与资料的最早时间；不把较新资料时间覆盖旧资料。
5. 少数可用日期不能声称代表完整旅行期，coverage 必须与逐日行一致。

`TripWeatherSnapshot` 全部必填：`trip_id: integer >0`、`analysis_id: integer >0`、
`destination: string`、`start_date: LocalDate`、`end_date: LocalDate`、`days: DestinationWeatherDay[]`、
`coverage: WeatherCoverage`、`analyzed_at: UTCDateTime`。返回日期属于指定历史快照，不用当前 trip 日期重新裁切。
省略 analysis_id 时取最新保存分析；没有分析返回 404 `Analysis not found`。

## 7. 新闻

`DestinationNewsItem` 全部必填：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `title` | 非空 string |
| `url` | `string | null`，有值时为 http/https 文章链接；不得编造链接 |
| `source` | 非空 string，文章出版方 |
| `published_at` | `UTCDateTime`，文章发布时间 |
| `retrieved_at` | `UTCDateTime`，取得文章时间 |
| `relevance` | `Score`，数值类型保持不变，表示旅行相关性算法评分 |
| `verified` | boolean，仅表示出版方在审核名单内，不表示文章事实已独立核验 |
| `is_estimate` | true，相关性属于算法估算，默认 true |

无需给 relevance 改字符串枚举；v1 不提供另一个未定义阈值的相关性标签。
文章按 `published_at DESC, url/title` 稳定排序，按正规化 URL 去重；无 URL 时按规范化标题和出版方去重。
成功查询无文章：news=[]、news_status=available，有 news_source 与 news_retrieved_at。
查询失败：news=[]、news_status=unavailable，查询来源和取得时间为 null，不能据此断言目的地安全。
mock 数据必须明确标注来源且 verified=false。

## 8. 当前 trip 摘要与陈旧结果

`DestinationSummarySnapshot` 全部必填：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `trip_id` | integer >0，当前 trip |
| `destination` | 非空 string，当前 trip 目的地 |
| `interests` | `string[]`，当前 trip 兴趣 |
| `analysis_id` | integer >0，最新已保存分析 ID，不可 null |
| `analyzed_at` | `UTCDateTime`，分析快照创建时间，不可 null |
| `is_stale` | boolean，最新分析的相关输入与当前 trip 不同 |
| `weather_matches_current_trip` | boolean，分析地点、日期和时区与当前 trip 的天气输入完全一致 |
| `weather_summary` | `DestinationWeatherSummary | null` |
| `weather_summary_status` | `DataStatus` |
| `weather_coverage` | `WeatherCoverage | null` |

尚无已保存分析时返回 404 `Analysis not found`，GET 不自动生成结果。
有已保存分析但外部天气不可用时仍返回 200：分析 ID/时间保留，天气值可为 null、状态 unavailable，
资料缺失不能伪装成“从未创建分析”。
分析地点/日期/时区已改变：is_stale=true、weather_matches_current_trip=false，不把旧天气显示成新目的地天气。
只有预算或兴趣等非天气输入变化时，is_stale=true；地点日期时区未变的天气可继续显示并披露来源时间。
有天气摘要时必须 weather_matches_current_trip=true，且摘要与顶层 coverage 相同。
历史详情始终可读取原输入和资料，不因当前 trip 修改而改写。

## 9. 替代目的地：目录、共同覆盖与响应

### 9.1 请求和目录

`AlternativeComparisonRequest`：`trip_id: integer >0` 必填；
`analysis_id: integer >0 | null = null` 可省略，取最新分析；`limit: integer = 3` 可省略，范围 1..10。

首版固定使用 **M1 维护的马来西亚审核目录**。目录每项具有稳定地点 ID、名称、国家/地区、坐标、
来源、资料时间与版本；目录由 M1 拥有，M3 的景点目录独立管理，不共享私有表。
排除与原地点相同的稳定 ID；名称只是显示值。候选数量可多于返回上限，但不宣称穷尽所有马来西亚地点。
目录版本及实际比较候选输入保存于 comparison 快照。增加实时搜索须先在 integrations 发布相应公共能力。

每次 POST 保存独立 comparison 并关联分析，不覆盖旧比较；用户采纳推荐仍经 `/api/trips/{trip_id}` 修改。
默认请求使用最新分析，最新分析已陈旧则 409 `Analysis is stale`。显式 analysis_id 表示比较那份历史输入，
可以执行，但响应中的 analysis_id、算法和资料时间均指向历史基础，不能伪称当前 trip。

### 9.2 共同可用集合

以原分析中 status=available 且原始 weight>0 的因子集合为 **C**：

1. 原目的地与全部候选只在 C 上比较，使用原始快照权重重新归一化和同一算法版本。
2. 候选缺少 C 中任何因子即不可比，进入 skipped_candidates，不靠漏掉低分因素获得优势。
3. 候选独有而原分析缺失的因素不加入比较；披露 C 对全部输入权重的 coverage_weight。
4. C 为空则 original_score=null，不能当作 0；comparison_status=unavailable，推荐为空。
5. original_score 与原分析公开总分一致。候选按同一公式计算并 half-up 到两位后，
   只有 total_score 严格大于 original_score 才推荐；相等不推荐。
6. v1 不另设隐含最低覆盖阈值。低覆盖结果必须显示覆盖警示，不宣称未知因素已被验证。

### 9.3 比较快照

`AlternativeComparisonSnapshot` 全部字段必填，is_estimate 除外可使用默认值：

| 字段 | 类型、可空与约束 |
| --- | --- |
| `analysis_id`, `comparison_id` | integer >0 |
| `compared_at` | `UTCDateTime` |
| `algorithm_version` | 非空 string，与原分析相同 |
| `original_score` / `original_score_status` | `Score | null` / `DataStatus` |
| `comparison_status` | `DataStatus`；comparable_candidates>0 时 available，否则 unavailable |
| `comparison_factors` | `AnalysisFactorWeight[]`，C 的名称与归一化权重，全部权重>0，和为 1；C 为空则 [] |
| `coverage_weight` | `Score`，C 的原始权重占全部输入权重比例 |
| `comparable_candidates` | integer≥0，包含未胜出及受 limit 截断的可比候选数量 |
| `better_alternatives` | `ComparedAlternative[]`，只有严格更优者，最多请求 limit 个 |
| `skipped_candidates` | `SkippedDestinationCandidate[]`，资料不足的候选 |
| `candidate_source` | 非空 string，审核目录及版本 |
| `candidate_retrieved_at` | `UTCDateTime`，目录资料取得/更新时间 |
| `warnings` | `string[]`，包括共同覆盖不足等依据范围说明 |
| `message` | 非空 string；原分可用且无更优者保留 `No better alternative found` |
| `source` | 非空 string，评分算法来源 |
| `is_estimate` | true，默认 true |

`ComparedAlternative` 全部必填：`candidate_id: string` 非空、`destination: string` 非空、
`total_score: Score`、`reasons: string[]`、`factors: AnalysisFactorResult[]` 至少一个、
`source: string` 非空、`retrieved_at: UTCDateTime`、`is_estimate: true`（默认 true）。
factors 精确包含 C，顺序与 comparison_factors 相同；weight 是该候选计算前的原始权重，
effective_weight 必须等于 comparison_factors 的归一化权重；所有 C 因子均 available。
按 `total_score DESC, candidate_id ASC` 排序，候选 ID 唯一。

`SkippedDestinationCandidate` 全部必填：`candidate_id: string` 非空、`destination: string` 非空、
`reason: string` 非空、`missing_factors: string[]` 至少一个、`total_score: null`、
`total_score_status: "unavailable"`。missing_factors 只能取 C 内名称。
同一候选不能同时位于 better_alternatives 和 skipped_candidates，不能以 total_score=0 混入排名。
C 为空时无“缺共同因子”的逐项记录，skipped_candidates=[]，整体说明原分不可用即可。

客户端应以状态、可比数量和 warnings 区分“没有更优”与“没有足够资料比较”，不能只读 message。

## 10. 固定示例

以下是契约样例，分数、新闻状态与时间均不声称实时有效。

请求：

```json
{"trip_id":12,"factors":[{"name":"natural_attractions","weight":0.6},{"name":"safety_news","weight":0.4}]}
```

完整 `AnalysisSnapshot` 示例：

```json
{
  "analysis_id": 71,
  "trip_id": 12,
  "destination": "Penang",
  "input_snapshot": {
    "trip": {
      "id": 12,
      "origin": "Kuala Lumpur",
      "destination": "Penang",
      "start_date": "2026-12-20",
      "end_date": "2026-12-20",
      "travellers": 2,
      "budget": 1500,
      "currency": "MYR",
      "interests": ["nature"],
      "request_text": null,
      "timezone": "Asia/Kuala_Lumpur",
      "updated_at": "2026-11-09T02:00:00Z"
    },
    "factors": [
      {"name": "natural_attractions", "weight": 0.6},
      {"name": "safety_news", "weight": 0.4}
    ]
  },
  "algorithm_version": "weighted-v1",
  "total_score": 0.8,
  "total_score_status": "available",
  "available_weight": 0.6,
  "factors": [
    {
      "name": "natural_attractions", "category": "natural", "weight": 0.6,
      "effective_weight": 1, "normalized_score": 0.8,
      "status": "available", "normalized_score_status": "available",
      "source": "Reviewed catalog v1", "retrieved_at": "2026-11-09T01:00:00Z",
      "explanation": "按已注明的自然景点评分规则计算。", "is_estimate": true
    },
    {
      "name": "safety_news", "category": "news", "weight": 0.4,
      "effective_weight": 0, "normalized_score": null,
      "status": "unavailable", "normalized_score_status": "unavailable",
      "source": null, "retrieved_at": null,
      "explanation": "新闻资料未能取得，不能推断安全程度。", "is_estimate": true
    }
  ],
  "weather_summary": null,
  "weather_summary_status": "unavailable",
  "weather_days": [{
    "date": "2026-12-20",
    "condition": null, "condition_status": "unavailable",
    "temp_min_c": null, "temp_min_status": "unavailable",
    "temp_max_c": null, "temp_max_status": "unavailable",
    "precipitation_mm": null, "precipitation_status": "unavailable",
    "warnings": null, "warnings_status": "unavailable",
    "source": null, "retrieved_at": null, "is_estimate": true
  }],
  "weather_coverage": {"total_days": 1, "available_days": 0, "temperature_days": 0, "warning_days": 0, "ratio": 0},
  "news": [], "news_status": "unavailable", "news_source": null, "news_retrieved_at": null,
  "source": "TAOAS weighted-v1", "is_estimate": true,
  "analyzed_at": "2026-11-09T02:00:00Z"
}
```

全部因子不可用或只有零权重因子可用时，关键字段为：
`{"total_score":null,"total_score_status":"unavailable","available_weight":0}`。

共同覆盖示例：原目的地自然 0.80、新闻 unavailable，权重 0.6/0.4；候选 A 自然 0.90，候选 B 自然 unavailable。
C 只有自然，A 可推荐，B 跳过；coverage_weight=0.60，不声称已经比较新闻安全性。
历史空页：`{"items":[],"next_cursor":null,"has_more":false}`。

## 11. 错误与外部服务失败

| 状态 | 情况与响应 |
| --- | --- |
| 401 | 未登录，使用现有认证的 `{"detail":...}` 结构 |
| 404 | trip 缺失或不属于当前用户：`{"detail":"Trip not found"}` |
| 404 | analysis 缺失、不属于该 trip 或无权访问：`{"detail":"Analysis not found"}` |
| 404 | 摘要或逐日天气尚无已保存分析：`{"detail":"Analysis not found"}` |
| 409 | POST 替代比较需要分析但尚无分析：`{"detail":"Analysis required"}` |
| 409 | 默认替代比较引用的最新分析已陈旧：`{"detail":"Analysis is stale"}` |
| 422 | 无效 ID、权重、重复因子、limit、cursor、未知字段等；使用 FastAPI detail 数组及 loc |
| 200 + unavailable | provider 失败、超时、超出预测范围；保留其他可用数据及 null/status |

捕获 integrations 的 ExternalServiceError 并保留可用部分；不把缺失资料解释为安全或危险。
数据库等系统故障仍可为 500，不能声称已保存。客户端必须读取状态和覆盖率，HTTP 200 不代表资料完整。
日志、游标、错误和响应不含 key、其他用户信息或 provider 的原始敏感异常。

## 12. 目标公开 service 函数

这些签名定义未来实现边界，本次没有新增函数实现。Session 来自 SQLModel；TripInputSnapshot 来自 trips.schemas。
接受 trip 的调用方必须先通过 get_trip_snapshot_for_user 完成授权，不能任意构造快照绕过归属检查。

```python
def get_destination_summary_snapshot(
    session: Session, trip: TripInputSnapshot
) -> DestinationSummarySnapshot:
    """供其他模块读取当前 trip 摘要及匹配天气。"""

def get_weather_days(
    session: Session, trip: TripInputSnapshot, *, analysis_id: int | None = None
) -> TripWeatherSnapshot:
    """供 itinerary 取得指定或最新分析的完整天气日期。"""

def get_analysis_snapshot(
    session: Session, trip: TripInputSnapshot, analysis_id: int
) -> AnalysisSnapshot:
    """读取该 trip 的不可变历史分析。"""

def list_analysis_snapshots(
    session: Session, trip: TripInputSnapshot, *, limit: int = 20, cursor: str | None = None
) -> AnalysisPage:
    """按稳定游标读取分析摘要。"""
```

新业务异常为 AnalysisNotFoundError、AnalysisRequiredError、StaleAnalysisError、InvalidCursorError，
由 router 映射到 404/409/409/422。跨模块函数不以 HTTPException 作为业务返回值。
现有 get_destination_summary(session, trip: TripRead)->DestinationSummary 及
build_alternatives_response(original_score, candidates)->AlternativesResponse 保留给当前 stub；
后一个只是筛选排序纯函数，不负责共同覆盖校验，不能代替目标比较流程。
目录维护、分析写入和外部数据取得不是跨模块公共入口，不因函数名没有下划线就自动允许导入。

## 13. 实现验收

- `backend/tests/destination/` 验证请求、快照、真实 0 分、全部缺失、零权重、有限数值、权重边界和重复名称。
- 旧运行接口继续通过现有测试；独立目标 OpenAPI 不被误当成当前 app 已实现的路由。
- 保存后读取同一 ID 仍得到原输入与数据；重新分析和 trip 修改不改写历史；分页稳定且不越权。
- 每个旅行日期都有天气行，部分缺失与全部缺失均有对应状态；摘要均温、警报覆盖、来源时间可解释。
- 成功空新闻与失败不同，mock 无伪造已核验新闻，UTC 时间不依赖 host 时区。
- 候选使用同一 C、同一算法，缺 C 因子跳过；公开分数相等不推荐；严格更优并稳定排序。
- 摘要不把旧地点天气附在新地点上，陈旧标记与当前 trip 的实际输入比较，不仅比较 updated_at。
- 依赖只从 integrations 注入，测试不访问互联网，无跨模块 model 导入或表查询。
- DTO、目标 OpenAPI、中文契约同步；业务实现切换时再同步应用 OpenAPI 与前端生成类型。
- 后续数据库变更按模块归属建立有单一 head 的 Alembic 迁移，本次不凭目标契约提前创建业务表。
