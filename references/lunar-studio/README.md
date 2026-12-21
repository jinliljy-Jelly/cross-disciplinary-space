# lunar-studio · 火星讨论基地（参考项目 · 交接版）

「人机共生校园」课程此前独立开发的火星科研穹顶演示页：Three.js 实时三维场景 + 四个
GLB 数字分身 + 事件驱动的讨论表现层。本目录为**清洗后的交接副本**，自包含、可独立
运行，供组员参考火星场景、数字分身、人物动画、事件系统与讨论 UI 的实现方式。

> 身份说明：本项目中的「学生 A/B」「聂院士」「庄院士」为课程演示用的角色别名，
> 分身为 AI 生成的 GLB 模型，不对应任何真实人物的授权素材。

## 启动与操作

```bash
node server.mjs    # 零依赖零安装直接跑，http://localhost:5183（PORT 环境变量可换端口）
# 或开发工作流（可选）
npm install && npm run dev
```

- 鼠标：拖拽环视、滚轮推拉。
- 快捷键：`G` 穹顶玻璃调光 · `B` 演示气泡 · `K` 想法关键词 · `R` 重置建筑 · `H` 隐藏界面。
- URL 参数：`?screens=1` 双屏模式（单 renderer 双视口：左侧屏 939×1080 + 正面屏 1920×1080，
  用于实体双屏投影）；`?preset=fast` 快剪演示（气泡字号放大）；`?step` 逐帧模式
  （配合 `tools/record.mjs` 确定性录制视频）。

## 目录结构与核心代码

```text
src/
├── main.js               # 场景装配（纯函数工厂：环境+建筑+人物+事件总线）、渲染循环、URL 参数
├── environment.js        # 火星地貌/天空/光照/沙尘，全部程序化生成，无外部贴图
├── architecture.js       # 穹顶建筑（半球经纬网格壳+智能调光玻璃+讨论区）
├── architectureState.js  # 建筑参数状态机（数值补间）
├── events.js             # ★ 统一事件入口 dispatchSceneEvent：7 种事件白名单校验
├── characters/           # ★ 数字分身（三层解耦）
│   ├── CharacterManager.js / CharacterController.js
│   ├── config.js         # 4 个角色配置（均已启用 GLB：modelType:'gltf'）
│   └── adapters/         # CharacterAdapter 接口 + GLB 适配器 + 程序化降级 + glbPoseKit
├── ui/                   # 讨论表现层（绝对定位 HTML 覆盖层）
│   ├── bubbleLayer.js    # 对话气泡（三维锚定）
│   ├── ideaFlow.js       # 想法流关键词面板 + 共识卡
│   ├── identityLabels.js # 头顶身份标签（发言高亮）
│   └── joinOverlay.js    # 桌面机器人接入面板（待机/连接中/已连接 三态）
├── timeline.js / timeline5.js / timeline25.js   # 三套本地演示时间轴（28s/5s/25s）
└── utils/                # noise / 程序化贴图
assets/characters/        # 4 个 GLB + profile 骨骼校准 JSON
data/architecture.json    # 建筑构件参数白名单（事件校验依据）
vendor/three/             # vendored three r180 运行时（module/core + OrbitControls/GLTFLoader/
                          # DRACOLoader/BufferGeometryUtils/meshopt/draco 解码器，MIT 许可），
                          # 使副本无需 npm install 即可经 server.mjs 独立运行
tools/                    # 截图 / 探针 / 录制脚本（puppeteer-core）
```

## 值得组员参考的模块

| 模块 | 位置 | 参考点 |
|---|---|---|
| 火星场景 | `environment.js`、`utils/textures.js` | 日落天空/低角度暖阳/地平线薄霾/沙尘全程序化，零外部资源，含多星球扩展位 |
| 数字分身 | `characters/` | Manager/Controller/Adapter 三层解耦：换 GLB 只改 `config.js`，场景/事件/时间轴零修改 |
| 人物动画 | `adapters/GLBCharacterAdapter.js`、`glbPoseKit.js` | Mixamo 骨骼 + profile JSON（rotationY/restPose/joints）校准；无动画剪辑时按头部节点做程序化动作降级 |
| 机器人接入 | `ui/joinOverlay.js`、`timeline25.js` | 「物理设备接入→审批→分身淡入」三态面板；timeline25 按现实接入视频逐秒编排（`source:'desktop_robot'`） |
| 对话气泡 | `ui/bubbleLayer.js` | 三维锚定 HTML 覆盖层，只接收 id+文本，不触碰 Mesh |
| 想法流 | `ui/ideaFlow.js` | 关键词槽位 + 共识卡，由 `discussion.keyword_added` 驱动 |
| 双屏展示 | `main.js`（`?screens=1`）、`tools/record.mjs` | 单 renderer 双视口拼接；逐帧确定性录制管线 |
| 事件系统 | `events.js` | 全量白名单校验（角色 id/动作/构件参数/文本长度），失败返回 `{ok:false}` 不抛异常、不用 eval |

## 当前实现边界（重要）

- **本项目是本地动画演示，不是实时 Agent 交互。** 所有讨论内容来自本地时间轴的硬编码
  台词预演；全项目无任何网络代码（仅 `fetch('./data/architecture.json')` 一处），
  没有 WebSocket / AI 调用 / 口型动画。
- 时间轴台词为演示脚本；`?screens` 双屏与录制管线为展示专用。
- 依赖 three r180（已 vendor 进 `vendor/three/` 以保证独立运行；原开发目录经 npm 安装），
  与主系统 three ^0.182 版本不同。

## 与主系统的潜在衔接

- 本项目与主系统同族（Three.js），场景装配是纯函数工厂
  （`createEnvironment / createArchitecture / createCharacters / createEventBus`），
  `environment.js`、`architecture.js` 具备移植为 SceneSpec 构建器模块的条件。
- 对接真实 Agent 的入口已预留：`src/events.js` 头部注释注明可经 HTTP/WebSocket 适配器
  把外部输出接入 `dispatchSceneEvent()`；主系统侧只需将 AI 发言翻译为 `character.speak`
  等事件即可驱动本页（本目录未实现该适配器）。
- 人物 GLB 与主系统 `public/assets/models/` 中已发布的模型为同批资产（文件逐字节一致），
  profile JSON 校准思路与主系统 `src/avatar/` 同构。

## 交接清洗说明

本副本相对原始开发目录已排除：旧 Git 历史、`shots/` 截图、演示/参考视频
（`*.mp4`）、`refs/`（含真人视频）、`left-preview.html`、`timeline-compare.html`、
`node_modules`、缓存，并将真实人名替换为上述角色别名。演示视频可用
`tools/record.mjs` 重新生成。原始开发目录保留在贡献者本地，未随本仓库提交。
