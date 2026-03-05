# Phase 2.1 独立构建改造日志

> 更新时间：2026-03-04 16:30:00 +08:00

## 目标

将 `gamecreater_runtime` 从“父项目依赖目录”提升为“可独立构建/测试的子项目”：

- 在本目录执行 `npm run build` 时，编译 `src/` 到 `dist/`
- 在本目录执行 `npm test` 时，仅运行 runtime 测试

## 变更清单

| 文件 | 说明 |
|---|---|
| `package.json` | 新增独立脚本与 devDependencies |
| `tsconfig.json` | 新增严格类型检查配置 |
| `tsconfig.build.json` | 新增构建专用编译配置（输出 `dist/`） |
| `.gitignore` | 忽略 `node_modules/dist/coverage` |
| `README.md` | 补充本目录独立构建与测试命令 |

## 风险与说明

1. 当前仍是“单仓嵌套目录”结构，父仓与子目录都可执行 npm；
2. 为保证独立性，应优先在 `gamecreater_runtime` 目录执行命令；
3. 如需彻底隔离，可在后续阶段将其拆分为独立 Git 仓库。

