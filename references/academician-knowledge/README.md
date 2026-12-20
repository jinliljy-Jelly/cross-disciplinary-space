# 院士知识库蒸馏（P3 · 设计课展示）

庄院士（建筑设计及其理论）、聂院士（结构工程）两位院士 Agent 的知识卡，基于公开资料蒸馏，
供后续 Prompt 注入与前端资料库展示。本目录与 P2 `references/personal-agents/` 的五层
结构衔接：`profile` ≈ L1/L2，`knowledgePoints` ≈ L2/L3，`methodology` ≈ L3，
`cases` ≈ L4，`sampleAnswers` 为展示用示例（属推演内容，单独标注）。

## 1. 角色映射与匿名化（待组内确认）

| 知识卡 | 现有 roster 占位槽位 | 依据 |
|---|---|---|
| `nie.json`（聂院士 · 结构工程） | `zhou`（GLB: character.glb） | lunar-studio 同批资产校验：character.glb ≡ academician_01.glb（课程设定为土木院士） |
| `zhuang.json`（庄院士 · 建筑设计） | `li`（GLB: character-b.glb） | character-b.glb ≡ academician_02.glb（课程设定为建筑院士） |

- 此映射为**建议值**（以人物资产对应关系为据），需组内确认；确认后由系统适配阶段统一
  处理（改 `src/contracts.ts` roster 或仅注入知识、保留占位名，均为纯数据/小 diff）。
- **匿名化约定**：`displayName` 只用「姓氏 + 院士」；真实姓名仅出现在来源索引的标题与
  链接中（公开权威记录）。若组内决定公开真实姓名，改 `displayName` 即可，数据结构不变。

## 2. 资料来源索引

### 庄院士（7 份）

| id | 类型 | 来源 |
|---|---|---|
| z1 | 高校官网 | [清华大学官网 · 两院院士 · 庄惟敏](https://www.tsinghua.edu.cn/info/1166/93885.htm) |
| z2 | 高校官网 | [清华建筑学院 · 当选院士新闻](https://www.arch.tsinghua.edu.cn/info/xw/1532) |
| z3 | 机构官网 | [THAD · 关于我们](https://www.thad.com.cn/front/page/aboutUS) |
| z4 | 公开访谈 | [前策划后评估体系下的绿色建筑新探索（国际绿色建筑联盟）](https://www.activehousechina.info/topics/329/zhuan-jia-fang-tan-zhuang-wei-min-yuan-shi-qian-ce-hua-hou-ping-gu-ti-xi-xia-de-lyu-se-jian-zhu-xin-tan-suo) |
| z5 | 媒体报道 | [以前策划与后评估闭环构建城乡历史文化保护传承方法论](https://www.sohu.com/a/995646795_121106869) |
| z6 | 媒体报道 | [北京日报 · 清华建筑人（国家版本馆中央总馆）](https://peking.bjd.com.cn/content/s66724a61e4b064178156cbea.html) |
| z7 | 政府报道 | [国管局绿色低碳讲堂（2024 第四期）](https://www.ggj.gov.cn/ecpi/ggjxw/202412/t20241203_47004.htm) |

### 聂院士（5 份）

| id | 类型 | 来源 |
|---|---|---|
| n1 | 高校官网 | [清华大学土木工程系 · 个人主页](https://www.civil.tsinghua.edu.cn/ce/info/1130/1782.htm) |
| n2 | 人物报道 | [中国工程院 · 热爱可抵岁月长（中国教育报）](https://www.cae.cn/cae/html/main/col36/2021-04/06/20210406095741185925155_1.html) |
| n3 | 高校新闻 | [ASCE 大中华区终身成就奖章](https://www.civil.tsinghua.edu.cn/ce/info/1112/2346.htm) |
| n4 | 高校官网 | [清华大学官网 · 两院院士](https://www.tsinghua.edu.cn/info/1166/93911.htm) |
| n5 | 人物报道 | [中国工程院 · 做一等事业育一流人才](https://www.cae.cn/cae/html/main/col36/2014-11/13/20141113090023982251535_1.html) |

## 3. 蒸馏内容概览

| 院士 | 核心知识/观点 | 研究方法 | 代表案例 |
|---|---|---|---|
| 庄院士 | 8 条：建筑策划先行 / 前策划-后评估闭环 / 反对「刷绿」/ 46 亿㎡拆除数据 / 多维评价 / 适宜技术 / 存量时代协作 / 历史文化保护方法论 | 4 条：先策划后设计 / POE 验证 / 全生命周期视角 / 多维综合评价 | 国家会展中心（上海）、2008 奥运射击馆、国家版本馆中央总馆、建筑策划决策平台与首部教材 |
| 聂院士 | 8 条：组合结构体系 / 源于工程…引领工程 / 「四个不」/ 无容错率 / 先进性与可行性并重 / 需求促创新 / 试验与现场观察 / 规范化沉淀 | 4 条：工程问题→科学问题 / 第一手现场观察 / 设计-施工一体化 / 长期主义选方向 | 深中通道等重大桥梁、津塔/武汉中心超高层、滨州会展/武昌火车站大跨公建、北京 300 余座桥梁规模化应用、两项国家奖 |

不追求全面覆盖，未收录未经权威来源印证的传闻性信息（如个别网络资料将其他院士作品
归入其名下的说法，已核对官方来源后排除）。

## 4. 数据结构与使用方式

每张知识卡（`zhuang.json` / `nie.json`）字段：

- `member`：`id`（`zhuang` / `nie`）、`displayName`（匿名化显示名）、`targetRosterId`
  （建议映射的现有槽位）、`discipline`。
- `profile`：身份摘要、头衔、教育、研究方向 → **Prompt 注入时压缩为 1–2 行身份行**。
- `knowledgePoints[]`：核心知识/观点（每条带 `tag`、`sourceId`、`confidence`）→
  **注入为要点行**；前端展示为「核心观点」列表。
- `methodology[]`：研究方法，含 `howToUse`（讨论中的引用方式）→ **注入为方法行**；
  前端展示为「研究方法」卡片。
- `cases[]`：代表项目案例，含 `borrowForDiscussion`（可借鉴什么）→ 注入为案例行；
  前端展示为「代表案例」卡片。
- `sampleAnswers[]`：示例回答（仅用于展示与调试），含 `cites` 指向所引用的知识点。
- `sources[]`：原始来源（`id` 被上述条目引用），前端展示为「来源」链接列表。

**Prompt 注入预算建议**（衔接 P2 §4 注入方案）：身份行 + ≤6 条观点 + ≤3 条方法 +
≤2 条案例，总量 ≤2000 字符；超限按 cases → methodology → knowledgePoints 顺序裁剪。
`confidence=inferred` 的条目注入时标注「（推演借鉴）」。

## 5. 示例回答与知识引用说明

每位院士的 `sampleAnswers` 为 **AI 基于其公开观点推演的示例话术**（`confidence:
inferred`），**不是本人原话**，仅用于：①课程展示该 Agent 的预期口吻；②接入后回归
测试的对照样本。`cites` 字段说明每句回答引用了哪些知识点/方法/案例，便于核对
「回答是否有出处」。正式讨论中 Agent 的回答由模型基于注入知识生成，无需逐句引用。

## 6. 边界

不做 RAG、向量数据库、模型微调、知识冲突处理；不修改主系统业务代码；不编造内容，
`confidence` 字段区分公开资料记载与 AI 推演；真实私人信息不入库。
