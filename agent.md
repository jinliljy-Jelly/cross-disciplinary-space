# 智能体开发指南：共构 · 跨学科讨论空间

本文件供在本仓库中修改、调试、测试和开发功能的智能体使用。适用于主应用、后端、人物实验室、自动化检查和部署配置。

## 1. 工作原则

- 先阅读本指南、README.md、package.json，以及本次任务涉及的代码和测试，再修改。
- 当前用户指令优先。聊天记录用于理解意图，当前代码用于确认实现；旧 PRD 和历史文档用于提供背景。发现冲突时明确说明，不把尚未完成的设计当成已上线功能。
- 本指南整理于 2026-12-15。场景 V2 等代码仍可能在持续开发，开始任务时重新检查 Git 状态，不以本文件替代代码核对。
- 在项目根目录执行命令，先确认工作目录，避免在 PowerShell 默认目录误操作。优先使用 rg 查找代码。
- 开始修改前运行 git status --short --branch 和相关 diff，识别用户或其他工具留下的未提交改动。保留这些改动，不 reset、clean、覆盖或顺手整理。
- 先完成明确授权的工作。常规、可逆的实现选择自主处理；目标或高影响取舍确实不明确时才提问。
- 默认使用中文沟通和编写界面文案；沿用现有英文代码命名。说明变更效果、验证结果和未解决的问题。
- 控制修改范围。不要为单个功能重写整个 main.tsx、Room.tsx 或数据层，也不要无关升级依赖或全仓格式化。
- 提交时按文件暂存并检查 git diff --cached，避免把并行开发内容混入提交。是否提交、推送或部署以当前任务及已有相关授权为准；单纯要求写文档不等于要求发布。

## 2. 产品目标与边界

产品是供课程展示与原型验证的三维跨学科讨论空间。用户可选择个人分身，与不同专业的 AI 模拟成员讨论、引用发言、查看观点和摘要，并管理项目与讨论问题。

保留以下产品语义：

- 发言记录保留原话及作者身份快照；观点与摘要要能追溯来源。
- AI 辅助解释用于帮助用户理解术语，不代表用户本人的立场；提问也不能直接当成主张。
- 没有明确一致时显示“尚未达成共识”，不得把模型推测包装成投票或已采纳结论。
- 项目与讨论记录主要保存在访问者浏览器的 IndexedDB 中，不是云端数据库。切换设备、域名或浏览器不会自动同步。
- 目前没有完整的账号体系、实时多人同步、投票、纪要导出或面部口型动画。可选访问口令不等于用户账号体系。
- 场景修改应保留讨论、成员和项目管理主流程；人物与桌子所在的讨论区需要保持可用。

## 3. 架构与修改入口

| 模块 | 职责与修改入口 |
| --- | --- |
| src/main.tsx | React 页面入口、成员与项目管理、话题切换、发言队列及界面状态 |
| src/Room.tsx | Three.js 场景、相机、拾取、人物与环境集成、渲染生命周期 |
| src/avatar/ | GLB 人物加载、profile 校准、骨骼映射、姿态与动作控制 |
| src/contracts.ts | Project、DiscussionTopic、Member、Message、设备事件等业务契约 |
| src/store.ts | Zustand 状态与 Dexie 持久化，当前 IndexedDB 数据库版本为 1 |
| src/ai.ts、src/memberSummary.ts、src/MemberSummaryBubble.tsx | 在线请求、离线脚本、成员观点摘录与悬停摘要 |
| src/config.ts、src/themes.ts | DEMO_ONLY 构建开关与旧版主题配置 |
| src/scene/spec.ts | SceneSpec V1/V2 契约、结构和复杂度校验 |
| src/scene/builder.ts、src/scene/procedural.ts | 确定性场景构建、程序化几何体、布局与资源管理 |
| src/scene/Composer.tsx、src/scene/examples*.ts | 候选场景预览、取消与应用，离线示例 |
| server/index.ts | Fastify 入口、AI 讨论接口、静态页面托管与服务启动 |
| server/sceneCompose.ts | AI 场景规划与建模、修复、流式进度及取消 |
| server/tripo.ts | Tripo 付费任务提交、状态查询、结果下载和复用 |
| server/access.ts | 可选访问口令、登录/退出、Cookie 与访问限制 |
| public/assets/models/ | 主应用实际使用的人物 GLB、profile 和来源记录 |
| character/ | 独立人物实验室，有独立依赖、模型副本、修复工具与测试 |
| tests/、artifacts/、doc/ | 自动化检查、已保存的场景校准材料、需求与历史接口文档 |
| .github/workflows/deploy.yml、render.yaml | GitHub Pages 离线发布与 Render 完整服务配置 |

主应用与人物实验室不是同一个构建入口。修改人物实验室的模型或动作，不会自动同步到根目录主应用；明确本次需要更新的副本并分别验证。

## 4. 数据与异步交互约束

- 保持旧项目兼容：topics、activeTopicId、sceneSpec 等可选字段要兼容历史记录。复用 projectTopics、selectTopic、appendTopic 等现有辅助函数。
- 当前项目保留活动话题字段及话题集合；更新时遵循现有读写方式，避免刷新或切换后丢失发言、草稿和摘要。
- 修改持久化结构前判断是否真需数据库迁移；需要迁移时提供明确版本升级和旧数据测试，不靠清空 IndexedDB 解决问题。
- 异步任务开始时捕获所属项目、话题和成员身份。迟到结果不能更新另一个项目的气泡或覆盖新场景；保留现有成员替换后丢弃过期回复、项目切换后正确归属结果的行为。
- 删除、切换和保存应考虑排队中的写入与请求；不能让迟到保存恢复已删除项目。
- 生成失败、取消或离开预览时保留原场景。只有用户确认应用候选场景后才写入项目。
- 成员观点摘要区分本地摘录与 AI 综合结果，不能把离线摘录标为真实模型推理。

## 5. 三维场景与人物开发

- 优先扩展独立的契约、构建器和组件，再接入 Room；保持环境更换与人物加载解耦，避免每次切换场景都重新加载人物。
- 相机旋转、缩放、复位、人物点选和桌面摘要交互应继续工作。新环境不得遮挡讨论区、占用人物或桌子位置。
- 骨骼动作相对于 profile 校准后的初始姿态计算。验证连续动作、切换、复位与缺失骨骼，避免旋转累积漂移。
- Three.js 组件卸载和环境替换时释放不再使用的 geometry、material、texture、控制器、监听器和动画循环；共享资源按所有权处理，避免重复释放或持续增长。
- AI 场景只接受通过校验的数据，不执行模型返回的 JavaScript、脚本或任意外部资源地址。
- 新场景使用 SceneSpecV2；读取仍兼容 V1 与旧 themeConfig。完整方案、种子和布局结果应可保存、刷新并确定性重建，无需重新调用 AI。
- 当前预算包括：24 个定义、4 层节点、300 个展开部件、150000 个三角面（含地形）、31 个自定义材质加地面、2 个局部灯光和 1 个主阴影光源。以 spec 校验与测试中的实际限制为准，变更预算需同步校验、构建器和文档。
- 保留规划、建模、布局检查、预览和确认应用的流程；避免用固定主题分支替代通用几何体构建能力。
- 性能报告注明硬件、渲染后端、人数和测试场景。SwiftShader 用于兼容检查，其帧率不能代表实际显卡；历史 RTX 4070 SUPER 的结果不能当成所有设备的保证。

## 6. 在线 AI、场景接口与收费任务

- 普通 AI 通过服务端 OpenAI 兼容接口调用；前端不得直接持有 AI_API_KEY 或 TRIPO_API_KEY。
- 保留请求校验、输出校验、限流、超时和可读错误。不要将提供商原始错误或包含密钥的内容直接返回页面、日志或截图。
- scene-compose 维持既有请求标识与取消机制。当前支持 JSON 和 Accept: application/x-ndjson；流式响应开始后的失败通过 error 事件传达。
- 客户端同时检查 requestId 与 projectId，处理 planning、modeling、checking、preview 进度、result 和 error。取消、关闭预览或断开连接应中止上游和后续阶段。
- 当前场景生成客户端上限 120 秒，服务端整体上限 115 秒；通常两次模型调用，全流程共享一次结构修复、最多三次调用。网络失败不自动重试。
- 场景几何组合生成不应隐式触发 Tripo。现有核心模型继续复用，保存或刷新不得重复提交收费任务。
- Tripo 提交必须来自明确的用户操作，保留费用提示、去重、每日上限、提交结果未知时阻止重复提交等机制。不要因为下载失败重新生成。
- 自动化检查优先使用 mock 与已保存的校准结果。真实 AI 或 Tripo 调用必须在任务授权及已知用量范围内执行；未被要求重新校准时，不顺手运行收费 live 脚本。

## 7. 本地运行与验证

推荐 Node.js 24，最低版本以 package.json 的 engines 为准。使用 npm 和仓库锁文件；PowerShell 若限制 npm.ps1，使用 npm.cmd / npx.cmd。

```powershell
npm.cmd ci
npm.cmd run dev
# 另一终端：按 .env.example 配置本地 .env 后启动在线服务
npm.cmd run server
```

前端端口以终端实际输出为准；Vite 开发代理将 /api 转发到本机 3001。服务端默认监听地址以 server/index.ts 为准，当前为 HOST 或 0.0.0.0，端口为 PORT 或 3001。只在本机开发时可设置 HOST=127.0.0.1。

按修改内容选择检查，业务或契约变更通常至少执行：

```powershell
npm.cmd test
npm.cmd run build
```

| 修改范围 | 相关检查 |
| --- | --- |
| 项目、成员、话题、摘要 | core.test.ts、memberSummary.test.ts 及对应浏览器交互脚本 |
| 人物骨骼、动作、模型 | pose.test.ts；涉及人物实验室时在 character/ 内执行 npm test 和 npm run build |
| 登录、访问口令 | access.test.ts，检查未登录 API、登录/退出与限流 |
| 组合场景契约与后端 | scene.test.ts、scene-v2.test.ts、scene-api.test.ts；测试名不代表所有内容均已提交或稳定 |
| 生成与预览流程 | node --import tsx tests/scene-preview.mjs，使用模拟响应 |
| 场景渲染 | scene-render.mjs、scene-v2-render.mjs，复用已保存校准文件 |
| 资源释放 | scene-v2-resources.mjs，检查连续环境切换后资源数量稳定 |
| Tripo 逻辑 | tripo.test.ts、tripo-ui.mjs，先确认测试使用模拟服务 |
| Pages 静态演示 | 演示构建后执行 node tests/demo.mjs |

注意事项：

- 运行浏览器脚本前读取脚本，确认所需服务、测试地址、数据文件及是否包含真实 API 调用。并非所有 .mjs 都是离线测试。
- tests/scene-live.mjs、tests/scene-v2-live.mjs 以及其他 live 脚本可能消耗真实模型额度，不纳入默认验收。
- 浏览器脚本有不同的默认端口与 GPU 要求。支持 TEST_URL 的脚本可覆盖地址，其余按脚本实际配置启动，不统一假定 5173 或 5174。
- 测试覆盖实际行为与回归风险，不为纯文档、格式调整新增镜像式测试；相关检查通过后，不无目的地反复运行。
- 最终说明实际执行的检查及结果。未配置密钥、缺少校准文件或无法使用硬件 GPU 时，说明限制，不声称已完成真实模型或硬件验收。

## 8. 双部署模式与发布约束

### GitHub Pages：公开离线演示

- 仓库：https://github.com/jinliljy-Jelly/cross-disciplinary-space
- 演示：https://jinliljy-Jelly.github.io/cross-disciplinary-space/
- VITE_DEMO_ONLY=true 固定离线行为，vite.config.ts 设置 /cross-disciplinary-space/ 前缀。模型和静态资源通过 BASE_URL 构造路径，避免写死根路径。
- 演示不得请求 /api，包括悬停摘要、场景预览、后台轮询和旧项目的核心模型文件。离线组合场景使用本地示例并明确标注。
- 新在线功能必须同时处理演示版入口与后台副作用，不能仅隐藏按钮。
- main 推送会触发 Actions：安装依赖、单元测试、演示构建、浏览器回归、发布 dist。改动工作流时保持检查成功后才能发布，并保留手动触发能力。

```powershell
$env:VITE_DEMO_ONLY = 'true'
npm.cmd run build
npx.cmd vite preview --host 127.0.0.1 --port 4173
# 另一终端
node tests/demo.mjs
```

构建与预览终端均需设置 VITE_DEMO_ONLY=true；测试脚本默认访问仓库子路径。完成后清除当前终端变量，再进行普通在线构建：

```powershell
Remove-Item Env:VITE_DEMO_ONLY -ErrorAction SilentlyContinue
```

### 完整在线服务

- render.yaml 提供 Node Web 服务部署配置，Fastify 同域托管 dist 与 /api。存在配置不代表线上服务已部署或验收。
- 在线产物在不设置 VITE_DEMO_ONLY 的情况下构建，使用 npm start，尊重宿主的 HOST / PORT。
- ACCESS_PASSWORD 是可选服务端口令。修改访问控制时保留健康检查、登录和退出所需的可达性，不泄漏口令或 Cookie。
- Tripo 文件目录由 TRIPO_DATA_DIR 配置，默认 data/tripo。不能依赖临时文件系统提供永久保存；重新部署前考虑已有任务与模型。
- 发布后确认 Actions 结果和线上关键流程。不要只因推送成功就报告部署成功。

## 9. 密钥、资产与交付

- .env、凭据、生成数据、node_modules/、dist/、交付 ZIP、历史备份和 character/delivery/ 不提交。保留 .env.example 和依赖锁文件。
- 所有 VITE_ 变量都可能进入公开前端包，只用于公开配置；任何模型密钥、访问口令或令牌都不得使用此类前缀。
- 不打印整份 .env，不将真实密钥写入示例、日志、测试结果、截图、报告或提交信息。提交前检查暂存文件及需要发布的产物。
- artifacts/ 不全部等同于垃圾文件：部分校准 JSON 是渲染测试输入。根据引用关系选择保留，不一律删除或忽略。
- 对 artifacts/、.zcode/ 或其他工具产生的未知文件，先确认用途与来源；不擅自纳入公开提交。
- 保留人物模型、profile 与来源记录的对应关系。替换或修复 GLB 时记录目标文件、外观/骨骼变化和验证结果，不覆盖无关副本。
- 涉及功能、接口、运行命令或部署行为变化时更新相关文档；文档中的“当前边界”和实际行为保持一致。
- 完成时用简短中文说明：修改了什么、为什么、做了哪些验证、是否提交/发布，以及尚存的限制。
