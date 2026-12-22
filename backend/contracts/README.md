# API 契约索引

[目标契约 v1](v1/README.md) 包含四个业务模块、共享接口、Pydantic 模型、OpenAPI 和契约测试。

- [v1/openapi.json](v1/openapi.json)：目标 v1 契约设计（通过 `x-implementation-status` 标注操作级对齐状态）。
- [openapi.json](openapi.json)：当前 `v1.0.0` 正式运行应用的完整接口规范（涵盖 M1–M4 全部已上线业务端点）。
- 本目录各模块 `.md`：当前运行实现的完整字段与跨模块公开服务说明；历史设计讨论见
  [v1 决策记录](v1/decisions.md)。

模块负责人先阅读 v1 的公共约定，再按各自模块契约实施；不要把目标文件当作已部署服务。
