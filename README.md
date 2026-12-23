# 共构 · 跨学科 AI 三维讨论空间

基于 React、TypeScript、Three.js 和 Vite 的 Web Demo。五个人物使用 GLB 模型与骨骼程序动画，会议室和机器人小狗通过程序化几何体构建。

[在线离线演示](https://jinliljy-Jelly.github.io/cross-disciplinary-space/)

## 在线演示

GitHub Pages 发布的是离线脚本演示，页面左下角标明“离线演示”。可以加入讨论、切换个人分身、发送问题、查看发言和本地观点摘录、管理项目及讨论问题，并选择讨论教室、火星基地或火星科研穹顶。

离线回答围绕机器人小狗的舵机、耳朵摆动和摸头反馈预先编写，不能回答任意领域的问题。演示不调用在线 AI、AI 场景设计或 Tripo 模型生成服务。

项目与发言通过 IndexedDB 保存在访问者当前浏览器中，清理站点数据会删除记录。没有账号、云端同步或实时多人协作。本地开发地址与线上站点的数据相互独立。

人物头顶的发言气泡按可用高度自动分页。每页最多展示三个内容块、七行正文，停留 3～7 秒后自动翻页，引用随末页显示。发言记录保留完整原文。悬停桌面模型可在人物上方查看当前进度，长摘要支持滚动。院士发言中的知识编号由服务端按对应身份卡解析为来源。

个人资料库的 L4 默认按时间倒序显示最近三条协作记忆，可查看更多。卡片展示主题、共识、本人明确认领的任务和关键词，展开可查看完整观点与下一步。旧记录保留原文。在线模式随会议总结生成预览，离线模式在本地提取。追问时仅为对应个人 Agent 带入最近三条记忆，优先使用个人任务。

用户可随时手动 @自己获得辅助解释。同一话题内所有 AI 主动 @我 合计至少间隔 10 轮用户发言，开场不触发。限制随记录保存，刷新后仍生效。旧记录保持原样，从更新后的首次自动触发开始计算间隔。

## 本地运行

需要 Node.js 22.12+，推荐 Node.js 24。

```sh
npm ci
npm run dev
```

使用终端显示的地址访问，不要直接双击 HTML。Windows PowerShell 若限制 npm.ps1，可以使用 npm.cmd 替代 npm。

普通本地启动保留真实 AI 模式。把 .env.example 复制为 .env，填写 AI_API_KEY、AI_BASE_URL、AI_MODEL，再开一个终端运行 npm run server。密钥仅由服务端读取；不要使用 VITE_ 前缀保存密钥。开发服务器将 /api 代理到本机 3001 端口；无密钥时可在界面选择离线演示。

## 团队协作

通过 GitHub 共同开发：克隆仓库后按 [CONTRIBUTING.md](CONTRIBUTING.md) 配置环境，从 main 拉出 feat/fix 分支开发，自测通过（npm test、npm run build）后发 Pull Request，review 通过合并。合并到 main 会自动发布 Pages 演示。

## 项目结构

| 位置                            | 作用                                                 |
| ------------------------------- | ---------------------------------------------------- |
| src/main.tsx                    | 界面、成员、项目、话题和讨论队列                     |
| src/Room.tsx、src/avatar/       | 三维场景、模型加载、骨骼动作与拾取                   |
| src/contracts.ts、src/store.ts  | 数据契约、Zustand 状态、Dexie 本地保存               |
| src/ai.ts、src/memberSummary.ts | 在线请求、离线脚本与本地观点摘录                     |
| src/config.ts、src/themes.ts    | 演示构建开关与场景主题                               |
| server/                         | Fastify AI 代理与 Tripo 模型生成，Pages 不运行此目录 |
| public/assets/models/           | 主应用人物模型、姿态配置和来源记录                   |
| character/                      | 独立的人物动作实验室，在该目录安装依赖后单独启动     |
| tests/、doc/                    | 自动化检查、产品需求和接口说明                       |

人物实验室不随主站一起发布。历史备份、重复交付目录和 ZIP 交付包保留在本地，不提交到仓库。

## 检查与构建

```sh
npm test
npm run build
```

静态演示构建（PowerShell）：

```powershell
$env:VITE_DEMO_ONLY = 'true'
npm.cmd run build
npx.cmd playwright install chromium
npx.cmd vite preview --host 127.0.0.1 --port 4173
```

在另一个终端运行 node tests/demo.mjs，检查人物加载、加入发言、观点摘录、项目与话题切换、本地保存，以及零 /api 请求。默认测试地址是 http://127.0.0.1:4173/cross-disciplinary-space/；可用 TEST_URL 指定线上地址。

恢复普通构建前，在当前 PowerShell 运行 Remove-Item Env:VITE_DEMO_ONLY。Bash 可以用 VITE_DEMO_ONLY=true npm run build 单次构建。

VITE_DEMO_ONLY=true 会将应用固定为离线演示，并设置 /cross-disciplinary-space/ 资源前缀。已有生成模型的本地项目在演示版中使用程序化场景，不请求后端模型文件。

## GitHub Pages 发布

仓库使用 main 分支。Settings → Pages → Source 选择 GitHub Actions。

推送 main 或在 Actions 中手动触发发布工作流后，Node.js 24 执行 npm ci、单元测试、演示构建和 Chromium 浏览器检查，全部通过后发布 dist/。部署结果见 Actions 和仓库的 github-pages 环境。

.env、依赖、dist/ 和 data/ 不提交。环境变量模板和依赖锁文件保留，服务端源码仅供后续自行部署。完整在线服务另需 Node 托管、生产 /api 路由、访问控制及生成文件持久存储。

## 访问口令（可选）

在 .env 或部署环境中设置 ACCESS_PASSWORD 后，网站启用访问口令：未登录访问任意页面会跳转到 /login 登录页，API 返回 401；POST /api/auth/login 校验口令后签发 HttpOnly Cookie（有效期30天），POST /api/auth/logout 退出。登录接口按 IP 限流防暴力尝试。未设置该变量时完全不启用，行为与之前一致。
## Render 部署带 AI 的完整版

仓库根目录的 `render.yaml` 可将前端 `dist/` 与 Fastify 后端部署为同一个 Node Web 服务，同域名提供页面和 `/api`，支持在线 AI 对话、组合场景生成与 Tripo 模型生成。

1. 登录 [Render](https://render.com) 并连接 GitHub 仓库，选择 **New → Blueprint**，选中本仓库。
2. Render 会读取 `render.yaml`。在环境变量表单中填写与本地 `.env` 对应的 `AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL`、`TRIPO_API_KEY`；这些值只保存在 Render，不要提交进仓库。
3. 点击 Apply 创建服务，等待构建完成，得到 `https://<服务名>.onrender.com` 链接。之后推送 `main` 会自动重新部署。
4. 绑定地址由 `HOST`（默认 `0.0.0.0`）和 `PORT` 决定，Render 会自动设置 `PORT`；`trustProxy` 让限流按真实访客 IP 生效。产物需要在不设置 `VITE_DEMO_ONLY` 的情况下构建，GitHub Pages 的离线演示工作流不受影响。

免费实例的已知限制：

- 约 15 分钟无访问会休眠，首次访问冷启动约需 1 分钟；
- 本地文件系统是临时的，Tripo 生成的模型文件在休眠、重启或重新部署后会丢失，可重新生成；
- 公开站点会消耗你的 AI / Tripo 额度，聊天、场景生成和 Tripo 提交接口均保留频率限制。

升级到付费实例并挂载磁盘后，可把磁盘挂载到 `/var/data` 并设置 `TRIPO_DATA_DIR=/var/data/tripo` 持久保存 Tripo 生成文件。

## 当前边界

人物只有骨骼动画，没有口型或面部动画。首版没有投票、会议纪要导出或观点采纳流程。设备事件与资产生成接口为后续扩展保留。产品与接口文档记录了不同开发阶段的设计，当前功能以代码及本说明为准。


## AI 组合场景（SceneSpec v1）

自定义场景现在使用 DeepSeek 输出的几何体组合描述。输入项目名称、问题与场景描述后点击“生成并预览”，候选场景在独立预览中展示，确认后才保存到项目。可返回修改、整体重新生成或取消正在进行的请求。编辑已有项目时，先显示已保存场景；需要新方案时主动点击“整体重新生成”。

场景支持组合分组、8种基础几何体、共享材质、重复实例、天空、雾效和灯光。几何体构建器没有火星、博物馆等主题分支。AI 定义物体结构，程序根据几何边界做确定性落地与讨论区避让，自动调整会显示在预览提示中。四个人物与桌子保持原位。复杂度限制为24个定义、4层节点、300个展开部件、150000三角面、32种环境材质（包含地面）、2个局部灯和1个阴影主光。

预览使用轻量人物占位，确认后显示项目原有的GLB人物，以降低预览期间的内存占用。环境更换独立于人物加载。阴影在场景或发言状态变化时更新，低帧率时会适度降低渲染分辨率。现有 Tripo 核心模型继续显示，替代组合场景中的桌面核心物体。

完整 SceneSpec 保存在 IndexedDB 项目记录中。刷新和项目切换直接重建，不重复调用AI。旧 themeConfig 项目及讨论教室、火星基地两个预设继续兼容；另提供完整还原参考项目的「火星科研穹顶」预设（程序化火星地表与远山、落日天空与 PMREM 环境反射、透明玻璃经纬网格穹顶与智能调光、圆台讨论区、椭圆桌与种植池、沙尘微动态、穹顶内坐席机位与四人站位），支持按钮或 G 键切换玻璃调光，在线与离线演示均可用。离线演示构建使用火星、博物馆、庭院三套已验证的组合示例，并标明离线内容。

POST /api/v1/ai/scene-compose 请求包含 name、topic、description、seed、requestId 和可选 projectId。返回 spec、summary、warnings 及原请求标识。客户端90秒超时，服务端85秒整体截止，结构或空间校验失败最多修复一次。网络失败不自动重试，取消时中断上游请求。DeepSeek 场景生成采用非思考模式以缩短等待，其他供应商保持兼容请求格式。此接口不调用 Tripo。

验证命令包括 npm test、node --import tsx tests/scene-preview.mjs、node tests/scene-render.mjs。三套真实 AI 校准结果及截图位于 artifacts/scene-calibration；渲染测试复用这些结果，不再收费。tests/scene-live.mjs 会真实调用 DeepSeek，仅在需要重新校准时手动运行。所有组合场景测试均不提交 Tripo 付费任务。

实际GPU渲染验收可设置 HARDWARE_GPU=1 后运行 node tests/scene-render.mjs；默认脚本用软件渲染做兼容检查，不能用来代表显卡帧率。预览人物使用轻量占位，正式项目保留原有人物形象。

本机 RTX 4070 SUPER / D3D11 的三套真实 AI 场景四人渲染验收均为60 FPS。强制 SwiftShader 软件渲染约为12–14 FPS，效果和速度以实际显卡环境为准。
