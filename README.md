# 共构 · 跨学科 AI 三维讨论空间

基于 React、TypeScript、Three.js 和 Vite 的 Web Demo。五个人物使用 GLB 模型与骨骼程序动画，会议室和机器人小狗通过程序化几何体构建。

[在线离线演示](https://jinliljy-Jelly.github.io/cross-disciplinary-space/)

## 在线演示

GitHub Pages 发布的是离线脚本演示，页面左下角标明“离线演示”。可以加入讨论、切换个人分身、发送问题、查看发言和本地观点摘录、管理项目及讨论问题，并选择讨论教室、火星基地或火星科研穹顶。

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
| src/devices/                    | 网页侧的机器人桥接：WS 连接、Agent 生成、草稿推送    |
| server/                         | Fastify AI 代理与 Tripo 模型生成，Pages 不运行此目录 |
| server/devices/                 | 设备注册、事件回调桥、草稿推送管线                   |
| openapi-fw/                     | **StackChan 机器人固件**（Arduino sketch），见其 README |
| public/assets/models/           | 主应用人物模型、姿态配置和来源记录                   |
| character/                      | 独立的人物动作实验室，在该目录安装依赖后单独启动     |
| tests/、doc/                    | 自动化检查、产品需求和接口说明                       |

人物实验室不随主站一起发布。历史备份、重复交付目录和 ZIP 交付包保留在本地，不提交到仓库。

## 实体机器人

两台 M5Stack CoreS3 机器人分别对应网页上的两个学生成员。**AI 全部跑在电脑上，机器人本地不跑模型**，
它是学生的语音输入与文字确认终端。

固件源码在 [`openapi-fw/`](openapi-fw/)，编译、烧录、接口和踩坑记录见
[`openapi-fw/README.md`](openapi-fw/README.md)。
换一台电脑怎么从零跑起来，见 [`doc/换电脑复现.md`](doc/换电脑复现.md)。

运行机器人链路的前提，**四个条件缺一不可**：

| 要求 | 值 | 说明 |
|---|---|---|
| 热点 SSID | `StackChan-AP` | 固件里写死，改名要重烧 |
| 热点密码 | `stackchan2024` | 同上 |
| 频段 | **2.4GHz** | ESP32-S3 不支持 5GHz |
| 网段 | `192.168.137.0/24` | 固件把电脑 IP `192.168.137.1` 写死 |

用 **Windows 移动热点**最省事——它的网段正好是 `192.168.137.0/24`。手机热点和
Mac 热点一般不是这个网段，机器人连不上。开热点后先确认 `192.168.137.1` 存在，
再启动服务（会同时监听 3001、7070、7072）。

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

完整 SceneSpec 保存在 IndexedDB 项目记录中。刷新和项目切换直接重建，不重复调用AI。旧 themeConfig 项目及讨论教室、火星基地两个预设继续兼容；另提供完整还原参考项目的「火星科研穹顶」预设（程序化火星地表与远山、落日天空与 PMREM 环境反射、透明玻璃经纬网格穹顶与智能调光、穹顶整体缩放以适配教室尺度的矩形讨论桌与四人站位（与讨论教室共用同一舞台数据源），外围种植池与沙尘微动态），支持按钮或 G 键切换玻璃调光，在线与离线演示均可用。离线演示构建使用火星、博物馆、庭院三套已验证的组合示例，并标明离线内容。

POST /api/v1/ai/scene-compose 请求包含 name、topic、description、seed、requestId 和可选 projectId。返回 spec、summary、warnings 及原请求标识。客户端90秒超时，服务端85秒整体截止，结构或空间校验失败最多修复一次。网络失败不自动重试，取消时中断上游请求。DeepSeek 场景生成采用非思考模式以缩短等待，其他供应商保持兼容请求格式。此接口不调用 Tripo。

验证命令包括 npm test、node --import tsx tests/scene-preview.mjs、node tests/scene-render.mjs。三套真实 AI 校准结果及截图位于 artifacts/scene-calibration；渲染测试复用这些结果，不再收费。tests/scene-live.mjs 会真实调用 DeepSeek，仅在需要重新校准时手动运行。所有组合场景测试均不提交 Tripo 付费任务。

实际GPU渲染验收可设置 HARDWARE_GPU=1 后运行 node tests/scene-render.mjs；默认脚本用软件渲染做兼容检查，不能用来代表显卡帧率。预览人物使用轻量占位，正式项目保留原有人物形象。

本机 RTX 4070 SUPER / D3D11 的三套真实 AI 场景四人渲染验收均为60 FPS。强制 SwiftShader 软件渲染约为12–14 FPS，效果和速度以实际显卡环境为准。

## AI 组合场景 V1.1～V1.3

选择“结合项目内容创建场景”，填写描述后点击“生成并预览”。生成依次显示空间规划、模型构建、布局检查和准备预览。旋转、缩放查看后确认创建或应用，取消时保留原场景。新组合场景采用更宽默认取景，人物和桌子位置保持固定。高大物体会按场景尺度适当缩放，拥挤的散布区域可扩展至空闲区域，并显示布局优化提示。

### 数据与构建

新结果为 SceneSpecV2，完整设计方案保存在 sceneSpec.plan。V1 和旧 themeConfig 按原有路径读取，无需数据库迁移。新增 roundedBox、extrude、lathe、tube、rock，以及 environment.terrain 和 distributions（array/path/scatter）。layoutOverrides 保存确定性避让和缩放结果。程序不执行 AI 返回的脚本或外部地址。

V2 场景可选 `environment.basePreset: "mars-dome"`（需与 `plan.basePreset` 一致，V1 拒绝该字段）：客户端在火星科研穹顶预设环境与舞台之上叠加 AI 生成的 V2 物体，复用天空、PMREM、地形、灯光、玻璃穹顶、圆台与椭圆桌，不重复创建地面与灯光；规划/写作提示词会引导 AI 仅在穹顶外围或地形上设计补充设施。新增离线示例 `exampleSceneV2("mars-dome")` 与对应单测，V2 候选现在可直接在 Composer 预览与正式项目中渲染。

挤出为简单二维轮廓沿 Z 轴居中挤出，旋转成型绕 Y 轴且轮廓高度递增，管道使用有限控制点。地形在讨论区平整，分布保留数量并避开讨论区与通道，复杂度预算按全部展开部件统计。墙体实例可声明 cutaway，镜头转动时临时隐藏遮挡人物的实体部件，复位后恢复。

限制仍为 24 个定义、4 层节点、300 个展开部件、150000 个三角面（含地形）、31 个自定义材质加地面、2 个局部灯光和一个主阴影光源。超过预算的结果不会进入正式场景。

### 生成接口

POST /api/v1/ai/scene-compose 保留 name、topic、description、seed、requestId、projectId 请求字段。默认返回 JSON，包含 spec、plan、summary、quality、metrics 和 warnings。

客户端使用 Accept application/x-ndjson 可接收逐行事件。progress 的 stage 为 planning、modeling、checking、preview，最终为 result 或 error。流式响应开始后的错误通过 error 事件传达。客户端必须同时检查 requestId 和 projectId。前端等待上限120秒，服务端总时限115秒。

正常两次 DeepSeek 调用，全流程共享一次结构修复，最多三次调用。网络错误不重试。取消、离开预览和断开连接会中止上游及后续阶段。日志记录阶段耗时、调用次数和返回的 token 用量，不记录 API Key。本功能不调用 Tripo，已有核心模型仍复用。

### 验证

- npm test 包含契约、所有新建模工具、种子重建、预算、布局、两阶段修复、进度流和真实连接取消测试。
- node --import tsx tests/scene-preview.mjs 使用模拟模型响应验证预览、重生成、失败保留、取消、保存及离线模式，不产生模型费用。
- node tests/scene-v2-render.mjs 加载 artifacts/scene-v2-calibration 内已保存的五主题真实结果，验证原人物、旋转复位和本机显卡帧率，不请求生成。
- node tests/scene-v2-resources.mjs 验证连续12次环境切换的几何资源数量稳定。
- node tests/scene-v2-live.mjs 会调用真实 DeepSeek并产生用量。可传 treehouse,underwater 等逗号分隔名称，仅补测目标案例。

本轮五个主题均已获得可校验结果，实际四人场景达到60FPS。校准共7次请求，其中2次为失败案例补测，共17次模型调用。记录位于 artifacts/scene-v2-calibration/calibration-report.json。性能结果来自本机硬件加速环境，其他电脑需单独测量。造型为低多边形近似，不包含精细建筑雕刻、动画或物理模拟。
