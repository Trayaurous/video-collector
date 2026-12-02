# VIDEO LIBRARY 使用文档

适用版本：3.3.0；JSON 格式版本：`schemaVersion: 3`。本文的命令默认在 `video-collector` 文件夹中运行，PowerShell 与 macOS 终端均可运行 Node.js 和 Git 命令；切换目录时使用各自机器上的实际路径。

## 第一章：用 JSON 控制视频展示页

### 1.1 文件之间的关系

展示页没有后台数据库。它从发布目录中的两个 JSON 文件读取视频，按照其中的内容生成页面。

```text
浏览器扩展导出，或 agent 生成清单
                ↓
data/watchlist.json         待看正式清单
data/recommendations.json   推荐正式清单
                ↓  npm run build
docs/                      可以发布的完整静态网站
  data/watchlist.json
  data/recommendations.json
                ↓  本地预览，或提交并推送到 GitHub Pages
电脑浏览器打开展示页
```

| 路径 | 用途 | 日常是否在这里修改 |
| --- | --- | --- |
| `data/watchlist.json` | 正式待看清单 | 是，替换或编辑这个文件 |
| `data/recommendations.json` | 正式推荐清单 | 是，替换或编辑这个文件 |
| `json/` | 收到的导出文件和历史快照 | 只是暂存，放到这里不会自动改变网页 |
| `site/` | 展示页 HTML、CSS、JavaScript 源码 | 修改布局和交互时编辑 |
| `extension/shared/` | 共用配色、数据规则、标签预设 | 修改共用规则时编辑 |
| `docs/` | 构建后的静态网站 | 由构建更新，不单独维护里面的数据或源码 |
| `extension/` | Edge 扩展源码 | 修改插件时编辑，然后重新加载扩展 |

扩展本机存储、仓库中的 `data/` 和已发布的网站是三个独立位置。扩展点击保存只更新本机；导出只生成下载文件；构建只更新本地 `docs/`；推送并部署成功后，其他设备才能看到更新。

### 1.2 最常用的操作：用导出文件完整替换清单

1. 在插件中保存修改，再导出所需清单。
2. 将导出的 `watchlist.json` 放进 `video-collector/data/`，替换同名文件。推荐清单同理，文件名必须是 `recommendations.json`。
3. 浏览器如果把下载文件命名成 `watchlist (1).json`，替换时恢复为 `watchlist.json`。文件夹里不能只留下带编号的文件。
4. 在项目文件夹运行下面的校验和构建命令；两步均成功后再发布。

```powershell
cd "C:\Users\17767\Desktop\videopages\video-collector"
npm run validate
npm run build
```

macOS 只需将第一行改为本机项目路径，例如 `cd ~/Projects/video-collector`。构建需要 Node.js 20 或更高版本；本项目没有 npm 依赖，无需运行 `npm install`。只在 Mac 上观看已发布网页时，不需要安装 Node.js 或扩展。

**完整替换会让网页与该文件保持一致。** 文件中移除的视频，下次构建发布后就不再出现在对应清单。替换前可以另存旧文件为 `.bak`；手动复制替换不会自动替您备份，CLI 写入才会自动保留上一版本。

跨清单移动视频时，应导出并替换两个文件：一个更新“移出”，另一个更新“移入”。只更新其中一个文件，可能导致旧清单仍保留该视频，或目标清单尚未出现它。

两个正式文件都必须保留。清空清单时使用扩展导出的空清单，不要删除文件。空清单的完整格式如下，时间在实际编辑时更新：

```json
{
  "schemaVersion": 3,
  "updatedAt": "2026-12-02T08:00:00.000Z",
  "items": []
}
```

### 1.3 在本地检查更新

构建完成后运行：

```text
npm run preview
```

浏览器打开 [本地展示页](http://127.0.0.1:4173/)。预览命令会一直占用这个终端；可以另开终端执行后续命令，或按 `Ctrl+C` 停止预览。若预览服务已经运行，重新构建后刷新网页即可，无需重复启动。

预览服务读取 `docs/`，**不会监听源文件并自动构建**。每次修改 JSON、页面或共用文件，都要重新执行 `npm run build`。不要直接双击 `site/index.html` 或 `docs/index.html`，浏览器会限制本地文件读取 JSON。

页面操作：

- 点击 `VIDEO LIBRARY` 切换全屏，或按 Esc 退出全屏。
- 右上角清单图标切换待看 / 推荐；其右侧按钮展开标签、平台筛选与排序。
- 鼠标进入视频带左右模糊区域时滚动，也可使用滚轮或左右方向键。
- 悬停显示标题、平台、作者、标签；推荐清单还显示推荐理由。
- 点击视频打开原平台。评分不直接展示，但可用于排序。

### 1.4 哪些 JSON 字段会影响页面

| 字段 | 对页面的影响 |
| --- | --- |
| `collection` | 只能是 `待看` 或 `推荐`，必须与所属文件一致 |
| `status` | `queued` 和 `watched` 都会展示；`archived` 隐藏。标为已看并不会自动移出清单 |
| `title` | 悬停时显示的标题 |
| `url` | 点击后打开的视频链接 |
| `creator` | 视频带下方的作者信息 |
| `reason` | 推荐清单悬停时的推荐理由；待看清单不显示它 |
| `tags` | 下方标签和顶部筛选选项。只添加预设不会自动给视频打标签 |
| `cover` | HTTPS 封面地址；填 `null` 或加载失败时显示图形回退封面 |
| `rating` | 1–5 的整数或 `null`，影响“评分优先”排序 |
| `addedAt` | 影响“最近收集 / 最早收集”排序 |
| `updatedAt` | 记录修改时间，不会让视频自动排到“最近收集”最前面 |

要改变默认布局、自动滚动速度或交互，应修改 `site/`，不是给 JSON 添加任意字段；未知字段会校验失败。标签定义与分类边界见 [TAGS.md](TAGS.md)。

### 1.5 追加导入与完整替换的区别

若只想往已有清单增加一些内容，可使用 CLI：

```text
node tools/videos.mjs import "json/watchlist.json" --list 待看 --dry-run
node tools/videos.mjs import "json/watchlist.json" --list 待看
npm run validate
npm run build
```

`--dry-run` 只报告合并结果，不写文件。实际导入按视频 ID 去重，只新增或补缺，保留已有标题、非空推荐理由、非空评分、状态和清单归属，标签取并集。

因此，**导入不是完整同步**：它不会删除旧视频，也不会用新导出的评分覆盖旧评分，更不会通过一个空清单清空原文件。若目标是“网页完全采用这次导出的内容”，使用 1.2 的完整替换流程。

常见问题：

| 现象 | 检查方法 |
| --- | --- |
| 文件放进 `json/`，网页没变化 | 将其替换到 `data/`，或用 CLI 导入，再构建 |
| 修改了 `data/`，预览仍是旧清单 | 运行 `npm run build` 后刷新 |
| 删除或修改的视频在导入后没有按预期变化 | 导入会保留旧记录；改用完整替换或显式 `update` |
| 推荐列表为空 | 检查 `data/recommendations.json`、`collection` 和 `status`，并清除页面筛选 |
| 某个文件缺失或校验失败 | 两份正式 JSON 都必须存在且格式正确，构建成功前不要继续发布 |

## 第二章：托管到 GitHub Pages

### 2.1 在哪个文件夹建立 Git 仓库

推荐将当前的 **`video-collector` 文件夹作为 Git 仓库根目录**：

```text
videopages/
  styles/                         设计参考，位于仓库外
  video-collector/                 在这一层建立 Git 仓库
    .git/                         初始化后生成
    .gitignore
    package.json
    README.md
    AGENT_GUIDE.md
    TAGS.md
    data/
    site/
    extension/
    tools/
    schema/
    test/
    examples/
    json/
    docs/                         GitHub Pages 发布目录
      .nojekyll
      index.html
      site.css
      site.mjs
      core.mjs
      tags.mjs
      ...
      data/
        watchlist.json
        recommendations.json
```

保留源代码和构建成品在同一个仓库，方便以后继续修改。不要只提交 `site/`：它还需要构建脚本复制共用模块、样式和数据。

本方案在 GitHub 上选择 `main` 分支的 `/docs` 目录发布。GitHub 的分支发布目录只支持仓库根目录或根目录下的 `/docs`，所以不要把外层 `videopages` 当成仓库根，再期望能直接选择 `/video-collector/docs`。参见 [GitHub Pages 发布来源配置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

### 2.2 首次发布

先在 GitHub 创建一个公开的空仓库，例如 `video-library`。本地已有 README 和 `.gitignore`，创建远端时不必再勾选初始化这些文件，便于第一次推送。

以下命令仅适用于此项目文件夹尚未初始化 Git 的情况。将远端地址中的 `YOUR_USERNAME` 和仓库名换成自己的实际值；已有仓库应沿用它的分支和 remote，不重复执行初始化或添加 origin。

```text
cd C:\Users\17767\Desktop\videopages\video-collector
npm run validate
npm run build
npm test

git init -b main
git status
git add .
git diff --cached --stat
git commit -m "Publish VIDEO LIBRARY"
git remote add origin https://github.com/YOUR_USERNAME/video-library.git
git push -u origin main
```

命令按顺序运行，前一步报错时先处理，不继续提交或推送。Git 登录、用户名和邮箱配置使用您自己的账号设置。

随后打开仓库 **Settings → Pages → Build and deployment**，将 Source 设为 **Deploy from a branch**，选择 **main** 和 **/docs**，保存。GitHub Free 支持公开仓库使用 Pages；首次设置和失败排查可参考 [官方发布配置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

本项目使用项目站点，常见地址为 `https://YOUR_USERNAME.github.io/video-library/`，实际地址以 Pages 设置中的 **Visit site** 为准。仓库不必命名为 `用户名.github.io`；那个名称用于用户主页站点。参见 [GitHub Pages 站点类型](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。

`docs/index.html` 是站点入口，构建生成的 `docs/.nojekyll` 应一起提交，用于跳过默认 Jekyll 处理。推送后要等待部署任务完成，不是推送成功就立即更新。参见 [GitHub Pages 创建与查看说明](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)。

### 2.3 每次更新时要做什么

当前项目没有自定义的自动构建工作流。GitHub 会部署已提交的 `docs/`，不会替本项目自动执行 `npm run build`。因此必须在推送之前完成构建，并把构建结果一起提交。

| 本次改动 | 本地需要做什么 | 发布或加载 |
| --- | --- | --- |
| 视频 JSON | `npm run validate`，再 `npm run build` | 提交正式数据与 `docs/`，push 后等待 Pages 部署 |
| `site/` 页面源码 | `npm run build`，预览检查；逻辑改动运行相关测试 | 源码与 `docs/` 一起提交 |
| `extension/shared/` 共用样式、数据或标签定义 | 测试并 `npm run build` | 提交共用文件与 `docs/`；插件也需重新加载 |
| 仅插件弹窗或收集箱代码 | 检查插件；通常不影响 Pages 成品 | 重新加载本地扩展；可提交源码保存版本 |
| 仅文档 | 检查文档 | 提交即可，不需要重新构建网页 |

日常发布的完整命令：

```text
npm run validate
npm run build
npm run preview
```

在浏览器检查待看 / 推荐切换、视频跳转和布局，确认后按 `Ctrl+C` 结束预览，或在另一个终端继续：

```text
git status
git diff --stat
git add .
git diff --cached --stat
git commit -m "Update VIDEO LIBRARY"
git push
```

如果这次修改涉及程序逻辑，在提交前运行 `npm test`。只更新数据时，校验、构建和页面核对通常足够。

不需要每次重新配置 Pages，也不需要重启服务器。推送后查看仓库 Actions 中的 Pages 部署结果；分支发布也会出现部署工作流，这是正常的。失败时先看任务日志。参见 [官方部署排查说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

### 2.4 发布时容易忽略的事项

- **不要直接修改 `docs/` 来代替改源文件。** 下次构建会覆盖其中的生成文件。
- **保留全部构建文件和相对路径。** 本项目使用 `./data/...` 等路径，适配项目站点的仓库名前缀；不要随意改成 `/data/...`。
- `.gitignore` 已排除 `*.bak`、临时文件、锁文件和 `test-results/`。`json/` 没有被忽略，`git add .` 会包含其中的历史导出；公开仓库里其他已提交文件也能被查看，不只是 Pages 发布的文件。
- 封面仍从原平台加载，失败会使用图形封面；Pages 不保存视频文件、不代理视频播放，也不会跨设备同步平台观看进度。
- 构建脚本目前显式复制既定源文件。如果将来在 `site/` 新增模块或本地图片，还要同步更新 `tools/build-site.mjs`，确保资源进入 `docs/`。
- 更新插件源码并推送 GitHub，不会让已安装的解压扩展自动更新。运行插件的电脑仍需取得新版文件，再到 `edge://extensions` 点击“重新加载”。

若线上仍显示旧内容，依次检查：`docs/` 是否真的被提交、Pages 的分支和目录是否正确、部署是否成功，最后再刷新或强制刷新浏览器。线上直接打开 `站点地址/data/watchlist.json`，也能核对服务器提供的是不是新版清单。

## 第三章：未来 agent 如何生成推荐 JSON 并更新展示页

### 3.1 推荐的输入形式：简化 JSON 数组

agent 先阅读 [AGENT_GUIDE.md](AGENT_GUIDE.md) 和 [TAGS.md](TAGS.md)，再把候选推荐写成独立 JSON 数组，例如 `json/incoming-recommendations.json`。

下面复用已有清单中的视频作为演示。实际工作应填写经过核实的链接、标题、作者及推荐依据。

```json
[
  {
    "url": "https://www.bilibili.com/video/BV1ZtLq6kEJY/",
    "title": "【科普】为什么今年各家 AI 都在做 Agent 团队？",
    "creator": "liliMozi",
    "collectedBy": "agent",
    "collection": "推荐",
    "reason": "格式示例：主题与用户已表达的 AI 兴趣有关。这里只复用现有清单演示结构。",
    "tags": ["AI", "科普"],
    "cover": null,
    "rating": null
  }
]
```

可参考文件 [examples/agent-recommendations.json](examples/agent-recommendations.json)。JSON 使用 UTF-8，不加注释或末尾多余逗号。多个视频就是数组中多个对象。

| 输入字段 | agent 应如何填写 |
| --- | --- |
| `url`、`title` | 工具要求的最低必填字段；不能用虚构链接或空标题 |
| `collectedBy` | 明确写 `agent`，避免被默认记作本人收集 |
| `collection` | 建议明确写 `推荐`；它与下面命令的 `--list 推荐` 一致 |
| `reason` | 写清与已知偏好的联系、参考依据与不确定性，不编造观看经历 |
| `tags` | 字符串数组，通常 2–3 个；参考预设，允许新的自定义标签 |
| `creator` | 已知作者或频道；无法确认可省略，由工具补为空字符串 |
| `cover` | 可用的 HTTPS 图片地址，不确定就用 `null`，不会阻止展示 |
| `rating` | 不确定就填 `null`；有依据的主观契合度可填 1–5 |
| `ratedBy` | 评分不为空时明确写 `agent`；未评分时为 `null` 或省略 |

`rating` 不是客观质量分：1 不适合，2 兴趣较低，3 有一定价值，4 很合意，5 特别契合。agent 的评分不得冒充用户反馈。评分非空且来源为 agent 时，工具要求 `reason` 或历史 `ratingNote` 中有依据；新条目统一写在 `reason` 即可。

当前标签统一使用“声音”“编程”“AI”；旧名称“音乐”“软件”“人工智能”导入时会合并。虚构内容可选“故事”。不要再写已移除的 `ratingBasis`。

### 3.2 CLI 从候选文件生成正式推荐清单

先把真实候选列表存为上面的 `json/incoming-recommendations.json`，在项目根目录依次执行：

```text
node tools/videos.mjs list --list 推荐 --json
node tools/videos.mjs import "json/incoming-recommendations.json" --list 推荐 --dry-run
node tools/videos.mjs import "json/incoming-recommendations.json" --list 推荐
npm run validate
npm run build
```

这几步分别用于查看已有记录、预览增量、写入 `data/recommendations.json`、校验两个正式文件，以及生成供网页读取的 `docs/data/recommendations.json`。工具会生成规范化 ID、平台、时间和其他缺省字段，agent 无需手写全部内容。

**简化数组不能直接复制成 `data/recommendations.json`。** 正式文件要求带 `schemaVersion`、`updatedAt`、`items` 的完整对象，必须先导入或按 3.4 的完整格式生成。

命令成功后，按第二章预览、提交和发布。CLI 本身不检索视频、不抓取标题或封面、不修改页面布局，也不会自动 Git 提交或推送。检索核实由 agent 的其他工具完成，仓库发布按用户授权范围执行。

日常操作建议总是显式传 `--list 推荐`。`list`、`update`、`archive`、`export` 不传时默认待看；`add --by agent` 才会默认推荐。另请注意，`--list 推荐` 不会自动替一个数组中的记录补 `collectedBy: "agent"`，所以候选文件必须写明收集者。

### 3.3 更新既有视频、隐藏视频与导出

先用 `list` 找到 ID，再修改已有记录。例如以下命令作用于示例 ID，实际操作换成目标视频的 ID：

```text
node tools/videos.mjs list --list 推荐
node tools/videos.mjs update "bilibili:BV1ZtLq6kEJY:p1" --list 推荐 --tags "AI,科普" --reason "在这里填写更新后的推荐依据"
node tools/videos.mjs update "bilibili:BV1ZtLq6kEJY:p1" --list 推荐 --rating 4 --rated-by agent --reason "在这里说明与用户偏好的契合依据"
node tools/videos.mjs archive "bilibili:BV1ZtLq6kEJY:p1" --list 推荐
npm run validate
npm run build
```

这些命令分别展示编辑、评分和隐藏操作，不要求每次全部执行；最后的 `archive` 会让这条视频不再显示。恢复时用 `update ID --list 推荐 --status queued`。清除评分用 `update ID --list 推荐 --rating null`。

`update --tags` 替换该记录的标签；`import` 则合并标签并保留旧评价。修改已有用户评分应有明确授权，不能为了覆盖而换 ID 或删掉重建。

正式文件之间不能靠 `update --collection` 移动：这会把另一清单的记录写进错误的文件。用户可在扩展收集箱移动后重新导出两份；agent 如果获准调整两个文件，应同时保持两边的内容与 `collection` 一致，再校验和构建。

需要把推荐清单交回用户或导入扩展时，导出完整文件：

```text
node tools/videos.mjs export --list 推荐 --out "json/recommendations-export.json"
```

若输出文件已存在，默认拒绝覆盖；确认要替换时加 `--force`。扩展的导入仍是保守合并，不会同步删除或覆盖已有评价。

### 3.4 需要完整替换推荐清单时

如果任务是“只保留这次推荐的 N 条”，不能用默认增量导入去假装完整替换。先在独立临时文件中生成新的完整清单，检查后再替换正式文件。

以下以一个未使用过的暂存路径为例；`init` 遇到已有文件会拒绝覆盖，应更换路径，不要把 `data/recommendations.json` 当作临时目标：

```text
node tools/videos.mjs init --file "json/recommendations-next.json"
node tools/videos.mjs import "json/incoming-recommendations.json" --list 推荐 --file "json/recommendations-next.json"
node tools/videos.mjs validate --list 推荐 --file "json/recommendations-next.json"
```

此时 `json/recommendations-next.json` 已是完整格式。在得到“替换整批推荐”的任务授权后，保留旧文件备份，将它复制为 `data/recommendations.json`，再运行 `npm run validate` 和 `npm run build`。候选数组为空时，此流程也会生成有效空清单。

完整格式如下；实际时间由工具生成，手动维护时用带时区的当前 ISO 8601 时间：

```json
{
  "schemaVersion": 3,
  "updatedAt": "2026-12-02T08:00:00.000Z",
  "items": [
    {
      "id": "bilibili:BV1ZtLq6kEJY:p1",
      "platform": "bilibili",
      "url": "https://www.bilibili.com/video/BV1ZtLq6kEJY/",
      "title": "【科普】为什么今年各家 AI 都在做 Agent 团队？",
      "creator": "liliMozi",
      "reason": "格式示例：主题与用户已表达的 AI 兴趣有关。这里只复用现有清单演示结构，不代表已完成新一轮检索或观看。",
      "tags": ["AI", "科普"],
      "collection": "推荐",
      "collectedBy": "agent",
      "addedAt": "2026-12-02T08:00:00.000Z",
      "updatedAt": "2026-12-02T08:00:00.000Z",
      "status": "queued",
      "cover": null,
      "rating": null,
      "ratedBy": null,
      "ratingNote": ""
    }
  ]
}
```

完整记录中的字段均需保留，不能把完整格式和简化数组混用。`updatedAt` 不能早于 `addedAt`；修改已有条目时保留 `id` 和 `addedAt`，更新条目与文档的 `updatedAt`。`rating: null` 时必须配合 `ratedBy: null` 和空的 `ratingNote`。

Bilibili 支持普通 BV / av 视频及分 P，YouTube 支持具体视频地址。工具会移除跟踪参数并规范化 URL；同一视频不同时间点共用 ID，B 站不同分 P 使用不同 ID。`b23.tv` 短链接需先打开并取得完整链接。链接解析通过不代表视频一定仍然存在。

字段约束见 [schema/videos.schema.json](schema/videos.schema.json)，运行时还会检查重复 ID、链接与 ID 的一致性。CLI 写入采用锁和临时文件，并保留上一个 `.bak`；不要让多个进程同时直接编辑同一清单。

### 3.5 可交给后续 agent 的任务模板

> 阅读本仓库 README.md、AGENT_GUIDE.md 和 TAGS.md。根据我明确表达的偏好检索并核实视频，把候选写成独立 JSON 数组，标记 collectedBy 为 agent、collection 为推荐。说明推荐依据，不冒充本人评分；不确定时 rating 为 null，封面不可用时 cover 为 null。先检查正式推荐清单并 dry-run，按任务要求选择增量导入或完整替换。执行校验和构建，核对展示效果，报告新增、保留、修改或移除的记录。只有任务明确包含发布时，才提交并推送仓库。
