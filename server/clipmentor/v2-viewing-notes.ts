import {logViewing} from './v2-viewing-trace';
import {viewingWords} from './v2-viewing-evidence';
import type {V2ModelRequest} from './v2-model-request';
import type {V2SourceDossier} from './v2-source-dossier';

const resultClaim = /贴近本地生活|极具代入感|(?:观众|买家)(?:一定|肯定|不会)(?:认为|觉得|下单|购买)|(?:制造|引发|激发)(?:强烈共鸣|高互动率)|强力(?:引流|促单|带动下单|下单)|(?:观众|买家|用户)(?:会|就|也|都|自然|因此|更|一定|肯定|更愿意|更想|忍不住){1,5}(?:点进去|点击购买|点击下单)|(?:menjamin|pasti meningkatkan) (?:interaksi|jualan)/iu;
export const hasEmptyResultClaim = (copy:string) => resultClaim.test(copy);
export const viewingBoundary = '从具体原话或画面里找改变观众注意力、疑虑或购买判断的那一步。按证据选，不凑类型。'
  + '可选视觉或感官冲击（反差同框、痛点瞬间、实测动作）；情绪或关系反差（谁质疑、谁先改口）；'
  + '预期或价值落差（先铺什么预期，哪句话或哪个展示打破它）；痛点到解法或信任补足（哪个困扰，由哪步演示、结构或反馈回应）。'
  + '教学组保留最小完整证据，若选改口要带到当事人转变态度的那句。多个要点若大段重播同一句，可合组或另选独立片段。'
  + '形式、氛围、BGM、质感不能单开组。只有听见重拍、看见同刻切镜或换装才能认定卡拍。三分钟内要容纳回放、讲解和该版片头片尾。'
  + '禁用贴近本地生活、极具代入感、制造强烈共鸣、激发高互动率、强力引流或下单等评语。写可照演的动作、语气或信息顺序，不替观众断言会不会觉得是广告、点击或下单。';
const instruction = '先辨认商品。去掉产品实测后，若没有从开场贯穿全片的关系、场景或表演形式，format_hook 留空，全片 uses_scene=false；单个夸张动作钩子也属此类。'
  + '否则 format_hook 用一句交代该基底怎样呈现商品卖点。teaching_turns 按时间选 2–4 条，首条点明基底并标 true；后续仅在场景、关系或节拍明显放大该组卖点或出单动作时标 true，最多两条。纯实物验货、对比、参数、背书标 false，同场发生不等于借助场景。'
  + '优先记推进购买理由的证据：实物递交、端详或试用，具体使用或社交场景，当事人的感官反馈，或报价怎样打破预期。写清哪个动作或哪句话让人能核对这项卖点。'
  + '问答引出商品、具体体验或新的购买理由才记，不预设是同一个人改口。'
  + 'setup_anchor 对准铺垫，turn_anchor 指向引发变化的动作或接话，payoff_anchor 指向该互动或展示第一次得到结果的完整词 W 或动作帧 F。收完整与商品有关的回应或动作；没有后续结果时 payoff_anchor 与 turn_anchor 相同。observation 摘那半句原话或具体动作。'
  + '说话人不确定就只记问答顺序。音调与停顿只按实际原声。成分、体验和反馈只归因于原作者，不推导功效。'
  + viewingBoundary;
class ViewingNotesInvalid extends Error {}
const sentencesInHook = new Intl.Segmenter('zh',{granularity:'sentence'});
const text = {type:'STRING'};

export async function readViewingNotes(dossier:V2SourceDossier, request:V2ModelRequest, words=viewingWords(dossier.transcription)) {
  const {sentences,frames}=dossier;
  const anchors=new Map([...sentences.map(s=>[s.id,s.window] as const),
    ...words.map(w=>[w.id,w.window] as const), ...frames.map(f=>[f.id,[f.seconds,f.seconds] as const] as const)]);
  const anchor={type:'STRING'}; // IDs are checked against this source below.
  const schema={type:'OBJECT',properties:{format_hook:text,teaching_turns:{type:'ARRAY',minItems:2,maxItems:4,
    items:{type:'OBJECT',properties:{setup_anchor:anchor,turn_anchor:anchor,payoff_anchor:anchor,observation:text,uses_scene:{type:'BOOLEAN'}},
      required:['setup_anchor','turn_anchor','payoff_anchor','observation','uses_scene']}}},required:['format_hook','teaching_turns']};
  const source={sentences,words,frames:frames.map(({id,seconds})=>({id,seconds}))};
  const raw=await request(instruction,source,schema,undefined,'notes');
  if (!raw || typeof raw!=='object' || !('format_hook' in raw) || !('teaching_turns' in raw) ||
      typeof raw.format_hook!=='string' || hasEmptyResultClaim(raw.format_hook) ||
      [...sentencesInHook.segment(raw.format_hook.trim())].length>1 ||
      !Array.isArray(raw.teaching_turns) || raw.teaching_turns.length<2 || raw.teaching_turns.length>4)
    throw new ViewingNotesInvalid('blueprint_viewing_notes_invalid');
  const teaching_turns=raw.teaching_turns.map((turn:unknown)=>{
    if (!turn || typeof turn!=='object' || !('setup_anchor' in turn) || !('turn_anchor' in turn) ||
        !('payoff_anchor' in turn) || typeof turn.payoff_anchor!=='string' ||
        !('observation' in turn) || typeof turn.setup_anchor!=='string' || typeof turn.turn_anchor!=='string' ||
        typeof turn.observation!=='string' || !turn.observation.trim() || hasEmptyResultClaim(turn.observation))
      throw new ViewingNotesInvalid('blueprint_viewing_turn_invalid');
    if (!('uses_scene' in turn) || typeof turn.uses_scene !== 'boolean') {
      throw new ViewingNotesInvalid('blueprint_viewing_scene_invalid');
    }
    const start=anchors.get(turn.setup_anchor), pivot=anchors.get(turn.turn_anchor), end=anchors.get(turn.payoff_anchor);
    if (!start || !pivot || !end || pivot[1]<start[0] || end[1]<Math.max(start[0],pivot[0])) {
      throw new ViewingNotesInvalid('blueprint_viewing_anchor_invalid');
    }
    return {setup_anchor:turn.setup_anchor,turn_anchor:turn.turn_anchor,payoff_anchor:turn.payoff_anchor,window:[start[0],end[1]] as const,
      observation:turn.observation,uses_scene:turn.uses_scene};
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
    logViewing({stage:'notes_result',outcome:'accepted'});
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
