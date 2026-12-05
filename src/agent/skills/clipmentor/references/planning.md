# Brief and blueprint

This is an agent working format, not a form the user must fill in and not an executable timeline schema. No new service is required. Translate an accepted blueprint into existing editor tools.

## Hard rules (read first)

These five rules take priority over revision convenience. The rest of this file explains their application.

1. **The selected-point baseline is the reference.** After every shortening, deduplication, translation or locking round, account for each selected point: retained, merged (with destination) or explicitly removed (with reason and required review). No point silently disappears.
2. **Changing original playback reopens its explanation unit.** A changed playback range makes the linked unit pending, even if its wording is unchanged. Re-check coverage and whether any revisit is understandable and justified; no fixed spoken rewind phrase is required.
3. **Map every required picture before editing.** Resolve it to usable assets/ranges with a clear purpose and the readability checks below. Missing essential material returns to planning; the executor does not pick unspecified footage.
4. **A timing shortfall changes allocation, not selection.** Reallocate words, picture and composition by value; timing alone never authorizes deleting a selected point. Already appearing in original playback does not remove the need to explain why a point is worth learning.
5. **Review top-down and stop downstream polishing at a failed layer.** L1 point coverage → L2 unit handoff → L3 local picture/line match → L4 technical checks. L3/L4 passes never imply L1/L2. Diagnostic checks may still proceed; missing evidence remains unresolved.

## Production stages and ownership

Use the existing analysis, source_breakdown, current copy/picture plan and review record. Local fixes revisit affected stages only. Product tasks expose blueprint readiness and saved execution differences in the existing task record; neither certifies teaching quality.

### Workflow mode and execution brief

Use the explicit current instruction or applicable saved brief; never switch roles from a skill default, generic request or tool error. Keep workflow mode separate from content task type (`new_creation` / local revision / approved reproduction) and production versus capability-test purpose.

| Mode | Planner / author | Built-in executor |
| --- | --- | --- |
| `collaborative` | Named planner, external Codex or product planning Agent, supplies the versioned blueprint | Reads back frozen supplied decisions and implements them; the planner registers content before execution binding |
| `autonomous` | Built-in Agent plans and saves the blueprint from normal inputs | Executes in a later stage after material/audio reconciliation and required review; private reasoning is not a saved plan |

In the existing brief record **goal/validation scope, mode, named planner/executor/reviewer/final operator, project/sequence, input IDs/versions/digests and readiness, acceptance, budgets/stops**. Reuse the runtime control binding; do not create a second timeline schema. A frozen task is not a completed blueprint or approval.

Before dispatch, check the actual outgoing text/attachments against that brief and the current readable plans. Missing roles or collaborative blueprint permit only authorized safe preparation, not production or an instruction to invent the plan. Before advancing or interpreting results, reread the same brief and receipt: failed registration does not establish poor planning/editing. A changed goal, role or frozen subject stops the affected run; preserve its inputs/results and record the authorized successor without retrospective relabeling or renewed budget. Registered projects use the [runtime binding](review-boundaries.md#blueprint-handoff-admission); it guards delivery, not semantic quality.

蓝图交人审时打开现行候选的人审版；维护材料按需从 CLI 单独打开。按本工程实际提供的片尾验收。达人的原片 Storyboard 另有用途。

网页人审板出现「看回看示意」时，可点开一组已经登记的原片对照片段和回看选段。用它看对象有没有入画、阶段切换是否清楚。回看未配音，未给出精确出入点的短标在旁边核稿，配音后的声画对位和连续成片仍按实际导出验收。

片头与达人结尾先按制作任务保存的视觉用途核对，再看同版人审板上的整屏和阶段顺序。素材匹配后仍要检查蒙层、成绩、商品、佣金与对应行动实际可见。

冻结片尾前，逐版用人审板对照已提供的原图、计划上屏裁切和随片附件。新建联版有已确认的佣金海报时，核对计划画面保留佣金区，其他金额仍按已确认口径展示。已合作版若承诺或要求给开拍参考，核对本商品的实际 Storyboard 画面或随片附件。约定材料缺失时先报缺项；两版共用裁切时，分别核对能否承担各自的行动。 已确认要用同一张 CTA 原图分取两区时，用 `picture.layout:{kind:"product_commission",product_crop:{left,top,right,bottom},commission_crop:{left,top,right,bottom}}`，四值为原图各边裁掉的比例，两区不得重叠。原图身份填在外层 `picture`。

局部修改前，在现有交接记录按版本指明当前源素材、计划上屏素材及用途、参照画面和必须保留的安排。把示意和可导入素材一起对照参照，核角色、版式和出现顺序；交接只引用当前可导入素材，旧示意标为历史或随当前素材更新。实际成片仍填写原交付表的「CTA 与素材」。

### Read the current picture board

After auto-save, open the current board with `read_clipmentor_analysis` (`view: "storyboard"`). Inspect the cards needed for the decision. Compare supplied references and planned crops with the saved layout where available. Audio timing and continuity still need playback of the assembled clip.

### Production review checkpoints

**Teaching goal → necessary filming conditions → whole-group relationship → measured audio/picture fit → technical completion.** Do not start capacity tuning before the teaching argument is established. Structurally valid drafts can be registered before review; an incomplete review blocks release, not draft preservation.

| Checkpoint | When and evidence | Required outcome and return path |
| --- | --- | --- |
| **1. Blueprint review** | After the required material is mapped, before new synthesis. Use the current `source_breakdown.points[].teaching_question`, necessary object/stage/proximity/same-frame conditions, current localized lines and picture plan. | In the existing independent review, `group_checks.L1` states what creators learn and why the whole buying-concern → method → role relationship holds; `L2` states original-to-explanation order and viewer-visible/audible stage/revisit cues. Each spoken line also has `necessity` and `omission_loss`. Missing core meaning returns to selection/organization; missing conditions/evidence return to material preparation. Visual-only points retain their evidence and group role without invented narration. Author reasons and self-evaluation are withheld. |
| **2. Audio-visual capacity review** | After authorized real synthesis/reuse, before editing. Measure audio files and relevant phrase/pause boundaries against the group's usable picture ranges and information tasks, not one sentence = one short clip. | Record measured durations and picture/line allocation plus unresolved handoffs. Reallocate within verified material; a substantive text/picture change reopens the affected plan and invalidates the old release receipt. No faster speech, slow/loop footage or empty long holds to fill a deficit. Actual cut/speech boundaries require corresponding evidence; a planned pause is not an inspected final cut. |
| **3. Continuous viewing review** | After the actual preview is assembled. Listen and watch at normal speed; inspect selected-point meaning and original-speech, picture and caption boundaries separately. | Record actual L1/L2 continuity, local match and technical results with their own scope. Script/caption identity, hashes, decoding and sampled frames do not establish continuous viewing/listening. Missing critical checks allow only a clearly pending preview, not final acceptance. |

The gate checks checkpoint 1's current declarations, not semantic truth; checkpoints 2/3 are evidence-based acceptance, not automatic quality gates. See [review boundaries](review-boundaries.md) for owners, unknown-item closure, optional representative synthesis, Malay review and final delivery. Reuse authorized calls; no per-stage human approvals.

| Stage | Required output and next-step evidence |
| --- | --- |
| Product and complete-source understanding | Planner separates source claims, visible actions and interpretations; reconstructs persuasive relationships and material unknowns with [analysis method](analysis-method.md). Hook/S1–S6 are possible analysis aids, not required stages. A selected point needs product-relevant value and inspectable evidence; sampling is not continuous viewing. |
| Editing blueprint | Planner saves source-ordered units, priorities, coherent original ranges, evidence, learnable meaning, narration/picture/label division and handoffs. The teaching argument precedes final imported crops/cuts; estimates are adjustable, not fixed output slots. |
| Material preparation and mapping | Resolve blueprint requirements to actual clips/frames and supplied assets. Use [material mapping](#map-available-material-after-the-blueprint) for IDs/ranges, what must be seen, viewing time and readability. An accessible file alone is insufficient; unspecified footage returns to planning. External search is separate scope. |
| Localization and real-audio calibration | Write reviewed observed-example copy, same-word captions and faithful Chinese meaning, then reuse/measure approved audio or synthesize only within allowance. [Reconcile whole-group timing](#resolve-timing-at-the-unit-level); text approval is not actual listening or capacity. |
| Executable editor handoff | Supply current versioned [execution instructions](#executable-handoff); executor checks assets, clocks and permissions without re-deciding teaching or composition. Return missing timing/material as a concrete conflict. |
| Preview and local correction | Executor saves and reads back actual instances. A fresh authorized reviewer receives neutral source/selected-point/picture context, not author reasons. Relevant teaching/local/technical checks precede consolidated human acceptance; a critical evidence gap permits only a pending preview. |

**Authorship follows the brief.** Supplied plans/operator facts remain distinct from autonomous discovery. Reviewers return gaps without replacement writing; planner/lead checks are not independent review.

When carrying a decision forward, pass its reason and premise, not just its conclusion. Execution preparation may reuse derived facts within that operation, but the full executor packet and the filtered independent-review packet remain distinct. A preparation is not a saved approval or a cross-request cache; new edits, snapshots and requests must prepare again. Keep existing parameter patches as changes only (omitted fields stay unchanged), preserve section/phase picture bindings, and reject oversized handoffs rather than silently dropping material. Avoiding redundant replay and explaining a point's learning value are separate decisions; a reason for the former does not settle the latter. If a premise no longer holds, reopen the affected decision. Keep these reasons in the authoring handoff, separate from the isolated review packet below.

Do not withhold necessary inputs to test autonomy. Isolated tests require explicit authorization and provenance. In both modes, plan before execution; return conflicts to the named planner instead of changing teaching to work around tools. Independent L1/L2 review requires a fresh context and budget; no new service/dependency is required.

### Reuse actual speech anchors

Use measured speech anchors for the already-decided phrase. Repeated phrases need an unambiguous match. Check meaning against the picture and listen to the actual delivery.

If timing is missing, leave the cut unresolved. Keep existing authorized audio. When a new synthesis is already authorized, request the word subtitles in that call.

### Map available material after the blueprint

Separate original-evidence discovery from production-material preparation. During analysis, locate enough real source evidence to justify the selected teaching point. After the blueprint is settled, organize the actual clips, keyframes and supplied inputs that will express it; do not demand that every final crop, frame cut and imported asset be locked before the teaching plan can be written.

Use the current plan/execution brief for a compact mapping: `unit_id / point_id / beat → picture requirement → source kind and accessible file/asset ID → source range/frame when applicable → intended use and current gap`. No new registry/schema or mandatory second checklist is needed. Verify access/import through supported tools; a listed path alone is not an available editor asset. Keep original footage, supplied marketing/cooperation imagery and performance screenshots identified by their actual role. Product imagery supports product recognition; sales screenshots retain their metric/period and do not prove the demonstrated product effect. Match assets to what the blueprint needs rather than forcing every supplied file into the video. Unless explicitly requested, use available original/supplied material without web/stock search or library construction.

For each candidate, record the usable source range separately from any tentative cut, plus the object, contact or detail viewers must recognize, the planned viewing time and whether that target was actually checked at the intended crop/output size. An untested duration is a planning budget, not proof of readability; merely locating a frame does not clear the affected picture requirement. Judge only the detail the teaching point needs, not unrelated fine texture. Check continuous action for an action relationship rather than treating one frame as proof. After audio calibration, recheck the affected picture if its crop, composition or viewing time changes; do not restart unchanged material preparation. A change beyond the verified range or to the teaching meaning returns the affected plan for review, rather than silently inheriting readiness or an old approval.

### Resolve timing at the unit level

The blueprint fixes selected meaning and required filming conditions, not one sentence = one source clip or estimated second count. Use a group's complete argument to decide what must be spoken, what a specific short label can carry and what the visible relationship already explains. Do not repeat every visible action in narration; synchronized captions still use the narration's exact words, not a second shortened script. A necessary condition assigned to a label/picture must actually be legible and visible at the relevant point, not merely listed in internal notes.

When measured voice does not fit, the planner revises the unit's narration/picture allocation and presentation: remove redundant wording while preserving selected meaning, use appropriate continuous source action, or use a meaningful comparison/composition/close-up/brief annotated hold. Use the actual material, not a mandatory grid or fixed order. Do not convert a seconds deficit into an equally long frozen frame, slow/loop footage, accelerate speech or cut words. Source duration, measured audio duration and planned still-frame reading time are different quantities; group totals alone do not prove phrase/action alignment. Inspect existing head/tail silence before adding breath, without automatically trimming speech or treating silence detection as listening approval.

Before handing over for review, compare a rough read of the saved words with the actual replay and subtitle cards. If the source has enough useful footage, select the original-speed action that carries each spoken idea. With a short source window, a pause on a frame from that evidence window can help the viewer locate or compare a visible detail. Name the detail and, where it helps, cue it with a box or an arrow at the relevant phrase. Keep the pause focused. Show movement with moving footage. Estimate reading time from what the viewer needs to find or compare, then check it with the actual voice, picture and labels. Keep the source window, moving replay and reading time separate. If extra time has no reading task, shorten the narration while keeping the point worth teaching.

Record the resulting change in the current plan. If text, evidence or a substantive picture decision changes, refresh the applicable existing review/receipt; do not copy an old pass onto the new subject. Only changed authorized lines need new synthesis, and failed attempts still consume the agreed budget. Nothing here expands paid-call permissions or overrides a no-synthesis/no-editing task boundary. If a concrete conflict remains after the bounded repair, return it once with the affected unit/line, measured gap and needed decision rather than starting another generic "improve it" loop.

### Executable handoff

Use the existing execution brief and current project artifacts, not a new schema. When importing a full local planner JSON through revise_clipmentor_analysis import, include its delivery declarations and the matching native plan sections with actual image/evidence bindings. A body-only projection cannot stand for the full declared opening and stage-specific ending; use an explicit native body-only input only for a genuine partial task. The import preserves candidate history but cannot carry production approval. Material registration validates actual image/crop and declared phase structure without requiring voice synthesis first. Later local revisions retain already registered opening/creator-ending purposes; a body-only task does not acquire those obligations. The read-view copy mirror must retain the same source ranges, not just matching wording. Read back the full projected packet before requesting a review. Apply the [mode and dispatch check](#workflow-mode-and-execution-brief) to the actual outgoing task. The blueprint carries content decisions; after material and authorized audio reconciliation, its execution plan carries implementable placement. Keep estimated and measured values distinct. Give the editor:

- Target project/sequence and creator stage; blueprint/current-copy/current-picture-plan revisions; permitted changes and preserved content. If the editor cannot read the planner's local document, supply its actual relevant content through supported input, not only a desktop path.
- For each selected unit/point and phrase/beat: actual source asset/frame IDs and ranges, original playback versus explanation/revisit, what viewers should understand, chosen composition/transition/annotation, and what remains visible while the line is spoken. Source clocks and output clocks stay distinct.
- Exact reviewed narration/captions/labels; real audio asset IDs and measured durations where available; reconciled output placement, breath and transition intervals. Rough discovery ranges and hypothetical speech rates are not verified cut points or final timing.
- Concrete tool edits or an unambiguous placement/geometry specification that existing tools can implement, plus readback/preview checks for the changed section. The executor may calculate frame rounding and other implementation details within these decisions; it may not silently delete a point, change the copy or choose a new teaching approach.

Use the current execution view. Open paginated history for a located conflict; keep the sent digest and saved revision with the handoff.

Use the supplied `fixed_native_edits`. Return ambiguous layout or cuts to the planner. Reuse verified voice; missing provenance does not authorize switching voices or synthesizing again.

For a rejected current review, use the original receipt and located findings with the whole related unit. Keep its original verdict, quotes, point-level teaching/visual judgments and reasons, L1/L2 and unresolved evidence; do not turn a suggested repair into approval. Repair context and author examples are never sent to the independent reviewer. The conservative gate still covers all selected units.

Bind final feedback to the preview actually seen. For an execution issue select the affected native items; return a changed teaching decision to the planner.

Carry the operator’s visual commitments and accessible reference through both endings. Judge them in the actual exported teaching windows; a whole-timeline requirement still needs a judgment for every affected unit. Record structural bytes separately from repetition/rework. Use the [delivery record](delivery-checklist.md) for the promised result.

## Input brief

Record product name; original-video reference; destination language and both creator endings (`new_contact` and `existing_partner`) by default; optional supplied analysis emphasis; product/cooperation imagery; performance screenshot and its period/metric; approved voice and existing audio; and any approved project to revise.

References may be current media IDs, attachments or user-supplied local paths. A path in a document does not mean the media has been imported or inspected. Resolve each reference through available import/read tools and retain the resulting asset ID. Mark missing optional data explicitly; do not invent opening performance numbers or cooperation terms. Keep one common opening and teaching body, with both stage-specific endings in the human blueprint; do not ask the operator to choose an audience during upload or blueprint confirmation. Produce both outputs after one confirmation, reuse common narration and saved editing, and label new-contact / existing-partner previews and downloads separately. An explicitly requested single output remains a scoped exception.

Local media import and local document reading are different capabilities. If the current editor can import media paths but cannot read local JSON/Markdown/PDF text, use supplied chat text or parsed attachments for the brief and reference documents. Do not keep searching for a filesystem reader after its absence is established. Explain the specific missing input and continue any work supported by already supplied content; never claim a path was read merely because it was listed.

In the browser editor, a desktop-only local-path import tool does not make local files accessible. Use media-pool uploads for browser assets; after an explicit unsupported-tool result, do not retry that path or claim the asset exists.

## Evidence and product understanding

Distinguish a source claim, a visible action and your interpretation. Ground the interpretation in observed evidence. A historical approved description is a reference, not a fresh observation.

Keep inspection limits in internal review notes. Creator-facing narration explains what the creator does and how that makes a buying reason easier to understand; do not automatically turn notes such as "not a temperature test" into narration or labels. If a sentence overclaims, narrow it to the observed expression rather than append a product-testing disclaimer. This does not authorize hiding a material uncertainty or repeating an unsupported promise.

Build this compact map:

| point_id | Buying reason / selling point | Original wording and numbers | Visible expression and evidence IDs | Why worth explaining | Planned coverage |
| --- | --- | --- | --- | --- | --- |

Before selecting units, reconstruct in-scope speech/actions: buyer concern, word/demonstration pairing, step dependencies and consumer purchase invitation. Use existing WHY/intent/line-guidance, not another ledger. Record spoken versus shown information; keep local scope.

## Selected-point baseline and explanation units

Product implementation: persist this checklist as `clipMentorAnalysis.source_breakdown`, using the [source breakdown contract](pre-edit-analysis.md#source-breakdown-contract). `analysis.points` retains analysis findings; `source_breakdown.points` selects the teaching tasks that must survive downstream revisions. Do not create another selected-task list from a shortened manuscript. The existing analysis tool reports structural coverage and actual source-range bindings, and the production gate requires a registered plan plus a matching independent review. Semantic quality, continuous viewing and manual UI export are not certified by these checks.

Use the coverage map above as one versioned checklist, not a second parallel analysis report. The planner named in the brief establishes it in the first analysis round from buying reasons → visible signals → how the source expresses them, with priorities, necessary filming conditions, evidence/source ranges and relevant operator feedback. This explains persuasion, not independently proven product efficacy. Do not require advance human approval by default; reuse already supplied decisions. Preserve this baseline before compression or localization rather than substituting the latest shorter draft. Do not treat every observed action as a mandatory point.

Borrow a method by identifying the buying-understanding problem, the observable mechanism, the conditions it needs and where it would fail; transfer that reasoning to the new source, not the case's object/order. Use the existing WHY, filming_conditions, intent_zh and line_guidance. Check how adjacent units supply a prerequisite, expand a choice or return to an earlier concern; important relations must be understandable in delivered words/labels/pictures, not only author notes. Repetition is assessed by its new role, not matching words alone. Apply only supported relations, with no fixed stages, group count or mandatory extra narration. See the [method-transfer guidance](analysis-method.md#method-transfer); the [Green Makes comparison](reproduction-lessons.md#green-makes-transfer) is an author-learning example, not a qualified answer or independent-review input.

按[达人教学目标](teaching-purpose.json)选题和验收。网页作者收到的 `teachingPurpose` 来自同一份定义。选主线时写清达人会改的决定，比较最强备选，交代放弃它会少教什么。

先在现有源片索引完成任务范围内的四轨盘点，再定组。沿信息和表达功能的变化分段，登记画面、口播、屏字、BGM 或音效。标出同一作用上同时出现的独立强调信号，例如构图改变与新增屏字。同一个近景算一条信号，轨道不明写 `unknown`。盘点时可以把效果展示、创作者当场的反应、用法演示分别标出来，方便回看它们如何配合。也值得按原片节奏连看几段，找出单帧或听写容易漏掉的变化。

每组选进来的理由是达人会少学一个具体的拍摄或剪辑决定。找备选时，从「哪里让买家更放心」和「哪里让人想继续看或试一试」两个角度各扫一遍。前者常见于辨认、比较或定位，后者可以从结果、反应或跟得上的使用过程找线索。容易给出时窗的段落也要说清教学价值。较有潜力但待核的片段留在盘点里，注明出处和待核问题。两层在选题里各占多少由原片决定，缺一层说明为何未选。解释拍法及其可见作用，产品功效、实际观众反应、作者动机和销量归因各自需要证据。

有编辑实看时，可以用现有选题表做取舍。Agent 先提几条真正不同的候选，写清达人下一条会改哪个决定、放弃会少学什么，再把最强的未选候选和理由放在一起供对照。编辑指出哪一刻最想试、为什么，或认为某个选题值得保留时，把原话和时点随同该段记在现有盘点或反馈里。回看那一段和前后镜头，分清编辑个人感受与能在原片核实的拍法，再据此调整选题。复用已有的用户决定和任务确认方式。

判断一段的任务，看信息是怎样被安排出来的。把原片自己的开场与本项目另加的成绩片头分别登记。核对转场和原帧是否复用，区分第一次入画与第一次专门展示。决定可以来自分析推断，口播只能把可回核的动作、反应、先后和有依据的原话当事实。取用、落位或动作持续怎样拍清楚，可能是和结果另有价值的决定。把它落实到实际步骤和窗口，避免用「仔细」替代证据。

长使用示范先找哪几个片段能帮人学会拍法或用法，再判断每段要留多少。按[画面任务](#从画面任务选剪法)决定先看整体、同屏对照还是逐处放大。验证原片确有先后关系时才把分开取的动作讲成操作顺序。

同一个决定的若干步骤，在原片关系可核时可以合成一组。各句引用本句对应的证据片段，讲前后关系时可以引用能支持它的多个窗口。删掉一个组试答少学什么。有不同的拍摄决定可对照时，记录它的出处和舍弃理由。选题和回看容量分开。写句前先估说清决定和结论需要多少时间，各自对照实际动态画面。超出时记承载方案或待实测的缺口。选择有实际读图任务的画面或压缩冗余，保留为什么这个选择有用的结论。按[画面任务](#从画面任务选剪法)处理延时，并保留真实源窗和动作关系。

以比较为主线时，写稿前沿原片一次看完立题、各对象的可比参照、首次应用和后续结果。核对作者个人判断的适用范围，保留拍摄条件和证据的限制。跨组有递进时，把参照和后续观察连着看。独立选题复核在同一份记录汇总会改变买家判断的遗漏，并指出对应的组和原片证据。可增加的细节留作备选。

当任务数据带 `teachingSelectionContract: "v1"`，在现有 `source_breakdown` 记录选题和取舍。盘点和声长估算供审阅参考，放行看当前证据和现有审核结论。

- Use the registered segment and evidence when choosing a teaching point.
- 比较备选时，写清放弃哪一个达人会少学什么。决定依赖先后时，交代是哪几个片段；若只选想试或放心其中一层，说明原因。
- 动态回看不足时重读本句，说明还能怎样借参照看懂，或为什么要等实测。

任务给出三问时，按顺序打开本组不同点、一个可学的拍摄决定和事实边界。用 `teaching_basis.category_comparison` 记录同品类的比较依据与可见差别，缺少参照就写待核。范例的 `difference` 只记录迁移条件。先从本片挑值得达人改变的一个选择，再用句子响起时的实际画面验证它，最后逐句收住证据边界。

当网页任务启用范例约束，在现有 `source_breakdown.points` 登记 `teaching_basis`。先定 `selling_point` 和本点原片 `evidence_ids`，再把 `buying_concern`、原片 `method` 和买家多得到的判断依据 `connection` 连起来。`teaching_question` 问原作者的哪项选择值得达人借鉴，以及为什么这个选择帮助观众判断，`must_capture` 和 `claim_limit` 分别写必要画面和证据边界。用[范例库](reproduction-lessons.md#选择范例时核对的四种表达关系)的 `exemplar` 登记本片证据适用的表达原则。用 `difference` 交代参照如何影响本片取舍，或本片证据为什么不支持套用这个范例。有指定素材时先回看任务绑定的版本、时间和教学组。机器听写与可见动作分别核对。清楚的机器听写可支持注明来源的原作者转述，缺词时仍可使用画面本身成立的部分。有任务提供的 `sourceClosing` 时，依该字段核对原片收尾的证据和处置。纯画面方案在 `coverage.reason` 写明由哪一画面承担。基线按点核原片与判断关系后才写稿，独立文案审核从实际讲解、短标或选材及本点原片引文复核。用户退回教学方向时，从基线重新做。

**写选题字段时，卖点回答「商品提供了什么」，买家顾虑回答「买家在决定前还要判断什么」。** 卖点用有出处的陈述，买家顾虑用具体的购买问题。比如原片证实杯盖能拆开，`selling_point` 可写「杯盖可拆卸」，`buying_concern` 可写「天天用的话，容易积污的缝能洗到吗？」。接着用 `method` 写她怎样给证据，用 `connection` 写这个拍法让买家多判断了什么。共用商品词很自然。保存前并排读两栏，看各自是否回答了对应的问题。

Each unit binds original playback and explanation together:

Choose the playback/explanation order from the learning task. When several demonstrations are independent, place each coherent original example near its explanation so learners can connect them; neither "all original first" nor a fixed number of interleaved groups is the default. Keep a single continuous example when breaking it would remove its meaning. Entry/exit cues must distinguish original footage, revisiting an earlier action, and a topic change within explanation. For actual before/after decisions, see [Barely There contrasts](reproduction-lessons.md#barely-there-teaching-contrasts).

| Original playback source range(s) | Selected point IDs and required meaning | Product value / why worth learning | Explanation picture source range(s) | Picture-only content and why its teaching value is understandable without explanation |
| --- | --- | --- | --- | --- |

After each shortening, deduplication, translation or locking round, account for every selected point as retained, merged or removed. Unchanged IDs can be listed together; expand only changes, preserving the baseline rather than replacing it with the shortened draft.

| Point ID | Retain / merge / remove | Current unit and explanation landing | Reason and assumptions | Reviewer decision / unresolved issue |
| --- | --- | --- | --- | --- |

- A merge names the destination and preserves required meaning and filming conditions. Dropping a required condition or downgrading an explained point to an unexplained appearance is a substantive change, even if labeled a merge.
- Removing a selected point requires a recorded reason and named independent review agent's decision, not a default human signature. The author cannot silently approve its own removal. An explicit user-mandated point cannot be waived against that instruction without the user's decision. Unsupported claims remain withheld: retain the affected point as unresolved rather than repeat the claim or erase the gap.
- Selected teaching points default to an explanation of why the method matters, not just a replay. A short meaningful label may share that role; picture-only treatment needs an explicit reason why creators can understand the value without explanation. "Already appeared in original playback" only supports avoiding redundant replay, not automatically omitting interpretation.
- Insufficient duration triggers reprioritization of screen time/presentation and removal of redundant wording, not silent loss of selected meaning. Do not preserve an old short window at the expense of a point.
- A substantive change to any unit column requires a new review, even when only the original playback range changed and narration stayed identical. The registered contract is included in the production receipt digest; tool revisions increment the revision, so restoring old content does not revive approval. The current conservative gate invalidates the full copy receipt, not an independently authenticated per-unit approval. Reuse unchanged evidence when reviewing again.
- Review both local correspondence and the unit relationship: does the explanation unpack what viewers just saw? A deliberate earlier-stage replay is allowed if viewers can understand what is being revisited and why. Source time need not always increase, but usage and comparison stages cannot be silently interchanged.

Keep the baseline/unit plan in the project contract and pass actual content/version through the analysis tools; a desktop path or historical document is not the current handoff. Code checks ID landings/removal records and changed units, not meaning, adequate reasons or undiscovered points. A picture-only downgrade may pass structure yet fail L1; structural success never approves a film.

Fresh reviewers reconstruct in-scope original relationships from frozen `review_scope`/host `source_context` before checking selected points and current copy/pictures. `group_checks.source_relations` cites evidence and landings (empty for new gaps): covered/material_gap/optional_depth/uncertain. Exclude author reasons, self-verdicts and old answers. Return gaps, not rewrites; basic useful teaching needs no optional elaboration. Failures return to the author within the authorized cap, then stop unpassed. Text/plans do not certify continuous watching/listening.

For L2, inspect original-playback evidence before explanation in output order. Record what was visible before opening its paired explanation; compare shown/explained/same/added/revisited content and the actual words/composition/cues connecting them. A pass cites both sides, not explanation-only coherence. Require neither a fixed rewind phrase nor monotonic source time. Keep visible/textual and unverified motion/audio judgments separate: missing evidence limits the affected judgment to insufficient_evidence, not assumed pass or whole-film failure. Preserve inspection order and limits; never rewrite a verdict toward an expected answer.

## Internal editing blueprint

For each unit record:

- `unit_id`, `point_ids`, purpose and required information in its logical order.
- Keep source evidence separately from the cut. For a compact original demonstration, use `original_playback` with `mode: "selected_cuts"`, `ranges` and `purpose` alongside the corresponding original phases. Cut on coherent speech or action boundaries. For a multi-area demonstration, compare what each repeated action adds before spending screen time on it.
- Each explanation line: `line_id`, Chinese intent, localized text, linked evidence IDs, what the viewer sees, why it supports the line, and any specific on-screen label.
- Timing basis: planned budget versus actual existing/generated audio duration; source and output ranges remain separate. Reconcile actual audio before final placement.
- Composition/annotation intent in existing picture fields: first state what this screen helps the creator understand and which visible object/action carries it; then arrange framing, any necessary comparison, label placement and entrance/exit around that object. A single clear view is enough when no comparison is needed. Animation serves attention, not decoration; do not force one screen per sentence, a fixed object count, collage styling or generated substitute evidence. Record source frame/range, target and coordinate space; unresolved coordinates are not verified placement.
- Asset references, supplementary-material purpose if any, unresolved observations and the next concrete action.

For example, a cup-rim explanation needs the rim visible at the relevant phrase; a clear close-up and timely label may be enough. A full-source view with the same label placed over an unrelated action does not carry that task. Blueprint boards remain static planning illustrations; preview motion in the actual representative video, not an animated thumbnail.

Preserve a group's whole argument; do not generate a separate transition for each point or sentence. Storyboard for creators is a separate three-column account of the original video.

Complete information does not require replaying every source second. Retain coherent speech/actions for selected points, trim redundant detail only at verified boundaries, and keep secondary points and the source CTA proportionate. Before handoff, sum the proposed duration and identify any long explanation with too little visual information; shorten redundant wording or redistribute the budget without dropping selected meaning, rather than stretching the footage. Include the one-time invitation into the breakdown after performance context. Write production notes in the user's requested language and localize only viewer-facing copy.

### 从画面任务选剪法

先说清达人要在这一眼看懂哪项拍摄选择，以及哪个动作、位置或比较能讲清它。原声长时去掉只重复同一信息的部分，保留有用的起势、落点、变化、结果或原话。连续手法需要看前后，就保留足够的动态。判断看片是否头重脚轻，看理解是否来得太晚、讲解是否兑现刚才看的东西，时长占比只作诊断。

需要在手机上辨认细节，就给足画面面积。逐处大图适合讲不同落点；多个对象需要直接比较时，同屏可能更快。总览可用在前面帮助定位，也可用在后面帮助回想。布局、部位数和顺序随证据及画面任务决定。

逐处讲时，让同一位置在大图和总览上用同一个短标。口播明确点名时才跟着点出那个位置。口播讲共同拍法时，画面可分次给例，末尾留出的总览让人重新找到各处。先用实际声画确认该留哪张图、留多久。落点示范、肌肤上的效果和具体操作建议各自回到原片找依据。

需要多看一眼时，可以暂停，让视线跟着实测口播去找编号、落点或差别。标注、放大和切换都可以帮观众定位，近景已经讲清时可以留干净。框线只指向可验证的对象，不暗示未经证实的归因。看不出停留增加了什么，就缩口播或重排有用的画面。重看动作时让观众分清回看与原片的实际速度、次数和顺序。当前自动制作使用能核对来源的原速片段和证据帧。蓝图写明各段读图任务与预计承载，具体切点和停留时长靠实测音频与代表段验证。

用阶段提示交代正在看原片还是讲解。现有分组计划登记提示文字和进出位置，声音、配色和转场可以帮观众更快认出阶段。先保留本任务已确认的样式。看手机尺寸下能否迅速分辨阶段，字幕和短标是否可读、是否盖住脸、手势或编号。单帧能看布局，实际声画连播才能核切换时机。

回看已保存的剪辑时，用制作记录的 `teachingPresentation` 定位实际原声、讲解、源片静帧与短标。按报告的时间抽帧，再连播核对声音。Native 短标没找到，先检查它是否嵌在画面里；短标与配音段重合，只说明它们同时安排在时间线上。

Assess the source closing's purchase function, not just product recognition: grouped goods, any supported offer and the purchase cue may work together. An ordinary consumer CTA needs only a brief explanation; do not give it the core demonstrations' weight. Unconfirmed price or bundle details restrict specific claims, not the supported purchase invitation itself. If the task treats a weak clue as a factual record, describe what the original ending shows and keep it out of the review conditions. Keep this source consumer CTA distinct from our creator cooperation CTA.

The complete-video budget must include original playback, narration, breath/transition intervals, opening and creator CTA. A narration-only sum is not a complete-video budget. Distinguish measured reused audio from text estimates and account explicitly for any original-audio range that extends beyond its picture range.

When revising an approved case, prefer its approved localized sentences and available voice files over rewriting every line. Do not drift from “the creator uses touch to show that the phone is not hot” to “it does not heat quickly” or temperature measurement. Keep specific accepted annotations. Extra product footage is not automatically relevant evidence: an interface close-up cannot illustrate night-time worry or a touch gesture merely because it is the same product.

## Editable execution

Use existing native layers for original footage, audio, captions, titles and annotations. Resolve approved references into accessible frames and properties before mutation; the current handoff already carries those decisions. Choose composition for the information: a single view, comparisons, close-up or brief annotated hold are options, not required layouts. An unchanged verified design does not need another rebuild; a new/rebuilt representative must use the specified video/frame method before propagation.

Give creators a clear transition between source audio and explanation. Keep actual voice endings and appropriate breath. Use the current task’s phase labels and visual treatment. Check source burned-in text as well as added captions. A misleading fragment may need another source frame or a suitable crop, but never remove necessary evidence to hide it. After crop/scale/layout changes, inspect annotation targets, entrance/exit and key-number visibility. Check an action's beginning, middle and end: a correct last-frame arrow cannot excuse earlier mistiming, duplicate backplates, translucent overlap or blank regions.

When editing an existing plan, preserve its approved layout, palette and placement. Captions and callouts keep their own typography and placement. Compare the phase signal, audio switch and visual focus in the assembled representative clip before applying the style throughout.

When the plan leaves phase colors open, use the shared preview/export palette as a starting point. Check a real frame where color could compete with product or skin and a contrasting background before proposing a change to the shared fallback. Keep short labels in the phase's color family, with a quieter fill when they compete with the title. For a two-object hold, time the emphasis to each actual spoken reference and point at what is visible. A readable close-up can carry the same task on its own. For an unusually long hold, choose a viewing threshold for that piece and use `still_hold_review_seconds` in the local transition manifest to find intervals to watch. Inspect the spoken phrase and the visible target together; the duration alone does not decide quality. Sample frames establish layout and contrast, while phone playback with the actual audio checks readability and timing.

Reuse exact approved audio/configuration; a stored preference does not authorize switching providers or presets. Missing synthesis capability is reported, not silently substituted. Supplementary/generated material needs an authorized, explicit information contribution, narration match, entrance/exit and culturally appropriate presentation; never manufacture original footage, product results or news evidence. Keep the source consumer purchase CTA separate from our creator invitation. New contacts get the product, confirmed benefits/support and contact action; existing partners get confidence to film in their own style, without assuming receipt of the product. Preserve supplied imagery and metric scopes, end after the creator CTA, and do not append the full original. No extra Rootify video overlay; the source Storyboard carries its attribution and supplied official logo.

## Original-video Storyboard

This is a creator-facing account of the original, distinct from the internal human review board and from director-motive analysis. Deliver the current product's three-column PDF: time; source screenshots plus concrete action description; organized information conveyed by source speech/subtitles. Group complete information, preserve personal opinions/qualifiers and truncated speech, and label paraphrase as organized meaning rather than verbatim transcription. Do not insert critique, filming commands, absent-shot commentary or the breakdown's own narration. Native selectable text, visible row boundaries, complete action/information cells and Rootify attribution are checked on the actual PDF, not inferred from successful generation.

Use the task’s Storyboard authoring tool on the original asset. Preserve qualifiers. Leave missing original speech unresolved and support silent rows with visible evidence. Check the promised on-screen cover and downloadable same-product PDF separately.

## Malay narration and on-screen microcopy

Help busy Malaysian creators understand how the original creator expresses a product's buying reasons and feel ready to try their own version. Speak to a fellow creator in everyday Malaysian Malay. You can say directly which choice to make when the original shows how it helps viewers judge the result. Let the picture carry actions that are already clear. Avoid invented shots, lists of instructions and sales promises.

- **Keep the group's argument.** Across each explanation unit, connect the buying reason, specific filming choice and why it helps viewers understand. Merely naming actions or generic techniques such as "visual trust" is insufficient. Product fit does not require a unique feature or independent efficacy proof; an ordinary filming method can still express this product's buying concern. Once the purpose is clear, another sentence may add a condition or stage without repeating the whole argument. Keep ordinary source CTA material brief without erasing its purchase-invitation function.
- **Do not confuse restraint with abstraction.** Factual safety is necessary, not sufficient. Internal categories such as "makes the topic clearer", "adds an experiential dimension" or "distinguishes stages" cannot stand in for the concrete body part, comparison, contact or display relationship and what it lets a buyer see or judge about this product. Keep internal analytical notes separate from viewer-facing meaning; review the Malay line and its Chinese meaning together instead of polishing only the translation. Evaluate the whole unit, not a banned-word list or a required pronoun/formula in every sentence.
- **Explain buying relevance without inventing the buyer's response.** An observed choice may make a concern tangible, suggest a use experience or help comparison; it does not establish pleasant scent, premium quality, complete washing, treatment identities, proven efficacy, satisfaction, trust gained or higher conversion. Preserve useful interpretation rather than retreat to empty labels or add disclaimers. Before synthesis, ask whether a creator can identify the learnable filming relationship and its relevance to this product. If not, return the affected unit as needs_revision even when facts, IDs and caption text match. Audit a lively rewrite for unsupported promises and psychological or sales causation; do not add a model call or consumer experiment by default.
- **Preserve material filming conditions.** Identify the action, object, stage/timing, camera direction/distance, comparison arrangement and necessary continuity from the evidence. Retain conditions needed to understand the method when shortening, translating or changing tone. Narration, specific labels and visible composition can share this information, but record where each condition is conveyed; an attached evidence ID or a shot merely existing does not prove coverage. Do not replace a meaningful stage with a vague "then", or omit camera proximity/side-by-side placement to sound smoother. Do not force all possible conditions into every sentence.
- **Write for speech.** Use the [spoken drafting method](#before-drafting-the-narration) for word choice, phrasing and pauses. Remove repeated information before shortening the teaching point. Estimate with the planned picture and confirm fit using actual audio.
- **Keep meaning and scope consistent.** Chinese review meanings and Malay copy may differ in syntax, not in entity, quantity/scope, stage, promise or purchase action. Clarify a vague object without inventing "all products" or a bundle. Keep original claims, visible actions and analyst interpretations separate. No unsupported side identities/Before-After, instant-effect or safety promises, superlatives, retention gains or sales causation. Internal limitations do not automatically belong in creator-facing narration.
- **Preserve core facts.** Keep source-supported core selling points and key numbers, including units, entity, period and approximation. A 30W label must not disappear into "fast"; a touch gesture is not a temperature measurement or zero-heat proof. Do not inflate offers, commissions, earnings or cooperation terms for energy or colloquial tone.
- **Separate text surfaces.** Synchronized captions use the same approved words as narration, with line wrapping rather than a second shortened script. Keep verb phrases, negation and number/unit relationships intact when wrapping; wrapping, caption-card timing and spoken boundaries require separate checks. Prefer short auxiliary labels, using four words or fewer as an editing reference rather than a hard gate; preserve necessary meaning and check actual readability against size and screen time. Labels describe the current action/state/selling-point relationship, not generic method names. The word-count reference does not apply to captions, source burned-in text or product proper names. Labels need their own evidence and correct appearance time; they cannot add promises or a purchase route absent from the verified meaning.
- **Resolve relevant source uncertainty.** Garbled ASR is not a verbatim quote. Separate operator-supplied intent from independently checked source words; a faithful paraphrase need not use the identical verb, but cannot invent an exact action/route. When uncertain source wording or a purchase path affects the line, verify the source speech first. Respect any task-specific pre-synthesis listening requirement even if copy is generalized; do not claim a documented check is an automatic editor gate.
- **Keep the two CTAs distinct.** Explain the source creator's consumer purchase invitation as part of the original video's method, rather than instructing breakdown viewers to buy. Our creator CTA depends on stage: new contacts need the product, confirmed benefits and available filming support linked to contact; existing partners need confidence to film in their own style. No invented samples, deadlines, scarcity, trend windows or guaranteed earnings.
- **Achievement openings may ask a question or make a supported comparison.** Plain performance reporting is valid when the task has no required comparison. For an explicitly requested same-product performance question, preserve the operator's verbatim wording in the existing brief's structured opening comparison criterion. The panel freezes its own established opening requirement at intake. Follow the active requirement in the Malay narration and its synchronized captions. Register factual comparison premises and their sources, including claims that many creators sell the product; a question does not remove that evidence requirement. Do not imply other videos performed poorly or that the breakdown proves why sales happened. Invite creators to see how the source creator filmed or presented the product. Use the current delivery review for changed openings; prior approval does not cover revised wording or review criteria.
- **Use actual voice and picture checks.** Before synthesis, review intent, required conditions, evidence, copy, caption/label meaning and planned budget together. After authorized synthesis, measure actual speech and pauses and inspect the corresponding picture. A longer rewrite does not inherit old slots. Shorten without dropping key information, or identify authorized local timing changes. Use the picture task above to check extra time; avoid rushing speech or using picture changes simply to fill silence. Native review, actual listening, visual review and technical checks remain distinct.
- **Review conservatively.** Separate necessary factual/coverage corrections, stylistic tradeoffs and judgments needing local/audio review. Preserve correct text; edited-line count is not failed-line count or proof that a new draft wins. Inspect the actual prompt/input before attributing failure to a model; supplied facts are not independent discoveries. Do not infer general model quality from one unequal first-draft-versus-revision comparison or add calls to hunt for a preferred answer. If comparing variants, use per-line anonymous choices, allow ties/both-needing-work, and label text-only judgments honestly; authorized audio comparisons use consistent voice/speed and picture conditions.

### Before drafting the narration

Codex owns the working draft. For an authorized second-model detail edit, give it the exact current line, the ambiguous span and the visual choice to preserve. Replace that span; keep the rest verbatim and the total word count at or below the original. Return the alternative through the usual editor selection and review.

For a fixed-window local audition, run `npm run clipmentor:fixed-read -- --picture <fixed-replay.mp4> --entry <voice start in seconds> --reference <representative Malay text file>` before dispatch. Pass its word ceiling to either writer. For a detail edit also pass `--original <current text file> --span "<editable phrase>"`. Use the same arguments with `--candidate <returned whole line> --out <new-replay.mp4>` to export the replay only when the actual take fits. Keep the preset picture window and normal voice rate. Production delivery uses the actual selected voice and its measured audio.

Start revisions from the saved wording for the affected group. Bring any edit the operator has chosen into the current candidate and read back its Malay, same-word captions, Chinese meaning and picture plan together. A discussion note or an offline draft alone will not carry wording into the next author run. Preserve unrelated approved wording and keep the applicable review tied to the changed candidate.

When the host supplies the v1 blueprint quality contract, separate the filming choice in `teaching_selection.decision` from its immediate payoff in `first_glance`. Register the source creator’s choice in 20 Chinese characters or fewer. Keep the breakdown editor’s replay, overview and labels in the picture plan. For each line, choose the replay window and the insight together: what is already visible there, and what choice will the spoken words help a creator understand? Record what viewers lose in `omission_loss`. Use the current source to derive each answer. Examples teach a reasoning method; their wording, products, group count and windows carry no authority. A source-specific editor declaration can fix coverage without supplying the new words or cut points.

Use the approved baseline to answer two plain questions for each group. What could a creator do differently in their next shoot? What does that choice immediately let the viewer notice, understand or want to find out? Write one plain sentence covering both in the fact card. For a legacy narrationBrief, save the combined sentence in the unit's teaching_selection.first_glance during analysis. If the unit teaches the original hook, put its exact curiosity question and its primary point ID in hook_curiosity {point_id, question}. Resolve an unclear choice or effect in the plan before polishing copy. When the group teaches a source hook alongside another filming choice, note the hook and explanation separately. The hook gives the viewer a concrete reason to keep watching, grounded in the source. The explanation states what the filming choice helps the buyer understand. Keep the source observation, its evidence ID and window, and its claim limits together. Keep the planned replay and available speaking time separate. A freeze frame, split screen or annotation added for the breakdown describes how to show the evidence. Describe it as an original filming choice only when the source actually used it. Claims about timing or continuity need observation across the relevant boundary.

Draft from the moment in the shot that a Malaysian creator would point out to another creator. Use the narration perspective specified by the current task. Write in Malay, then translate what the line actually says. Name the filming detail that changes what someone would shoot and the exact effect it makes possible. For a fit demonstration, keeping the latch and its slot in the same shot can show where the latch goes. “Makes it easier to see” leaves that teaching out. Keep words like “in the same shot” when they carry the decision. The heading can name the choice in plain language and carry its effect when both fit naturally. Use examples for the relationship they explain, register or cadence. Current footage and task facts supply the evidence.

When the lesson relies on a particular relationship, name that relationship in the spoken Malay. A concrete line gives the reader the actual words to check. Choose phrasing suited to this material and look at the first frame of the planned replay alongside the line. Can the viewer see the named objects or their relationship at that point? Comparing the entry with a nearby alternative can help when a hand, crop or transition hides the useful detail. Use a paired-frame choice when the tool offers one.

Write the shortest version that makes the choice and its payoff clear. Check this version before splitting it across replay slots. A sequence such as “first this, then that” belongs in the shot plan unless the order itself explains the lesson. Write from the saved choice and first-glance payoff. When a review identifies a gap, ask whether that saved choice and payoff are already in the Malay line. Replace a weak clause with the missing link. An optional review detail does not change the brief. A new explanation block is useful only if the existing line and picture cannot carry it.

Use examples to practice that edit. For a finish-reveal hook, “Macam mana dia buat?” asks about technique. If the source sets up a product reveal, “Dia mula dengan hasil dan reaksi. Terus nak tahu dia guna apa.” leads into the product shot. For a numbered comparison, “Senang nak banding” leaves the role of the numbers vague. “Dua warna, dua kod, satu syot. Pembeli terus tahu warna mana ikut kod mana.” spells out the payoff. For a long demonstration, a list of locations can go on screen. The voice can say which shots earn their time, such as the short shots that keep both the tool and its target in view. Use the Malay examples as phrasing options when they fit the current evidence. A clear editorial example still needs listening and timing checks.

Check the effect against the closest ordinary shooting choice. Ask what the viewer would have to guess, match across shots or wait to find out if that detail were missing. Use the answer to write the positive relationship the source actually shows. Leave an unobserved alternative in the planning notes. Let the picture carry details the viewer can already identify. When the source cuts between an action and its result, describe the evidence available after the cut so the creator can still learn which shot to add.

For a how-to sequence, compare the moving example with its clearest still. If the still loses a useful relationship, use one observed example to explain what to keep filming and what it helps the buyer follow. For instance, a still can locate a contact point, while the clip shows where the tool comes from and what happens after it touches. Keep the actions that make this relationship understandable. Shorten repeated location names or let supporting shots carry them. If the still already answers the question, it can stand on its own.

Read the draft as a speaking turn with the picture. Mark where the speaker would pause and which word should carry the emphasis. Rewrite the clause if the sentence needs to rush, reintroduces an object already clear in the shot, or repeats the same explanatory cadence across groups. Use a short reference when the object is visible and unambiguous at that moment. Name it when the reference would be unclear. Distinguish the buyer (`pembeli`) from the creator learning the method (`kreator`). A project glossary can record a phrase in context, the meaning it must preserve and whether a local speaker has heard it. Word choices depend on that context. Offer multiple phrasings when the angle, emphasis or use of picture changes in a way an editor can judge.

Keep as positive writing samples the phrases the editor explicitly chose, with the reason that each phrase works. Limit an endorsed excerpt to the job it actually does. For a rejected excerpt, name the wording and the missing or unsupported meaning. Before a comparison rewrite, the author can note where the current copy sets up curiosity and where it states the teaching conclusion. Keep that note in the writing record. Judgment of the resulting copy stays with the editor and the existing review.

Read the spoken copy by itself before delivery. Point to the words that say what she chose to do and what a viewer immediately gets from it. When two shots carry different parts of a decision, name what each adds. A heading or Chinese gist that supplies a missing link is a reason to revisit the Malay line. An editor may use the Chinese gist to judge the filming choice and its payoff and leave an opinion where a change is needed. In the existing handoff, record which words teach the decision and which source windows support them. Compare accurate drafts on how quickly a creator can grasp the choice and its effect. Check factual scope and rough picture capacity separately. A rough read close to the available time needs listening and alignment. Let an actual local-language listener judge the cadence. If reviewers disagree on unchanged wording, compare the submitted evidence and cited baseline criterion against the footage. Another group can change the whole-film request. Keep requests for extra detail as suggestions until they become agreed requirements.

### Narration necessity and transition checks

Use these **four questions** for both writing self-check and review. Judge each line in its group and cite the actual wording or visible relationship in the existing record; do not introduce another scorecard or require every sentence to repeat the whole argument.

| Question | What must be established |
| --- | --- |
| **Worth saying?** | What teaching meaning, necessary filming condition, attention cue or essential handoff would be lost without this line? A visible action is neither automatically redundant nor sufficient justification for narration. |
| **Directly teaches the method?** | Can the creator understand the learnable filming relationship and its relevance to this product from the delivered copy and picture, without the author's explanation or an improved Chinese paraphrase? |
| **Sounds natural?** | Does the localized line sound like a person explaining rather than a shot log, thesis or literal translation, while preserving necessary objects, stages, proximity and comparison conditions? |
| **Supported by evidence?** | What do the visible action, source speech and operator input each establish? Keep observation, source claim and interpretation distinct; unknown scent quality, washing completion, satisfaction or efficacy cannot become facts. |

Keep the answers distinct. A missing core teaching relationship/condition, factual overreach or expression that obstructs understanding is a **required fix**. Clear, accurate copy that could merely sound more direct/smooth gets an **optional suggestion**, not automatic rejection. Evidence/language uncertainty affecting the current conclusion is **unresolved**, not safe/pass. Explain the specific gap instead of failing a label such as "slightly stiff". Reuse `narration_checks` for necessity/naturalness, existing point-level teaching/evidence judgments and `findings` for required fixes/suggestions/unknowns; the same receipt's `group_checks` records planned L1/L2 as defined above, without another review call. Four-question text review does not establish measured speech duration, subtitle readability or picture capacity.

The existing required `source_breakdown.points[].teaching_question` carries the concrete learning goal and review question; do not add a second goal ledger. State what a creator should learn about this product's expression, not only how to avoid an unsupported claim. Missing goals/evidence return as gaps, never an automatic removal of selected points.

For **every role**, review each proposed line within its group: what teaching meaning, necessary filming condition, attention cue or essential handoff would be lost without it? Supporting/auxiliary roles do not exempt narration from this check. A later value sentence does not automatically justify a long action inventory; a visible action is not automatically redundant. No fixed seconds, value ratios, mandatory value-first order or word blacklists. Check speakability in the actual localized sentence as well as its faithful Chinese meaning. Uncertainty about intent/effect restricts claims, not all interpretation. Return deficits without supplying a rewrite; do not silently drop baseline points.

Separate **point retention** from **independent narration necessity**. `must_explain` keeps a selected point accounted for; it does not require a separate spoken line for that point. Assess the whole unit's coverage first, then the target line's contribution. If the line is unnecessary or unresolved, return the affected point to the planner for a recorded merge or picture/label treatment; the reviewer does not silently remove a point or change its coverage. A safety-only teaching question needs a learning-goal correction, not another safe paraphrase.

The host supplies per-line `omission_views`; use the [copy-review response contract](review-boundaries.md#copy-review-request) to evaluate what meaning remains after removing that narration and its caption copies, while retaining independent labels/pictures. The response must account for every line; complete answers do not prove their semantic judgments true.

Before locking, review goal, evidence, necessity, efficiency and natural expression together. After picture allocation and real-audio calibration, inspect the **whole transition window**, including source/explanation framing and pauses. A pause need not create another shot. If picture changes alone cannot carry the approved meaning, return to the writer and reopen affected approval; do not force a locked line into arbitrary footage. Reuse one review record and unaffected evidence; neither checkpoint mandates another model call.

For actual manifests, export QA, continuous preview review and saved-result recovery, load [preview and export evidence](review-boundaries.md#preview-and-export-evidence). These mechanisms inspect their stated scope; they do not authorize more calls or certify a film.

Use the [drafting handoff](#before-drafting-the-narration) to carry the buying concern, learning outcome and necessary filming conditions into the localized copy. Keep existing unit/point/line links and budget provenance, with synchronized captions and separately evidenced short labels. A copy-revision task may replace candidate wording within its authorized scope.

Supplied examples and fluency judgments are candidates, not native approval or synthesis/export authorization. Model routing and specific sample sentences/durations are task decisions, not permanent writing rules. New guidance does not authorize regenerating approved audio, changing `Video asal` styling or adding effects.

Before returning a candidate, read only the proposed narration, captions/labels and stated picture plan as the creator would receive them. In the existing review record, identify the concrete method and product-related understanding actually communicated, citing the words or visible relationship that convey it. Then compare that understanding with the required meaning and filming conditions. Do not fill a gap with the author's internal explanation or evidence IDs. A shorter sentence that still only names an analytical category has not resolved the problem. Return specific failed meanings to the writer without supplying replacement lines; preserve wording that already works. This is a writing/review step, not a new mandatory model call, fixed sentence formula or automated semantic gate.

## Handoff and revision

For an isolated sentence or replay-window issue, read the whole saved group for context. The local edit tools can carry forward its decision, sequence, evidence, other lines and any unaffected review. When the tool offers registered choices for an asset, frame or quote, use that selection instead of re-entering an identity or repeating a confirmed declaration as evidence.

For a local copy repair, use the existing handoff/review record to state **changed issue / required invariants / evidence and unmeasured limits**. Check the new line against both the defect and the invariants, including its captions, Chinese meaning and picture role. Adding a purpose clause does not fix a line if it becomes a filming command; replacing a facial-expression point with mere face re-entry loses the task even if it sounds simpler. Natural wording may group nonessential details, but must retain the selected expression and its learnable role. These are failure patterns, not mandatory sample sentences or word bans. Preserve unaffected wording, reuse valid evidence and do not start another review, synthesis or render by default. Text repair is not measured timing or production approval.

At handoff bind the current project/sequence, blueprint revision, media and editable item IDs, point checklist, changed dispositions and unit states. Read current state before applying; never overwrite manual edits from an old snapshot. Record checks/uncertainties without invented quality scores. Inherited decisions carry reasons/evidence/premises; changed premises reopen them. Copy approval proves neither coverage nor authorized removal. Report missing baseline or pending substantive changes before locking production.

For a specified visual acceptance check, preserve the operator's exact words in the existing brief's `doneCriteria`, beside the frozen reference file and second and a question the picture could answer with “no”. Keep the author's plan separate. Record an unresolved mapping when the plan cannot represent the requirement. Compare the reference with the composed planning frame for copy review and with the actual export for final review.

Before a local repair and again after saved readback, check the current project's original brief and later explicit changes against the whole plan. Check claims across narration, captions, overlays and imported images. A previous project's composition can inform layout. This project's evidence must support performance attribution and comparisons, and its own brief determines the audience and attachments. Record unresolved mismatches even outside the requested edit.

Use the latest explicit operator confirmation when a business fact changes. Rootify's uploaded performance-image slot is supplied as evidence for the accompanying original video; keep dates absent from the image unknown. Preserve the requested curiosity hook while checking its wording and factual scope. Use the supplied CTA as the intended delivery material, with proportional fitting; replacing it with a newly designed card requires a specific request. Visual references remain comparison-only. Deliver the interactive production page with its feedback and production controls; a static board link is supplementary.

For existing approved work, resolve the requested change against these actual item IDs, read back the new properties and compare unaffected items. Run only checks relevant to the changed portion and its dependencies, retaining the full project's known unresolved checks.

After saving a candidate and before independent review, use the on-demand [blueprint author self-check](blueprint-self-check.md): local advisory lint, then one authorized fresh-context author pass; keep its record outside independent review input.
