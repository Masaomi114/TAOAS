# TAOAS 后端：Oracle 11g 使用说明

后续后端功能开发、联调和数据库验收统一使用 **Oracle 11g**，MySQL 适配已取消。
开发使用 `TAOAS_DEV`，数据库集成测试使用独立的 `TAOAS_TEST`。
新增模型、查询和迁移必须在 Oracle 11g 上验证；现有 SQLite 测试仅用于回归检查，
不能代替 Oracle 验收。本文后半部分保留的 SQLite/PostgreSQL 说明属于早期版本参考，
不再作为新功能的开发环境配置。日常开发请使用下面的 Oracle 启动流程。

Oracle 支持基于 `v0.1.0-ea`（`d2ece8376aa2bb016f64eede6fb3d8db5acdf54a`）。
保留 FastAPI、同步 SQLModel/SQLAlchemy、Alembic 和原有 HTTP API；React/Vite
前端与 Android 只访问 FastAPI，不能持有数据库密码或直接连接 Oracle。
初始化适用于空 schema。已有 SQLite 数据需要单独规划迁移。

## 平时查看开发效果：一个窗口启动

初次安装依赖、创建账户和导入演示数据后，日常不需要重复这些步骤。
先在原后端/前端终端按 Ctrl+C 停止旧服务，然后双击仓库根目录的
`start-dev.cmd`（可创建它的桌面快捷方式）。也可在 PowerShell 执行：

```powershell
.\start-dev.cmd
```

第一次运行会让你确认 host、port、SID/service_name、服务名和 Client 目录；
Client 默认从已安装 Oracle 的注册表中查找。确认无误可按回车，实际监听参数不同
则修改。它只保存这些非秘密参数到 `backend/oracle-dev.local`，该文件被 Git 忽略，
不能在里面放密码。以后每次仅隐藏输入一次 TAOAS_DEV 密码。

脚本自动运行 Alembic upgrade head，再在同一窗口启动 FastAPI（支持 reload）和
Vite（热更新），就绪后打开 `http://localhost:5173`。代码修改通常自动刷新；
修改依赖或后端配置时重启。按 Ctrl+C 停止本次启动的两个服务。它不会结束旧进程，
端口占用时会提示先关闭旧服务；不会创建账户、导入演示数据或重置旅行。
数据库密码只在后端子进程环境中保留，不落盘、不出现在命令参数、不传给 Vite。

下次修改连接参数可运行 `start-dev.cmd --configure`。OracleServiceXE 和监听器
仍需正常运行；该入口不修改 Windows 服务，也不需要重新输入服务启动命令。

## Windows 安装与兼容性

在 PowerShell 执行。无需激活虚拟环境，也无需修改执行策略：

```powershell
# 从仓库根目录进入后端
Set-Location .\backend
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# 仅在 .env 不存在时复制，不能覆盖已有配置：
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

验证环境：Python 3.13.5 x64、python-oracledb 3.4.2、
SQLAlchemy 2.1.6、SQLModel 0.0.48。requirements 保留现有 SQLAlchemy/SQLModel
版本范围；驱动固定 3.4.2，避免升级后失去旧 Client 支持。

Oracle 11g **必须使用 Thick 模式**。3.4.2 的官方文档支持 Python 3.13、
11.2 Client 和 11.2 数据库；新版驱动对 Client 的要求不同，不能直接升级。
验证使用 Oracle XE 11.2.0.2.0 x64，Client 实际版本由
`oracledb.clientversion()` 确认为 `(11, 2, 0, 2, 0)`。检查版本时应同时查看
数据库连接版本和实际加载的 Client，不能仅凭安装目录或 DLL 文件名判断。

更换 Client 前，应核对精确补丁版本的互操作性。Oracle 的 Client/Server
互操作矩阵为 MOS 207303.1，可能需要 Oracle 支持账号。不要仅凭“19c Client
支持 11.2”的概述推断它支持所有 11.2 补丁组合。此配置使用已有 11.2 Client，
无需升级或替换数据库。
SQL Developer 的 JDBC 驱动不能代替 Python 应用的 Oracle Client。

官方依据：

- [python-oracledb 3.4.2 安装、Python/Client/数据库兼容性](https://python-oracledb.readthedocs.io/en/v3.4.2/user_guide/installation.html)
- [Thick 模式初始化](https://python-oracledb.readthedocs.io/en/v3.4.2/user_guide/initialization.html)
- [SQLAlchemy Oracle 方言、sequence、分页和 LOB](https://docs.sqlalchemy.org/en/21/dialects/oracle.html)

## 启动数据库并核实真实连接参数

连接前检查 Windows 数据库服务和监听器。数据库服务运行后，还需要确认监听器
注册的 SID/service_name、监听端口及数据库字符集，不能只根据默认值填写。
若数据库服务停止，在管理员 PowerShell 执行：

```powershell
Start-Service OracleServiceXE
Get-Service OracleServiceXE, OracleXETNSListener
# 完整 XE 安装的监听器路径可从注册表读取
$oracleHome = (Get-ItemProperty 'HKLM:\SOFTWARE\ORACLE\KEY_XE').ORACLE_HOME
& (Join-Path $oracleHome 'bin\lsnrctl.exe') status
```

然后在普通 PowerShell 配置本机 Client，路径只通过后端配置传入：

```powershell
# 从仓库根目录进入后端
Set-Location .\backend
$env:ORACLE_THICK_MODE = 'true'
# 完整 XE 安装可从注册表读取路径；其他 Client 请填写实际目录
$oracleHome = (Get-ItemProperty 'HKLM:\SOFTWARE\ORACLE\KEY_XE').ORACLE_HOME
$env:ORACLE_CLIENT_LIB_DIR = Join-Path $oracleHome 'bin'
# 按需设置 ORACLE_CLIENT_CONFIG_DIR，目录中可放 tnsnames.ora / sqlnet.ora。
.\.venv\Scripts\python.exe -m scripts.oracle_setup inspect
```

按提示填写监听 host、port、SID 或 service_name、账户名。密码在本机隐藏输入，
不要放入命令行参数、日志或 Git。检查脚本输出连接实际版本、
数据库名、实例/SID、service 和两种字符集，不读取 SQL Developer 保存的密码。
应用/迁移/测试共享 Client 初始化函数，在首次 DBAPI 连接之前初始化；离线生成
SQL 与 SQLite 测试不会加载 Client。Client 模式/路径在进程内不能随意切换，
修改后应重启 Python。

## 独立用户/schema 初始化

Oracle 的用户拥有同名 schema；不执行 MySQL 的 `CREATE DATABASE`。
开发固定使用 `TAOAS_DEV`，集成测试固定使用 `TAOAS_TEST`，应用不能使用
SYS、SYSTEM 或 SYSDBA。管理员仅用于检查和创建账户：

```powershell
.\.venv\Scripts\python.exe -m scripts.oracle_setup init
```

如果当前 Windows 账户具备 Oracle 本地 OS 管理权限，可用本地认证检查和初始化：

```powershell
$env:ORACLE_SID = 'XE'
.\.venv\Scripts\python.exe -m scripts.oracle_setup inspect --local-admin
.\.venv\Scripts\python.exe -m scripts.oracle_setup init --local-admin
```

此选项仅允许 inspect/init，不能用于启动应用、迁移或运行测试。
初始化时隐藏输入两套新账户密码。若使用普通网络管理员登录，可输入有创建用户/
授权能力的账户（例如 SYSTEM），不能把它配置为应用用户。
脚本先查两个同名用户及对象；任何一个已存在就退出，不重置密码、不授予新权限、
不接管已有 schema。先由负责人确认其用途，再决定后续工作。
脚本要求选择**已有**永久和临时表空间，隐藏输入两套新密码并确认，最后显示操作范围。
仅执行两个用户的创建以及：

- `CREATE SESSION`、`CREATE TABLE`、`CREATE SEQUENCE`；不授予 DBA、RESOURCE 或无限表空间。
- 所选永久表空间每个用户 `100M` 配额；应用表、索引、LOB 使用该默认表空间。

不需要创建触发器、视图、过程或新表空间。Oracle DDL 隐式提交；失败可能已创建
部分用户/对象，脚本只报告错误代码，不输出带密码的 SQL，也不自动回滚或重建。
已有账户必须人工核对权限/配额及用途，本脚本不会覆盖它们。

## DATABASE_URL 与 .env

`.env.example` 保留 SQLite 默认值，并增加安全 Oracle 占位示例。配置 Oracle 时
只启用一条 `DATABASE_URL`。用户名、密码中的特殊字符必须分别 URL 编码，
例如 `@` → `%40`、`#` → `%23`、`/` → `%2F`、`%` → `%25`。
不要对整个 URL 编码，不要添加 `charset=utf8mb4`。

```dotenv
# 使用服务名；服务可能映射到一个或多个实例：
DATABASE_URL=oracle+oracledb://TAOAS_DEV:URL_ENCODED_PASSWORD@HOST:1521/?service_name=SERVICE
# 或使用 SID；URL 路径在本方言中表示实例 SID：
# DATABASE_URL=oracle+oracledb://TAOAS_DEV:URL_ENCODED_PASSWORD@HOST:1521/SID
ORACLE_THICK_MODE=true
ORACLE_CLIENT_LIB_DIR=C:/Oracle/your-compatible-client
# 可选：
# ORACLE_CLIENT_CONFIG_DIR=C:/Oracle/network/admin
FAKE_AUTH=true
```

Windows 路径可在 dotenv 中用正斜线，或在 PowerShell 中使用单引号字符串。
环境变量优先于 `backend/.env`。密码仅留在受保护的后端配置或进程环境；
`.env` 不入 Git。也可以用下文隐藏输入命令，完全不把数据库密码写入文件。
`SETTINGS_ENCRYPTION_KEY` 仍用于数据源 API 密钥的 Fernet 加密：保存后不要更换。

## 迁移与每次启动的完整命令

**推荐隐藏输入方式**（每次分别输入开发账户密码，不将 URL 打印到控制台）：

```powershell
# 从仓库根目录进入后端
Set-Location .\backend
$env:ORACLE_THICK_MODE = 'true'
# 完整 XE 安装可从注册表读取路径；其他 Client 请填写实际目录
$oracleHome = (Get-ItemProperty 'HKLM:\SOFTWARE\ORACLE\KEY_XE').ORACLE_HOME
$env:ORACLE_CLIENT_LIB_DIR = Join-Path $oracleHome 'bin'
# 首次初始化或有迁移更新时执行；必须是 TAOAS_DEV：
.\.venv\Scripts\python.exe -m scripts.oracle_setup migrate
# 每次启动；同样使用 TAOAS_DEV：
.\.venv\Scripts\python.exe -m scripts.oracle_setup serve
```

隐藏输入脚本仅把 URL 放进子进程环境，仍由 `DATABASE_URL` 配置 FastAPI/Alembic。
若已在 `.env` 正确配置，则可直接执行：

```powershell
.\.venv\Scripts\python.exe -m alembic heads
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
# 停止服务：Ctrl+C；文档 http://127.0.0.1:8000/docs
# 可选演示数据，只有明确需要时才执行：
.\.venv\Scripts\python.exe -m scripts.seed_demo
```

Oracle 启动和 seed_demo **只检查 Alembic head，不执行 create_all 补表**；
漏迁移会报错。FAKE_AUTH 仍创建固定开发用户 ID=1，不修改已有冲突账户。
不要盲目 stamp，也不要执行 seed_demo --reset 清理已有旅行。

桌面启动器 `python -m app.launcher` 仍优先读取进程环境，其次
`%LOCALAPPDATA%\TAOAS\.env`，默认数据库为该目录下的 `taoas.db`；它不是
默认读取 `backend/.env` 来选择桌面数据库。需要 Oracle 时应显式给启动器提供
开发 `DATABASE_URL` 和 Client 配置；启动器会先运行迁移。已发布的旧 TAOAS.exe
不包含这些源码改动和依赖，需要重新构建才能使用 Oracle 支持。

## 在 Oracle 开发环境使用演示数据

保留正在运行的后端/前端窗口，另外打开 PowerShell：

```powershell
# 从仓库根目录进入后端
Set-Location .\backend
$env:ORACLE_THICK_MODE = 'true'
# 完整 XE 安装可从注册表读取路径；其他 Client 请填写实际目录
$oracleHome = (Get-ItemProperty 'HKLM:\SOFTWARE\ORACLE\KEY_XE').ORACLE_HOME
$env:ORACLE_CLIENT_LIB_DIR = Join-Path $oracleHome 'bin'
.\.venv\Scripts\python.exe -m scripts.oracle_setup seed
```

按提示填写已核实的监听地址、端口、SID 或 service_name，以及账户 `TAOAS_DEV`，
隐藏输入开发账户密码。seed 入口复用原 scripts.seed_demo，
在子进程中明确传入 Oracle DATABASE_URL，避免在新终端误写默认 SQLite。
只允许 TAOAS_DEV，拒绝 TAOAS_TEST 和本机管理员身份，不提供 --reset。

演示内容为 George Town → Langkawi、Ipoh 和 Melaka 三个旅行，属于临时用户 ID=1。
日期按运行当天向后安排。重复执行不会重复添加相同演示旅行，会更新它们的日期和
演示字段；不删除其他旅行。完成后刷新前端旅行列表或访问 `/api/trips`。
目的地、预算、行程、日记模块在 v0.1.0-ea 中仍有 stub，演示数据不会实现未完成的功能。

## Oracle 11g 存储决策和迁移影响

只保留已有三张表：`user_account`、`trip_plan`、`datasource_setting`；
四个业务模块仍是 stub，不创建讨论中的业务表，不跨模块查询表。
没有改变请求/响应 schemas 和 API 字段。

- 主键使用 `user_account_seq`（从 2 开始，为临时用户 ID=1 留位）、
  `trip_plan_seq`、`datasource_setting_seq`。SQLAlchemy INSERT 使用 NEXTVAL 和
  RETURNING，可 refresh。sequence 不保证连续，也不跟随任意人工指定的 ID；
  除规定的 ID=1 外不要直接写 ID。无 SELECT MAX(id)+1，也不使用 12c IDENTITY。
- `interests` 在 Oracle 存为 ASCII 转义的 JSON 文本/NCLOB，读回仍为 list；
  可复用的 JSON 类型也支持 dict，其他数据库保持原 JSON 类型。
- 无长度限制的 payload 文本（包括旅行说明、城市、用户名称、加密密钥）在 Oracle
  使用 NCLOB，内容为 JSON 字符串字面量。空字符串存为两个引号，NULL 仍为 NULL；
  ASCII 转义避免旧数据库/国家字符集对中文、emoji 的破坏。不修改数据库全局字符集。
  这些 LOB 不用于 SQL 比较/排序/索引；现有查询只按 ID、用户 ID、service 查询，
  seed_demo 在 Python 中比较旅行内容。手写 SQL 看到的是编码文本，应经 ORM 类型读写。
- 唯一键 `email` 为 NVARCHAR2(1000)，`service` 为 NVARCHAR2(64)，以支持索引，
  不使用 LOB 比较。当前 API 没有用户注册字段，service 为固定四种已知服务；
  将来新增用户注册 API 时应评估索引键长度与已核实的国家字符集。
- 日期保持 DATE；时间使用 TIMESTAMP(6)，按现有约定保存无时区 UTC，保留微秒。
  带时区输入先转换为 UTC。bool 显式使用整数存储并读回 Python bool，避免新版方言离线生成 11g 不支持的 BOOLEAN。
  budget 保持原 API 的 float，Oracle 使用 BINARY_DOUBLE 保留 IEEE 双精度，
  使用与原接口一致的浮点数语义。
- 主外键、唯一约束和现有旅行用户索引保留；标识符最大长度设为 30，命名 sequence
  和索引均小于限制。分页禁用 FETCH FIRST，使用 ROWNUM 兼容语法。
  SQLite PRAGMA 和 check_same_thread 只应用于 SQLite。

必要修改了原三条建表迁移的 **Oracle 条件分支**，否则第一轮建表就会在无原生 JSON、
无自增的 11g 上失败，追加迁移无法补救。保留原 revision/down_revision，恰好一个
head：`0003_datasources_setting`；SQLite/PostgreSQL 分支保持原建表定义。
Oracle 降级只删除相应迁移创建的表（PURGE 防止本测试回收站残留）和 sequence，
不清空整个 schema 或全局回收站。已有 SQLite/PostgreSQL 部署不会重放已执行迁移，
因此无需修改数据。**已有手工 Oracle schema 不在此方案范围内**，不得 stamp 接管；
应先人工审查差异和数据，不能指望旧 revision 自动更新它。

## 测试与 CI

```powershell
# 从仓库根目录进入后端
Set-Location .\backend
.\.venv\Scripts\python.exe -m pip check
# 新建唯一临时目录，避免 Windows 旧 pytest 临时目录权限问题：
$oracleTestTemp = Join-Path $env:TEMP ('taoas-oracle-pytest-' + [guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $oracleTestTemp) { throw 'Unexpected existing test directory' }
.\.venv\Scripts\python.exe -m pytest -q --basetemp $oracleTestTemp
# 真实 Oracle 测试：服务可连接，且 TAOAS_TEST 完全为空后再执行：
.\.venv\Scripts\python.exe -m scripts.oracle_setup test
```

已有 SQLite 测试仍用每测试独立临时库；不会用旧 taoas.db。Oracle 离线测试检查
完整迁移 SQL、sequence/RETURNING、分页、文本/JSON 编码和 Client 初始化顺序。
离线通过不表示 Oracle 11g 连接或执行通过。

真实测试只接受 `oracle+oracledb` 和精确账户 `TAOAS_TEST`，连接后再次检查 USER
及所有 USER_OBJECTS；任何已有对象都会拒绝，开发 schema 和管理账户都会拒绝。
先 upgrade head、空库 downgrade base、再 upgrade，再测试 HTTP CRUD、用户隔离、
外键/唯一约束、ID=1 后自增、重连持久性、JSON、精度、微秒、布尔值、长文本、
中文、emoji、空字符串/NULL 和合成加密值。只在初始为空、成功完成迁移且对象清单
未改变时降级清理该次测试创建的对象。迁移失败或出现未知新对象时保留现场，不能自行清空重跑。
不要在测试期间向该 schema 写入其他数据或并发运行本测试。

未配置 TEST_ORACLE_URL 时明确 skip；配置后连接/迁移失败会失败而不是 skip。
可选择在后端环境配置此变量，但推荐隐藏输入脚本，避免密码出现在终端历史。
验证记录：

- Oracle XE/Client 11.2.0.2.0，Python Thick 模式，集成测试 6 passed。
  覆盖迁移、降级再升级、旅行 CRUD、隔离及存储类型。
- 开发 schema 迁移、FastAPI 启动及 `/docs`、`/health`、`/api/users/me` 检查通过。
- 本地后端回归 279 passed、2 skipped、1 xfailed；该次进程未配置 Oracle/PostgreSQL
  凭据，因此对应测试跳过。xfailed 来自原有 journal stub。
- `pip check` 和单一 Alembic head 检查通过。Starlette/httpx 有一条上游弃用警告。

现有 Ubuntu/Python 3.11/PostgreSQL 和 Windows/Python 3.13 检查完整保留，新增离线
测试自然随原 CI 执行。目前未增加 Oracle 11g CI：尚无本项目核实可合法分发的
11.2.0.2 镜像及精确 Client 组合。较新 Oracle Free 可另行评估许可和 CI 集成，
即使通过也不能证明 11g 兼容。不添加自托管 runner、不暴露本机数据库。

## Oracle 11g 参数绑定

SQLAlchemy 2.1 默认将 NCLOB 作为可扩展 NVARCHAR 输入。在 11g 上，LOB 后续
字符串的最大转换长度可能超过 4000 字节，即使实际字符串很短也可能触发 ORA-24816。
统一引擎通过 `do_setinputsizes` 显式绑定 NCLOB，并为索引键 NVARCHAR2 按声明
长度分配输入变量。单行和批量绑定使用相同规则，不需要改变表结构或缩短业务文本。

## 常见连接错误

| 错误 | 检查与处理 |
| --- | --- |
| DPY-3010 | Thin 不支持 11g。设置 ORACLE_THICK_MODE=true，重启进程并加载兼容 Client。 |
| DPI-1047 | 找不到可用 OCI。先核实盘符和 oci.dll 实际位置。检查目录是否含 oci.dll、Python/Client 是否同为 64 位、对应 VC 运行库及依赖；不要复制零散 DLL。 |
| DPI-1072 | Client 版本不受所用驱动支持；核对固定驱动版本和实际 Client，不仅检查安装目录名。 |
| DPY-2019 / Client 模式冲突 | 此进程已启用另一模式或已连接；统一配置并重启 Python，不能在连接后切换。 |
| ORA-12541 | 地址/端口错误或监听器未启动，先检查 lsnrctl status。 |
| ORA-12514 / ORA-12505 | 服务名/SID 未注册或配置混淆；数据库服务可能已停止。核对真实实例和监听注册结果。 |
| ORA-01017 / ORA-28000 | 用户密码或锁定状态问题；由账户负责人核实，不自动重置任何密码。 |
| ORA-28040 / ORA-03134 | 精确 Client/Server 版本或认证协议不兼容；查官方矩阵，不擅自降低认证安全设置。 |
| ORA-01031 / ORA-01950 | 缺少最小建表/sequence 权限或默认表空间配额，请管理员核对，不能直接授予 DBA。 |
| ORA-00942 | 未运行迁移、连错 schema 或部分 DDL 失败；先检查 Alembic current 与对象，不用 create_all/stamp 遮掩。 |
| ORA-24816 | 确认使用本分支最新的 NCLOB/NVARCHAR2 显式绑定逻辑；不通过删表、更改密码或缩短长文本绕过。 |
| ORA-00972 / ORA-00910 | 超过 11g 标识符/类型长度限制；审查迁移生成 SQL 和版本配置。 |
| ORA-01400 / ORA-02291 / ORA-00001 | 核对必填字段、外键或唯一约束。不要跳过约束或清空已有 schema。 |

排查问题时仅记录错误代码、版本和脱敏配置，不记录密码、完整连接 URL 或真实密钥。

---

以下是通用开发、模块合同和贡献说明；Oracle 环境按上文配置。

# TAOAS backend

The agreed [target API contract v1](contracts/v1/README.md) covers all team
modules, shared interfaces, snapshot schemas and implementation acceptance rules.
Its [OpenAPI design](contracts/v1/openapi.json) is separate from the current
running application's `contracts/openapi.json`. Regenerate the design with
`python scripts/export_target_openapi.py`; use `--check` to detect stale exports.

Travel All-in-One Assistant System is a university group project. This starter
uses Python 3.11+, FastAPI, SQLModel, Alembic, pytest, and httpx. A temporary
development login and user accounts are available; real authentication will be
implemented later. Outside data (weather, places, news, routes) goes through
`app/integrations/`; see "Using outside data in your module" below.

## 1. Create and activate a virtual environment

Open a terminal in the repository, then move into the backend folder. Run all
commands below from `backend/` so the default SQLite file stays in one place.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
```

On macOS/Linux, activate it with `source .venv/bin/activate` instead.
An activated environment keeps this project's packages separate from other
Python projects. If PowerShell blocks activation, you can use
`.venv\Scripts\python.exe` in place of `python` in the commands below.

## 2. Install dependencies and configure settings

```powershell
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS/Linux, use `cp .env.example .env` for the last command. Edit `.env` when
you need different settings. Environment variables override the `.env` file.
Never commit `.env` or API keys; `.env.example` contains safe examples only.

The default is `DATABASE_URL=sqlite:///./taoas.db`. SQLite requires no database
server. To use PostgreSQL, create a database on your PostgreSQL server, then set:

```dotenv
DATABASE_URL=postgresql://postgres:password@localhost:5432/taoas
```

The PostgreSQL driver is included in `requirements.txt`; application code does
not need to change. URL-encode special characters in usernames and passwords.
Restart the server after changing settings.

## 3. Run the server

```powershell
python -m uvicorn app.main:app --reload
```

Open <http://127.0.0.1:8000/docs> to explore and try the API. Stop the server
with Ctrl+C. The frontend development origin `http://localhost:5173` is allowed
by CORS.

The available endpoints are:

| Endpoint | Response |
| --- | --- |
| `GET /health` | `{"status":"ok","version":"0.1.0-ea"}` |
| `GET /api/trips/ping` | `{"module":"trips","status":"ok"}` |
| `POST/GET /api/trips`, `GET/PATCH/DELETE /api/trips/{trip_id}` | Current user's trips; see [trips contract](contracts/trips.md) |
| `GET /api/destination/ping` | `{"module":"destination","status":"ok"}` |
| `/api/destination/...` | Destination scoring (stub); see [destination contract](contracts/destination.md) |
| `GET /api/budget/ping` | `{"module":"budget","status":"ok"}` |
| `/api/budget/...` | Cost estimates (stub); see [budget contract](contracts/budget.md) |
| `GET /api/itinerary/ping` | `{"module":"itinerary","status":"ok"}` |
| `/api/itinerary/...` | Day-by-day plans (stub); see [itinerary contract](contracts/itinerary.md) |
| `GET /api/journal/ping` | `{"module":"journal","status":"ok"}` |
| `/api/journal/...` | Travel journal (stub); see [journal contract](contracts/journal.md) |
| `GET /api/users/me` | Current user's `id`, `name`, `email`, and `created_at` |
| `/api/datasources/...` | Data source settings for the integration lead; see [datasources contract](contracts/datasources.md) |

Health and ping routes are public availability checks. `/api/users/me` uses
`Depends(get_current_user)` from `app.core.auth` and never returns a password
hash. `.env.example` sets `FAKE_AUTH=true` (when unset, it is off): startup
creates tables if needed and seeds ID `1`, `Test User`, `test@taoas.local`.
Existing test account data is preserved on restart; a different account at ID 1
causes startup to fail.

`FAKE_AUTH` bypasses login for development. Set it to `false` and restart in any
environment that must require authentication. Protected routes then return 401
until real JWT authentication is implemented. See the [root README's dependency
example](../README.md#temporary-authentication) and [users contract](contracts/users.md)
for how feature modules should use the dependency without depending on user tables.

## 4. Run the tests

```powershell
python -m pytest
```

FastAPI's `TestClient` uses httpx to test the application in-process, so you do
not need to start a server. GitHub Actions runs these tests on every push and
pull request, on Ubuntu (Python 3.11, plus PostgreSQL) and Windows (Python 3.13);
every job must pass. Add feature tests in `tests/<module>/` as the project grows.
The shared test fixture replaces the database engine with a temporary SQLite
database for each test, including startup seeding; local `taoas.db` is never used.
Tests that need PostgreSQL run only when `TEST_POSTGRES_URL` points to an empty
test database (GitHub Actions sets it); otherwise they are skipped.

## 5. Demo data

Create the shared demo trips for the fake-auth test user (ID 1):

```powershell
python -m scripts.seed_demo
python -m scripts.seed_demo --reset
```

It adds George Town (Penang) to Langkawi, starting in 3 days for 3 days,
2 travellers, MYR 1,500, interests nature / local food / culture, plus an
Ipoh day trip and two days in Melaka. Dates are counted from today, so the
weather stays inside the 14-day forecast window. Running it again creates no
duplicates: the existing demo trips get today's dates. `--reset` first deletes
all of the test user's trips. It uses `DATABASE_URL` like the server and saves
trips through `app.trips.service`, never by writing to the table directly.

## 6. Version and production mode (the Windows app)

The release version is `__version__` in `app/__init__.py` (`0.1.0-ea`, shown
to people as "v0.1.0 EA"). It must equal `version` in `frontend/package.json`;
`tests/core/test_version.py` checks this. `/health` and `/docs` show it.

In production mode the backend also serves the built frontend. Set
`FRONTEND_DIST_DIR` to the output of `npm run build` (for example
`FRONTEND_DIST_DIR=../frontend/dist`) and FastAPI serves it at `/`: page
paths such as `/trips/3/budget` return `index.html` (no-cache), files in
`assets/` get a one-year cache, and `/api`, `/docs` and `/health` work as
before. Leave it unset in development; nothing changes then.

`app/launcher.py` starts everything as one program, which is what the
Windows app `TAOAS.exe` runs. From source:

```powershell
cd ..\frontend
npm run build
cd ..\backend
python -m app.launcher
```

It keeps its data in `%LOCALAPPDATA%\TAOAS` (not `backend/taoas.db`), creates a
`.env` there with its own `SETTINGS_ENCRYPTION_KEY` on the first run, runs the
migrations, and opens the browser. See [packaging/README.md](../packaging/README.md)
for the options and how the app is built.

## Project layout and team boundaries

- `app/main.py`: application, CORS, health check, and router registration.
- `app/launcher.py`: starts the backend and built frontend as one desktop program.
- `app/core/`: settings, database session dependency, authentication dependency,
  and serving the built frontend in production mode (`frontend.py`).
- `app/users/`: user accounts, public user schema, and `/api/users/me`.
- `app/trips/`: the shared trip API, available only through `/api/trips`.
- `app/destination/`, `app/budget/`, `app/itinerary/`, `app/journal/`: team modules.
- `app/integrations/`: the only way to reach outside services (weather, places,
  news, routes); see [integrations.md](contracts/integrations.md).
- `app/datasources/`: which provider each outside service uses, and its API key
  (the Data Sources page in the app).
- `alembic/`: database migration environment and revision files.
- `tests/`: automated tests, with one folder per module.
- `contracts/`: API contract documents and the exported `openapi.json`.
- `docs/`: design documents, such as the [database design draft](docs/database-design.md).
- `scripts/`: helper scripts, such as `export_openapi.py` and `seed_demo.py`.

Each team module has `router.py` (HTTP endpoints), `schemas.py` (request/response
contracts), `models.py` (owned tables), and `service.py` (business logic).
The destination, budget, itinerary, and journal modules currently have stub
endpoints and no tables; users owns `user_account` and trips owns `trip_plan`.
Read [the repository contributor rules](../AGENTS.md) before adding features.
Each module's contract in `contracts/` (for example the
[trips contract](contracts/trips.md)) lists its endpoints and public service
functions.
Document future public functions in the API contract before other modules call them.

## Database migrations

Add tables in the owning module's `models.py`, using the required table prefix.
The infrastructure in `core/db.py` imports all model modules so Alembic can
discover `SQLModel.metadata`. For a new module, register its models there too.
For database endpoints, inject a session with FastAPI's `Depends(get_session)`;
the dependency closes the session after each request.

For a fresh database with `FAKE_AUTH=false`, apply the included user migration
before starting the server:

```powershell
python -m alembic upgrade head
```

After adding or changing tables, create and review a new migration:

```powershell
python -m alembic revision --autogenerate -m "Describe the schema change"
python -m alembic upgrade head
```

Review the generated revision before applying or committing it. Alembic uses
the same `DATABASE_URL` as the app and supports SQLite and PostgreSQL. There is
an initial revision for `user_account`, followed by one for `trip_plan`.
With `FAKE_AUTH=false`, startup does not
create tables or seed users; use migrations for shared schema changes. With
`FAKE_AUTH=true`, startup calls `create_db_and_tables()` for local development.
If that has already created `user_account` in a local database, confirm it matches
the initial migration and run `python -m alembic stamp 0001_user_account` to mark
that existing schema before applying future migrations.

## Adding a migration when several people work at the same time

A migration is a small Python file in `alembic/versions/` that changes the
database (for example, adds your module's table). Alembic keeps migrations in
one straight line: each file names the one before it in `down_revision`.

```text
0001_user_account  <-  0002_trip_plan  <-  0003_budget_estimate  <-  ...
```

The newest migration is called the **head**. If two people both create a
migration on top of `0002`, Alembic gets two heads and does not know which one
comes first. The steps below avoid that. Run every command in PowerShell from
the `backend` folder with the virtual environment activated.

### 1. Sync with `origin/dev` first

Start from the newest `dev`, so you can see everyone's migrations:

```powershell
git fetch origin
git switch -c feature/budget-estimate origin/dev
```

If you already have a branch, bring in the latest `dev` instead:

```powershell
git fetch origin
git merge origin/dev
```

Then list the migrations that already exist:

```powershell
Get-ChildItem alembic\versions
python -m alembic heads
```

`alembic heads` should print exactly one revision, for example
`0002_trip_plan (head)`. Your migration goes after that one.

### 2. Create one migration per change

Add or change your tables in your module's `models.py` first. Then create one
migration for that change. Name it with the **next number** and your **module**:
`NNNN_<module>_<description>`. If the newest file is `0002_...`, yours is
`0003_budget_estimate`.

Alembic compares your models with a database that is already up to date, so
use a throwaway database for this. Your own `taoas.db` is not touched:

```powershell
$env:DATABASE_URL = "sqlite:///./migration_check.db"
python -m alembic upgrade head
python -m alembic revision --autogenerate -m "budget estimate" --rev-id 0003_budget_estimate
```

`--rev-id` sets the revision id, and the new file gets the same name:
`alembic\versions\0003_budget_estimate.py`.

### 3. Review the file before committing

Autogenerate is a helper, not a guarantee. Open the new file and check:

- `revision = "0003_budget_estimate"` and `down_revision` is the head you saw in
  step 1 (for example `"0002_trip_plan"`).
- `upgrade()` only creates or changes **your module's** tables (with your prefix,
  such as `budget_`). Delete anything that touches other modules' tables.
- `downgrade()` undoes exactly what `upgrade()` does.

Then try it on the same throwaway database, and delete it afterwards:

```powershell
python -m alembic upgrade head
python -m alembic downgrade base
python -m alembic upgrade head
Remove-Item Env:DATABASE_URL
Remove-Item migration_check.db
```

SQLite checks foreign keys in this project (like PostgreSQL does), so a
migration that leaves a row pointing to a missing row fails here, not later.
On SQLite, foreign keys are checked at the end of each migration rather than
statement by statement; the app and the tests always run with foreign keys on.
Never commit `migration_check.db`.

### 4. Run the tests

```powershell
python -m pytest
```

`tests/core/test_migration_chain.py` checks that there is exactly one head,
that every revision id is unique, that every `down_revision` exists, and that
file numbers are not repeated. GitHub runs the same tests ("Backend tests") on
your pull request.

### 5. If the tests say there are "multiple heads"

You will see a message like:

```text
AssertionError: Alembic has 2 head revisions: 0003_budget_estimate, 0003_itin_day_plan.
```

This means someone else merged a migration into `dev` after you started. Fix
it like this:

1. Get their migration: `git fetch origin` and then `git merge origin/dev`.
2. Run `python -m alembic heads`. One head is yours; the other is theirs.
3. Open **your** migration file and change `down_revision` to **their**
   revision id (for example `down_revision = "0003_itin_day_plan"`). Also update
   the `Revises:` line in the docstring.
4. Give your file and revision the next free number: rename the file to
   `0004_budget_estimate.py` and set `revision = "0004_budget_estimate"`.
5. Run `python -m alembic heads` again (it must show one head), then
   `python -m pytest`, then commit and push.

Only ever edit **your own** migration. Never change a migration that is already
on `dev`.

### When to ask the integration lead

Ask before you continue if:

- you are not sure which revision is the latest on `dev`;
- your change must alter another module's table or a migration already on `dev`;
- the migration tests still fail after you followed the steps above;
- you need to change a table that already holds real data and are unsure how
  `downgrade()` should work.

## Export the API contract

From `backend/`, run (no server needed):

```powershell
python scripts/export_openapi.py
```

This writes `contracts/openapi.json`. Run it again and commit the file whenever
you change an endpoint or a schema, and share it when coordinating with the
frontend. Request and response fields belong in each module's `schemas.py`.
Changing or removing an existing field needs team approval; adding optional
fields is allowed.

## How to replace your module's stub

The destination, budget, itinerary, and journal endpoints already work, but
they return example data (a "stub"). This lets the frontend and other modules
start now. Your job as module owner is to replace the example data with real
logic **without changing what the API looks like**.

### 1. Read your contract first

Open `contracts/<your module>.md`. It lists every endpoint, every field, the
rules the API must follow, which parts are still fake ("Stub status"), and
questions for you to decide ("Open questions for review").

### 2. Know which files to edit

| File | What to do |
| --- | --- |
| `app/<module>/service.py` | **Edit this.** Replace the body of each function marked `# STUB: replace with real implementation`. |
| `app/<module>/models.py` | Add your tables here when you need to save data. Table names must start with your module prefix (`dest_`, `budget_`, `itin_`, `journal_`). |
| `alembic/versions/` | Add a migration for your new tables (see "Database migrations" above). |
| `tests/<module>/` | Add tests for your new logic in new files. |
| `app/<module>/schemas.py` | **Do not change existing fields.** You may add new optional fields. |
| `app/<module>/router.py` | Normally no changes. It already checks the login and the trip, then calls `service.py`. |

To find the stubs, search the project for `STUB:` (in VS Code, press
Ctrl+Shift+F and type `STUB:`).

### 3. What must not change

- Function names, parameters, and return types in `service.py`. The router
  and other modules call them. Every function already receives `session`, so
  you can use the database without touching the router.
- Existing fields in `schemas.py`, including their names, types, and whether
  they can be `null`. Changing or removing a field needs team approval
  (AGENTS.md rule 4).
- Endpoint paths, HTTP methods, and status codes listed in the contract.
- The rules in AGENTS.md: never import another module's `models.py`; get trips
  only through `app.trips.service.get_trip_for_user()`; missing external data
  is `null` with status `"unavailable"`; estimates have `is_estimate` and
  `source`; external data has `source` and `retrieved_at` or `published_at`;
  API keys come only from `.env` or the encrypted Data Sources settings;
  outside services are reached only through `app.integrations`.

When you are done, update the "Stub status" section of your contract and
remove the `# STUB` comments from functions that are now real.

### 4. Run the contract tests

The contract tests in `tests/<module>/test_<module>_contract.py` call every
endpoint and check that the responses still match the schemas. They do not
check the example values, so they must keep passing after your change. If
one fails, your code changed the contract; fix the code, not the test (ask the
team if you really think the contract must change).

Open PowerShell in the `backend` folder and activate the virtual environment
(see step 1 at the top of this README):

```powershell
.venv\Scripts\Activate.ps1
```

Run only your module's tests (replace `budget` with your module):

```powershell
python -m pytest tests/budget
```

Then run all tests before you open a pull request:

```powershell
python -m pytest
```

If the last line says `passed` and does not mention `failed`, everything works. If you
changed a schema (only by adding optional fields), also run
`python scripts/export_openapi.py` and commit the updated
`contracts/openapi.json`.

## Using outside data in your module

Never call an outside API (with httpx, requests, ...) from your module. Ask
`app.integrations` instead. It picks the provider the integration lead chose on
the Data Sources page (mock data until then), adds timeouts, retries and a
30-minute cache, and turns every failure into one error type.

Trips only store the destination's **name**, so first turn the name into
coordinates, then ask for the forecast:

```python
from app.integrations.base import ExternalServiceError
from app.integrations.registry import get_geocoding_provider, get_weather_provider


def forecast_for_trip(session, trip):
    """Return one DailyWeather per trip day, or None if weather is unavailable."""
    try:
        place = get_geocoding_provider(session).geocode(trip.destination)
        if place is None:
            return None  # The place name was not found.
        return get_weather_provider(session).get_forecast(
            place.lat, place.lng, trip.start_date, trip.end_date
        )
    except ExternalServiceError:
        return None  # The weather service is down: report "unavailable".
```

Each day has `weather_status`: when it is `"unavailable"` (for example more than
14 days ahead), its values are `None`. Show it as unavailable; never guess
(AGENTS.md rule 5). Every result has `source` and `retrieved_at`; pass them on
to your API response (rule 7).

Call `get_weather_provider(session)` inside your function each time, so a change
on the Data Sources page applies straight away. All functions, return shapes
and more examples are in [contracts/integrations.md](contracts/integrations.md).
In tests, everything uses mock data and real internet requests are blocked.

## Setting up data sources

Out of the box every service uses **mock data**, which needs no setup. To use
real data, open the app, click your initials (top right) and choose
**Data Sources**. Pick a provider (for example Open-Meteo for weather; it needs
no API key), then press **Test connection**. Changes apply immediately; you do
not need to restart the backend.

Providers that need an API key also need an encryption key, so the API key is
stored encrypted in the database. Create it once, in PowerShell from the
`backend` folder with the virtual environment activated:

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Copy the printed text into `backend/.env`:

```dotenv
SETTINGS_ENCRYPTION_KEY=the-printed-text
```

Restart the backend once, then add API keys on the Data Sources page. Keep the
encryption key secret, never commit it, and do not change it later: keys saved
with an old encryption key can no longer be read (the page then asks you to
save them again).

You can also choose providers in `backend/.env` (`WEATHER_PROVIDER=open-meteo`,
see `.env.example`). A choice saved on the Data Sources page wins over `.env`;
the page shows where each value comes from ("Saved here", "From .env",
"Default"). Only the integration lead may change data sources: while
`FAKE_AUTH=true` the development user counts as the integration lead; with
`FAKE_AUTH=false` the page shows that you have no access.
