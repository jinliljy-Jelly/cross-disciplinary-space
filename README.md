# 共构 · 跨学科 AI 三维讨论空间

基于 React、TypeScript、Three.js 和 Vite 的 Web Demo。五个人物使用 GLB 模型与骨骼程序动画，会议室和机器人小狗通过程序化几何体构建。

[在线离线演示](https://jinliljy-Jelly.github.io/cross-disciplinary-space/)

## 在线演示

GitHub Pages 发布的是离线脚本演示，页面左下角标明“离线演示”。可以加入讨论、切换个人分身、发送问题、查看发言和本地观点摘录、管理项目及讨论问题，并选择讨论教室或火星基地。

离线回答围绕机器人小狗的舵机、耳朵摆动和摸头反馈预先编写，不能回答任意领域的问题。演示不调用在线 AI、AI 场景设计或 Tripo 模型生成服务。

项目与发言通过 IndexedDB 保存在访问者当前浏览器中，清理站点数据会删除记录。没有账号、云端同步或实时多人协作。本地开发地址与线上站点的数据相互独立。

## 本地运行

需要 Node.js 22.12+，推荐 Node.js 24。

```sh
npm ci
npm run dev
```

使用终端显示的地址访问，不要直接双击 HTML。Windows PowerShell 若限制 npm.ps1，可以使用 npm.cmd 替代 npm。

普通本地启动保留真实 AI 模式。把 .env.example 复制为 .env，填写 AI_API_KEY、AI_BASE_URL、AI_MODEL，再开一个终端运行 npm run server。密钥仅由服务端读取；不要使用 VITE_ 前缀保存密钥。开发服务器将 /api 代理到本机 3001 端口；无密钥时可在界面选择离线演示。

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

## 当前边界

人物只有骨骼动画，没有口型或面部动画。首版没有投票、会议纪要导出或观点采纳流程。设备事件与资产生成接口为后续扩展保留。产品与接口文档记录了不同开发阶段的设计，当前功能以代码及本说明为准。
