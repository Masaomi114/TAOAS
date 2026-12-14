# API 契约索引

[目标契约 v1](v1/README.md) 包含四个业务模块、共享接口、Pydantic 模型、OpenAPI 和契约测试。

- [v1/openapi.json](v1/openapi.json)：目标设计，部分 HTTP 操作尚未实现。
- [openapi.json](openapi.json)：当前运行应用（包含已正式持久化的模块接口与尚未切换的示例服务）。
- 本目录原有的各模块 `.md`：当前运行实现的完整说明；早期讨论问题已由
  [v1 决策记录](v1/decisions.md)取代，后续未完成模块与契约切换以 v1 为目标。

模块负责人先阅读 v1 的公共约定，再按各自模块契约实施；不要把目标文件当作已部署服务。
