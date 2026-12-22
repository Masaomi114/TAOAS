# M4 旅行日志 API 目标契约 v1

> 状态：运行服务已完成数据库持久化（`0004`–`0006`：日志与条目 CRUD、WebP 私有照片、AI 文案、ZIP 下载及单帖快照分享，详见[现有运行契约](../journal.md)和运行 OpenAPI）；切换至本文独立目标 DTO（multipart 独立照片上传与多条目 JSON 分享管理）尚待接入。
> 目标 DTO 定义于 `app/journal/schemas.py`，由独立目标 OpenAPI 导出。

每行程一本日志，重复创建返回 409。分享链接支持匿名读取和 owner 撤销，内容固定为创建时快照。
私人 `notes` 不公开；照片使用后端私有本地存储。

## 1. 范围与兼容性

日志模块负责日志、条目、照片、分享和分享快照，私有表一律使用 `journal_` 前缀。行程和账户仍由各自模块负责。跨模块读取只能使用公开 HTTP 接口或本契约列出的 `service.py` 函数；不导入、查询其他模块的 models 或表。

本版采用独立目标 DTO：`JournalSnapshotCreate`、`EntrySnapshotCreate`、`EntrySnapshotUpdate`、`JournalSnapshot`、`EntrySnapshot`、`ShareSnapshotRequest`、`ShareSnapshotRead`。当前示例服务仍使用 `JournalCreate`、`EntryCreate`、`EntryUpdate`、`JournalRead`、`EntryRead`、`ShareRequest`、`ShareRead`。

- 当前 `ShareRead.entries` 为 `list[EntryRead]`。目标创建分享响应使用独立 `ShareSnapshotRead`，只返回管理元数据，不含正文和私人 notes。
- 匿名接口使用独立 `PublicShareRead` 和 `PublicSharedEntry`，以严格字段白名单排除私人字段。所有目标 DTO 拒绝未声明字段，不能静默丢弃误传的 notes。
- 目标保留 `photo_paths: list[str]` 供 owner 使用；字符串只能是本模块发放的私有存储 key，不能是公开 URL 或任意服务器文件路径。
- `EntrySnapshotUpdate.is_shared` 可写，但只是展示标记，与分享授权独立。设为 `true` 不创建分享；设为 `false` 不撤销已有分享，公开权限通过专用分享接口管理。
- 本文规定新增错误条件与私有路径引用校验，它们是目标行为，旧 stub 不具备这些保证。

## 2. 鉴权、ID 与共同规则

除 ping、公共分享读取和公共分享照片外，所有接口依赖 `get_current_user`。目标 owner 请求通过 `app.trips.service.get_trip_snapshot_for_user(session, trip_id, user_id)` 验证日志所属 trip；不能仅凭 `journal_id`、`entry_id`、`photo_id` 或 `share_id` 判断权限。当前示例服务使用 `get_trip_for_user`。

owner 资源不存在和不属于当前用户统一返回 404，不透露真实 owner。所有请求都需要登录（签名 cookie），每个账号只能访问自己的资源。

| 标识 | 类型与范围 | 规则 |
| --- | --- | --- |
| `trip_id`、`journal_id`、`entry_id`、`photo_id` | 正整数 | 数据库分配；客户端从响应取值，不假定从 1 连续增长 |
| `itinerary_item_id` | 正整数或 `null` | 行程模块的稳定逻辑活动 ID；仅软关联，不设跨模块 FK |
| `share_id` | 非空字符串 | owner 管理用不透明标识；不是公开访问凭证 |
| `share_code` | URL-safe 随机字符串 | 公开访问凭证；至少 256 bit 安全随机熵，禁止递增或可预测值 |
| `public_photo_id` | 非空不透明字符串 | 只在一个分享快照内有效；不能用 owner `photo_id` 替代 |
| `file_path` / `photo_paths[]` | 非空字符串 | 服务器发放的存储 key；不能是绝对路径、`..` 路径或任意外链 |

所有时间戳使用带 UTC 偏移的 RFC 3339 时间，响应统一以 `Z` 输出。条目内部排序字段 `order` 从 1 开始。照片字节存在文件存储中，数据库只保存元数据和存储引用。

## 3. 接口清单

“现有”表示当前运行应用已提供对应持久化路由（使用 `JournalRead` / `EntryRead` 等运行 DTO）；“新增目标”表示本 v1 设计中的多条目分享管理或独立 multipart 上传路径尚未注册（当前运行分享采用单帖 `/entries/{entry_id}/share-link` 与 `/shared/{code}`，见 `../journal.md`）。

| 方法与路径 | 访问者 | 请求 → 成功响应 | 状态 |
| --- | --- | --- | --- |
| `GET /api/journal/ping` | 公开 | 无 → 200 `PingResponse` | 现有 |
| `POST /api/journal` | owner | `JournalSnapshotCreate` → 201 `JournalSnapshot` | 现有（已含每行程一本限制及 409；待切 Snapshot DTO） |
| `GET /api/journal/trip/{trip_id}` | owner | 无 → 200 `JournalSnapshot` | 现有（待切 Snapshot DTO） |
| `POST /api/journal/{journal_id}/entries` | owner | `EntrySnapshotCreate` → 201 `EntrySnapshot` | 现有（待切 Snapshot DTO） |
| `PATCH /api/journal/entries/{entry_id}` | owner | `EntrySnapshotUpdate` → 200 `EntrySnapshot` | 现有（待切 Snapshot DTO） |
| `DELETE /api/journal/entries/{entry_id}` | owner | 无 → 204，无响应体 | 现有 |
| `POST /api/journal/entries/{entry_id}/photos` | owner | multipart `PhotoUploadMetadata` → 201 `PhotoRead` | 新增目标（运行版当前通过条目 `photos` data URL 保存） |
| `GET /api/journal/photos/{photo_id}` | owner | 无 → 200 图片字节 | 现有（运行版 `photo_id` 为 32 位十六进制字符串） |
| `DELETE /api/journal/photos/{photo_id}` | owner | 无 → 204，无响应体 | 新增目标（运行版当前通过 PATCH 条目更新照片列表） |
| `POST /api/journal/{journal_id}/share` | owner | `ShareSnapshotRequest` → 201 `ShareSnapshotRead` | 现有路由（当前返回 owner 预览；运行版公开分享走 `/entries/{entry_id}/share-link`） |
| `GET /api/journal/{journal_id}/shares` | owner | 分页参数 → 200 `JournalSharePage` | 新增目标 |
| `DELETE /api/journal/share-management/{share_id}` | owner | 无 → 204，无响应体 | 新增目标，撤销多条目公开权限 |
| `GET /api/journal/shares/{share_code}` | 持链接者，无需登录 | 无 → 200 `PublicShareRead` | 新增目标（运行版当前为 `/api/journal/shared/{code}` HTML 快照页） |
| `GET /api/journal/shares/{share_code}/photos/{public_photo_id}` | 持链接者，无需登录 | 无 → 200 图片字节 | 新增目标（运行版当前为 `/api/journal/shared/{code}/photos/{position}`） |

目标 schema 定义于 `app/journal/schemas.py`，与运行 stub 的 DTO 分开导出。图片接口的成功响应是有指定 `Content-Type` 的文件流，不伪装成 JSON；上传文件使用 FastAPI `UploadFile`，其附带字段使用本模块的 schema 验证。错误响应遵循第 11 节。

## 4. 日志与条目 schema

### 4.1 目标请求字段

| schema | 字段 | JSON 类型 | 必填 / 默认值 / `null` |
| --- | --- | --- | --- |
| `JournalSnapshotCreate` | `trip_id` | integer | 必填；正整数 |
| `JournalSnapshotCreate` | `title` | string | 必填；1..200 字符且至少含一个非空白字符；不接受 `null` |
| `EntrySnapshotCreate` | `text` | string | 必填；1..50,000 字符且至少含一个非空白字符；不接受 `null` |
| `EntrySnapshotCreate` | `notes` | string 或 `null` | 可省略，默认 `null`；最多 50,000 字符；仅 owner 可见 |
| `EntrySnapshotCreate` | `itinerary_item_id` | integer 或 `null` | 可省略，默认 `null` |
| `EntrySnapshotCreate` | `photo_paths` | array of string | 可省略，默认 `[]`；只允许空数组；不接受 `null` |
| `EntrySnapshotUpdate` | `text` | string | 可省略；传入时同创建正文约束且非 `null` |
| `EntrySnapshotUpdate` | `notes` | string 或 `null` | 可省略；最多 50,000 字符；显式 `null` 清空 |
| `EntrySnapshotUpdate` | `itinerary_item_id` | integer 或 `null` | 可省略；显式 `null` 解除关联 |
| `EntrySnapshotUpdate` | `photo_paths` | array of string | 可省略；传入时最多 20 个唯一 key；整体替换，`[]` 清空，不接受 `null` |
| `EntrySnapshotUpdate` | `is_shared` | boolean | 可省略；不接受 `null`；仅控制展示标记，与公开权限独立 |
| `EntrySnapshotUpdate` | `order` | integer | 可省略；若传入须 ≥ 1，不接受 `null` |

PATCH 省略字段必须保留原值，不能以默认值覆盖。目标 DTO 对 ID 做正整数校验，非空文本必须至少包含一个非空白字符。

新增日志时 entries 为空；新增条目追加到末尾。`GET /trip/{trip_id}` 在日志未创建前返回 404 `Journal not found`，不得按读请求创建示例或真实日志。一行程一本的限制需在数据库与事务层保证，并发创建只能有一个 201，其余 409。

`order` 修改视为“移动到第 n 位”：n 大于现有条目数时移动到末尾，以保持既有 `order >= 1` 请求可接受范围；其余条目在同一事务中连续重排，不能留下重复顺序。

### 4.2 目标响应字段

以下字段全部存在于完整目标响应中，类型和 `null` 规则由目标 DTO 约束。

| schema | 字段 | JSON 类型与含义 |
| --- | --- | --- |
| `JournalSnapshot` | `journal_id`、`trip_id` | integer，均非 `null` |
| `JournalSnapshot` | `title` | string，非 `null` |
| `JournalSnapshot` | `entries` | `EntrySnapshot[]`；按 `order` 升序，无条目时 `[]` |
| `JournalSnapshot` | `created_at` | UTC datetime string，非 `null` |
| `EntrySnapshot` | `entry_id`、`journal_id` | integer，均非 `null` |
| `EntrySnapshot` | `text` | string，非 `null` |
| `EntrySnapshot` | `notes` | string 或 `null`；私人补充说明 |
| `EntrySnapshot` | `itinerary_item_id` | integer 或 `null`；保存的软关联 ID |
| `EntrySnapshot` | `photo_paths` | string[]；空时 `[]`，非 `null` |
| `EntrySnapshot` | `is_shared` | boolean；新条目为 `false` |
| `EntrySnapshot` | `order` | integer ≥ 1 |
| `EntrySnapshot` | `created_at`、`updated_at` | UTC datetime string，均非 `null` |

完整目标 `EntrySnapshot` 还要求以下字段；它们属于新 DTO，不改变旧运行模型的必填性：

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `photos` | `PhotoRead[]` | 必填，最多 20 个；无照片时 `[]`；与 `photo_paths` 顺序和 key 完全一致 |
| `itinerary_item_status` | `"current" \| "historical" \| "missing" \| "unlinked"` | 必填；`unlinked` 当且仅当 `itinerary_item_id` 为 `null` |

`itinerary_item_status` 描述软关联状态，并非缺失外部数据的 `available/unavailable` 状态。它不把一个缺失的活动评为好坏。条目 `updated_at >= created_at`；所有照片的 `entry_id` 必须等于所在条目 ID，照片 ID 与 key 在条目内唯一。完整日志的条目均属于其 `journal_id`、entry ID 唯一、排序从 1 连续递增。

## 5. 照片上传、存储和删除

使用后端私有本地目录，由环境变量 `JOURNAL_STORAGE_ROOT` 指定。文件 key 固定为 `journal/photos/<16..64位A-Za-z0-9_-随机名>.<jpg|png|webp>`，MIME 与扩展名必须相符。不得将该目录整体挂载为静态资源；数据库与 API 中不能暴露服务器绝对路径。以后可以改为对象存储，保留相同 API 字段和受控下载行为。

### 5.1 上传请求与响应

上传传输为 `multipart/form-data`。文件使用 `UploadFile`；附带字段由 `PhotoUploadMetadata` 验证：

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `file` | binary file | 必填；一个请求一张图 |
| `caption` | string | 可省略；最多 1,000 字符；省略映射为 `null`，空字符串可保留 |

上传成功后照片立即关联到 URL 指定的 entry，加入其 `photo_paths` 和 `photos`。不需要客户端再次 PATCH 才生效。

`PhotoRead` 是 owner 的响应 schema：

| 字段 | JSON 类型 | 约束 |
| --- | --- | --- |
| `photo_id` | integer | 正整数，非 `null` |
| `entry_id` | integer | 正整数，非 `null` |
| `file_path` | string | 服务器生成的私有 storage key，非 URL，非 `null` |
| `caption` | string 或 `null` | 非私人 notes；分享选中图片时会进入公开快照 |
| `content_type` | `"image/jpeg" \| "image/png" \| "image/webp"` | 根据文件实际解码结果确定 |
| `size_bytes` | integer | 保存后的字节数，1..10,485,760 |
| `uploaded_at` | UTC datetime string | 非 `null` |
| `download_url` | string | 当前服务的 owner 鉴权下载路径，非 `null` |

首版上传限制为每张原始文件最多 **10 MiB**、解码像素数最多 **20,000,000**、每条目最多 **20 张**，接受 JPEG、PNG、WebP 静态图。检测真实文件内容，不能只信文件名或客户端 MIME；拒绝损坏图片、动画和 SVG。生成随机文件名，移除 EXIF/定位信息后重新编码。图片处理失败时不得留下可见条目引用；数据库失败时清理新文件。

上述要求是未来的合同验收标准，不表示当前程序已经具备文件上传或图片处理能力。

### 5.2 `photo_paths` 的兼容引用规则

目标创建请求保留此字段过渡，但只允许 `[]`，任何非空数组均返回 422。目标 PATCH 中的每个 key 必须已经由服务器上传接口发放，且属于同一 entry、同一 journal 的当前 owner；它仅可重排或移除本 entry 的现有照片。不能通过传入他人 key、另一个条目的 key、外链或本地路径复制读取权限；此类引用统一 404，不披露文件存在性。

新建 entry 时使用 `photo_paths: []`，取得 entry ID 后再向其上传照片。空数组替换会解除原照片关联并启动私有源文件清理；分享快照的独立照片副本不受此操作影响。提交新引用集合和清理应有事务/失败补偿，不能先删文件再因校验失败留下损坏记录。

拒绝重复 key，返回 422；上传照片顺序为添加顺序，PATCH 中的数组顺序成为新的照片展示顺序。owner 下载每次验证 entry → journal → owned trip，猜测 `photo_id` 不能绕过权限。

### 5.3 删除语义

`DELETE /photos/{photo_id}` 删除 owner 的源照片并更新所在 entry 的引用列表。`DELETE /entries/{entry_id}` 删除源条目、源照片，并重排剩余条目的 `order`。已发布分享为独立快照，删除或编辑源条目/源照片不会自动修改快照；用户如需停止公开，必须撤销对应分享。

删除 trip 或所属 journal 时，所有分享立即失效，不能因物理文件稍后清理而仍能公开下载。快照文件的异步清理可以重试，但鉴权必须先失效。本版不提供“删除源内容同时撤销全部相关分享”的隐式操作；owner 使用分享列表和撤销接口管理这些快照。

## 6. 分享创建与快照边界

### 6.1 目标分享请求

`ShareSnapshotRequest.entry_ids: list[int]` 为必填且至少一个 ID；每个 ID 必须属于当前 journal，且 journal 的 trip 属于当前 owner。任一 ID 不合格时整体 404，不创建部分分享，也不返回哪个 ID 有效。与现有 stub 一致，重复 ID 按第一次出现保留，公开顺序按去重后的请求顺序确定。

创建分享时冻结所选条目的公开正文、全部照片及 caption，以及它们的展示顺序。`entry_ids` 按条目选择内容，不支持逐张选择照片；界面需在创建分享前展示将公开的全部照片。

快照写入必须在同一逻辑操作中完成：校验所有权 → 确定选中集合 → 创建公开投影与照片副本 → 使分享可读。任一阶段失败不产生部分可见链接。

分享需保存公开内容快照及独立照片引用。仅保存源 `entry_id` 并实时查询正文会使后续编辑影响分享，不符合快照语义。数据库草稿中的 `journal_share_entry` 因此需要扩展，具体表结构由 M4 维护。

以下数据永不进入公开快照：

- `notes`，无论是否为空；
- user 的 ID、姓名、email，trip 的预算、日期和原始请求；
- 内部 `journal_id`、`entry_id`、`itinerary_item_id`、源 `photo_id`、`file_path` 和 `photo_paths`；
- 未被选择的条目、照片或其他日志内容；
- 照片 EXIF 定位信息及服务器物理路径。

分享不会自动公开 journal.title，因为当前请求只授权了所选条目。正文和照片本身可能包含用户主动写入的地点或身份内容；API 不进行猜测性删改，创建前展示公开预览。

### 6.2 `ShareSnapshotRead` 仅供 owner 管理

本目标响应采用独立模型，不修改旧 `ShareRead.entries` 的类型；目标管理响应不返回任何条目正文、notes、照片元数据或源文件 key。

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `share_id` | string | `shr_` 加 32 位小写 hex；owner 管理标识，非 token，非 `null` |
| `journal_id` | positive integer | 所属日志，非 `null` |
| `selected_entry_ids` | positive integer[] | 至少 1 个且唯一；仅 owner 可见，保留去重后的请求顺序 |
| `created_at` | UTC datetime string | 非 `null` |
| `revoked_at` | UTC datetime string 或 `null` | 未撤销为 `null`；撤销时间不能早于创建时间 |
| `share_url` | string 或 `null` | 可省略 / 默认 `null`；仅创建响应非 `null`，格式 `/api/journal/shares/<43字符share_code>` |

新建分享不修改源条目的 `is_shared`。源数据删除不影响快照；分享无默认过期但可由 owner 撤销。已撤销分享的 `share_url` 必须为 `null`。创建返回模型的调试表示隐藏 `share_url`；业务和访问日志仍需主动脱敏，不能把模型校验当作日志泄漏防护已经完成。

### 6.3 token 与 owner 管理

`share_id` 与 `share_code` 分离。`share_code` 使用安全随机生成器，只通过创建响应的 `share_url` 交给 owner；仅保存其 SHA-256 哈希用于查找，避免日志记录原始 token。owner 如丢失 URL，可撤销旧分享并重新创建；列表不返回、也不重建旧 token。

`GET /{journal_id}/shares` 参数为 `limit: integer = 20`，范围 1..100；`cursor: string | null = null`，不透明游标。稳定排序为 `created_at DESC, share_id DESC`，下一页严格位于游标之后。无效游标或游标不属于该 journal 返回 422。响应 `JournalSharePage`：

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `items` | `ShareSnapshotRead[]` | 本页数据，非 `null` |
| `next_cursor` | string 或 `null` | 仅有下一页时非 `null` |
| `has_more` | boolean | 与 `next_cursor != null` 一致 |

列表项复用 owner 管理模型 `ShareSnapshotRead`，其中 `share_url` 必须为 `null`，不重新发放 token。列表最多 100 项，`share_id` 在页内唯一。`selected_entry_ids` 仅是 owner 可见的管理元数据，不作为公开访问凭据。

`DELETE /share-management/{share_id}` 只允许 owner。存在且已撤销的本人分享重复删除仍为 204；不存在或属于他人则 404。撤销后所有公共正文与图片请求统一 404。本版无默认到期时间，不接收 `expires_at`；未来新增自动到期时另行增加可选字段及过期验收。

## 7. 匿名读取 schema

格式不合法的 token / public_photo_id 返回 422，错误只包含字段位置、通用消息和类型，不回显凭证。公共路由仅以有效 `share_code` 取得一个分享快照，无需访问 users/trips 的私人响应。格式合法但未知、撤销或所属 trip 已删除的 token 统一返回 404 `Share not found`。

`PublicShareRead`：

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `entries` | `PublicSharedEntry[]` | 仅当前分享快照的选中条目，按公开 `order` 升序 |
| `created_at` | UTC datetime string | 分享快照创建时间，非 `null` |

`PublicSharedEntry`：

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `text` | string | 创建分享时冻结的公开正文，非 `null` |
| `order` | integer ≥ 1 | 在这个分享内部的连续顺序；不泄漏原日志中未选条目的间隔 |
| `photos` | `PublicPhotoRead[]` | 该选中条目快照的全部照片；没有则 `[]` |

`PublicPhotoRead`：

| 字段 | JSON 类型 | 规则 |
| --- | --- | --- |
| `public_photo_id` | string | `pub_` 加 32 位小写 hex；这个快照内的随机标识，非 `null` |
| `caption` | string 或 `null` | 创建分享时的 caption |
| `content_type` | `"image/jpeg" \| "image/png" \| "image/webp"` | 非 `null` |
| `download_url` | string | 仅当前 share 下的受控照片接口路径，非 `null` |

公共图片下载每次验证 token 有效、分享未撤销、photo 属于该分享的选中条目快照；不能仅凭 storage key 返回文件。公共图片 URL 必须为 `/api/journal/shares/<43字符share_code>/photos/<public_photo_id>`，结尾 ID 与字段完全相同；一个公开响应内的所有照片 URL 属于同一 share，照片公开 ID 不重复。不同 share 的 `public_photo_id` 不可交叉使用。不得把 owner 的 `PhotoRead` 原样序列化给公众。

公共 JSON 和照片返回 `Cache-Control: no-store`、`Referrer-Policy: no-referrer`；照片另带 `X-Content-Type-Options: nosniff`，页面/响应带 `X-Robots-Tag: noindex, nofollow`。读取时不把用户正文作为 HTML 执行。访问日志对 token 路径脱敏。撤销能阻止后续服务端访问，但不能收回访问者已下载的内容；产品分享说明应准确表达这一点。

## 8. 行程项软关联与公开 service 边界

保存 `itinerary_item_id` 不创建跨模块外键，不根据行程重新生成级联删除日志。旧活动历史仍在时，解析为 `historical`；已找不到时为 `missing`；客户端据此提示“该活动已不在当前行程中”，而不是清空原 ID。

统一依赖以下目标公开函数，类型均定义于拥有该数据的模块 schema：

```python
from sqlmodel import Session
from app.trips.schemas import TripInputSnapshot
from app.itinerary.schemas import ItemReference

app.trips.service.get_trip_snapshot_for_user(
    session: Session,
    trip_id: int,
    user_id: int,
) -> TripInputSnapshot | None

app.itinerary.service.resolve_item_reference(
    session: Session,
    trip: TripInputSnapshot,
    item_id: int | None,
) -> ItemReference
```

`ItemReference` 的字段为 `item_id: int | None`、`version: int | None`、`day: date | None`、`status: Literal["current", "historical", "missing", "unlinked"]`。调用前必须先取得当前用户拥有的 `TripInputSnapshot`；resolver 只在该 trip 内查找，另一个 trip 的 ID 与不存在的 ID 一样得到 `missing`，不能泄漏其内容。`item_id=None` 得到 `unlinked`，当前版本优先，否则返回包含该稳定 ID 的最高历史版本。原运行函数 `get_trip_for_user(...) -> TripRead | None` 保持不变；以上是新增目标函数，尚未实现。

为保证旧日志存活，允许保存一个已经失效或当前无法解析的软关联 ID，响应标为 `missing`；不因为 soft link 失效拒绝读取/更新正文。`itinerary_item_id` 自身不授予访问其他 trip 活动的权限。

日志模块仅发布以下目标跨模块读取函数，其他模块必须先通过 trips 授权；不得调用日志的私有查询或 models：

```python
app.journal.service.get_journal_snapshot_for_trip(
    session: Session,
    user_id: int,
    trip: TripInputSnapshot,
) -> JournalSnapshot | None
```

函数须通过 `get_trip_snapshot_for_user(session, trip.id, user_id)` 再次验证当前归属，不能把传入快照当作授权凭证；`TripInputSnapshot` 故意不含 `user_id`。无授权、trip 已删除或未创建日志返回 `None`。返回包含私人 `notes`，只能用于该 owner 的请求处理，不能转送到公共分享或另一个用户。该函数是受 owner 权限约束的读取入口，不能作为匿名分享读取的快捷路径。照片和分享的修改函数仅为 journal 路由内部实现，不作为跨模块共享入口。

## 9. 删除与一致性

条目、照片和分享创建/修改需要持久化。读取不得返回固定示例 ID，不得在 GET 中自动生成日志。PATCH 只修改被传入的字段，并使 `updated_at` 更新；照片添加/删除也更新所属条目的 `updated_at`。

数据库事务与文件写入不是一个原子事务，实施时需要临时文件、提交后生效及失败清理机制。快照在全部照片准备好之前不可公开，失败时不能只发布部分选中内容。删除原始文件与清理快照要区分引用，不能删掉仍属于有效快照的图片。分享撤销的授权变化优先于物理文件清理。

条目排序、一个 trip 一本的唯一性、分享选中集合与公开快照的一致性，均需通过并发与持久化测试验证，不能靠前端校验代替。

## 10. 示例

owner 创建条目：

```json
{
  "text": "清晨登上槟城山，看见海峡上的日出。",
  "notes": "私人备注：下次提前预约。",
  "itinerary_item_id": 42,
  "photo_paths": []
}
```

owner 创建分享：`POST /api/journal/8/share`

```json
{"entry_ids": [21, 23]}
```

owner 的 201 响应使用独立 `ShareSnapshotRead`，不携带私人正文：

```json
{
  "share_id": "shr_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "journal_id": 8,
  "selected_entry_ids": [21, 23],
  "created_at": "2026-12-06T09:00:00Z",
  "revoked_at": null,
  "share_url": "/api/journal/shares/ccccccccccccccccccccccccccccccccccccccccccc"
}
```

持链接者调用 `GET /api/journal/shares/ccccccccccccccccccccccccccccccccccccccccccc` 得到独立公共响应：

```json
{
  "entries": [
    {
      "text": "清晨登上槟城山，看见海峡上的日出。",
      "order": 1,
      "photos": [
        {
          "public_photo_id": "pub_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "caption": "山顶日出",
          "content_type": "image/jpeg",
          "download_url": "/api/journal/shares/ccccccccccccccccccccccccccccccccccccccccccc/photos/pub_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        }
      ]
    },
    {"text": "晚上在夜市尝试当地小吃。", "order": 2, "photos": []}
  ],
  "created_at": "2026-12-06T09:00:00Z"
}
```

源条目的私人 notes、原 `entry_id`、未选中的第 22 条均不出现。后来编辑第 21 条正文，以上快照不变；撤销该分享后正文和该分享的图片接口全部返回 404。

## 11. 错误契约

现有错误使用 FastAPI `{"detail": "..."}`；422 保持 FastAPI validation error 的 `detail` 数组形状。不能把上传的图片字节、私人正文、token 或文件绝对路径回显到错误或日志。

| HTTP 状态 | 条件 | detail / 说明 |
| --- | --- | --- |
| 401 | owner 接口未登录 | 沿用当前认证 dependency 的错误；公共分享不要求登录 |
| 404 | trip 不存在或不属于当前用户 | `Trip not found` |
| 404 | journal 不存在或不可访问 | `Journal not found` |
| 404 | entry 不存在或不可访问 | `Entry not found` |
| 404 | 创建分享时任一 entry 不属于指定 journal | 沿用 `Journal not found or entry not found` |
| 404 | 照片不存在、无权引用或不属于指定 entry/share | `Photo not found` |
| 404 | 公开 share token 格式合法但未知、撤销或所属 trip 已删除 | `Share not found` |
| 409 | trip 已有一本日志 | `Journal already exists for this trip` |
| 409 | 每条目照片数达到 20 张上限 | `Photo limit reached` |
| 413 | 上传文件超过 10 MiB 大小限制 | `Photo exceeds upload size limit` |
| 415 | 不是允许的真实图片类型 | `Unsupported image type` |
| 422 | 空文本、显式非法 null、非法 ID、空选中列表、重复照片 key、非法 cursor、图片损坏/像素超限 | 字段级 validation error；不输出提交值 |
| 503 | 私有文件存储暂不可用或快照无法完整生成 | `Journal storage temporarily unavailable`；不产生部分可见分享 |

已撤销本人 share 的重复 DELETE 返回 204；已经删除的 entry/photo 再 DELETE 返回 404。公共读取不得用 403/410 区分不存在、越权或撤销，避免枚举。

## 12. 实施验收要求

业务实现需在 `backend/tests/journal/` 覆盖以下验收场景：

1. 创建 → 读取 → PATCH → 再读取保留数据；PATCH 未传字段不变；真实 ID 来自响应。
2. 一个 trip 只能有一本日志，并发创建仅一次成功；未创建前 GET 404。
3. 所有 owner ID 路径均覆盖他人资源 404，包括 entry/photo/share；不能依赖仅有 trip_id 的两条路由测试。
4. 分享选中多个 entry 时逐个验证同 journal；混入他人、其他 journal 或不存在 ID，整个操作失败，无部分分享。
5. 公共 JSON 使用严格公开 schema；notes、内部 ID、存储 key、未选中条目和照片均不出现。
6. 编辑、重排、删除源条目及照片不改变已生成的快照；删除 trip 或撤销分享立即使所有公共读取 404。
7. 公共图片必须验证当前 share 的成员关系；另一 share 的 public_photo_id、owner photo_id、任意 storage key 无法下载。
8. 上传覆盖 MIME 伪造、损坏图片、超限文件/像素、EXIF 清除、目录穿越、重复 key、他人 key，以及数据库/文件系统失败清理。
9. 顺序修改后连续、唯一，缺失 soft link 保留正文和原 ID；当前/历史/失效/未关联四种状态都有测试，跨 trip 不泄漏。
10. `is_shared` 展示标记不能授予或撤销公开权限；只有有效 share token 与选中快照成员关系决定读取。
11. owner 分享列表分页稳定、游标有 journal 作用域；错误、日志和公共返回不包含原始 token 或私有文件路径。

实施顺序：契约验收 → 增加私有表及 Alembic migration → 实现持久化、文件存储和鉴权 → 完成 pytest → 切换运行路由与 OpenAPI → 更新前端 API 类型。迁移编号与集成负责人协调，迁移链保持单一 head。
