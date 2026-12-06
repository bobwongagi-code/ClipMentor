import type {ProductionTask} from './production-types';
import {usesReplayEditing,requiresTeachingLine,usesCreatorRubric,usesBoundTeachingWindows,usesThreeTeachingLayers} from './production-generation';
import {isPanelBlueprintDraft,usesListenerBrief} from './production-stage-policy';
import type {productionReferenceSelection} from './production-references';
import {firstCopyLesson,type firstCopyAuthor} from './production-first-copy';
import {newContactNarrationPurpose} from '../../src/clipmentor/delivery-sections';
import type {ProjectDoc} from '../../src/editor/types';
import {frozenTeachingTopics,approvedSourcePictures,sourceClosingPolicy,sourceTeachingAdvice} from './production-source-policy';
import {productionReviewRequirements} from './production-task';
import {teachingReferenceInputs,boundVisualCriteria} from './visual-done-criteria';
import type {productionLocalSpeech} from './production-local-speech';
import {spokenTeachingView} from './source-viewer-lesson';
import {isBoundCanvasReflow} from './stage-audio-edit-export';
import {assertProductionCanvas} from './production-format';
import {currentExecutionPreparation} from './execution-view';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {productionAuthorCriteria,productionOpeningComparison} from './production-opening-policy';
import {openingSpokenMetrics} from '../../src/clipmentor/opening-spoken-metrics';
import {teachingSourceEvidence,teachingVisualWindows,hasCurrentTeachingSource} from '../../src/clipmentor/teaching-source-evidence';
import {writingSourceSegments,productionEvidenceInspection} from './production-source-evidence';
import {creatorNarrationRelationships,creatorAuthorInstruction} from './production-creator-quality';
import {productionRepairRecord} from './production-repair-state';
import {stageCuePalette} from '../../src/clipmentor/blueprint-picture-notices';
import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';
import {teachingLayerQuestions,groupTeachingLayers} from '../../src/clipmentor/teaching-layers';
import {firstGlanceWritingUnits,primarySpokenPoints,spokenRegistrationGaps,comparisonSelectionReview} from '../../src/clipmentor/teaching-selection';
import {visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {openingPerformanceHeadlines,openingMaxLineCharacters} from '../../src/clipmentor/delivery-bindings';
import {inheritedEndingWords} from './production-ending-copy';
import {panelEndingEvidence,partnerStoryboardRequired,panelPartnerPicture,panelStoryboardAsset} from './production-panel-delivery';
import {currentCreatorDocument} from './creator-storyboard-document';
import {storyboardRowFrameInstruction} from './production-storyboard-rows';
import {productionBlueprintReadiness} from './production-readiness';
import {visualDoneCriteria} from '../../shared/clipmentor-handoff';

export function shotSelectionCopy(task:ProductionTask){
 if(task.input.blueprintGeneration?.spokenReview==='three-layers-v5')return '角度或先后决定了看不看得懂时，要让人听得出来。定帧只说明当下可见的构图。';
 const perspective=task.input.blueprintGeneration?.spokenReview==='three-layers-v4'
  ?'选镜理由留在画面安排；口播直接指出回看时值得留意的细节。'
  :'用第三人称讲她选了什么镜头，买家借此看清什么。';
 return perspective+'多段示范要讲短镜头按什么选；结果只由定帧支持时讲保留这个角度的条件，动作过程要有连续画面支持。';
}

export function spokenWritingDirection(task:ProductionTask,pictureOnly:boolean,targets?:readonly {action:string}[]){
 const rule=task.input.blueprintGeneration?.spokenReview;
 if(task.stage!=='blueprint'||(rule!=='three-layers-v3'&&!usesReplayEditing(rule))||pictureOnly)return '';
 if(targets&&!targets.some(target=>target.action==='set_copy_candidate'))return '';
 if(rule==='three-layers-v5')return ' 对照本组教学问题和同一时刻的原片，一起选这句值得说的判断和能让人看懂它的画面。有 hook_curiosity 的组，让人听懂这个细节为什么紧接在这里、买家由此会对什么产生疑问。画面里的商品说法只按原片归属，限定放在容易听成事实的那一句。用法示范要讲清达人怎样让观众学会一个可跟做的动作。只有本组确实教选镜时，才把按什么挑写进口播。';
 if(rule==='three-layers-v4')return ' 跟一位达人一起看本组回放。先让画面交代动作，开口只点她可能漏看的参照、差别或归属。逐句试着拿掉：如果她仍会看向同一处、作同一个判断，就删去或用发现替换重复的半句，删后再听：她还知道为什么看这里吗？若本组选题包含买家的疑问，检查的用途要听得出，原片没有证实的结果仍留未知。若拿掉会认错对象、错过先后或误会是谁在说，保留必要的指路和顺序。选镜理由写进画面安排，马来语和中文大意都说观众此刻需要听的话。';
 return ' 达人正和你一起看这段回放。她自己看这段最容易错过什么？把那个发现直接用马来语说给她听。可以从疑问、反应或一个不起眼的细节说起，按这一组的素材选讲法。分镜表已经交代先拍什么、再拍什么；只把听懂这个发现所需的动作、顺序和选镜条件说出口。把本轮可改的讲解连起来读，若都像在念分镜，把多余的动作叙述换成这组真正值得回看的那一点。';
}

const blueprintWritingGoal=(task:ProductionTask)=>'成绩与学习过渡缺资料时明确记录原因，不静默删掉；按完整话意和动作决定看一组讲一组或其他组织，不固定四组。按 planning.md 的 Before drafting the narration 从本组事实与回看安排起稿。'+(task.input.blueprintGeneration?.spokenReview==='three-layers-v5'
 ?'口播陪达人看眼前的原片，指出什么值得看以及缘由。下一条怎么拍，由听的人用自己的话复述。本片的时码、切点和短标写进画面计划。'
 :'对有口播的主讲，只读实际马来语，达人就能听出原作者的拍摄选择，以及观众当场得到的具体信息或想弄清的问题。')+shotSelectionCopy(task)+'原消费者促单与达人阶段邀请分开。每组用既有unit表达原声与解释，必要条件、画面承担、回看进出和视觉继承明确。未配音仅填语义锚点，不编实测秒数；先检查最终审核投影。不得自签审核或剪辑。';

export function firstCopySystemInstruction(task:ProductionTask, writeDelivery=true){
 const rule=task.input.blueprintGeneration?.spokenReview;
 // Only previously admitted contracts use the legacy direction. Future editions start with listener copy.
 const legacy=rule===undefined||rule==='blind-v1'||rule==='three-layers-v1'||rule==='three-layers-v2'
  ||rule==='three-layers-v3'||rule==='three-layers-v4';
 const direction=legacy?'按 narrationBrief 本组的拍摄选择写口播。':'按本组回放写达人实际听到的话。你和一位有带货经验的同行看到这里，此刻你会提醒她什么，让她的粉丝看清自己关心的结果？把执行镜头的说明放进画面安排。';
 const spokenFocus=task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1'
  ?'编辑选这段的理由留在画面计划。压短时分别问：拿掉这句，买家还知道怎么用或怎么判断吗？达人还知道怎样把它示范清楚吗？哪一问会丢，就把原片里起作用的参照、区别或先后贴着动作讲。两问用来取舍，不必各写一句。'
  :'口播讲本组选定的教学用途。用法示范讲达人怎样让自己的观众看懂产品怎么用，有一个动作能照着试。';
 const teaching=usesListenerBrief(task)
  ?'主讲口播回应本点的 teachingQuestion。登记了逐处示范时，各部位由我们的画面、短标和总览负责辨认。'+spokenFocus+'要求达人另拍、补拍或重录须有本句原片窗内的同动作依据。需要称呼买家时用 pembeli。question 是买家疑问，问题中的前提和结论都须有画面或原话支持。'
  :'';
 const storyboard=usesListenerBrief(task)&&task.input.blueprintGeneration?.claimReview
  ?'先用本组买家疑问读原声和备选窗，把口播与画面放在同一组里取舍。现窗不足以分清先后时，回看相邻的已登记窗口；只换镜头仍要教会同一个决定。证据改变了达人要学的决定时，说明原因，交回选题修订。'
  :'';
 const lineChoice=requiresTeachingLine(task.input)?'本组有多行承载主讲点时，选出真正讲教学决定的一行；唯一合格行由宿主绑定。':'';
 return direction+teaching+storyboard+lineChoice+'按 revise_clipmentor_analysis 当前工具说明逐组保存首稿。证据和画面从 firstCopyGroups 选择。本组只登记一个可用原声窗时，可只交讲解画面，宿主会在前面接上原声。有多个原声窗时，从 original_playback_choices 按登记顺序安排原声，讲解阶段选 explanation。顺接组在最后一段原声后可选 after_original_choices；交错播放或连续讲解时，查看上一窗可从 next_explanation_choices 选下一段讲解。画面要承担口播的判断时，先用 view_asset_frames 的 group 和 window_choice 看该窗实际入点。细节窗从主窗对应的 detail_choices 里选。口播和画面按实际播放顺序安排。'
  +(writeDelivery?'片头铺底从第一组标为 opening_underlay 的窗口选择，交付段按所附交付要求登记。':'');
}

export function authorStageGoal(task:ProductionTask){
 return task.stage==='blueprint'?goals.blueprint+blueprintWritingGoal(task):goals[task.stage as keyof typeof goals];
}

export const firstCopyGoal=(task:ProductionTask)=>'回读现行选题与口播，沿用已核验的组和顺序。按当前首稿工具选择组、证据与画面窗，逐组保存口播和逐句画面。'+(usesListenerBrief(task)?'':blueprintWritingGoal(task));

const goals={
 analysis:'完整观察原片，理解商品购买理由及结构，登记证据、重点与蓝图基线。登记完整分析基线供下阶段连续视听；抽帧只证明可见画面。读取当前项目中的商品图和销量截图。不能听清的留未知。用 source_breakdown 回读登记。人审版由后续蓝图阶段处理。不得配音或剪辑。',
 blueprint:'先回读已保存的 source_breakdown 和 current_copy。逐个保留组用 revise_clipmentor_analysis 的 set_copy_candidate 一次登记马来语口播、同文字幕、中文与画面计划；首稿在 record 内写 source_candidate_id:null，已有稿用现行 ID。两种情况都给新的 script_candidate_ 和 picture_plan_ ID，不用 revise 手写指针。全部保留组登记后再用 observe_clipmentor_source_video 补核关键原声和动作，需要时局部修订。',
 audio:'只处理已审现行稿。先找同文、同音色现有音频；仅合成缺少的句子，保留实测声长及来源。按整组核承载，缺素材或需改稿时说明冲突，不赶读、慢放、循环或长定格凑时长。',
 edit:'按当前已审蓝图和真实音频执行。edit_item 的 adds 用于从真实素材创建尚不存在的实例；fixed_native_edits 只是已有实例的差异补丁，空数组不代表禁止创建。空时间线应按已审阶段顺序创建；输出帧位由实测音频长度及有效词级锚点落实，不能把无绝对摆放位置误判成没有音频锚点，不得把估算当实测。在已审源窗内按正式音轨排剪：短缺可在证据清楚处定格并突出所讲对象；长演示可选代表片段，保留判断所需的先后和连续动作。按触发短语切标注。若选段始终撑不起教学主张，指出具体句和缺失的证据。读取 current_copy 的 summary/candidate/picture_plan 必须带实际 unitId。按已审逐句 evidence_source_ranges 落回看，每个所讲重点都要用到自己的证据；context_source_ranges 只补充。短标跟随本组约定的原声、回看或讲解句。完成原生实例组装后回读；宿主根据真实音频实例、原声播放和已审逐句选材核对实际摆放，不要求执行者改写蓝图或补production_rows，不自行调用revise_clipmentor_analysis登记。原声实例保留正常声音，讲解回看视频静音；源片参照图用save_clipmentor_source_frame保留来源，不用无关素材。保留教学重点和必要拍法，让原片和讲解一眼可分，字幕清楚且不盖住正在讲的画面。源片对象、阶段与讲解意群对应。用实际合成帧自查，保存后停止，不自行导出。'
};

/** Author examples are loaded only while forming the teaching plan, never as
 * independent-review answers or repeated instructions for audio/edit stages. */
export const exemplarReference='references/reproduction-lessons.md';

export function referenceAuthorFields(referenceSelection:ReturnType<typeof productionReferenceSelection>|undefined,includeDeclaration:boolean){
 return referenceSelection?{
    assetChoices:referenceSelection.assetChoices(),
    ...(includeDeclaration?{readOnlyUploadFacts:referenceSelection.readOnlyUploadFacts()}:{}),
    referenceInstructions:'引用素材、证据、帧、观察和来源时，只选当前登记清单的数字 selection。用 read_clipmentor_references 按 kind 查询或翻页。填证据的 source_ids 时，查询 kind:"source" 并用 evidenceKind 选本条证据的类型。此规则覆盖技能示例中的字符串 ID。布局、拆解、逐句画面等嵌套字段也传编号，代码会写回完整 ID。visible_action 的 supporting_evidence_ids 和整份 Storyboard 的 source_frames 选择 frame，其他支持证据选 evidence。新证据省略 evidence_id，由工具登记；登记后再选择引用。收到 referenceRetry 时保留同一操作的其余参数，按候选补调一次。'}:{};
}

// Build the first writer's complete instructions and user material once, including the audience paragraph.
export async function productionFirstCopyRequest<T extends object>(task:ProductionTask,material:T,choices:ReturnType<typeof firstCopyAuthor>['choices'],
 load:(file:string)=>Promise<string>,selection:ReturnType<typeof productionReferenceSelection>|undefined,
 delivery:Awaited<ReturnType<typeof productionAuthorTaskData>>['deliveryRequirements'],sourceVisualGuidance='',legacyGuidance?:string){
 const guidance=legacyGuidance??(await load('references/planning.md')).match(/^## Malay narration and on-screen microcopy\s*\n([^\n]+)/m)?.[1]?.trim();
 if(!guidance)throw Error('first_copy_audience_guidance_missing');
 const visualOnlyGroups=choices.filter(group=>group.spokenRole==='visual_only');
 const input={...material,...referenceAuthorFields(selection,false),firstCopyGroups:choices.filter(group=>group.spokenRole!=='visual_only'),
   ...(visualOnlyGroups.length?{visualOnlyGroups}:{}),
   ...(delivery?{deliveryRequirements:{...delivery,
    instructions:'片头用同款成绩提问引出拍法。已有正式成绩图与证据时，成绩标题按确认项分行，图作前景、本片原片压暗铺底。无确认成绩时不报数字，用原片铺底和学习提问。新建联选已上传 CTA 原图和对应证据，整图等比显示。'+newContactNarrationPurpose+'已合作选本片的商品与 Storyboard 同屏图及对应证据，另附同一份 PDF。邀请收到产品后按自己的风格拍摄，保持海报和素材支持的事实边界。需要时先保存 Storyboard，再用交付段菜单登记。'}}:{})};
 const roleInstructions=choices.some(group=>group.spokenRole==='main')
   ?' 整片围绕标为 main 的选题。bridge 只用一句交代该处与主讲的承接。visualOnlyGroups 由宿主保存画面，供核对播放承接。'
   :'';
 const instructions=guidance+'\n'+firstCopySystemInstruction(task,!!delivery)+roleInstructions+sourceVisualGuidance+' 按已核选题完成本轮口播和画面，保存后回读各组现行稿。只使用可用工具，不自行换服务、送审或批准。'+spokenWritingDirection(task,false);
 return {input,instructions,message:{role:'user' as const,content:JSON.stringify(input)}};
}

export async function loadProductionAuthorGuidance(stage:ProductionTask['stage'],load:(file:string)=>Promise<string>,
 onRead?:(file:string,body:string)=>void,creatorQuality=false){
 if(!['analysis','blueprint','audio','edit'].includes(stage))throw new Error('author_guidance_stage_not_authoring');
 const files=['SKILL.md','references/planning.md'];
 if(!creatorQuality&&(stage==='analysis'||stage==='blueprint'))files.push(exemplarReference);
 return (await Promise.all(files.map(async file=>{
  const body=await load(file);
  if(typeof body!=='string'||!body.trim())throw new Error(`author_guidance_empty:${file}`);
  onRead?.(file,body);
  return body;
 }))).join('\n');
}

export function creatorConfirmedDecisions(doc:ProjectDoc,task:ProductionTask){
 const topics=frozenTeachingTopics(doc,task);
 return topics&&'guidance' in topics?topics.guidance.flatMap(item=>item.confirmedDecisionId?[item.confirmedDecisionId]:[]):[];
}

export async function productionAuthorTaskData(task:ProductionTask,doc:ProjectDoc,checked?:{
 policy:Awaited<ReturnType<typeof productionReviewRequirements>>;references:Awaited<ReturnType<typeof teachingReferenceInputs>>;
 firstCopy?:boolean;
 storyboardRows?:boolean;
 localSpeech?:Awaited<ReturnType<typeof productionLocalSpeech>>;
}){
 const spoken=task.stage==='blueprint'?spokenTeachingView(doc,task):undefined;
 if(spoken)doc=spoken.doc;
 if(task.input.panelDelivery&&!isBoundCanvasReflow(task,doc))assertProductionCanvas(doc);
 const policy=checked?checked.policy:await productionReviewRequirements(task.projectId);
 const goal=checked?.firstCopy?firstCopyGoal(task):authorStageGoal(task);if(!goal)throw new Error('production_stage_not_authoring');
 const prepared=['audio','edit'].includes(task.stage)?await currentExecutionPreparation(doc,task.input.voice):null;
 const references=['analysis','blueprint'].includes(task.stage)
  ?checked?.references??await teachingReferenceInputs(doc,boundVisualCriteria(policy),{resolve:resolveUploadFile,hash:sha256File}):[];
 const frozenTopics=['analysis','blueprint'].includes(task.stage)?frozenTeachingTopics(doc,task):undefined;
 const doneCriteria=productionAuthorCriteria(task,policy,doc);
 const openingResults=productionOpeningComparison(task,policy,doc)?.results;
 const openingSpeech=openingResults&&openingSpokenMetrics(openingResults);
 const creatorRubric=usesCreatorRubric(task.input);
 const phaseOwnedRevisits=task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1';
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 const {creatorReference:_registeredCopy,...deliveryBindings}=task.input.panelDelivery??{};
 const writingReference=task.stage==='blueprint'&&task.input.panelDelivery?.firstGlanceWriting?approvedSourcePictures(doc,task):undefined;
 const spokenRule=task.input.blueprintGeneration?.spokenReview;
 const currentVisualDraft=task.stage==='blueprint'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
 const listenerBrief=usesListenerBrief(task);
 const analysis=doc.clipMentorAnalysis;
 const teachingEvidence=usesBoundTeachingWindows(spokenRule)&&analysis&&['blueprint','analysis'].includes(task.stage)
  ?teachingSourceEvidence(analysis):undefined;
 const visualWindows=analysis&&teachingEvidence?teachingVisualWindows(analysis,teachingEvidence):undefined;
 const sources=listenerBrief&&analysis&&teachingEvidence&&task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1'
  &&hasCurrentTeachingSource(doc,task.input.sourceAssetId)?writingSourceSegments(analysis,teachingEvidence):undefined;
 const relationships=task.stage==='blueprint'?creatorNarrationRelationships(frozenTopics&&'guidance' in frozenTopics?frozenTopics.guidance:undefined):undefined;
 const {teaching_repair_scope:_hostRepairScope,...repairContext}=task.repairContext?productionRepairRecord(task.repairContext):{};
 const localSpeech=checked?.localSpeech;
 const data={
   ...(localSpeech?{localSpeech:{...localSpeech,...(localSpeech.status==='machine_transcript_candidate'?{
    source_id:`local-asr:${localSpeech.source_hash}`,instruction:'宿主已登记这条听写来源。仅将看得清、听写与上下文都支持的原话列为候选，source_ids 填此 source_id；不要把机器听写标为人工听审或用户确认。',
   }:{})}}:{}),
  ...(isPanelBlueprintDraft(task)?{objective:policy?.brief.objective??null}:{}),
  evidenceInspection:productionEvidenceInspection(doc,task),task:task.input.brief,stage:task.stage,goal,feedback:task.stage==='blueprint'?task.blueprintFeedback??task.feedback??null:task.feedback??null,
  repairContext:repairContext.repair?{repair:repairContext.repair,revision:repairContext.revision,final_feedback:repairContext.final_feedback??null}:task.repairContext?repairContext:null,
  ...(phaseOwnedRevisits&&['analysis','blueprint'].includes(task.stage)?{revisitPlanning:checked?.firstCopy
   ?'沿用本组已登记的回看目的，按实际播放顺序选画面窗。宿主从保存顺序派生回跳切点。'
   :'每组在 units[].revisit_purpose 用一句话写明观众回去看什么以及为什么值得看。无计划回跳时填 null。原片与讲解段落列表是候选证据，写稿时按实际播放顺序排 phases，宿主据此派生回跳切点。选定的原声窗须落在已登记的原片证据内，可以只播其中一部分。'}
   :!phaseOwnedRevisits&&task.stage==='analysis'?{legacyRevisits:
    '需要登记回看时，revisits 每条用 {from_segment_id,to_segment_id,reason}，选择本组实际原声和讲解证据段。'}:{}),
  ...(task.stage==='analysis'&&task.input.blueprintGeneration?.analysisRegistration==='source-breakdown-v1'
   &&!doc.clipMentorAnalysis?.source_breakdown&&!doc.clipMentorAnalysis?.points.length&&!doc.clipMentorAnalysis?.blueprint.length
   ?{analysisRegistration:'先登记原片证据。首次用 set_source_breakdown 一次提交 segments、points、units，代码会生成教学发现和蓝图的兼容索引。append 只登记商品、原片证据和听写。teaching_basis.evidence_ids 选本点原片证据编号。teaching_basis.exemplar 填原则 ID，creator_quality.analogy.entry 填范例卡 ID。'}:{}),
  ...(task.input.panelDelivery&&(task.stage==='blueprint'||task.stage==='edit'&&!task.sharedProduction?.prepared
   &&!task.repairContext?.activeRepair?.final_feedback&&!isBoundCanvasReflow(task,doc))?{teachingPhasePalette:{original:stageCuePalette(undefined,'original'),explanation:stageCuePalette(undefined,'explanation')},teachingPresentation:task.stage==='blueprint'
   ?(phaseOwnedRevisits
    ?'证据窗保留为事实记录。示范压缩时在 phases 的 original 阶段写实际原声窗，由宿主同步。'
    :'证据窗保留为事实记录。需要压缩示范时用 original_playback:{mode:"selected_cuts",ranges,purpose} 登记实际原声选段，和 original 阶段保持一致。')
    +'选能讲清关系的展示顺序和大小：若细节看不清，先放大；若比较依赖同屏，先保留共同参照。读图停留交代看哪里、读出什么，按需要选择近景、标注或压缩口播。'
    +(creatorRubric?'阶段条和静帧按 creatorEditRubric 登记。':checked?.firstCopy
     ?'阶段样式由宿主应用，按工具说明填写每个阶段的提示。'
     :'用 viewer_stage_cues.layout 交接本片已认可的样式；选用贯通顶栏时填 placement:"top_strip"、可选 height_fraction。没指定颜色时用 teachingPhasePalette。')
   :'按已审原片选段和回看顺序执行。执行视图中 original_audio 为 can_mute 时可关掉不服务该组的原声。用近景、随口播出现的提示或局部放大交代读图重点。若口播逐处点名，切到被点名的部位或突出对应的格；只总结共同拍法时，用清楚的各处画面和短标举例，给总览单独的读图任务。大图与总览复用同一短标，标题、字幕和提示留出位置，保证画面主体不被盖住。仅在 viewer_stage_cues.layout 选 top_strip 时宿主应用贴顶通栏；其他版式照本片的配色和位置。用 view_timeline_frames 抽查原声切讲解、一个关键局部及总览或对照的进出点，在手机大小看字幕、焦点和留白，随后连实际配音听一次，逐词对位和听感未验时标明。'}:{}),
  ...(creatorRubric&&task.stage==='blueprint'?{creatorEditRubric:
   (checked?.firstCopy?'宿主应用顶部阶段条，按首稿工具说明提交阶段提示和讲解细节。'
    :'每组在 viewer_stage_cues.layout 用 placement:"top_strip"，省略色值即可用默认色。为定格在本句 context_source_ranges 登记源时点，purpose 对应本句的 labels 短标或对应中文标。')
   +'原片用标准蓝底白字，讲解用标准暖金底深棕字。短标指出实际要看的对象，阶段标题和同文字幕不作标注。'
   +(listenerBrief?'需要称呼买家时用 pembeli。':'用 pembeli 指买家。')
   +(usesReplayEditing(spokenRule)?'':'口播以简明第三人称解释取舍。')
   +(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
     ?'每组优先用一两句讲清拍法与效果，必要的说明可以保留。'
     :'每组不超过两句。')+'实配时长、画面覆盖及可读性沿用成片复核。'
  }:{}),
  ...(task.input.panelDelivery?.creatorQuality==='v1'&&['analysis','blueprint'].includes(task.stage)?{
   ...(listenerBrief&&(checked?.firstCopy||task.repairContext?.activeRepair?.teaching_repair_scope)&&doc.clipMentorAnalysis?.source_breakdown?.creator_quality?.balance
    ?{filmEmphasis:doc.clipMentorAnalysis.source_breakdown.creator_quality.balance}:{}),
   ...(!listenerBrief?{creatorQuality:creatorAuthorInstruction(doc,creatorConfirmedDecisions(doc,task),relationships,creatorRubric,usesThreeTeachingLayers(spokenRule))}:{}),
   creatorQualityFindings:task.repairContext?.diagnostics?.creator_quality_findings,
  }:{}),
  ...(task.stage==='blueprint'&&task.repairContext?.activeRepair?.narration_repair_findings?{narrationRepair:{
   findings:task.repairContext.activeRepair?.narration_repair_findings,
   instruction:'对照现行口播和独立审核，逐项修正列出的口播及其同文字幕，核对当句回看是否仍匹配。保留已核选题、未点名的教学组和片头片尾。版本号、标题和短标的改动不能代替口播修订。'} }:{}),
  ...(['analysis','blueprint'].includes(task.stage)?{teachingPurpose,sourceClosing:sourceClosingPolicy(frozenTopics,doc)}:{}),
  ...(task.input.panelDelivery?.firstGlanceWriting&&['analysis','blueprint'].includes(task.stage)?{narrationBrief:{
   ...(!listenerBrief&&usesThreeTeachingLayers(spokenRule)?{questions:teachingLayerQuestions}:{}),
   groups:firstGlanceWritingUnits(baseline,task.input.panelDelivery?.blueprintQuality==='v1')
    .filter(group=>!checked?.firstCopy||!visualOnlyTeachingUnit(baseline?.units.find(unit=>unit.unit_id===group.unit_id)))
    .map(group=>{
    const unit=baseline?.units.find(unit=>unit.unit_id===group.unit_id);
    if((!currentVisualDraft&&task.stage!=='analysis')||!unit)return group;
    const points=spoken?.primaryPoints(unit)??primarySpokenPoints(baseline!,unit);
    const confirmedDecision=unit.teaching_selection?.creator_quality?.confirmed_decision_id;
    const reference=writingReference?.groups.find(item=>item.confirmedDecisionId===confirmedDecision);
    const confirmedSpoken=[...new Set(reference?.phases.flatMap(phase=>phase.narration?[phase.narration.text]:[])??[])];
    if(listenerBrief){
     const {filming_choice,...listener}=group;
     const {differences,boundaries}=groupTeachingLayers(baseline!,unit,visualWindows,true);
     const requiredRelationship=confirmedDecision&&relationships?.get(confirmedDecision);
     const segmentIds=new Set([...unit.original_segment_ids,...unit.explanation_segment_ids]);
     const sourceSegments=sources&&Array.from(segmentIds).flatMap(id=>sources.get(id)??[]).sort((a,b)=>a.range[0]-b.range[0]);
     const registrationIssues=spokenRegistrationGaps(unit,points);
     const choice=filming_choice??unit.teaching_selection?.decision;
     const learnerDecision=checked?.firstCopy&&points.length ? unit.teaching_selection?.creator_quality?.next_decision : undefined;
     const pictureOwnsRecognition=!!(confirmedDecision && frozenTopics && 'reviewViews' in frozenTopics
      && frozenTopics.reviewViewsDecisionId===confirmedDecision && (frozenTopics.reviewViews?.length??0)>1);
     const scopedFirstCopy=checked?.firstCopy && task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1';
     const editorOwnsSelectionReason=pictureOwnsRecognition || scopedFirstCopy;
     const subject=firstCopyLesson(unit,points,requiredRelationship,confirmedSpoken,editorOwnsSelectionReason);
     // The spoken relationship and question are already in the brief. Only send distinct visual guidance alongside them.
     const firstGlance=scopedFirstCopy && listener.first_glance===requiredRelationship ? undefined : listener.first_glance;
     const distinctDecision=learnerDecision && !(scopedFirstCopy && points.some(point=>point.teaching_question===learnerDecision));
     return {...listener,...subject,first_glance:firstGlance,...(distinctDecision?{teachingDecision:learnerDecision}:{}),
      ...(registrationIssues.length?{registrationIssues}:{}),...(sourceSegments?{sourceSegments}:{}),
      picturePlan:{choice,...(editorOwnsSelectionReason?{omission_loss:unit.teaching_selection?.omission_loss}:{}),
       focus:unit.teaching_selection?.creator_quality?.still_focus,evidence:differences,boundaries}};
    }
    return {...group,...(usesThreeTeachingLayers(task.input.blueprintGeneration?.spokenReview)?{layers:groupTeachingLayers(baseline!,unit,visualWindows)}:{}),originalSale:points.map(point=>({buyerQuestion:point.buying_concern,productClaim:point.teaching_basis?.selling_point})),
     creatorLesson:{shotChoice:group.filming_choice,takeaway:group.first_glance,...(confirmedSpoken.length?{confirmedSpoken}:{}),
      evidence:points.map(point=>({method:point.teaching_basis?.method,whatItShows:point.teaching_basis?.connection,limit:point.teaching_basis?.claim_limit}))}};

   }),
   ...(!listenerBrief&&task.input.panelDelivery?.blueprintQuality==='v1'?{compositionRule:
    '每组选中的 teaching_selection 分开写 decision（她怎么拍，20 字以内）、first_glance（达人一眼得到什么）、omission_loss（删掉会损失什么）。按本片可见证据写。凡例只用于借鉴判断方法。逐部位讲解的每个短标都要有自己可见的原片窗；静帧写明定格，现场动作和结果用可证明的连续窗。'}:{}),
   instruction:listenerBrief
    ?(sources
     ?'first_glance 和 buyerQuestions 说明本组用途，picturePlan 用来核实画面能支撑哪些话。要断言两件东西是同一实物、两个人在同一处或当时说了什么，须有对应的原片依据。sourceSegments 分列各段画面、屏字、原声和声音的分析笔记。machineTranscripts 是机器听写，registeredClaims 保留原状态，model_av_note 是模型视听记录。缺记录或 unknown 表示尚未核到。镜头安排写在画面计划。有 requiredRelationship 时用本组马来语说清，并选出承载关系的句子。'
     :'first_glance 是听完这组该得到的发现。buyerQuestions 给出原片想回答的问题，picturePlan 供编辑选窗和核实事实。用眼前能辨认的对象和差别支撑口播，镜头如何执行记在画面安排。有 requiredRelationship 时，在本组马来语讲清这个关系，按保存工具选承载它的现行句。原片仅支持观察时，保持这个限度。')
    :task.input.panelDelivery?.blueprintQuality==='v1'
    ?task.stage==='analysis'
      ?(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
       ?'先在 originalSale 归纳原片要回答的购买疑问。在 creatorLesson 区分原作者给了什么镜头、这个镜头能教达人作哪个拍摄选择。用本组主讲点的 teaching_basis.connection 写 first_glance。多个画面承担不同任务时，分别说清看哪里、用来判断什么。若开场先给结果、后面才认出商品或比较不同选项，沿原片先后找到引出问题、揭晓商品和建立选项参照的画面。只保留整条判断实际依赖的窗；后面的试色或使用结果不能顶替前面的认品或选项参照。对照时区分被比较的对象与共同参照。原片只能让人尝试观察时，保留这个限度。'
       :'先按原片为每组选定拍法、效果和删去的损失。')+'拆解原片钩子时，在本组 teaching_selection.hook_curiosity 写 {point_id,question} 指向本组主讲。sequence_segment_ids 仅用于至少两个不同片段的先后关系。'
      :'先从本组原片选能兑现 decision 和 first_glance 的画面，再写本组口播。先确认在所选窗里观众该看哪里、具体能看懂什么；把示范、过渡与结果分开判断。'
       +(task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
        ?(task.input.blueprintGeneration?.spokenReview==='three-layers-v4'
          ?'originalSale 与 creatorLesson 是给编辑的选镜依据。把回放中有用的发现讲给达人听。'
          :'originalSale 说明原片怎样卖货。讲解写 creatorLesson：原作者选什么镜头，观众因此能判断什么。')+'买家的问题解释选镜的用处；产品用法或商业条件只作原片背景。原片只支持查看时保留这个边界。若一句讲两个镜头各自让人看懂什么，讲解回看要分别给出这两个对象；只在原声段出现不算已经对上本句。用原片核对每个窗口进出点，已切到下一对象的帧留给对应的句或组。':'')
       +(checked?.firstCopy?'按首稿工具提交画面和短标。':'用现有 picture、context_source_ranges 和短标交接。')
       +'选题变更走现有独立核验。'
    :task.stage==='analysis'
    ?'在各有主讲口播的组选题 teaching_selection.first_glance 写一条白话，讲她怎么拍、达人一眼得到什么。确实拆解原片钩子时，在 teaching_selection.hook_curiosity 写 {point_id,question}，指到本组负责钩子的主讲点。'
    :'直接从已核 first_glance 写马来语。hook_curiosity 只负责留下这个具体问题，讲解兑现拍法和效果。返修用审核定位哪句话漏了这个意思，先替换弱句，避免把审核备注、部位或动作清单写进口播。改选题走现有分析和独立核验，写稿时不改卡迁就返修。'
  }}:{}),
  ...(task.input.panelDelivery?.selectionPolicy==='v1'&&['analysis','blueprint'].includes(task.stage)
   ?{teachingSelectionContract:'v1'}:{}),
  ...(frozenTopics?{selectionAdvice:sourceTeachingAdvice(frozenTopics,doc,task),
   selectionAdviceInstruction:'selectionAdvice 来自本任务已登记的声明，直接用作分析输入。已确认决定和事实边界保留，声明本身无需写入证据。每个教学点引用本点最能说明拍法的真实依据，分别交代各镜头能证明什么。新发现可作选题建议。收尾按 sourceClosing 处置。'
    +'若给出 approvedPictures，使用当前 sourceAssetId 回看对应窗，先看旧稿让观众看哪里、为什么能看懂，再决定本版画面。可以换同源片段；在现有画面计划里交代替代窗怎样保住读图任务。档案说明是取舍参考，不能替代对当前画面的核对。'
    +('reviewViews' in frozenTopics&&frozenTopics.reviewViews?.length?
     '同一组正式画面须覆盖 requiredReviewViews。给每处选所登记证据内的实际窗，用 labels、labels_zh 保存同一对短标。'
      +(checked?.firstCopy?'动态示范直接选用本组 required_views 给出的窄窗作为讲解主窗，同时用同一编号在 detail 绑定本句短标。需要定格时从 detail_only:still 选择实际原帧。':'在该句对应 phase.context_source_ranges 的 purpose 明确写该短标。')
      +'不同部位分别登记。不能把动作照片写成连续播放。':'')}:{}),
  ...(task.sharedProduction?.prepared?{sharedBody:{end_frame:task.sharedProduction.endFrame,
   instruction:'片头和教学主体已从同批另一版本复用，实际时间线中此前的画面、音频、字幕和样式全部保持。只为本版本补齐片尾，不能重新剪主体、重复配同文音频或改动前段。'}}:{}),
  ...(doneCriteria.length?{doneCriteria}:{}),
  ...(references.length?{teachingReferences:{references,
   instruction:'按 sectionId 定位教学组（时间线 ID 表示全部组）。用 view_asset_frames 按 reference.assetId 和 seconds 查看指定参照，再回看本片证据。先确定它改变了本组哪项选材或讲解安排，把该取舍写进现行计划和实际稿；参照只供比较。组尚未建立时按原始要求建立该组，不能改指其他组。'} }:{}),
  ...(task.input.panelDelivery?.editorialPolicy==='exemplar-v1'&&['analysis','blueprint'].includes(task.stage)?{
   teachingSelection:task.input.panelDelivery.selectionPolicy==='v1'
    ?task.stage==='analysis'
     ?'用 planning.md 的选题方法对比候选，用 source_breakdown 回读盘点提示 teaching_selection_gaps。本阶段登记选题基线。'+comparisonSelectionReview
     :'沿核验过的决定及各自源窗写句。用 current_copy 回读 teaching_replay_risks，明确需要实测或补参照的地方。'
    :task.stage==='analysis'
    ?'先按证据盘点完整原片的表达选择和对应的买家顾虑，再从有出处的卖点里选值得达人学的单元。比较最强的另一个讲法：如果选它，达人会少学或多学哪个决定？选中这条主线后，他拍同类内容时具体会改哪一步？各组怎样一起解释这个决定，哪些只作支持？根据选中的单元概括本片可学的价值，把决定、可回读的取舍及放弃备选的损失写进现有主讲点 coverage.reason，买家多得到的具体判断依据写进 teaching_basis.connection。区分创作者给出结论和让买家根据演示判断；按 sourceClosing 处理收尾。动作观察只为判定证据能否成立；本阶段只存选题基线，不写口播、字幕或逐句选材。'
    :'先按核验通过的选题说明每组需要保住的证据：静态细节、完整动作及结果、共同参照或套装与价格。先估保留这些信息所需的最短完整时段，再找逐句窗口。设想换成最接近的另一段会少哪一项判断；实际解释画面保住这个关系。原声给事实和反应，讲解说明拍法为什么有用，短标指向判断对象。优先合理回看。画面能交代的细节让画面承担，压缩口播时保留拍法成立的条件和具体效果。仍无法承载就说明缺口。普通做法与她的差异、声画配合、同框比较、先后承接可按实际证据组织。',
   ...(!listenerBrief?{teachingExemplars:(usesThreeTeachingLayers(task.input.blueprintGeneration?.spokenReview)?'按三问分析。选题明确要比较同类时，才登记 teaching_basis.category_comparison，绑定实际可见证据，缺参照时写明待核。每组选一个达人可复用、能帮助观众理解商品的决定。':'')+(spokenRule==='three-layers-v5'?'用法示范的 teaching_question 登记达人怎样让自己的观众学会一个能跟做的用法；拍摄和剪排是支持它的手段。其他组按原片的认品、比较或判断问题登记。':'每个 source_breakdown.points 的 teaching_question 说明为什么这个拍法帮助买家判断。')+'teaching_basis={selling_point,evidence_ids,method,connection,must_capture,claim_limit,exemplar,difference}；证据来自本点关联的原话候选或可见动作，范例资料只供思考。exemplar 登记本片证据适用的 principle ID，difference 说明本片成立条件与范例的差异，或说明为何本片不宜套用范例做法。清楚的听写候选可以支持原话转述，但注明未听审。纯画面例外须在 coverage.reason 说明为什么成立。',
   exemplarApplication:task.stage==='analysis'
    ?'在现有 difference 里写明借用的推理、本片的原片依据和它改变的具体教学取舍。无法迁移时交代本片缺少的成立条件。'
    :'逐主讲点回读已保存的 connection 和 difference。实际马来语口播须教出改变的拍摄决定及其作用；借用范例的推理时，用本片证据来讲。同组 S1 只从现行口播引出这个决定。纯画面教学沿用它的专用承载检查。'}:{})
  }:{}),
  ...(openingResults&&['analysis','blueprint'].includes(task.stage)?{openingResultsInstruction:
    '马来语口播及同文字幕按同款前提、成绩提问、一次邀请的顺序。成绩用 '+
    (openingSpeech?Object.values(openingSpeech).join('、'):openingPerformanceHeadlines(openingResults).join('、'))+
    '。不上创作者人数前提。收入不写佣金或商品 GMV。',
    ...(task.input.panelDelivery?.blueprintQuality==='v1'?{openingPerformanceHeadline:openingPerformanceHeadlines(openingResults),
     openingPerformanceCardRule:'成绩截图阶段用 openingPerformanceHeadline 的三行作为 layout.headline，三项各占一行。'}:{})}:{}),
  ...(task.stage==='blueprint'&&task.input.panelDelivery?{deliveryRequirements:{
   ...(!task.feedbackUsed?{confirmedEndingSpeech:inheritedEndingWords(doc,task.input)}:{}),
   ...deliveryBindings,
   newContactEvidenceId:panelEndingEvidence('new_contact',[task.input.panelDelivery.ctaAssetId]).evidence_id,
   ...(partnerStoryboardRequired(task.input.panelDelivery)?{partnerEndingPicture:panelPartnerPicture(doc,task.input.panelDelivery,await currentCreatorDocument(doc))??null}:{}),
   ...(task.input.panelDelivery.audience==='new_contact'?{}:{storyboardAssetId:panelStoryboardAsset(doc,await currentCreatorDocument(doc))?.id??null,
   storyboardDocument:{source_sha256:doc.clipMentorAnalysis?.source.sourceContentHash,
    instruction:checked?.storyboardRows
     ?'用 read_clipmentor_analysis 的 view=storyboard、boardPart=draft_rows 查看分镜行。通过 edit_asset 的 storyboard_row 逐行保存镜头动作与马来语信息。'
      +storyboardRowFrameInstruction+' 已完成行直接沿用。需要改变分段时可用原整份分镜格式。没有可回读的连续原话回执时只写实际所见。宿主在完整分镜可生成后返回本片文档与已合作片尾素材。'
     :'原片 Storyboard 是另一个交付文档，不是教学蓝图。用原片证据整理逐段的镜头动作说明与原片信息，按三列 PDF 组织，不交零散听写或空白动作栏。若 storyboardAssetId 缺失，先用现有 edit_asset 更新 sourceAssetId，props 仅写 clipmentorCreatorStoryboard:{source_sha256,rows:[{source_range_seconds:[起,止],source_frames:[已核原帧],shot_ms:马来语客观动作说明,information_ms:马来语原片信息整理,visible_evidence_ids:[可见证据],claim_evidence_ids:[原话证据]}]}。各行连续覆盖完整原片，每行用半开区间内的 1–2 个原帧，至少一帧须能回读为本行所用的每条本地可见证据的支撑帧。没有可回读的连续视听原话回执时，claim_evidence_ids 保持空数组，信息栏只写实际所见；本机听写候选仍可用于蓝图的原话证据。工具会返回本片文档封面资产ID，再将它绑定到已合作片尾；不新增配音或模型调用步骤。'}}),
   instructions:(task.input.panelDelivery.audience?`本次只制作 ${task.input.panelDelivery.audience}，保留一个 performance_opening 和该达人阶段的一个 creator_invitation。`:'在现行 picture_plan.delivery_sections 登记一个 performance_opening 和两个 creator_invitation，分别使用 section_id new_contact、existing_partner。')+'每段各有独立 line_id、马来语口播、同文字幕、中文、图片绑定和对应证据。'+
   '交付段与正文句字段不同。交付段用嵌套 line:{line_id,narration_ms,caption_lines,meaning_zh,labels:[]}。picture.description 必填，voice:{provider,voiceId,speed:1}。分两次保存：先逐组补正文 phases，再用现行计划增补交付段。'+
   '片头用本片已确认的成绩和同款提问引出拍法。picture.layout={kind:original_underlay,source:{asset_id,src,sha256},range:[原片起止秒],shade:0.63,show_sales:布尔,headline:[成绩标题各行],transition:[同款提问和邀请看拍法各行]}。用本片原片压暗铺底、同款提问、接清晰原片。浮层每行不超过 '+openingMaxLineCharacters+' 字符；口播和字幕保持完整。只有冻结 salesEvidenceId 时，绑定 salesAssetId 作成绩前景并引用该证据；否则 picture 用 productAssetId 作商品身份证据，show_sales=false，headline=[]，不上商品静图或未确认数字。新建联 picture 用 ctaAssetId，evidence_ids 引用 newContactEvidenceId，默认 layout={kind:recruitment_card,poster:{asset_id:ctaAssetId,src,sha256:ctaAssetHash}}，原海报整图等比适配，不自制替代卡。只有本项目原话明确要求分裁时才用 product_commission，保留商品与佣金同屏及素材身份。参照只比较构图，不作为上屏素材或本项目业绩事实。'+newContactNarrationPurpose+
   (partnerStoryboardRequired(task.input.panelDelivery)
    ?'已合作版用 partnerEndingPicture 的 asset_id、src、sha256 和 layout 登记现成同屏图并保留独立 PDF 槽。首次未准备时，先保存本片的原片 Storyboard；根据工具返回的 partnerEndingPicture 和 partnerEndingEvidenceId 登记。证据要绑定这张合成图和实际来源，不补写未经确认的事实。'
    :task.input.panelDelivery.audience==='new_contact'?'':'制作已合作版本时，用 storyboardAssetId 展示并交本片原片拍摄参考。')+
   '邀请到货后按自己的风格开拍。将原话中文和阶段标识中文分别登记。证据只引用核实的素材及其实际用途。'+
   (task.input.panelDelivery.editorialPolicy==='exemplar-v1'?'本次新建联使用 recruitment_card，保留上传 CTA 原图整张，不得分裁；核商品和已确认佣金在完整画面可辨。':'')
  }}:{}),
  voice:task.input.voice??null,sourceAssetId:task.input.sourceAssetId,revision:doc.clipMentorAnalysis?.revision,
  frozenBlueprint:prepared?.view??null,blueprintReadiness:prepared?.readiness??await productionBlueprintReadiness(doc,task.input.voice),
  actor:{operator:'task_operator',executor:'builtin_api_agent',instruction:task.input.brief,identity:'local_declared_not_authenticated'}};
 if(!listenerBrief||!data.narrationBrief)return data;
 // Keep each group's existing visual brief alongside the writing task, outside its spoken lesson.
 const pictures=data.narrationBrief.groups.flatMap(group=>'picturePlan' in group&&group.picturePlan
  ?[{unit_id:group.unit_id,first_glance:group.first_glance,teachingDecision:group.teachingDecision,picturePlan:group.picturePlan}]:[]);
 const lessons=data.narrationBrief.groups.map(group=>{
  if(!('picturePlan' in group)||!group.picturePlan)return group;
  const {first_glance:_example,picturePlan:_pictures,teachingDecision:_suggestedShot,...lesson}=group;
  return lesson;
 });
 const pictureCriteria=visualDoneCriteria(data.doneCriteria??[]);
 return {...data,doneCriteria:data.doneCriteria?.filter(item=>!pictureCriteria.some(criterion=>criterion===item)),
  teachingPresentation:{groups:pictures,selectionAdvice:data.selectionAdvice,
   teachingReferences:data.teachingReferences,...(pictureCriteria.length?{doneCriteria:pictureCriteria}:{})},
  selectionAdvice:undefined,teachingReferences:undefined,
  selectionAdviceInstruction:undefined,teachingPhasePalette:undefined,teachingSelection:undefined,
  creatorEditRubric:undefined,narrationBrief:{...data.narrationBrief,instruction:undefined,groups:lessons}};
}
