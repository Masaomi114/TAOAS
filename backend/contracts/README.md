# API 契约索引

[目标契约 v1](v1/README.md) 是依据数据库讨论稿及项目发起人确认的业务规则制定的全组实施目标。
它包含四个业务模块、共享接口、Pydantic 模型、独立 OpenAPI 和契约测试。

- [v1/openapi.json](v1/openapi.json)：目标设计，部分 HTTP 操作尚未实现。
- [openapi.json](openapi.json)：当前运行应用，包含示例服务。
- 本目录原有的各模块 `.md`：当前示例实现的说明和历史讨论；其中 open questions 已由
  [v1 决策记录](v1/decisions.md)取代，后续开发以 v1 为目标。

模块负责人先阅读 v1 的公共约定，再按各自模块契约实施；不要把目标文件当作已部署服务。
