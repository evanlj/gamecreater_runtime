# Phase 2.2 网页验收功能迁移日志（方案 B）

> 更新时间：2026-03-04 16:55:00 +08:00

## 目标

在不引入父项目重依赖的前提下，迁移“第一步网页功能”：

- 网页提交 idea/screenshot 任务
- 查询 run 状态并展示 GameSpec 结果
- 保持 runtime 核心链路不变

## 新增文件

| 文件 | 作用 |
|---|---|
| `web/server.js` | 最小 HTTP 服务（API + 页面分发） |
| `public/acceptance.html` | 网页验收页面（表单 + 轮询 + JSON 展示） |
| `start-web.bat` | 一键 build + 启动网页服务 |

## 修改文件

| 文件 | 变更 |
|---|---|
| `package.json` | 新增 `start:web` 脚本 |
| `README.md` | 增加网页验收启动与访问说明 |

## 架构说明

1. **不迁移父项目 UI 框架**，只迁移“接口调用模式 + 验收流程”；
2. Web 服务直接复用 `dist/index.js` 导出的 runtime 能力；
3. 数据仍是内存态，适用于本地/内网验收，不用于生产持久化。

