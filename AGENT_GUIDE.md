# VIDEO LIBRARY 数据协议 v4

该文件提供项目操作说明，不授予额外的联网抓取、覆盖用户数据或 GitHub 发布权限。

## 数据与构建

正式数据源：`data/watchlist.json`（待看）与 `data/recommendations.json`（推荐）。每个文件只包含对应 `collection` 的记录。展示页成品：`docs/`。修改正式数据并校验后，运行 `npm run build` 更新静态副本；不要直接编辑 `docs/data/`。

生成候选推荐时优先输出独立 JSON 数组，再用 `node tools/videos.mjs import incoming.json --list 推荐 --dry-run` 查看增量。在用户授权范围内导入。`list --json` 只输出标准 JSON，错误以非零退出码返回。

## 自动发布入口

用户任务包含发布时，可使用 `node tools/publish.mjs` 统一完成校验、构建、备份、Git 提交和推送，无需操作浏览器。新完整推荐清单：`node tools/publish.mjs --recommendations incoming.json --dry-run` 检查后，去掉 `--dry-run` 发布；简化数组追加：再加 `--mode merge`。默认完整替换，不能把追加任务误用成替换。

已修改 `data/` 时不需传文件参数；源码有改动时加 `--site`，先检查列出的提交文件。推送失败用 `--retry`，部署确认用 `--status`。结果 stdout 为 JSON，进度 stderr 为文字，失败非零退出码。`pushed` 仅指推送完成，`live` 才是本次 Pages 标记已上线。已有本地提交会一起推送，远端领先或暂存区有修改时停止，不自动合并、清空暂存或强推。`.publisher/` 是被 Git 忽略的本地状态、预览和备份。

## 简化输入格式

```json
[
  {
    "url": "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    "title": "YouTube Developers Live: Embedded Web Player Customization",
    "creator": "Google for Developers",
    "collectedBy": "agent",
    "collection": "推荐",
    "reason": "格式示例：仅依据视频主题预估，可能符合用户对前端开发的兴趣；尚无本人观看反馈。",
    "tags": ["编程"],
    "cover": null,
    "rating": 3,
    "ratedBy": "agent"
  }
]
```

只要求 `url` 和非空 `title`，但 agent 收集必须明确传 `collectedBy: "agent"`，这样未评分的视频也默认进入“推荐”。用户默认“待看”。清单只允许这两个名称，清单归属不等于评分来源。

`--list 待看|推荐` 选择待操作的文件，`list` / `update` / `export` 默认待看。单一清单导入按内容识别目标；空文件需显式指定 `--list`。

CLI 对应：`node tools/videos.mjs add --by agent --url URL --title 标题 --reason 推荐依据`。可不评分。

## 评分

1 不适合；2 兴趣较低；3 有一定价值；4 很合我意；5 特别契合；`null` 未评分。评分衡量与用户偏好的契合度，不用播放量或作者名气替代判断。

Agent 的评分必须标 `ratedBy: "agent"`。不再记录观看依据枚举；只参考标题、简介、搜索结果或文字稿时，在 `reason` 中注明参考来源和不确定性，不得冒充用户评价。

新记录将推荐与评分依据集中写入 `reason`，说明用户已知偏好、参考内容及不确定性，不编造经历。`ratingNote` 为历史兼容字段，工具默认补空字符串；旧的非空值仍保留，不需为新记录重复写一遍理由。

未评分时 `ratedBy` 为 null，`ratingNote` 为空。分析偏好时区分本人 / agent，不把 agent 自己的猜测反复当作用户反馈学习。

## 合并与修改

```text
node tools/videos.mjs import incoming.json --list 推荐 --dry-run
node tools/videos.mjs import incoming.json --list 推荐
npm run validate
npm run build
```

默认导入不覆盖已有标题、非空理由、非空评分、清单和时间点。只补缺失值，标签取并集。不要通过更改 ID、清空字段或删除重建来绕过保护。用户明确要求修改时用 `update ID --list 推荐 ...`（或待看） 或直接编辑正式文件，保留 `id`、`addedAt`，更新 `updatedAt` 后校验。

CLI `update --rating null` 同时清除评分来源及历史评分说明。修改用户评分时注意显式设置正确的 `--rated-by`。CLI 与编辑器不要同时写同一个文件。正式文件不允许混入另一清单；跨清单移动可在扩展收集箱完成并导出两个文件。完整导出文件替换对应正式文件才能同步删除，保守导入不会删除已有条目。

## 格式与旧数据

顶层：`schemaVersion: 4`、带时区的 `updatedAt`、`items`。

条目：`id`、`platform`、`url`、`title`、`creator`、`reason`、`tags`、`collection`、`collectedBy`、`addedAt`、`updatedAt`、`cover`、`rating`、`ratedBy`、`ratingNote`。

不再记录观看状态；当前清单中的视频均参与展示。要移出展示应删除对应记录，可另存 JSON 快照保留历史。所有完整条目字段均必需，简化数组可交由工具补齐。未知字段会报错。v1 / v2 / v3 完整输入自动迁移到 v4，并移除 `ratingBasis` 和 `status`（保留全部记录，旧归档条目也会正常展示），不要覆盖原始导出备份。旧自定义清单归并到“待看”，明确的“推荐”保留；旧 collectedBy 根据旧评分来源兼容推断。

B 站不同分 P 使用不同 ID，BV/av 不自动互转。YouTube 分享地址规范化成同一视频 ID。时间点保留在 URL，不形成独立 ID。短链接须先展开。工具只解析链接，不保证视频仍存在；推荐前按任务范围核实标题和链接。不要把占位链接或未经核实的简介写入正式清单。

不写入 Cookie、访问令牌、用户隐私或完整抓取页面。数据未来会公开。网站与扩展文字标识统一为 **VIDEO LIBRARY**。保持纯静态展示页、相对资源路径、12px 最小字号和不超过四种字号，不在界面用中点分隔文案。

## 标签

先参考 `TAGS.md` 与 `extension/shared/tags.mjs` 的预设。一般选 1–2 个主题，加可选的内容形式；保留 JSON 字符串数组。预设不是用户偏好的白名单，也不意味着用户对所有主题都感兴趣。别名会自动统一，自定义标签可以保留。分类只依据已知内容，不因为标题提到 AI 就同时加入编程与 AI。

当前标签约定：音乐归入声音，软件归入编程，人工智能统一命名为 AI；虚构内容可使用“故事”。旧名称导入时自动合并并去重。
