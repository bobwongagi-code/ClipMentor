# 作者入口审计与离线核对

源码基线为本地 main 的 618bd6b1。审计期间未改业务文件，正式任务未启动。以下采用同一请求可见、明确作为口播目的、已在实际句中出现三个不同口径。

- 现行普通工作流使用仓库已有的生产 worker 回归夹具，实际从本机 HTTP 接收端捕获一笔 v5 首稿请求。素材为鼻侧夹具，模型答复由本机夹具提供，真实模型调用为零。可核对[完整 HTTP 正文](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/worker-http.json)和[解码后的作者任务](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/worker-payload.json)。
- JUDYDOLL 的实例来自[单组实际发送参数](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh/writer-input.json)、[如何按这些参数原样派发](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh.mts)、[实际提交](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh/submitted.json)和[落盘读回](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh/paired.json)。这是隔离作者，未附人工确认口播，不是正式工作台全量 HTTP 日志。早先退稿另有[实际作者输入](/Users/wangbo5/.openchatcut/clipmentor-judy-selection.hwlLDnE9/J-writer-input.json)与[首次盲听](/Users/wangbo5/.openchatcut/clipmentor-judy-selection.hwlLDnE9/1af44f79-5c08-4a34-843a-8f5307040f91-sealed.json)。
- 分类按内容用途。同一字段含几类内容时分行登记。表内“是”表示共用写作上下文；因果仅对有原句和读者回执的例子作陈述。

| 输入项 | 内容举例 | 属于哪类 | 修前是否进入口播写作 |
| --- | --- | --- | --- |
| task、stage、objective、feedback、repairContext | 核对鼻侧拍法、blueprint；该回放有先前登记待补原因。objective 和 feedback 为空。 | A | 同一作者可读；控制任务范围。 |
| revision、sourceAssetId、actor、voice、frozenBlueprint、blueprintReadiness | 素材 source、修订 1、执行者、是否已有完成稿；voice 和 frozenBlueprint 为空。 | A | 可读。保存权属、身份和现行修订受宿主管理。 |
| evidenceInspection、assetChoices、referenceInstructions、localSpeech | 原片指纹、检查范围、证据选择号、机器听写不可用。 | A | 可查证，不授权把缺失原声补进口播。 |
| doneCriteria、deliveryRequirements 的素材/版本/证据/确认片尾 | 回放的 doneCriteria 为 []；新旧受众和素材用途分开。两份抓包均没有 JUDYDOLL 的三项数字，不把历史片头数字列成这次收到的输入。 | A | 作为交付依据；写稿作者也能看到交付说明。 |
| sourceClosing.decision、rules 内的授权边界；teachingPurpose.boundaries | 促单原话须有依据；买家顾虑可以解释拍法。 | A | 进入与讲解共用的上下文。 |
| goal、sourceObservationPlan、sourceClosing、teachingSelection 中的组数和取舍责任 | “按完整话意和动作决定看一组讲一组或其他组织”“只作过渡的片段并入同一教学关系”。 | D | 是。已核组序同时又交给作者考虑怎样分组。没有在本轮确认该措辞造成过实际重分组。 |
| teachingPurpose.audience / review_question、goal 中的教学问题 | 目标受众为达人；下一条要改哪个决定。 | B | 是。 |
| narrationBrief.groups[].unit_id；buyerQuestions[].point_id、question | U-use、P-use，买家疑问为能不能看到刷或粉扑靠脸上哪里。 | A | 是，作教学依据。 |
| narrationBrief.groups[].buyerQuestions[].teachingQuestion | 为什么要分位置留工具尖端和脸部参照同框。 | B | 是，直接交给作者。 |
| narrationBrief.groups[].teachingDecision | 隔离稿收到“各拍一条短近景”；当前工作台夹具的该字段缺省。这个值来自分析登记，没有人工确认标记。 | B | 是。“拍”已写进上游登记，不可把它归咎于阶段条或颜色。 |
| narrationBrief.groups[].omission_loss | “少学如何只留能定位的动作，同时让四个不同部位都好找”。 | B | 是。后半句也容易被听成逐处报站。 |
| narrationBrief.groups[].first_glance 与 picturePlan.evidence.effect | “用脸缘、鼻梁、鼻翼及下眼缘找到工具靠近哪一带”。 | B | 是；具体举例名单同时出现在口播用途和画面说明。 |
| narrationBrief.groups[].picturePlan.choice / focus；evidence.mustCapture、method 中的拆解安排 | 旧登记“用独立总览定位”；新稿 focus 给 16.8、19、27、54.73 秒并要求各自短标。 | C | 是，同一作者可见；新投影放在 picturePlan；旧退稿曾将整句直接放在 teachingDecision。 |
| narrationBrief.groups[].picturePlan.evidence 的原片事实及 boundaries | 原片工具与脸部邻近、证据窗、未知；只讲可辨部位，不能推断粉量、连续接触或普适次序。 | A | 两处都可用；这是给口播限定可说范围的必要内容。 |
| narrationBrief.groups[].sourceSegments | 隔离稿 6 个源段。picture/speech/captions/sound、登记主张状态及范围、机器听写数组。 | A | 是；来源与状态不能等同于口播授权。 |
| firstCopyGroups[].group、unit_id、points、windows、original_playback_choices | 登记的原声/讲解候选、允许选的窗、细节窗、实物可见证据、原声顺序；直接请求附三个候选窗的六帧。 | A | 是，口播和画面一次选择的共同事实依据。选项未包含作者可写入的新 ID。 |
| revisitPlanning、teachingPhasePalette、teachingPresentation；narrationBrief.instruction 的剪排部分 | 蓝底白字、暖金深棕、展示顺序及大小、实际回看窗、阶段提示、短标。 | C | 是，同一请求。色值是样式，不属于教学目标；没有色值进入实际口播的证据。 |
| goal、teachingSelection、sourceObservationPlan 中的视觉呈现；deliveryRequirements.instructions 中的版式 | “短标指向判断对象”、图作前景、原片压暗、故事板与商品同屏。 | C | 是，同一请求下发；片头及片尾的安排另有其交付用途。 |
| teachingSelection、system 写作指引、保存工具说明中的篇幅和删留 | “设想换成最接近的另一段会少哪一项判断”“试着静掉重复的指路”；工具让作者决定何时给镜头独立 spoken line。 | D | 是。现有宿主会检查引用和绑定，但不会由决定数预先分配口播句数。 |
| system 中教学方法和已授权的事实边界 | 完整 Skill 和阶段指令一起发送，含“未知”及原片原话约束。 | A | 是；具体写法另见以下两行和原始请求。 |
| system 中的读者视角、why 与本组教学目的 | 让受众理解哪个选择和哪项用途。 | B | 是。 |
| system 中的制作例子、版式、字幕和回看说明 | “总览可用在前面帮助定位，也可用在后面帮助回想”。 | C | 是；即使只从 JSON 里删一个字段，系统消息中的副本仍在。 |
| 工具定义及保存边界：set_copy_candidate / view_asset_frames 等 | lines 与 phases 一笔提交；phase.sentence 指向 lines 的序号，多窗可以共用。 | A | 这些是写入和读图契约；抓包此例共 17 项工具，明细见后。 |
| 首稿工具里由作者填写的阶段提示、短标、画面用途及交付版式 | record.original_cue、lines[].cue、labels(_zh)、phases[].detail、delivery_sections.picture.layout。 | C | 同一提交中必填和可选项并存。作者写画面时确实用到；放在工具中不等于交给口播当目标。 |
| 发送图片与文字消息的次序、可用工具、技术选择号 | 系统消息、任务正文、回执；JD 隔离请求另含每张附图的 window_choice 和时点及单组范围。 | A | 工作台夹具为本机 HTTP 接收端实收；JUDYDOLL 为已保存发送参数和本机写入回执。两类证据不混用。 |

工作台请求实收顶层项目共 27 项：evidenceInspection, task, stage, goal, feedback, repairContext, revisitPlanning, teachingPhasePalette, teachingPresentation, teachingPurpose, sourceClosing, narrationBrief, teachingSelection, deliveryRequirements, voice, sourceAssetId, revision, frozenBlueprint, blueprintReadiness, actor, objective, doneCriteria, localSpeech, sourceObservationPlan, assetChoices, referenceInstructions, firstCopyGroups。它实收的工具为 read_timeline, read_agent_artifact, read_transcript, find_transcript, read_script, view_timeline_frames, view_asset_frames, read_captions, edit_asset, read_clipmentor_source_video, observe_clipmentor_source, read_clipmentor_analysis, revise_clipmentor_analysis, read_project, load_skill, read_clipmentor_references, save_clipmentor_source_frame。同名键存在于源码但未进入该次请求时，不计为该次输入。例如该夹具未发 creatorEditRubric，不能据此断言其他任务也不发。

## 错位清单

| 类别 | 实际输入 | 可核的实际后果 | 证据界限 |
| --- | --- | --- | --- |
| C 曾被放进 B | “按部位保留工具落点短动态；用独立总览定位”整句进入旧教学决定 | 旧稿第三句 “Tunjuk muka penuh secara berasingan” 要求另给全脸，听者据此要补拍。 | 现行旧数据投影已把这段放回 picturePlan；系统说明和同一作者上下文仍可见总览。|
| C 的四处展示被 B 的用途携带 | first_glance 与画面证据重复列举脸部参照；焦点安排又分处给标签 | 新稿第二行开头 “Untuk sisi batang hidung, tepi cuping hidung dan bawah mata pun sama.” 前一行已点脸颊。 | 可以证明输入和稿件都列举了它们；不能证明去掉这一个载体就会自动缩短。原片确有四个部位，位置事实仍应可查。|
| D 在目标和工具层反复交给作者 | “按完整话意和动作决定看一组讲一组或其他组织”、何时让镜头另有一句交给作者 | 新稿在一行中既说 “Rakam satu close-up pendek untuk setiap tempat.” 又说 “Pilih bahagian yang tunjuk …”，整组两行六句。 | 可证明缺少由决定数推导的限额；没有证据把六句或“各拍一条”独立归因给这个指令。|
| B 自己写错了动词，单独处理其证据 | 登记原文“各拍一条短近景” | 新稿 “Rakam satu close-up pendek untuk setiap tempat.” 与它一致。人工原判教的是从已有演示中选镜。 | 不能归为纯 C 污染。把已登记的声音决定称为已获人工确认会掩盖差异。|
| C 已传入，但无误教实例 | 阶段条、蓝金色值、压暗铺底。 | 没找到马来语原句要求达人也涂该颜色或设该阶段条。 | 仅记暴露面，不虚构实际例句。|

## 修改前的输入位置与已保存版本

| 位置 | 真实对照 | 本轮可证明什么 |
| --- | --- | --- |
| 口播教学取舍与 picturePlan | [同一份旧分析两次投影](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/same-analysis-author.json)：旧教学决定含“用独立总览定位”，现行位于 picturePlan.choice。 | 这是上轮已完成的移动。本轮没有新的“移后收益”。 |
| 独立的现行普通作者请求 | 仍带调色板、展示方式、回看安排和宽泛制作 Skill。 | 仅移出 teachingDecision 不等于作者收不到这些内容；仍要区分共同作者的画面工作与作为教学内容。 |
| 句与窗的合同 | [现行保存工具](/Users/wangbo5/.codex/worktrees/clipmentor-blueprint-quality/OpenChatCut/server/clipmentor/production-first-copy.ts:68) 允许多讲解窗使用同一个 sentence。它选的是行号，正文一行允许多个语法句。 | 不能用行数冒充句数，或用短标和镜头数冒充决定数。 |

| 保存版 | 空格词数 | 正文自然句数 | 画面核对 |
| --- | ---: | ---: | --- |
| v3-57b78e4e 确认稿 | 23 | 2 | 按部位挑、同框的用途均有原句；没有轮报部位。[实际配到的 19 张图](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/confirmed/request.json) 中，定位样本分别覆盖鼻梁侧、鼻翼旁、眼下，外颊缺独立定位样本。 |
| isolation-771c3086 旧退稿 | 73 | 3 | 另拍全脸；写稿时仅存素材参考，缺本稿逐句实配的画面。 |
| v3-e37529e2 隔离稿 | 71 | 6（保存成两行） | 四个讲解窗均可读回；首窗 15.6 秒仍在盘边，16.8 秒才是外颊。总窗数与入点有效分别核。 |

计词按空格切分。句数按马来语自然句统计，工具里的一行可以含多个自然句。三份历史稿的字面差异可复算。

## 已交付

| 范围 | 移出前 | 移出后 |
| --- | --- | --- |
| v5 面向达人听感的首稿入口 | 选镜例子和剪排计划在口播教学字段内，全套制作手册又重复给出剪辑任务 | 口播读取主讲问题、删掉会少学什么，以及已有的确认口播和必讲关系。画面单独读取同组的选镜、定位、事实边界和原片窗口。原始同源声明与视觉参考保留供核对。阶段配色仍由现有呈现代码处理。作者在同一操作中保存口播和对应窗口。 |
| 同一决定的表达容量 | 保存工具按行收稿，单行可以塞入多句；示范数量可以牵动口播数量 | 每个选定的教学决定可用 1 至 2 个自然句。四个示范可以指向同一条口播。确切重复和连续串读至少三个已登记部位短标，在原保存入口能定位。换一种说法重讲、换词轮报动作和必要对比的区别，沿用现有随画面听评。 |

首稿工具沿用现有的口播和画面字段。已授权事实、素材身份、引用、窗号与读回路径保持可核。历史稿可回读。对当前作者的净收益尚无新首稿或盲听证据。

## 已验证的中间步骤

| 对照 | 实际结果 | 原始位置 |
| --- | --- | --- |
| 普通工作台首稿请求，在本机 HTTP 接收端逐项查看 | 口播组内只留下登记用途与主讲问题。示例选镜保存在同组画面计划。工具声明给出一个决定的马来语自然句上限。实际请求的系统文本由 98,905 减至 1,697 个字符，此数只适用于该夹具。 | [修改前正文](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/worker-http.json) · [修改后正文](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/verified/worker-http.json) |
| JUDYDOLL G2，确认原句与四个登记窗在同一次操作保存 | 两个不同判断共 23 词，写入同一口播行。隔离副本从磁盘读回四个讲解窗均绑定这一行，其他组与原分析一致。四处可辨样本为外颊 16.8 秒、鼻梁侧 19 秒、鼻翼旁 27 秒、眼下 54.7 秒。鼻翼旁只能辨认区域。外颊窗始于 15.6 秒，该帧仍在盘边。 | [口播、原窗与负例读回](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/JUDYDOLL-正文与四窗读回.json) · [原片取样](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/第2组四处原片取样.jpg) |
| 一个决定的两种判断 | “Dia pilih syot pendek ikut bahagian.” 给出选择依据。“Alat dan tempatnya pada muka masuk satu syot, jadi pembeli tahu kat mana berus atau puff diletakkan.” 给出保留同框的用途。两句都从人工确认稿逐字取回。 | [保存的对照原稿](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/measures-and-receipts.json) |
| 旧稿、短反例 | 73 词 3 句和 71 词 6 句在既有入口分别报 3 句、6 句；不足 28 词的三部位连报单独报列举；两句逐字重复单独报重复；单句 29 词触发本组 28 词限额。 | [实际保存返回](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/JUDYDOLL-正文与四窗读回.json) |
| 教学输入回灌，两个工程 | 在现有教学用途字段中重新插入“用独立总览定位”，JUDYDOLL 检查失败。Green Makes 把“拍杯靠近再偏开露唇”回填到登记用途，同样失败。普通工作台夹具也对实际收到的相同字段作了反例，字段名没有改变。 | [JUDYDOLL 集成输入](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/JUDYDOLL-移后输入.json) · [Green Makes 输入和回灌结果](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/GreenMakes-双项核对.json) |
| Green Makes G3，画面独立对照 | v3-ee1435c0 的 48.8 秒退回，当时还没看到杯缘。v3-d89f981f 的 50.133 秒通过，杯缘和唇面同框。两份原判文件逐一验算摘要，四组口播在两个已保存版本里逐字相同。 | [原判摘录及完整文件位置](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/measures-and-receipts.json) · [逐字对照](/Users/wangbo5/.openchatcut/clipmentor-author-input-audit.yO11XlmQ/green-four-groups.json) |

### 本组 28 词的口径

以同一原片、同一成绩材料、同一确认决定绑定的完整马来语口播作参照。去掉同一口播配多窗产生的重复，再对照登记的句数和最长句。只有能对应上时才使用相对限额。取确认词数加 5 与乘 1.25 两者较大值，向下取整。本组确认稿 23 词，得到 28 词。这里借用了既有长度比较的余量，用到本组的总词数上。它是此次实现选定的容差，未用听感实验校准。对没有完整同源口播的组，宿主不推算词数限额。

### 未验证

此次保存的组合取自已有人审原句和登记窗口，未新写口播、未正式送审。尚无证据说明新作者会首次写到 23 词、听者一定能复述两件判断，或新的语义复述都能被现有听评抓住。画面查到的是窗内位置和已保存原判，真实配音的起音与转镜未测。

## 保存入口复核与待办（2026-12-03）

上一轮 G2 在测试脚本中报过“独立总览”混入。相同材料在修前的真正首稿保存入口仍能落盘。本轮从送往作者的实际组输入取教学字段；同一个首稿保存操作用登记的主讲问题、取舍、确认口播和关系核对这些字段。作者无需交回一份教学声明。

| 隔离副本的对照 | 保存或读回结果 |
| --- | --- |
| JUDYDOLL G2 的确认原句、画面及编号均固定，只把“用独立总览定位”追加到实际发送的教学用途 | 修前写入了磁盘；修后在写入前退回，重读磁盘未变。在原字段中追加、在组上和买家问题内额外夹入教学决定，均作反例。 |
| 恢复干净教学输入，保存同一份 23 词人工口播 | 一次保存，从磁盘读回两句及四个讲解窗。 |
| 同组提交 30 词；只移除同源确认稿再提交相同正文 | 有完整确认稿时触发 28 词，无确认稿时通过保存。28 来自该组参照及经验余量。对没有完整同源确认口播的组不设默认词数上限。 |
| 18 词、两句，带过渡语依次指四个登记的部位；另用也是两句的四部位比较作对照 | 前者被定位为整组轮报，后者通过结构检查。完全换掉部位名称、语义近似或听起来费力，仍需有实际听者。词数直接取马来语原文。 |
| 输入干净，仅让口播自行多教“另拍全脸” | 这句短马来语可以通过结构检查。若新盲听把补拍全脸复述为下一步，应按误教记录。即使同时听出了选镜也不能算过。 |
| 马来语边界 | 确认稿片头里的 339.32k 和 RM5.31k、两句 G2 原话、16.8 和 50.133 秒、Dr./En./Pn.、Sdn. Bhd.、引号和括号都逐句核对。时间及标点变体是回归用例，前两项取自人工确认稿。历史审核回执的句号和字符位置沿用原算法。 |

[修前写入回执](/Users/wangbo5/.openchatcut/clipmentor-jd-save-review.GjbUTTSA/修前-实际被写入.json) · [修后保存、负例与读回结果](/Users/wangbo5/.openchatcut/clipmentor-jd-save-review.GjbUTTSA/结果.json) · [使用保存材料的复验脚本](/Users/wangbo5/.openchatcut/clipmentor-jd-save-review.GjbUTTSA/check.mts)。

对抗复核另发现，四个部位齐全且出现两个顺序词，同样可能是在讲两个有用途的比较。保存入口现在只把整段除去登记部位后、仅余定位与顺序用词的情形算作这种跨句轮报。比较和用途可以保留。见[修正前的误拦](/Users/wangbo5/.openchatcut/clipmentor-jd-save-review.GjbUTTSA/adversarial-comparison.log)。

**外颊入点仍待处理。** `v3-e37529e2` 的 15.6 秒还能看到粉盘，16.8 秒样本已能看清外颊。该缺陷与 Green Makes 的杯缘回看属于同一类。后续换窗的验收是“讲到外颊时的实际入点帧已有工具和外颊参照”，还须核查紧随其后的连续原片。16.8 秒仅是已看清的样本，登记不等于已改窗。[15.6 秒原帧](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh/source-15.6.jpg) · [16.8 秒原帧](/Users/wangbo5/.openchatcut/clipmentor-jd-paired-lesson.8O0CZJwF/fresh/source-16.8.jpg)。

本轮沿用全部作者可写字段、任务存储和配置开关。上一轮把现有画面信息移至 `teachingPresentation` 下的 `groups`、`selectionAdvice`、`teachingReferences`、`doneCriteria`，改变了只读输入的嵌套路径，以便画面作者仍能读到原来的安排。上一轮宿主内部还增加只读的 `limits`，供工具说明和保存共用同一份已确认组的数值。它不进入作者提交或任务存储。本轮保存工具内部读取同一次派发的组输入，不要求模型填新参数。以上均为离线证据。

下一轮只让一位新作者写一组，再让未接触过该稿的听者只听马来语，一次回答“下一条你会怎么拍”。保留首次复述原文，分别核对“按部位挑短镜”“留下工具与脸部位置同框，观众能找到下手位置”和有没有多教补拍动作。

## G2 目标归属与首次盲听（2026-12-03）

旧登记的“少学如何只留能定位的动作，同时让四个不同部位都好找”兼有两个目的。当前首稿对登记了逐处示范的组把这项混合说明交给画面。口播仍收到主讲问题、已确认的同框关系和同源人工口播。原登记可追溯。保存时，明确要求新增拍摄的原句须有本句所选窗内的同动作观察依据。只有全脸画面、别处补拍或作者的画面说明均不足以证明另拍全脸。词面检查覆盖明确表达，换说法的误教仍看听者实际复述。

**独立听者首次复述的判读方法。** 先封存只听音频的自由回答，再逐项记所学与自行想到的动作。A 须说出按部位从已有演示里选短段。B 须说出保留工具与脸部位置同框及其用途。多教新增拍摄记 X，留下本句位置和原文，即使 A、B 全中也退。遗漏 A、B 分开记。额外动作 Y 全部照录，不补分也不扣分。读者引述的稿件原话不能替代自己的行动复述。

| 样本与位置 | 原句与实际结果 |
| --- | --- |
| 旧退稿 `isolation-771c3086`，第 3 句前半 | “Tunjuk muka penuh secara berasingan supaya pembeli boleh cam setiap bahagian”。原首次读者确实听成要单独给全脸。把这半句单独送入干净的 G2 保存入口，命中新增拍摄，返回组、行及马来语。23 词人工确认稿仍能落盘并读回四个示范窗。动作相同且对象、窗口和原片回执均匹配的阳性对照使用隔离构造的观察，不能据此认定 JUDYDOLL 原片另拍过全脸。 |
| 新作者首次提交，`fc8ab1d0-5c3b-48e0-bee5-6ca371246a52` | “Dia pilih syot pendek ikut bahagian, bukan ulang sapuan lama-lama. Bila hujung berus atau puff nampak sekali dengan bahagian muka di sebelahnya, pembeli terus tahu kat mana alat tu didekatkan.” 共 30 词，本组现行上限 28，保存被拒，未生成蓝图修订。作者在同一会话内又尝试写一次，被隔离宿主拦下。只取首次提交制作试听。 |
| A 与 B | 听者说“按不同部位拍成短镜头”，没复述从已有素材挑，A 缺。听者说取景时工具与旁边的脸部区域一起入镜，让买家看清工具靠近哪里，B 中。 |
| X 与 Y | 无 X。听者还从口播听出“不再长时间重复拍涂抹或扫刷”。另外自己想到切换时定格、近景对焦、光线充足和避免手遮挡。四项自拟做法单列。 |

**结果是退，第 2 层缺 A。** 一个本机 Codex 作者会话、一个独立 Gemini 听者、13.611 秒本地 Amira 合成声。听者只收到匿名音频和开放问题。此次没有真人听评或正式发布。宿主派发一次，但本机作者有五条模型用量记录，第一次拒绝后再次尝试写入。“零额外模型调用”没有得到兑现。一次无 X 不能证明以后都不会误教。若再次获准测首稿，应在第一次工具提交时封存并结束作者回合，然后由宿主离线核对保存；预算按实际模型往返计。

[作者实际输入及配对原帧](/Users/wangbo5/.openchatcut/clipmentor-g2-filming.YyWRZ9kB/fresh/writer-input.json) · [原始提交](/Users/wangbo5/.openchatcut/clipmentor-g2-filming.YyWRZ9kB/fresh/submitted.json) · [首次听者原答](/Users/wangbo5/.openchatcut/clipmentor-g2-filming.YyWRZ9kB/fresh/7fb822d5-9468-4cb1-ad6b-b3d2abe3ea2e-sealed.json) · [分项核对与保存回执](/Users/wangbo5/.openchatcut/clipmentor-g2-filming.YyWRZ9kB/首次盲听逐项核对.json) · [源动作对照](/Users/wangbo5/.openchatcut/clipmentor-g2-filming.YyWRZ9kB/源动作对照.json)
