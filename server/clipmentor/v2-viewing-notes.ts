import {logViewing} from './v2-viewing-trace';
import {viewingWords, valueRelations, type ValueRelation} from './v2-viewing-evidence';
import type {V2ModelRequest} from './v2-model-request';
import type {V2SourceDossier} from './v2-source-dossier';

const resultClaim = /贴近本地生活|极具代入感|(?:观众|买家)(?:一定|肯定|不会)(?:认为|觉得|下单|购买)|(?:制造|引发|激发)(?:强烈共鸣|高互动率)|强力(?:引流|促单|带动下单|下单)|(?:观众|买家|用户)(?:会|就|也|都|自然|因此|更|一定|肯定|更愿意|更想|忍不住){1,5}(?:点进去|点击购买|点击下单)|(?:menjamin|pasti meningkatkan) (?:interaksi|jualan)/iu;
export const hasEmptyResultClaim = (copy:string) => resultClaim.test(copy);
export const viewingBoundary = '按原片找买家判断的变化：感官反差、态度转变、预期落差、顾虑得到验证。有哪类选哪类。'
  + '保留必要前因和结果，改口带到当事人回应。形式、氛围、BGM 不单开组；重拍与切镜同刻有据才讲卡拍。'
  + '用可复拍的动作、语气和信息顺序，禁用共鸣、互动率、引流等空泛结果评语，不替观众断言购买决定。';
const instruction = '先辨认商品。去掉实测后没有贯穿全片的关系、场景或表演形式，format_hook 留空，全片 uses_scene=false，单个夸张动作也属此类。'
  + '否则用一句写明基底怎样呈现卖点，首条标 true；后续只在场景、关系或节拍放大卖点或出单动作时标 true，最多两条。纯验货、对比、参数、背书标 false。'
  + '按时序记录 1–8 条候选证据，不预分组。优先记推进购买理由的证据：实物递交或试用、使用场景、感官反馈、价格反差。'
  + '每次结果后继续看：buyer_takeaway 简写有据的新增认知，主观联想保留归因，不推断产品属性、动机。value_relation 按信息判，首条 new；新理由 new，已有特点引出新含义或形象联想 deepen，新增核验依据 substantiate，只有说法或画面变化 repeat。'
  + '同一互动里后续有增量就另记。setup_anchor、turn_anchor、payoff_anchor 依次标必要铺垫、变化、完整回应或动作结果的 W 词或 F 帧，无后续则沿用变化锚点。'
  + 'observation 摘原话或动作。说话人不明只记问答顺序，不预设是同一个人改口；语气只据原声，体验只归因原作者，不推导功效。'
  + viewingBoundary;

function isRelation(value:unknown):value is ValueRelation {
  return valueRelations.some(relation => relation === value);
}
const maxCandidates = 8;
class ViewingNotesInvalid extends Error {}
const sentencesInHook = new Intl.Segmenter('zh',{granularity:'sentence'});
const text = {type:'STRING'};

export async function readViewingNotes(dossier:V2SourceDossier, request:V2ModelRequest, words=viewingWords(dossier.transcription)) {
  const {sentences,frames}=dossier;
  const anchors=new Map([...sentences.map(s=>[s.id,s.window] as const),
    ...words.map(w=>[w.id,w.window] as const), ...frames.map(f=>[f.id,[f.seconds,f.seconds] as const] as const)]);
  const anchor={type:'STRING'}; // IDs are checked against this source below.
  const properties = {
    setup_anchor:anchor, turn_anchor:anchor, payoff_anchor:anchor, observation:text,
    buyer_takeaway:text, value_relation:{type:'STRING',enum:valueRelations}, uses_scene:{type:'BOOLEAN'},
  };
  const items = {type:'OBJECT',properties,required:Object.keys(properties)};
  const candidates = {type:'ARRAY',minItems:1,maxItems:maxCandidates,items};
  const schema = {type:'OBJECT',properties:{format_hook:text,teaching_turns:candidates},required:['format_hook','teaching_turns']};
  const source={sentences,words,frames:frames.map(({id,seconds})=>({id,seconds}))};
  const raw=await request(instruction,source,schema,undefined,'notes');
  if (!raw || typeof raw!=='object' || !('format_hook' in raw) || !('teaching_turns' in raw) ||
      typeof raw.format_hook!=='string' || hasEmptyResultClaim(raw.format_hook) ||
      [...sentencesInHook.segment(raw.format_hook.trim())].length>1 ||
      !Array.isArray(raw.teaching_turns) || raw.teaching_turns.length<1 || raw.teaching_turns.length>maxCandidates)
    throw new ViewingNotesInvalid('blueprint_viewing_notes_invalid');
  const teaching_turns=raw.teaching_turns.map((turn:unknown,index)=>{
    if (!turn || typeof turn!=='object' || !('setup_anchor' in turn) || !('turn_anchor' in turn) ||
        !('payoff_anchor' in turn) || typeof turn.payoff_anchor!=='string' ||
        !('observation' in turn) || typeof turn.setup_anchor!=='string' || typeof turn.turn_anchor!=='string' ||
        typeof turn.observation!=='string' || !turn.observation.trim() || hasEmptyResultClaim(turn.observation))
      throw new ViewingNotesInvalid('blueprint_viewing_turn_invalid');
    if (!('buyer_takeaway' in turn) || typeof turn.buyer_takeaway !== 'string' || !turn.buyer_takeaway.trim()
        || hasEmptyResultClaim(turn.buyer_takeaway) || !('value_relation' in turn) || !isRelation(turn.value_relation)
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
    return {setup_anchor:turn.setup_anchor,turn_anchor:turn.turn_anchor,payoff_anchor:turn.payoff_anchor,window:[start[0],end[1]] as const,
      observation:turn.observation,uses_scene:turn.uses_scene,
      buyer_takeaway:turn.buyer_takeaway.trim(),value_relation:turn.value_relation};
  });
  const format_hook = raw.format_hook.trim();
  const first = teaching_turns[0];
  const openingLit = first.uses_scene && teaching_turns.every(turn => first.window[0] <= turn.window[0]);
  const litCount = teaching_turns.filter(turn => turn.uses_scene).length;
  if (format_hook ? !openingLit || litCount > 3 : litCount !== 0) {
    throw new ViewingNotesInvalid('blueprint_viewing_scene_invalid');
  }
  return {format_hook,teaching_turns};
}

// Notes enrich the draft. An unavailable or unusable observation must not replace verified source evidence.
export async function optionalViewingNotes(dossier:V2SourceDossier, request:V2ModelRequest, signal:AbortSignal, words=viewingWords(dossier.transcription)) {
  if (!dossier.viewingMedia) {
    logViewing({stage:'notes_result',outcome:'no_media'});
    return;
  }
  try {
    const notes=await readViewingNotes(dossier,request,words);
    const candidates = notes.teaching_turns.map(({setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene}) =>
      ({setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene}));
    logViewing({stage:'notes_result',outcome:'accepted',candidates});
    return notes;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ViewingNotesInvalid) {
      logViewing({stage:'notes_result',outcome:'validation_rejected',reason:error.message});
    } else {
      logViewing({stage:'notes_result',outcome:'request_failed'});
    }
    return;
  }
}
