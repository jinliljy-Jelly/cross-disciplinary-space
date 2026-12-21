# 院士知识库蒸馏（P3 · 设计课展示）

庄院士（建筑设计及其理论）、聂院士（结构工程）两位院士 Agent 的知识卡，基于公开资料蒸馏，
供后续 Prompt 注入与前端资料库展示。本目录与 P2 `references/personal-agents/` 的五层
结构衔接：`profile` ≈ L1/L2，`knowledgePoints` ≈ L2/L3，`methodology` ≈ L3，
`cases` ≈ L4，`sampleAnswers` 为展示用示例（属推演内容，单独标注）。

## 1. 角色映射与匿名化（✅ 已确认 2026-12-20）

| 知识卡 | 现有 roster 占位槽位 | 依据 |
|---|---|---|
| `nie.json`（聂院士 · 结构工程） | `zhou`（GLB: character.glb） | lunar-studio 同批资产校验：character.glb ≡ academician_01.glb（课程设定为土木院士） |
| `zhuang.json`（庄院士 · 建筑设计） | `li`（GLB: character-b.glb） | character-b.glb ≡ academician_02.glb（课程设定为建筑院士） |

- 映射 **zhou→聂院士、li→庄院士** 已由用户确认；P4.1 起 roster 展示名与专业已同步更新
  （`zhou: 聂院士·结构工程`、`li: 庄院士·建筑设计`），member.id 与 GLB 资产不变，
  UI 保留「 · AI」标识（AI 模拟角色，不冒充本人）。
- **匿名化约定**：`displayName` 只用「姓氏 + 院士」；真实姓名仅出现在来源索引的标题与
  链接中（公开权威记录）。若组内决定公开真实姓名，改 `displayName` 即可，数据结构不变。

## 2. 资料来源索引

### 庄院士（院士相关来源 8 份）

| id | sourceType | 可展示 | 来源 |
|---|---|---|---|
| z1 | 官方网站 | ✅ | [清华大学官网 · 两院院士 · 庄惟敏](https://www.tsinghua.edu.cn/info/1166/93885.htm) |
| z2 | 官方网站 | ✅ | [清华建筑学院 · 当选院士新闻](https://www.arch.tsinghua.edu.cn/info/xw/1532) |
| z3 | 官方网站 | ✅ | [THAD · 关于我们](https://www.thad.com.cn/front/page/aboutUS) |
| z4 | 本人学术访谈 | ✅ | [前策划后评估体系下的绿色建筑新探索（国际绿色建筑联盟）](https://www.activehousechina.info/topics/329/zhuan-jia-fang-tan-zhuang-wei-min-yuan-shi-qian-ce-hua-hou-ping-gu-ti-xi-xia-de-lyu-se-jian-zhu-xin-tan-suo) |
| z5 | 媒体报道 | ❌ | [以前策划与后评估闭环构建城乡历史文化保护传承方法论](https://www.sohu.com/a/995646795_121106869) |
| z6 | 媒体报道 | ❌ | [北京日报 · 清华建筑人（国家版本馆中央总馆）](https://peking.bjd.com.cn/content/s66724a61e4b064178156cbea.html) |
| z7 | 官方网站 | ✅ | [国管局绿色低碳讲堂（2024 第四期）](https://www.ggj.gov.cn/ecpi/ggjxw/202412/t20241203_47004.htm) |
| z8 | 学术期刊文献（P3.3） | ✅ | [景观设计学 LAF 2017, 5(6) · 建筑策划的反思与完善（DOI: 10.15302/J-LAF-20170608）](https://doi.org/10.15302/J-LAF-20170608) — 全文 PDF（期刊官网）已实际阅读 |

> 通用专业知识条目（`attribution: domain-general`）为领域公知内容，**不设外部引用**
> （`sourceId: "general"`），展示时不显示来源——院士 Agent 的引用体系只体现其个人
> 专业来源（2026-12-20 按用户意见调整）。

### 聂院士（院士相关来源 8 份）

| id | sourceType | 可展示 | 来源 |
|---|---|---|---|
| n1 | 官方网站 | ✅ | [清华大学土木工程系 · 个人主页](https://www.civil.tsinghua.edu.cn/ce/info/1130/1782.htm) |
| n2 | 官方网站 | ✅ | [中国工程院 · 热爱可抵岁月长（中国教育报）](https://www.cae.cn/cae/html/main/col36/2021-04/06/20210406095741185925155_1.html) |
| n3 | 官方网站 | ✅ | [ASCE 大中华区终身成就奖章](https://www.civil.tsinghua.edu.cn/ce/info/1112/2346.htm) |
| n4 | 官方网站 | ✅ | [清华大学官网 · 两院院士](https://www.tsinghua.edu.cn/info/1166/93911.htm) |
| n5 | 官方网站 | ✅ | [中国工程院 · 做一等事业育一流人才](https://www.cae.cn/cae/html/main/col36/2014-11/13/20141113090023982251535_1.html) |
| n6 | 官方网站（P3.3） | ✅ | [清华就业网 · 聂建国院士：为土木工程强国梦奋斗卅载](https://career.tsinghua.edu.cn/info/1077/3967.htm) — 1995 年滑移效应首篇论文、折减刚度法被多部规范采用 |
| n7 | 学术期刊文献（P3.3） | ✅ | [工程力学 2012, 29(10) · 考虑扭转作用的钢管混凝土纤维梁模型（DOI: 10.6052/j.issn.1000-4750.2010.12.0955）](https://doi.org/10.6052/j.issn.1000-4750.2010.12.0955) — 期刊官网摘要页已实际阅读 |
| n8 | 学术期刊文献（P3.3） | ✅ | [工程力学 2012, 29(6) · 钢-混凝土组合梁疲劳性能研究综述（DOI: 10.6052/j.issn.1000-4750.2010.08.0587）](https://doi.org/10.6052/j.issn.1000-4750.2010.08.0587) — 期刊官网摘要页已实际阅读 |

## 3. 蒸馏内容概览（P3.1 深化 + P3.3 文献蒸馏）

| 院士 | 核心知识/观点 | 研究方法 | 代表案例 | 应用知识 | 示例回答 |
|---|---|---|---|---|---|
| 庄院士 | 20 条（原 14 + **6 条 LAF 文献蒸馏**：策划底线 / 50 年年限与「题出错了」 / 闭环与软件平台 / 建筑师策划主体 / 评估与评论之辨 / 全体论与全过程咨询） | 4 条 | 5 个（新增菜市口 220KV 变电站电力科技馆——LAF 文献记载的策划实践，策略级有据；其余案例按「无据不编造」如实标注） | 5 场景 | 7 条（新增 2 条直接调用文献） |
| 聂院士 | 17 条（原 14 + **3 条文献蒸馏**：纤维梁模型复合受力模拟 / 组合梁疲劳与栓钉 / 折减刚度法与滑移效应首篇论文） | 4 条 | 7 个（新增钢管混凝土纤维梁模型数值方法研究案例——策略级有据） | 5 场景 | 7 条（新增 2 条直接调用文献） |

标 `*` 为 domain-general 通用专业知识（不归因院士本人，无外部引用）。
案例深化原则：实际策略必须有资料依据；公开资料未详载的如实标注，不编造。
未收录未经权威来源印证的传闻性信息（如个别网络资料将其他院士作品归入其名下的说法，
已核对官方来源后排除）。

### 3.1 P3.3 学术文献蒸馏说明

按任务书「实际阅读、按文献蒸馏、仅有题录不参与蒸馏」的约束，本轮实际阅读并蒸馏的本人文献：

| 院士 | 文献 | 实际阅读范围 | 蒸馏产出 |
|---|---|---|---|
| 庄 | 《建筑策划的反思与完善：从前策划－后评估到全过程咨询》（LAF 2017, 5(6): 62-67，DOI: 10.15302/J-LAF-20170608） | **全文**（期刊官网 PDF） | knowledgePoints[14]–[19] 共 6 条（documented，sourceId=z8）；cases[4] 菜市口电力科技馆策划实践（策略级有据）；publications zp2/zp3 元数据完善（2016/2017、合著者、出版社），新增 zp5《建筑策划导论》(2000)、zp6《关于建筑创作的泛意识形态论》（建筑学报 2003(2)，题录经 LAF 参考文献 [6] 确证） |
| 聂 | 《考虑扭转作用的钢管混凝土纤维梁模型》（工程力学 2012, 29(10): 82-90，DOI: 10.6052/j.issn.1000-4750.2010.12.0955） | **摘要 + 题录元数据**（期刊官网） | knowledgePoints[14]（documented，sourceId=n7）；cases[6] 数值方法研究案例；publications np5（readingScope=已读摘要） |
| 聂 | 《钢-混凝土组合梁疲劳性能研究综述》（工程力学 2012, 29(6): 1-11，DOI: 10.6052/j.issn.1000-4750.2010.08.0587） | **摘要 + 题录元数据**（期刊官网） | knowledgePoints[15]（documented，sourceId=n8）；publications np6（readingScope=已读摘要） |
| 聂 | （官方记载）1995 年组合梁滑移效应首篇论文与折减刚度法 | 清华就业网官方报道全文 | knowledgePoints[16]（documented，sourceId=n6） |

其余文献（专著 np1–np4/zp1、《建筑策划与设计》zp2、《建筑策划导论》zp5、
建筑学报论文 zp6、ABAQUS 纤维梁开发 np7 等）为题录级著录，**未参与知识蒸馏**。
聂院士论文可读版面有限（国内期刊官网仅开放摘要页），3 条文献知识点为如实蒸馏结果，
未以题录推测补足数量。

## 4. 数据结构与使用方式

每张知识卡（`zhuang.json` / `nie.json`）字段：

- `member`：`id`（`zhuang` / `nie`）、`displayName`（匿名化显示名）、`targetRosterId`
  （已确认映射的现有槽位）、`discipline`。
- `profile`：身份摘要、头衔、教育、研究方向 → **Prompt 注入时压缩为 1–2 行身份行**。
- `knowledgePoints[]`：核心知识/观点（每条带 `tag`、`sourceId`、`attribution`、
  `confidence`）→ **注入为要点行**；前端展示为「核心观点」列表。
  - `attribution`: `academician`＝院士公开成果/表述；`domain-general`＝领域通用知识，
    不归因院士本人（来源为通用原理参考载体）。
- `methodology[]`：研究方法，含 `howToUse`（讨论中的引用方式）→ **注入为方法行**；
  前端展示为「研究方法」卡片。
- `cases[]`：代表项目案例，含 `background`（项目背景）、`coreProblem`（核心问题）、
  `strategy`（实际策略，无据时如实标注「公开资料未详载」）、`borrowForDiscussion`
  （可迁移经验，恒为推演）→ 注入为案例行；前端展示为「代表案例」卡片。
- `applicationKnowledge[]`：**应用知识**——把已有观点/方法/案例关联到五个预设讨论场景
  （火星科研基地 / 模块化扩建 / 智能建筑 / 可变空间 / 校园建筑更新），每条含 `related`
  索引与 `analysisDirection`（分析方向，不预设完整对话），全部 `inferred`。
- `sampleAnswers[]`：示例回答（仅用于展示与调试），含 `cites` 指向所引用的知识点。
- `publications[]`：**学术文献著录（P3.2 新增，P3.3 扩充）**——本人发表/参与的论文与
  专著，含 `authors/year/venue/url`、`coreQuestion/methodAndConclusions`（仅实际阅读
  内容才提炼，题录级文献如实标注「未读，不作推测」）、`forDiscussion`（讨论借鉴）、
  `readingScope`（**实际阅读范围**：全文 / 摘要+题录 / 仅题录）。未实际阅读的文献仅作
  著录，**不作为 knowledgePoints 的来源**。
- `sources[]`：**院士相关资料来源**（`id` 被 knowledgePoints/methodology/cases 引用），
  每条带 `sourceType`、`displayTitle`（前端简短名）、`displayable`（是否可在正式讨论
  界面展示；论文/专著/官网/官方工程资料=true，百科与普通媒体=false）。
- domain-general 通用条目 `sourceId: "general"`：领域公知内容，不设外部引用、展示时
  不显示来源（院士引用体系只体现个人专业来源）。

**Prompt 注入预算建议**（衔接 P2 §4 注入方案）：身份行 + ≤6 条观点 + ≤3 条方法 +
≤2 条案例，总量 ≤2000 字符；超限按 cases → methodology → knowledgePoints 顺序裁剪。
`confidence=inferred` 的条目注入时标注「（推演借鉴）」。

## 5. 示例回答与知识引用说明

每位院士的 `sampleAnswers` 为 **AI 基于其公开观点推演的示例话术**（`confidence:
inferred`），**不是本人原话**，仅用于：①课程展示该 Agent 的预期口吻；②接入后回归
测试的对照样本。`cites` 字段说明每句回答引用了哪些知识点/方法/案例/来源，便于核对
「回答是否有出处」。P3.3 起每位院士新增 2 条**自然调用本人学术成果**的示例（如引
LAF 期刊文献论建筑师策划职责、引工程力学论文论纤维梁仿真方法与疲劳校核），其
`cites` 同时包含 `knowledgePoints[…]`（文献蒸馏条目）与 `sources[…]`（原始文献），
展示时程序可将来源 ID 解析为「文献名 · 作者 · 年份」。
正式讨论中 Agent 的回答由模型基于注入知识生成，无需逐句引用。

## 6. 对话来源展示规范（P3.2 定义 / P3.3 扩展，供后续前端实现，本阶段不开发组件）

1. 每次发言最多展示 **1–2 条**实际引用的知识依据；无实际引用时不强制显示。
2. 优先显示具体论文、专著或工程项目名称（`displayTitle`），点击可展开完整文献信息
   （作者/年份/venue/DOI/原始链接）。
3. 只展示 `displayable: true` 的来源；百科词条与普通媒体报道不进入讨论界面。
4. `confidence: inferred` 的内容展示时必须带「（推演）」标记，**不得冒充院士本人观点
   或原始文献结论**；`attribution: domain-general` 的条目展示时标注「通用专业知识」
   且不显示来源引用（`sourceId: "general"`）。
5. **引用解析机制（P3.3 定义 / P4 服务端已实现 / P4.1 优化）**：模型回答只回传知识
   编号（【引用: …】行或内联 `[编号]`），服务端 `server/knowledge.ts` 只接受注入清单
   内的编号，程序据此从 `knowledgePoints[].sourceId` → `sources[]` 解析出真实来源，
   以 `citations[]` 数组随 `{text}` 一起返回（含 `displayTitle/sourceType/url/
   confidence`）——即「模型引用知识 ID，前端展示真实文献名」。模型编造的编号一律
   丢弃；**按 sourceId 去重，每次最多两条不同来源**；通用知识不进入注入清单故不可能
   被引用。文献蒸馏条目（tag 含「文献」）的 sourceId 均指向已实际阅读的期刊文献来源
   （z8 / n7 / n8）或官方记载（n6），不会用未读文献背书。
6. **前端引用组件留待后续阶段**：`citations[]` 数据已随回复返回，前端展示
   （displayable 过滤 + displayTitle 短名 + 点击展开 sources[] 完整条目）另行开发。

## 7. 边界

不做 RAG、向量数据库、模型微调、知识冲突处理；不编造内容，`confidence` 字段区分
公开资料记载与 AI 推演；未实际阅读的文献不作知识来源；真实私人信息不入库。
**院士知识库内容已收官（P3.3），不再扩充文献。**

## 8. P4 知识注入实现说明

**改动文件**：`server/knowledge.ts`（新增，注入与引用解析）、`server/index.ts`
（reply 任务接线，约 +30 行）、`src/ai.ts`（离线模式 zhou/li 示例）、
`tests/knowledge.test.ts`（新增 13 项测试）、`references/academician-knowledge/`
（知识卡 v5 小修正 + 本验证记录）。

**注入设计**：

- 角色映射（已确认）：`zhou` → `nie.json`（聂院士·结构工程）、`li` → `zhuang.json`
  （庄院士·建筑学）；其余成员（chen/lin/me）无注入，行为不变。不同院士只读自己的卡。
- 仅 `reply` 任务注入：身份行 + 文献蒸馏知识点优先（≤12 条）+ 研究方法（≤3 条，仅
  documented）+ 策略级有据案例（≤3 条）+ 五场景借鉴（标注推演）+ 对话风格块
  （普通发言 60–80 字、不超过 100 字，一次一个观点+建议，优先回应上一位成员，
  自然结合研究经历，区分结论与推演）+ 引用规则（使用知识必须标注编号、
  文献条目优先于访谈/报道条目）+ 输出自查行。
  提示词总量 ≤4000 字符，超预算按场景借鉴→案例→方法裁剪。
- 知识编号由服务端按索引生成（`nie-kp14`、`zhuang-case4` 等），只在注入清单内的编号
  才可能被解析为引用。
- 响应在现有 `{text}` 基础上追加可选 `citations[]`（≤2 条，字段
  `id/kind/tag/sourceId/sourceType/displayTitle/url/confidence`），前端不读不影响，
  属兼容性增量。demo/离线模式不经过该链路，离线 zhou/li 回答标注「离线示例」。

**本地真实模型测试方法**：

```bash
# 1) 仓库根目录建 .env（已在 .gitignore）：AI_BASE_URL / AI_MODEL / AI_API_KEY
#    GLM 示例：AI_BASE_URL=https://open.bigmodel.cn/api/coding/paas/v4  AI_MODEL=glm-5.3
#    （服务端对 bigmodel 端点自动追加 thinking:{type:"disabled"}，避免长提示词超时）
# 2) 启动服务：npm run server          # 默认 0.0.0.0:3001
# 3) 冒烟：node tests/live-smoke.mjs   # 或参考 references/academician-knowledge/p4-live-verification.md
```

真实对话验证记录（三场景 × 两位院士的模型原文与引用解析结果）见
[p4-live-verification.md](p4-live-verification.md)。
