# ClipMentor 整片主讲与局部返修冻结方案

2026-12-06 冻结。代码对照基线为本地 `main` 的 `c2b6328f`。本文件记录业务取舍、实施方案和验收口径。代码已实施并完成三轮对抗审查，零调用回放见当前交接。新首稿实跑和成稿独审仍待验证。

## 业务方案

**蓝图要让有带货经验的达人说出自己下一条会改什么拍法，以及粉丝因此能看懂什么。** 选题先确定一个整片主讲，沿用已有的买家顾虑、拍法决定和原片证据，把它们连成一句可核对的编辑判断。再决定每个段落是主讲、短承接、仅播画面，还是舍弃。画面可以保留，讲解份额随它对主线的价值决定。换成同类商品仍能成立，值得问一遍删掉会损失什么。能改变达人拍法、让粉丝多一项判断依据的通用方法仍值得讲。

Cottonday 验收用检查点 34 的隔离续跑。第 2 组主讲用粉丝能认出的情境把顾虑拍具体，裤背画面回应「湿印会不会从外面看见」，捏鼻画面可以说明另一种顾虑，盒面负责认款。第 1 组的棕痕根据承接需要保留为短铺垫或画面。第 3 组的离盒整片正面保留在画面里，取消独立教学口播。情境图、棕痕和实物外观各守其原片证据边界。复用已经核过的素材和原判，正式任务继续暂停。

一次自动主线重裁的额度按同一交付任务记账。三轮是维护复盘线，后续有明确的新修法且仍在任务授权预算内可以继续。首次限定零自动返修的任务仍按其授权执行。两次是系统主动请求编辑决策的上限，留一次给定稿。仅当有两套根据原片成立且可采用的方案，才把编辑要定的事一次问完。只有一条成立就继续，有已核简洁版可正常确认，证据不足且无可采用版本就保留已保存进度、交维护、记录未交付。

## 代码修改方案

| 环节 | 实施位置 | 冻结决定 |
| --- | --- | --- |
| 选题交给首稿 | [production-teaching-baseline.ts](server/clipmentor/production-teaching-baseline.ts) 的 `approvedTeachingSelection` 与 `teachingSelectionQualification`，[production-worker.ts](server/clipmentor/production-worker.ts) 的实际首稿派发 | 从与当前写稿定义、要求和版本绑定的选题原判读 `whole_film.main_point_id`，用段落覆盖记录派生所在组，读现有买家顾虑、拍法和证据。主讲用命中的 `explain`，其余 `explain` 只有经选题批准的短承接槽，最多一自然句并沿用现有长度反馈。`visual_only` 保留画面，`merged` 沿现有归属兑现，`omit` 可从成片省去。以同一投影驱动作者请求、保存入口和审核。 |
| 独审发现分歧 | [production-worker.ts](server/clipmentor/production-worker.ts) 的 `currentLayers` 之后、`issues.length` 和 `blockingIssues.length` 之前 | 仅在成稿独审比较该蓝图实际绑定的选题原判与现行独审。两个 `ok` 的主讲 ID 不同也要分流。`ok + ok` 没有受影响组列表，由代码从两点的覆盖关系得出初始重裁范围。已有正式编辑确认主线时，独立的新方向入备选，现行稿仍按确认的主线和事实边界核对。点相同的口播缺口继续走局部返修，证据未核时沿用待核处理。 |
| 记账与恢复 | [production-task.ts](server/clipmentor/production-task.ts) 的 `productionRepairContext`、阶段发布和预算判断 | 复用任务原判、检查点与原有发布守卫。在持久化范围保留一次主线重裁回执，绑定主任务、源素材、发起修订、两份原判、旧新主讲 ID、理由和证据。跟 `repair: 'analysis'` 的阶段转换一起发布。复用该任务的调用、时长和返修额度。恢复继续已经发布的这一次，后续修订或中间结构返修不重置次数。 |
| 返修权限和旧判 | [production-teaching-repair-scope.ts](server/clipmentor/production-teaching-repair-scope.ts) 的 `createTeachingRepairScope`、`assertTeachingRepairScope`、`mergeTeachingRepairBreakdown`，以及 [production-teaching-baseline.ts](server/clipmentor/production-teaching-baseline.ts) 的 `retainedWholeFilm`、`mergeTargetReview` | 在现有范围中区分主线重裁与普通 `balance` 修改。重裁允许受影响段落改讲解职责、现行播放子窗、顺序和回指，允许主次与覆盖处置更新。保留稳定的原片组 ID、登记证据窗、原声、事实边界、共同素材、片头片尾和编辑锁。用实际角色、口播、播放子窗、次序与保存的回指关系确定复核范围。进入重裁后，旧整片判断不能覆盖新判。复用选题缓存时把重裁回执和该次确认的主讲绑定纳入对应摘要，尚未重裁完成的旧缓存不能作为新选题通过。 |
| 仅播画面 | [production-first-copy.ts](server/clipmentor/production-first-copy.ts) 的 `firstCopyChoices`、作者保存入口，以及 [production-gate.ts](src/clipmentor/production-gate.ts) 的 `copyReviewSubject`、`copyTeachingPacketFromDoc` 和包校验 | **采用宿主写入纯画面方案。** 纯画面组保留在作者的只读播放上下文及原组位置，不给 `set_copy_candidate` 写入权限，不放宽口播组的 `lines` 下限。宿主依据已核定的源窗生成当版画面计划，保留原片声音与否服从现有播放计划。存储可沿用受版本保护的计划与候选结构，零讲解行只对有合格画面绑定的纯画面组合法。退役旧口播的现行指向，保留历史稿。审核对象、蓝图页和制作入口要读到同一画面与证据，音频任务只消费现行口播。缺画面、错窗或有应讲要点的空稿仍拦。 |

主线切换时作废的是旧的整片判定，以及受变动影响的组判。无变化组按绑定复用原判。第 3 组换成仅播画面后，要核实其现行画面承担的职责。第 1 组如移除镜头，后组依赖它的回指也须复核。正式编辑确认的组和原字编辑继续受现有锁约束。主讲 ID 未变但选题的拍法、顾虑、来源或实际安排变了，原审核也不能凭同一个 ID 复用。

`copyReviewSubject` 当前会拒绝空口播，丢掉现行稿指针又会使选题覆盖不完整。审核包当前也要求每组至少一条口播。因此，纯画面从保存、评审、蓝图页到制作必须同批打通。实施检查 [production-readiness.ts](server/clipmentor/production-readiness.ts) 的准备和制作准入、[blueprint-review-board.ts](server/clipmentor/blueprint-review-board.ts) 的实际展示，以及 [source-breakdown.ts](src/clipmentor/source-breakdown.ts) 的原片播放与时间线映射。沿用已有候选采用与人工请求入口，并保持历史版的读回与审核绑定有效。新增接口、服务和全局状态框架均无。

## 验收与交付

1. **先零调用走真实入口。** 用检查点 34 和它派生的 `v3-f44c5ddb` 续跑证据回放 `P-hook → P-context` 的两份 `ok` 原判。验证真的回选题一次，保存后重启也只发生一次。加入同主讲逐句问题、第二次分歧、已有编辑确认、旧缓存和零自动返修反例。正向选题后原判按本版重绑定。候选选择如被触发，采用的确实是选中版本，未受影响组逐项核对一致。常规路径的模型调用增量为零，分歧只多一次自动重裁，单列实际调用与耗时。
2. **走到使用者实际拿到的位置。** 从作者实收请求核对第 3 组有画面上下文、无口播槽。向宿主强行写该组口播应拒绝。合法路径完成保存、冷读、组装独审包、打开实际人审页和准备制作。第 3 组实际播放的是已核实的实物镜头，无讲解音轨。保留口播组仍需绑定实际台词和画面。反例删掉实物窗、移动回指端点或用旧批准版本替换，均在相应入口拦住。核对页面与响应中的版本绑定和用户可见内容。
3. **再隔离验证马来语首稿。** 同一主讲、同一段回放，在首稿定稿前把两句证据均成立的候选匿名交给 Gemini 比较，要求指出哪个具体词句改变拍法，删减有没有教丢核心。Codex 核对事实、证据和结构，编辑听完当版回放定稿。单次定点比较用于这轮验证。Gemini 超时就记本轮未获得比较结果，继续按编辑核看片标准判断可交付性。达人或陌生读者首次复述是额外质量证据，记录来源并按两问合读。只有实际人审入口打开同版、整片通过独审并满足现行制作准入，才记为蓝图交付。

现有回归入口为 `npm run verify:clipmentor-production`。定点修改优先跑 `production-worker.verify.ts`、`production-teaching-baseline.verify.ts`、`production-decisions.verify.ts` 和实际审片板、制作契约套件。进入实跑前先完成零调用反例，实跑只用 Cottonday 隔离副本。原稿、原判和上一可用修订保留，兼容历史任务，无需历史数据迁移。
