import {logViewing} from './v2-viewing-trace';
import {viewingWords, valueRelations, type ValueRelation} from './v2-viewing-evidence';
import {maxViewingSeconds} from './v2-viewing-media';
import timers from 'node:timers/promises';
import {V2PayloadError, V2TransportError, type V2ModelRequest} from './v2-model-request';
import type {V2SourceDossier} from './v2-source-dossier';

const resultClaim = /贴近本地生活|极具代入感|(?:观众|买家)(?:一定|肯定|不会)(?:认为|觉得|下单|购买)|(?:制造|引发|激发)(?:强烈共鸣|高互动率)|强力(?:引流|促单|带动下单|下单)|(?:观众|买家|用户)(?:会|就|也|都|自然|因此|更|一定|肯定|更愿意|更想|忍不住){1,5}(?:点进去|点击购买|点击下单)|(?:menjamin|pasti meningkatkan) (?:interaksi|jualan)/iu;
export const hasEmptyResultClaim = (copy:string) => resultClaim.test(copy);
export const viewingBoundary = '按原片找买家判断的变化：感官反差、态度转变、预期落差、顾虑得到验证。有哪类选哪类。'
  + '保留必要前因和结果，改口带到当事人回应。形式、氛围、BGM 不单开组；重拍与切镜同刻有据才讲卡拍。'
  + '用可复拍的动作、语气和信息顺序，禁用共鸣、互动率、引流等空泛结果评语，不替观众断言购买决定。';
const instruction = '先辨认商品。仅当场景或人物互动不可替代地外化商品难点或制造买家预期反差，才标 uses_scene=true。纯打趣、纯气氛或纯镜头动作一律 uses_scene=false。'
  + '首条不满足或没有贯穿全片的场景作用时，format_hook 留空，全片 uses_scene=false，单个夸张动作也属此类。'
  + '否则用一句写清这个场景或形式专门解决哪1–2个直拍讲不清的难点，不打包全片卖点；首条标 true，后续符合上述条件的最多再标一条。纯验货、报价、对比、参数、背书标 false。'
  + '先划定片尾 closing_cta：无购买入口或促单动作填 none；只喊点小黄车、快下单、看左下角等常规催单填 plain。两者其余字段填空串。'
  + '仅有具体可复拍的设计自然引出购买入口才填 crafted，如双人接话调侃、使用或社交场景联想、痛点回扣、组合价值。'
  + '各填单个 W/F。setup_anchor 从承接所需的最早铺垫起，接话须含被接的原话或场景联想，不能只截后一句。payoff_anchor 到完整说出或展示入口的末词或帧。technique 用一句大白话写承接拍法，limit 写事实边界，不凭同框猜情侣或吃醋。'
  + 'teaching_turns 只记商品买点和核验证据，不拆出 closing_cta 的铺垫或收尾另记。按时序记1–8条，优先记推进购买理由的证据：实物递交、感官反馈、使用或价格反差。observation 记原话与动作。'
  + '双人同框时，除非口型或画面能唯一确认发话人，observation 和 essentials 均按话序中性记录，不写死角色，不预设是同一个人改口。'
  + 'buyer_delta 从 before 到 essentials 写1–3条必要事实，limit 写边界。区分属性 attribute、结果 outcome、体感 experience、他人印象或联想 social，联想不当属性。'
  + '首条 new，深化理解用 deepen。卖点不变，降低信任或选择门槛也要独立记：同条件留对照、用惯用款作参照为 proof；质疑者接手亲试即使没夸也属 proof 或 experience，亲试不等于认可。两类均 substantiate。'
  + '谁选哪款、组合为何划算为 decision + deepen。只换角度或滤镜、同立场重复自试、空谈形式或催单无增量填 none。'
  + '纯寒暄、斗嘴打趣、沉默、模糊神情，以及缺少旁人反应、参照或实拍动作支撑的单方形容词，对买家理解商品无实质增量，contribution 填 none，loss 填 none。'
  + '仅完整等价才 repeat，复用 essentials，equivalent_to 指前一等价条序号（从1起），其余填0。'
  + 'essentials 写清关键操作、参照、换谁怎样验证或选择依据。setup_anchor、turn_anchor、payoff_anchor 各填单个 W 词或 F 帧 ID，禁区间和组合，依次标铺垫（含参照原话）、操作、结果。'
  + viewingBoundary
  + 'observation 和 buyer_delta.essentials 只记连续画面明确可见的动作步骤、接触部位和可定位原话。逐步核实谁拿什么、碰到哪里、看到何种结果。遮挡、跳切、未拍清时停在最后清晰可见的一步，不补中间过程。'
  + '画面或原话未明确的品牌、规格组合、人物关系、情绪动机以及未实测的速度、持久度、普适效果等只归入 limit，其他字段包括 format_hook 不得当作事实。'
  + '沉默、未反驳、表情留白都不能推为认可或同意。区分台词设想与实拍事件，主观陈述只归原话，方言含混处保留原词不猜含义。';

function isRelation(value:unknown):value is ValueRelation {
  return valueRelations.some(relation => relation === value);
}
const maxCandidates = 8;
class ViewingNotesInvalid extends Error {}
const sentencesInHook = new Intl.Segmenter('zh',{granularity:'sentence'});
const text = {type:'STRING'};
const ctaFields = {
  kind:{type:'STRING',enum:['none','plain','crafted']}, setup_anchor:text, payoff_anchor:text, technique:text, limit:text,
};
// Keep the visual anchor, but do not suggest a replay cut inside a spoken word.
function throughWord(anchor:string, end:number, words:ReturnType<typeof viewingWords>) {
  return anchor.startsWith('F') ? words.find(word => word.window[0] <= end && end < word.window[1]) : undefined;
}
function readClosingCta(raw:unknown, anchors:ReadonlyMap<string,readonly [number,number]>, words:ReturnType<typeof viewingWords>) {
  const invalid = new ViewingNotesInvalid('blueprint_viewing_cta_invalid');
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) throw invalid;
  const {kind} = raw;
  if (kind === 'none' || kind === 'plain') return {kind} as const;
  if (kind !== 'crafted' || !('setup_anchor' in raw) || !('payoff_anchor' in raw)
    || !('technique' in raw) || !('limit' in raw)) throw invalid;
  const {setup_anchor,payoff_anchor,technique,limit} = raw;
  if (typeof setup_anchor !== 'string' || !/^[WF][0-9]+$/.test(setup_anchor)
    || typeof payoff_anchor !== 'string' || !/^[WF][0-9]+$/.test(payoff_anchor)
    || typeof technique !== 'string' || !technique.trim() || hasEmptyResultClaim(technique)
    || typeof limit !== 'string' || !limit.trim()) throw invalid;
  const start = anchors.get(setup_anchor), end = anchors.get(payoff_anchor);
  if (!start || !end || end[1] < start[0]) throw invalid;
  const through = throughWord(payoff_anchor,end[1],words);
  return {kind,setup_anchor,payoff_anchor,technique:technique.trim(),limit:limit.trim(),
    window:[start[0],through?.window[1] ?? end[1]]} as const;
}

const contributions = ['attribute','outcome','experience','proof','social','decision','none'] as const;
const losses = ['completion','distinction','verification','limit','detail','none'] as const;
const deltaFields = {
  before:text, essentials:{type:'ARRAY',items:text,minItems:1,maxItems:3}, limit:text, contribution:{type:'STRING',enum:contributions},
  loss:{type:'STRING',enum:losses}, equivalent_to:{type:'INTEGER'},
};
function readDelta(raw:unknown) {
  if (!raw || typeof raw !== 'object' || !('before' in raw)
    || !('limit' in raw) || !('essentials' in raw) || !('equivalent_to' in raw) || !('contribution' in raw) || !('loss' in raw)) throw new ViewingNotesInvalid('blueprint_viewing_value_invalid');
  const {essentials,before,limit,equivalent_to} = raw;
  if (!Array.isArray(essentials) || !essentials.length || essentials.length > 3
    || !essentials.every((v):v is string=>typeof v==='string' && !!v.trim() && !hasEmptyResultClaim(v))) {
    throw new ViewingNotesInvalid('blueprint_viewing_value_invalid');
  }
  const facts = essentials.map(v=>v.trim());
  const contribution = contributions.find(item => item === raw.contribution);
  const loss = losses.find(item => item === raw.loss);
  if (!contribution || !loss || typeof equivalent_to !== 'number' || !Number.isSafeInteger(equivalent_to)
    || new Set(facts).size !== facts.length || typeof before !== 'string'
    || typeof limit !== 'string' || !limit.trim()
    || !before.trim() || hasEmptyResultClaim(before)) {
    throw new ViewingNotesInvalid('blueprint_viewing_value_invalid');
  }
  return {essentials:facts,before:before.trim(),limit:limit.trim(),contribution,loss,equivalent_to};
}

function priorityFor(delta:ReturnType<typeof readDelta>, relation:ValueRelation):'A'|'B'|'C' {
  if (delta.contribution === 'none' || relation === 'repeat' || delta.loss === 'none' || delta.essentials.length===1 && delta.before===delta.essentials[0]) return 'C';
  return delta.loss === 'detail' ? 'B' : 'A';
}

export type ValueCandidate = Awaited<ReturnType<typeof readViewingNotes>>['teaching_turns'][number];

export async function readViewingNotes(dossier:V2SourceDossier, request:V2ModelRequest, words=viewingWords(dossier.transcription)) {
  const {sentences,frames}=dossier;
  const anchors=new Map([...sentences.map(s=>[s.id,s.window] as const),
    ...words.map(w=>[w.id,w.window] as const), ...frames.map(f=>[f.id,[f.seconds,f.seconds] as const] as const)]);
  const anchor={type:'STRING',pattern:'^[WF][0-9]+$'}; // Membership and timing are checked below.
  const properties = {
    setup_anchor:anchor, turn_anchor:anchor, payoff_anchor:anchor, observation:text,
    buyer_delta:{type:'OBJECT',properties:deltaFields,required:Object.keys(deltaFields)},
    value_relation:{type:'STRING',enum:valueRelations}, uses_scene:{type:'BOOLEAN'},
  };
  const items = {type:'OBJECT',properties,required:Object.keys(properties)};
  const candidates = {type:'ARRAY',minItems:1,maxItems:maxCandidates,items};
  const closing = {type:'OBJECT',properties:ctaFields,required:Object.keys(ctaFields)};
  const fields = {format_hook:text,closing_cta:closing,teaching_turns:candidates};
  const schema = {type:'OBJECT',properties:fields,required:Object.keys(fields),propertyOrdering:Object.keys(fields)};
  const source={sentences,words,frames:frames.map(({id,seconds})=>({id,seconds}))};
  const raw=await request(instruction,source,schema,undefined,'notes');
  if (!raw || typeof raw!=='object' || !('format_hook' in raw) || !('teaching_turns' in raw) ||
      typeof raw.format_hook!=='string' || hasEmptyResultClaim(raw.format_hook) ||
      [...sentencesInHook.segment(raw.format_hook.trim())].length>1 ||
      !Array.isArray(raw.teaching_turns) || raw.teaching_turns.length<1 || raw.teaching_turns.length>maxCandidates)
    throw new ViewingNotesInvalid('blueprint_viewing_notes_invalid');
  const closing_cta = readClosingCta('closing_cta' in raw ? raw.closing_cta : undefined,anchors,words);
  const teaching_turns=raw.teaching_turns.map((turn:unknown,index)=>{
    if (!turn || typeof turn!=='object' || !('setup_anchor' in turn) || !('turn_anchor' in turn) ||
        !('payoff_anchor' in turn) || typeof turn.payoff_anchor!=='string' ||
        !('observation' in turn) || typeof turn.setup_anchor!=='string' || typeof turn.turn_anchor!=='string' ||
        typeof turn.observation!=='string' || !turn.observation.trim() || hasEmptyResultClaim(turn.observation))
      throw new ViewingNotesInvalid('blueprint_viewing_turn_invalid');
    if (!('buyer_delta' in turn) || !('value_relation' in turn) || !isRelation(turn.value_relation)
        || (index === 0 && turn.value_relation !== 'new')) {
      throw new ViewingNotesInvalid('blueprint_viewing_value_invalid');
    }
    if (!('uses_scene' in turn) || typeof turn.uses_scene !== 'boolean') {
      throw new ViewingNotesInvalid('blueprint_viewing_scene_invalid');
    }
    const start=anchors.get(turn.setup_anchor), pivot=anchors.get(turn.turn_anchor), end=anchors.get(turn.payoff_anchor);
    if (!start || !pivot || !end || pivot[1]<start[0] || end[1]<Math.max(start[0],pivot[0])) {
      throw new ViewingNotesInvalid('blueprint_viewing_anchor_invalid');
    }
    const buyer_delta = readDelta(turn.buyer_delta);
    const through = throughWord(turn.payoff_anchor,end[1],words);
    return {
      candidate_id:'T'+String(index+1).padStart(2,'0'), buyer_delta,
      priority:priorityFor(buyer_delta,turn.value_relation), value_relation:turn.value_relation,
      setup_anchor:turn.setup_anchor, turn_anchor:turn.turn_anchor, payoff_anchor:turn.payoff_anchor,
      window:[start[0],through?.window[1] ?? end[1]] as const, pivot_seconds:pivot[0],
      ...(through ? {through_word:through.id, quote_window:through.window} : {}),
      observation:turn.observation, uses_scene:turn.uses_scene,
    };
  });
  for (const [index,turn] of teaching_turns.entries()) {
    const {essentials,contribution,equivalent_to} = turn.buyer_delta;
    if (turn.value_relation !== 'repeat' && equivalent_to === 0) continue;
    const prior = teaching_turns[equivalent_to-1];
    // 'none' describes the absence of an incremental contribution, not the original point.
    const repeats = contribution === 'none' && turn.buyer_delta.loss === 'none';
    if (turn.value_relation !== 'repeat' || !prior || equivalent_to > index || prior.priority === 'C'
      || essentials.length !== prior.buyer_delta.essentials.length
      || essentials.some((fact,i)=>fact!==prior.buyer_delta.essentials[i]) || (!repeats && contribution !== prior.buyer_delta.contribution)) {
      throw new ViewingNotesInvalid('blueprint_viewing_equivalence_invalid');
    }
  }
  const format_hook = raw.format_hook.trim();
  const first = teaching_turns[0];
  const openingLit = first.uses_scene && teaching_turns.every(turn => first.window[0] <= turn.window[0]);
  const litCount = teaching_turns.filter(turn => turn.uses_scene).length;
  if (format_hook ? !openingLit || litCount > 2 : litCount !== 0) {
    throw new ViewingNotesInvalid('blueprint_viewing_scene_invalid');
  }
  return {format_hook,teaching_turns,closing_cta};
}

// Preserve the hypothesis and its limits, not the planner's priorities or grouping decisions.
export function reviewObservations({format_hook,closing_cta}:Awaited<ReturnType<typeof readViewingNotes>>, turns:ValueCandidate[]) {
  return {format_hook,closing_cta,teaching_turns:turns.map(({candidate_id,observation,uses_scene,window,
    setup_anchor,turn_anchor,payoff_anchor,buyer_delta:{essentials,limit}}) => ({
    candidate_id,observation,essentials,limit,uses_scene,window,setup_anchor,turn_anchor,payoff_anchor,
  }))};
}

export type ViewingNotes = Awaited<ReturnType<typeof readViewingNotes>>;

function assertViewingMedia(dossier: V2SourceDossier) {
  const media = dossier.viewingMedia;
  if (dossier.transcription.duration_seconds > maxViewingSeconds) throw Error('blueprint_viewing_duration_limit');
  if (!media?.videoUrl && !media?.video?.length && !media?.audio?.length) {
    logViewing({stage:'notes_result',outcome:'no_media'});
    throw Error('blueprint_viewing_no_media');
  }
}

// Each round receives a fresh transport budget. Only transient and observation failures can start another.
export async function requireViewingNotes(dossier:V2SourceDossier, request:V2ModelRequest, signal:AbortSignal,
  words=viewingWords(dossier.transcription), allowRetry=true):Promise<ViewingNotes> {
  signal.throwIfAborted();
  assertViewingMedia(dossier);
  for (let round = 1; ; round++) {
    try {
      const notes=await readViewingNotes(dossier,request,words);
      const candidates = notes.teaching_turns.map(({setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene}) =>
        ({setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene}));
      logViewing({stage:'notes_result',outcome:'accepted',candidates,closingCta:notes.closing_cta.kind});
      return notes;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ViewingNotesInvalid) {
        logViewing({stage:'notes_result',outcome:'validation_rejected',reason:error.message});
      } else {
        logViewing({stage:'notes_result',outcome:'request_failed'});
      }
      const retryable = error instanceof ViewingNotesInvalid || error instanceof V2TransportError ||
        error instanceof V2PayloadError && (error.diagnostic.finishReason !== 'ERROR_PACKET' || error.diagnostic.packetCode === 429) ||
        error instanceof Error && error.message === 'blueprint_viewing_inputs_unavailable';
      if (!retryable) throw error;
      if (round === 2 || !allowRetry || request.allowRetry === false) {
        if (error instanceof V2TransportError) throw error;
        throw Error('blueprint_viewing_inputs_unavailable',{cause:error});
      }
      await timers.setTimeout(3000 + Math.floor(Math.random()*2000), undefined, {signal})
        .catch(error => { signal.throwIfAborted(); throw error; });
    }
  }
}
