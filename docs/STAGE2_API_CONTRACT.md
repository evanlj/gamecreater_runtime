# Stage2 API Contract（函数式 API 版本）

> 更新时间：2026-03-04 16:10:00 +08:00

## 1) submitGameSpecFromIdea

函数：
- `submitGameSpecFromIdea(runtime, payload)`

输入 payload：

```json
{
  "userId": "u-001",
  "projectId": "p-001",
  "targetId": "idea-001",
  "ideaText": "做一个2D塔防微信小游戏，强调短局策略和炮塔升级",
  "titleHint": "Tower Mini"
}
```

校验规则：
- `userId/projectId/targetId/ideaText` 必填且非空字符串
- `titleHint` 可选，若传入必须是字符串

提交后任务类型：
- `TASK_TYPE.GAME_SPEC_FROM_IDEA`

---

## 2) submitGameSpecFromScreenshot

函数：
- `submitGameSpecFromScreenshot(runtime, payload)`

输入 payload：

```json
{
  "userId": "u-001",
  "projectId": "p-001",
  "targetId": "shot-001",
  "screenshotUrl": "https://example.com/shot.png",
  "visionSummary": "横版平台跳跃，角色躲避机关并收集金币",
  "titleHint": "Jump Shot"
}
```

校验规则：
- `screenshotUrl` 必须是 `http/https` URL
- `visionSummary` 必填（阶段2不做图片自动识别）

提交后任务类型：
- `TASK_TYPE.GAME_SPEC_FROM_SCREENSHOT`

---

## 3) 输出（run 完成后）

`run.output.output.gameSpec` 为 `GameSpec v1`：

- `schemaVersion: "game-spec/v1"`
- `game.genrePrimary`（如 `tower-defense`）
- `technical.engine.name: "unity"`
- `technical.engine.mode: "2d"`
- `technical.wechatMiniGame.*`（包体、启动、FPS、内存预算）

---

## 4) 数据流映射

| 输入函数 | TaskType | Worker Handler | 输出 |
|---|---|---|---|
| `submitGameSpecFromIdea` | `GAME_SPEC_FROM_IDEA` | `handleGameSpecFromIdeaTask` | `GameSpec v1` |
| `submitGameSpecFromScreenshot` | `GAME_SPEC_FROM_SCREENSHOT` | `handleGameSpecFromScreenshotTask` | `GameSpec v1` |

