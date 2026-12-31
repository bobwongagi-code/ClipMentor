import assert from 'node:assert/strict';
import {generateV2Blueprint,type V2Blueprint} from './v2-blueprint-generator';
import type {V2SourceDossier} from './v2-source-dossier';
import {needsPicturePlan, safeMaxNarrationWords} from '../../shared/clipmentor-picture-capacity';
import {valueCoverage} from './v2-viewing-evidence';
import {strictResponseSchema} from './v2-astra-responses';
import {selectValues} from './v2-value-selection';
import {adjudicateValues, missingValues, protectsDraft, reviewStructureErrors, decisionSchema,
  splitValueDecisions, valueGroupErrors, valueQuestions} from './v2-value-decisions';
import type {ValueCandidate} from './v2-viewing-notes';

export function teachingChecks(copy:V2Blueprint) {
  return copy.groups.map((g,i)=>({group:i+1,filming_decision:'对照杯缘',preserves_contrast:'保留前后变化',
    copy_check:'ok',mainline_fit:`缺少这一步就无法${g.mainline_role}`}));
}

export function verifyValueDecisions({groups}:V2Blueprint) {
  const first:ValueCandidate = {
    candidate_id:'T01', value_relation:'new', observation:'举起杯子', priority:'A',
    buyer_delta:{before:'不知道看哪里',essentials:['举杯可看清杯口'],limit:'不代表使用效果',contribution:'experience',equivalent_to:0,loss:'completion'},
    setup_anchor:'F001',turn_anchor:'F001',payoff_anchor:'F001',pivot_seconds:1,window:[0,1],uses_scene:true,
  };
  for (const seconds of [0.75,1.5,2,2.25,3.5,6.3,8.3,13.999999999999998]) {
    const max = safeMaxNarrationWords(seconds);
    assert.equal(needsPicturePlan(max/2,seconds),false);
    assert.equal(needsPicturePlan((max+1)/2,seconds),true);
  }
  assert.equal(safeMaxNarrationWords(6.3),19);
  const coverage = (from:number,to:number,speech=false) => valueCoverage(
    [{...groups[0],replay_window:[from,to]}],[],[{id:'S01',window:[1,3],text:'Jawapan'}],
    [{...first,window:[1,3],payoff_anchor:speech?'S01':'F003'}])[0].coverage;
  assert.equal(coverage(1.00304,3.1),'complete');
  assert.equal(coverage(1.005,2.995,true),'complete');
  assert.equal(coverage(1.0051,3.1),'partial');
  assert.equal(coverage(1.86,3.1),'partial');
  assert.equal(coverage(1,2.994,true),'partial');
  assert.equal(coverage(1,3),'partial');
  assert.equal(coverage(1,2.999),'partial');
  const second:ValueCandidate = {
    ...first,candidate_id:'T02',value_relation:'deepen',uses_scene:false,
    buyer_delta:{before:'只知道看杯口',essentials:['有人说触感像丝绸'],limit:'不能断言材质',contribution:'experience',equivalent_to:0,loss:'distinction'},
    setup_anchor:'F002',turn_anchor:'F003',payoff_anchor:'F004',pivot_seconds:2.2,window:[1.8,3],
  };
  const one = {candidate_id:'T01',decision:'faithful',target_group:1,reason:'merge',
    evidence:['举起杯子'],evidence_ms:['angkat gelas'],explanation:'标出检查处'};
  const two = {...one,candidate_id:'T02',evidence:['像丝绸'],evidence_ms:['macam sutera'],explanation:'保留主观比喻'};
  const drop = {...two,decision:'dropped',target_group:0,reason:'secondary',evidence:['F004'],evidence_ms:[],explanation:'保持紧凑'};
  const joined = structuredClone(groups);
  joined[0].narration_zh += '有人说像丝绸。';
  joined[0].narration_ms += ' Rasanya macam sutera.';
  joined[0].replay_window[1] = 3.1;
  const run = (row:unknown,copy=groups,turn=second,required=true,initial?:V2Blueprint['groups']) => {
    const {decisions}=splitValueDecisions({value_decisions:[one,row]},2);
    return adjudicateValues([first,turn],decisions,copy,[],[],required?['T01','T02']:['T01'],initial);
  };
  assert.ok(decisionSchema(2).value_decisions);
  const reason = decisionSchema(2).value_decisions!.items.properties.reason;
  assert.match(reason.description,/faithful\/corrected\/restored.*merge\/compact\/separate/u);
  assert.match(reason.description,/dropped.*duplicate\/unsupported\/irrelevant\/budget_tradeoff\/secondary/u);
  assert.deepEqual(decisionSchema(0),{});
  const schema=decisionSchema(2).value_decisions!;
  const strict=strictResponseSchema(schema) as {items:{properties:Record<string,{description:string;type:string}>}};
  for (const [key,field] of [['evidence','narration_zh'],['evidence_ms','narration_ms']] as const) {
    const source=schema.items.properties[key];
    assert.match(source.description,new RegExp(`逐字.*最终 blueprint.*target_group.*${field}.*连续子串.*严禁.*ASR`));
    assert.match(source.description,key==='evidence'?/dropped.*非 duplicate.*源锚点/:/dropped.*非 duplicate.*留空/);
    assert.equal(strict.items.properties[key].description,source.description);
    assert.equal(strict.items.properties[key].type,'array');
  }
  // NIUMO and INTERSECTION FOREST failure pattern: source speech in either language column.
  for (const [key,asr] of [['evidence','tali dia tebal dan berkualiti'],['evidence_ms','rawat kulit daripada dalaman']]) {
    const mistaken=run({...two,[key]:[asr]},joined)[1];
    assert.equal(mistaken.coverage.coverage,'complete');
    assert.equal(mistaken.result,'evidence_missing');
  }
  for (const row of [{...one,target_group:0},{...drop,reason:'duplicate'},
    {...drop,target_group:-1},{...drop,target_group:3}]) {
    assert.equal(reviewStructureErrors([row],groups,'',false).length,1);
  }
  assert.deepEqual(reviewStructureErrors([drop,{...drop,reason:'duplicate',target_group:2}],groups,'',false),[]);
  assert.deepEqual(reviewStructureErrors([],groups,'删去促单末组',true),[]);
  assert.equal(reviewStructureErrors([],groups,'并非干喊，未删去促单末组',true).length,1);
  assert.equal(run(two,joined)[1].result,'accepted');
  const pair = {...second,buyer_delta:{...second.buyer_delta,essentials:['举杯','触感像丝绸']}};
  const both = {...two,evidence:['举起杯子','像丝绸'],evidence_ms:['angkat gelas','macam sutera']};
  for (const row of [two,both,{...both,evidence_ms:two.evidence_ms},
    {...two,evidence_ms:['angkat gelas','Rasanya','macam sutera']}]) {
    assert.equal(run(row,joined,pair)[1].result,'accepted');
  }
  for (const row of [{...two,evidence:[]},{...two,evidence_ms:[]},{...two,evidence:[' 像 ']},
    {...both,evidence:['像丝绸','像丝绸 ']},{...two,evidence_ms:['macam sutera',' macam sutera']},
    {...two,evidence:two.evidence_ms},{...two,evidence_ms:two.evidence},
    {...both,evidence_ms:['angkat gelas','minum']}]) {
    assert.equal(run(row,joined,pair)[1].result,'evidence_missing');
  }
  for (const evidence of [[' '],['举起','杯子','有人','像丝绸']]) {
    assert.equal(run({...two,evidence},joined,pair)[1].result,'decision_missing');
  }
  const corrected = {...two,decision:'corrected',explanation:'保留比喻，只讲主观触感'};
  assert.equal(run(corrected,joined)[1].result,'accepted');
  assert.equal(run(corrected)[1].result,'evidence_missing');
  const restored = {...two,decision:'restored'};
  assert.equal(run(restored,joined,second,true,groups)[1].result,'accepted');
  assert.equal(run(restored,joined,second,true,joined)[1].result,'evidence_missing');
  assert.equal(run(restored,joined)[1].result,'evidence_missing');
  const short = structuredClone(joined);
  short[0].replay_window[1] = 2.9;
  const compactOnly = structuredClone(joined);
  compactOnly[0].replay_window[0] = 2.1;
  const compactRestore = {...restored,reason:'compact'};
  assert.equal(run(restored,joined,second,true,short)[1].result,'accepted');
  assert.equal(run(compactRestore,compactOnly,second,true,short)[1].result,'accepted');
  assert.equal(run(compactRestore,compactOnly,second,true,compactOnly)[1].result,'evidence_missing');
  assert.equal(run(restored,joined,second,true,compactOnly)[1].result,'accepted');
  assert.equal(run(restored,short,second,true,short)[1].result,'evidence_missing');
  const separateEvidence = structuredClone(short);
  separateEvidence[1].replay_window = [1.8,3.1];
  assert.equal(run(restored,joined,second,true,separateEvidence)[1].result,'accepted');
  assert.equal(run({...corrected,reason:'unsupported'},joined)[1].result,'decision_missing');
  const zhOnly = structuredClone(joined);
  zhOnly[0].narration_ms = groups[0].narration_ms;
  assert.equal(run(restored,joined,second,true,zhOnly)[1].result,'accepted');
  assert.equal(run(restored,zhOnly,second,true,groups)[1].result,'evidence_missing');
  assert.equal(run({...two,decision:'retained'},joined)[1].result,'decision_missing');
  assert.equal(run({...two,reason:'unsupported'},joined)[1].result,'decision_missing');
  assert.equal(run({...restored,evidence_ms:['missing']},joined,second,true,groups)[1].result,'evidence_missing');
  assert.equal(run({...corrected,decision:'dropped'},joined,second,false)[1].result,'decision_missing');
  assert.equal(run(two)[1].result,'evidence_missing');
  assert.equal(run({...two,evidence:['举起杯子']})[1].result,'evidence_missing');
  assert.equal(run({...two,evidence:['别的讲解']},joined)[1].result,'evidence_missing');
  assert.equal(run(drop)[1].result,'disputed_loss');
  assert.equal(run({...drop,reason:'unsupported'})[1].result,'disputed_loss');
  assert.equal(run({...drop,reason:'irrelevant',evidence:['F999']})[1].result,'disputed_loss');
  assert.match(valueQuestions(run(drop))[0],/1.80–3.00 秒.*像丝绸/u);
  const detail:ValueCandidate = {...second,priority:'B',buyer_delta:{...second.buyer_delta,loss:'detail'}};
  const supplement = {...drop,evidence:['F002–F004'],explanation:'同一触感已有当事人描述，略去第二个比喻'};
  assert.equal(run(supplement,groups,detail,false)[1].result,'accepted');
  assert.equal(run(supplement,groups,detail)[1].result,'disputed_loss');
  assert.equal(run({...supplement,evidence:['F002–F999']},groups,detail,false)[1].result,'unverified_drop');
  const chat:ValueCandidate = {...second,priority:'C',setup_anchor:'W26',turn_anchor:'W36',payoff_anchor:'F016',
    buyer_delta:{...second.buyer_delta,contribution:'none',loss:'none'}};
  const dropped = (evidence:string[],evidence_ms:string[]=[]) =>
    run({...drop,reason:'unsupported',evidence,evidence_ms},groups,chat,false)[1].result;
  assert.equal(dropped(['W26','W36','F016']),'accepted');
  assert.equal(dropped(['W36','W26–F016']),'accepted');
  assert.equal(dropped(['W26','F999']),'unverified_drop');
  assert.equal(dropped(['W26','W36–F016']),'unverified_drop');
  assert.equal(dropped(['W26'],['W36']),'unverified_drop');
  assert.equal(dropped([]),'unverified_drop');
  const elsewhere = {...drop,reason:'duplicate',target_group:1,evidence:one.evidence,evidence_ms:one.evidence_ms};
  assert.equal(run(elsewhere)[1].result,'evidence_missing');
  const repeated:ValueCandidate={...second,priority:'C',value_relation:'repeat',
    buyer_delta:{...first.buyer_delta,equivalent_to:1}};
  assert.equal(run(elsewhere,groups,repeated,false)[1].result,'accepted');
  assert.equal(run(two,joined,repeated,false)[1].result,'no_contribution');
  assert.equal(run({...elsewhere,target_group:2},groups,repeated)[1].result,'evidence_missing');
  assert.equal(run(one)[1].result,'decision_missing');
  assert.equal(run({...drop,reason:'keep_short'})[1].result,'decision_missing');
  const compact = {...two,reason:'compact'};
  const trimmed = {...second,window:[0,3] as const,pivot_seconds:2.2};
  const cut = structuredClone(joined);
  cut[0].replay_window[0]=2.2;
  assert.equal(run(compact,cut,trimmed)[1].result,'accepted');
  cut[0].replay_window[0]=2.3;
  assert.equal(run(compact,cut,trimmed)[1].result,'evidence_missing');
  const complete = run(two,joined);
  assert.deepEqual(missingValues(complete),[]);
  assert.deepEqual(missingValues(run({...two,evidence_ms:['salah']},joined)),['T02']);
  assert.equal(protectsDraft(complete,run(drop)),true);
  // An actual correction survives another omission. Merely claiming it without a quote does not.
  const lost = run(drop);
  const correction = run(corrected,joined)[1];
  assert.equal(protectsDraft(complete,[...lost,correction]),false);
  assert.equal(protectsDraft(complete,run(corrected)),true);
  const recovery = run(restored,joined,second,true,groups)[1];
  assert.equal(protectsDraft(complete,[...lost,recovery]),false);
  assert.equal(protectsDraft(complete,run({...drop,reason:'unsupported'})),false);
  assert.equal(protectsDraft(run(drop),complete),false);
  assert.equal(run({...elsewhere,reason:'budget_tradeoff'},groups,detail,false)[1].result,'budget_unproven');

  const sentences = Array.from({length:8},(_,i)=>({
    id:'S'+i,text:'test',window:[i*4,i*4+4] as [number,number],
  }));
  const choose = (...turns:ValueCandidate[]) => selectValues(turns,sentences,30,'Sama sama');
  for (const fact of ['同光并排比较杯口','质疑者接过杯子亲自查看']) {
    const proof:ValueCandidate = {...second,value_relation:'substantiate',observation:fact,
      buyer_delta:{...second.buyer_delta,before:'杯口看着干净',essentials:[fact],contribution:'proof',loss:'verification'}};
    assert.deepEqual(choose(first,proof).flatMap(span=>span.ids),['T01','T02']);
    assert.equal(run(elsewhere,joined,proof)[1].result,'evidence_missing');
    assert.equal(run(drop,joined,proof)[1].result,'disputed_loss');
  }
  const solo = {...two,target_group:2};
  const errors = (rows:unknown[],turns:ValueCandidate[],copy=groups) => reviewStructureErrors(rows,copy,'',false,turns);
  assert.deepEqual(errors([one,solo],[first,detail]),[]);
  assert.deepEqual(errors([one],[first]),[]);
  assert.equal(errors([{...drop,candidate_id:'T01'},solo],[first,detail]).length,2);
  const thirdDetail = {...detail,candidate_id:'T03'};
  assert.match(errors([one,solo,{...solo,candidate_id:'T03',target_group:3}],
    [first,detail,thirdDetail],[...groups,groups[1]]).join(),/第 2 组.*第 3 组/u);
  for (const target_group of [6,1.5]) {
    const missing = valueGroupErrors([{...one,target_group},solo],groups,[first,detail]);
    assert.match(missing.join(),/第 1 组.*第 2 组/u);
  }
  const otherA = {...first,candidate_id:'T03'};
  const keptA = {...one,candidate_id:'T03'};
  for (const priority of ['B','C'] as const) {
    const extra = {...detail,priority};
    assert.match(errors([one,solo,keptA],[first,extra,otherA]).join(),/第 2 组缺少保留的 A 级候选/u);
    assert.deepEqual(errors([one,two],[first,extra],groups.slice(0,1)),[]);
    assert.deepEqual(errors([one,solo],[first,extra],[groups[0],{...groups[1],stage:'advanced_cta'}]),[]);
    assert.deepEqual(errors([one,solo],[{...first,priority:'B'},extra]),[]);
  }
  assert.match(errors([one,{...drop,reason:'duplicate',target_group:2}],[first,second]).join(),/第 2 组/u);
  assert.match(errors([one],[first,second]).join(),/第 2 组/u);
  assert.match(errors([one,{...one,target_group:2}],[first,second]).join(),/第 2 组/u);
  assert.match(errors([solo,{...one,target_group:2}],[first,second],[{...groups[0],stage:'advanced_cta'},groups[1]]).join(),/第 1 组/u);
  assert.deepEqual(errors([],[first,second]),[]);
  const compactPlan = choose(...[0,4,8].map((start,i)=>({...first,candidate_id:String(i),window:[start,start+1] as const})));
  assert.deepEqual(compactPlan.flatMap(s=>s.ids),['0','1','2']);
  assert.equal(compactPlan.length,2);
  const paired = choose(first,detail);
  assert.deepEqual(paired[0].ids,['T01','T02']);
  assert.equal(paired[0].uses_scene,true);
  assert.ok(paired[0].end>3);
  assert.deepEqual(choose({...first,uses_scene:false},{...detail,uses_scene:true}),paired);
  assert.equal(choose({...first,uses_scene:false},{...detail,uses_scene:false})[0].uses_scene,false);
  const third = {...first,candidate_id:'T03',window:[4,5] as const};
  assert.deepEqual(choose(first,second,third).map(s=>s.ids),[['T01','T02'],['T03']]);
  assert.deepEqual(choose(detail),[]);
  assert.deepEqual(choose(first,repeated)[0].ids,['T01']);
  assert.deepEqual(choose(first,{...detail,window:[20,22]})[0].ids,['T01']);
  const expensive = {...detail,window:[1,17] as const};
  assert.deepEqual(choose(first,expensive)[0].ids,['T01']);
  assert.ok(choose(...sentences.map(({window},i)=>({...first,window,candidate_id:String(i)}))).length<=5);
}

// Identical evidence and buyer need. Only the approved bilingual copy and the reason for dropping it vary.
export async function verifyActiveSelection(source:V2SourceDossier, plain:V2Blueprint) {
  await verifyMainline(source,plain);
  await verifyFieldRecovery(source,plain);
  const combined = structuredClone(plain);
  combined.groups[0].narration_zh += ' 她形容触感像丝绸。';
  combined.groups[0].narration_ms += ' Katanya rasa macam sutera.';
  const dossier = {...source,viewingMedia:{video:Buffer.from('fixture')},
    frames:[...source.frames,{id:'F004',seconds:1.2,frame:36}]};
  const notes = {format_hook:'',closing_cta:{kind:'none',setup_anchor:'',payoff_anchor:'',technique:'',limit:''},
    teaching_turns:['F001','F004'].map((anchor,i)=>({
    setup_anchor:anchor,turn_anchor:anchor,payoff_anchor:anchor,uses_scene:false,
    observation:i?'她描述触感':'她举起杯子',value_relation:i?'deepen':'new',
    buyer_delta:{before:'不清楚触感',essentials:[i?'有丝绸般的联想':'看到杯身纹理'],
      limit:'手感不能证明材质',equivalent_to:0,contribution:i?'experience':'attribute',loss:i?'detail':'distinction'},
  }))};
  const retain = {candidate_id:'T01',decision:'faithful',reason:'merge',target_group:1,
    evidence:['举起杯子'],evidence_ms:['angkat gelas'],explanation:'看清杯身'};
  // The second group teaches a distinct proof. The optional detail still belongs to the first group.
  notes.teaching_turns.push({...notes.teaching_turns[0],setup_anchor:'F002',turn_anchor:'F002',payoff_anchor:'F002',
    observation:'她喝水后展示杯缘',buyer_delta:{...notes.teaching_turns[0].buyer_delta,essentials:['喝水后看清杯缘']}});
  const proof = {...retain,candidate_id:'T03',target_group:2,reason:'separate',explanation:'展示喝水后的杯缘',
    evidence:['她喝水'],evidence_ms:['Dia minum']};
  const run = async (initial:V2Blueprint, revised:V2Blueprint, reason='secondary')=>{
    const phases:string[]=[];
    let clean:{groups:{fact_notes:unknown[]}[]}|undefined;
    const result=await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},
      signal:new AbortController().signal, request:async (_prompt,input,_schema,_frames,phase)=>{
        phases.push(phase);
        if(phase==='polish'){
          clean=input as {groups:{fact_notes:unknown[]}[]};
          return {groups:initial.groups.map(({narration_zh,narration_ms,design_why_zh,callout_labels},i)=>
            ({group:i+1,diagnosis:'ok',angle:i%2?'result_lead':'question_first',narration_zh,narration_ms,design_why_zh,callout_labels}))};
        }
        if (phase==='notes') return notes;
        const plan = input as {required_values:{ids:string[]}[]};
        if (phase==='draft') {
          assert.deepEqual(plan.required_values.flatMap(span=>span.ids),['T01','T02','T03']);
          if (notes.teaching_turns[1].buyer_delta.loss==='detail') assert.equal(plan.required_values.length,2);
        }
        const blueprint=phase==='draft'?initial:revised;
        const item=blueprint===combined
          ? {...retain,decision:phase==='review' && initial!==combined?'restored':'faithful',evidence:['像丝绸'],evidence_ms:['macam sutera']}
          : {decision:'dropped',reason,target_group:0,evidence:['F004'],evidence_ms:[],explanation:'节奏紧凑'};
        const rows = [retain,{...item,candidate_id:'T02'},proof];
        if (phase==='draft') return {...blueprint,value_decisions:rows};
        const facts = (input as {viewingNotes:{teaching_turns:{essentials:string[];limit:string}[]}}).viewingNotes;
        assert.ok(!('unmarked' in facts) && !('required_values' in plan) && !('missing_required' in plan));
        assert.deepEqual(facts.teaching_turns.map(t=>[t.essentials,t.limit]),
          notes.teaching_turns.map(t=>[t.buyer_delta.essentials,t.buyer_delta.limit]));
        assert.ok(facts.teaching_turns.every(t=>!('priority' in t) && !('loss' in t)));
        assert.match(_prompt,/保留关键参照、购买依据与必要回应.*不用复述.*丢失关键证据才 restored/u);
        return {teaching_checks:teachingChecks(initial),verdict:'revise',note:'核对',blueprint,value_decisions:rows};
      }});
    assert.deepEqual(phases,['notes','draft','polish','review']);
    assert.ok(clean);
    assert.doesNotMatch(JSON.stringify(clean),/viewingNotes|essentials|before|不清楚触感|"limit"|手感不能证明材质|storyboard|value_decisions/u);
    assert.deepEqual(clean.groups.map(g=>g.fact_notes),[
      Array.from({length:initial===combined?2:1},()=>({explanation:retain.explanation})),[{explanation:proof.explanation}]]);
    assert.ok(!('value_decisions' in result.blueprint));
    return result;
  };
  const optional = await run(combined,plain);
  assert.equal(optional.review.status,'revised');
  assert.deepEqual(optional.review.values?.map(v=>[v.planned,v.result]),[[true,'accepted'],[false,'accepted'],[true,'accepted']]);
  assert.deepEqual(optional.review.valueQuestions,[]);
  assert.equal(optional.blueprint.groups[0].narration_ms,plain.groups[0].narration_ms);
  // A core fact still protects the full draft when the same removal loses it.
  notes.teaching_turns[1].buyer_delta.loss='distinction';
  const kept = await run(combined,plain);
  assert.equal(kept.review.status,'retained');
  assert.equal(kept.blueprint.groups[0].narration_ms,combined.groups[0].narration_ms);
  assert.equal((await run(plain,plain)).review.valueQuestions?.length,1);
  notes.teaching_turns[1].buyer_delta.loss='detail';
  const fixed = await run(plain,combined);
  assert.equal(fixed.review.status,'revised');
  assert.equal(fixed.review.values?.[1].choice?.decision,'restored');
  assert.deepEqual(fixed.review.valueQuestions,[]);
  assert.deepEqual((await run(plain,plain)).review.valueQuestions,[]);
  assert.equal((await run(combined,plain,'unsupported')).review.status,'revised');

  // A mistaken attribution in the notes must not bind the revised narration to that speaker.
  const neutral = structuredClone(combined);
  neutral.groups[0].narration_zh = '她举起杯子，随后有人形容触感像丝绸。';
  neutral.groups[0].narration_ms = 'Dia angkat gelas, kemudian kedengaran komen bahawa rasanya macam sutera.';
  const correction = await generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},
    signal:new AbortController().signal,request:async (prompt,input,_schema,_frames,phase)=>{
      if(phase==='polish')return {groups:neutral.groups.map(({narration_zh,narration_ms,design_why_zh,callout_labels},i)=>
        ({group:i+1,diagnosis:'ok',angle:i%2?'result_lead':'question_first',narration_zh,narration_ms,design_why_zh,callout_labels}))};
      const quote = {...retain,candidate_id:'T02',evidence:['她形容触感像丝绸'],evidence_ms:['Katanya rasa macam sutera']};
      if (phase==='notes') {
        const mistaken = structuredClone(notes);
        mistaken.teaching_turns[1].buyer_delta.essentials = quote.evidence;
        return mistaken;
      }
      if (phase==='draft') return {...combined,value_decisions:[retain,quote,proof]};
      assert.match(prompt,/corrected.*revise.*不明说话人.*中性话序.*过度归因.*corrected/u);
      assert.deepEqual((input as {viewingNotes:{teaching_turns:{essentials:string[]}[]}})
        .viewingNotes.teaching_turns[1].essentials,quote.evidence);
      return {teaching_checks:teachingChecks(combined),verdict:'revise',note:'说话人未确认',blueprint:neutral,value_decisions:[retain,
        {...quote,decision:'corrected',explanation:'不推断说话者',
          evidence:['随后有人形容触感像丝绸'],evidence_ms:['kedengaran komen bahawa rasanya macam sutera']},proof]};
    }});
  assert.equal(correction.review.status,'revised');
  assert.equal(correction.review.values?.[1].choice?.decision,'corrected');
  assert.equal(correction.review.values?.[1].result,'accepted');
  assert.equal(correction.blueprint.groups[0].narration_zh,neutral.groups[0].narration_zh);
  assert.equal(correction.blueprint.groups[0].narration_ms,neutral.groups[0].narration_ms);
}

async function verifyMainline(dossier:V2SourceDossier, plain:V2Blueprint) {
  const run = (draft:V2Blueprint, reviewed?:V2Blueprint, revision?:Parameters<typeof generateV2Blueprint>[0]['revision']) =>
    generateV2Blueprint({dossier,brief:'',product:{name:'',category:''},copyOnly:true,revision,
      signal:AbortSignal.timeout(5000),request:async (_prompt,_input,_schema,_frames,phase)=>{
        if (phase==='draft') return draft;
        if (phase==='polish') throw Error('skip polish in validation fixture');
        return {teaching_checks:teachingChecks(draft),verdict:reviewed?'revise':'retain',note:'核对主线',blueprint:reviewed??draft};
      }});
  for (const [length,roleLength] of [[12,6],[50,30]]) {
    const valid = structuredClone(plain);
    valid.mainline_zh = '拍'.repeat(length);
    valid.groups[0].mainline_role = '𠮷'.repeat(roleLength);
    assert.equal((await run(valid)).review.status,'retained');
  }
  for (const field of ['mainline_zh','mainline_role'] as const) {
    const global = field==='mainline_zh';
    const invalid = [undefined,'','  ','短'.repeat(global?11:5),'长'.repeat(global?51:31),
      '先拍杯缘作参照—再喝水检查痕迹','先举起杯子。再对照杯口痕迹。','举起杯子拍杯口能制造强烈共鸣'];
    if (!global) invalid.push(plain.groups[0].mainline_role);
    for (const value of invalid) {
      const broken = structuredClone(plain);
      const target = global ? broken : broken.groups[1];
      if (value===undefined) Reflect.deleteProperty(target,field);
      else Object.assign(target,{[field]:value});
      await assert.rejects(run(broken),new RegExp(field));
      const rejected = await run(plain,broken);
      assert.equal(rejected.review.status,'unavailable');
      assert.match(rejected.review.note,new RegExp(field));
      assert.equal(rejected.blueprint.mainline_zh,plain.mainline_zh);
      assert.equal(rejected.blueprint.groups[1].mainline_role,plain.groups[1].mainline_role);
    }
  }
  const prior = structuredClone(plain);
  const changed = structuredClone(plain);
  changed.mainline_zh = '把杯子举到镜头前展示杯子的外形。';
  changed.groups[0].mainline_role = '尝试改写锁定组分工';
  changed.groups[1].mainline_role = '对照杯缘寻找残留的痕迹';
  for (const scope of [{},{preserveDelivery:true},{groupOpinionsOnly:true}] as const) {
    const result = await run(changed,changed,{current:plain,feedback:'只修第二组',locked:[0],...scope});
    assert.equal(result.review.status,'revised');
    assert.deepEqual(plain,prior,'revision must not mutate the source blueprint');
    assert.equal(result.blueprint.mainline_zh,plain.mainline_zh);
    assert.equal(result.blueprint.groups[0].mainline_role,plain.groups[0].mainline_role);
    assert.equal(result.blueprint.groups[1].mainline_role,changed.groups[1].mainline_role);
  }
}

async function verifyFieldRecovery(dossier:V2SourceDossier, plain:V2Blueprint) {
  const run = (draft:V2Blueprint, blueprint:V2Blueprint, veto=false) => generateV2Blueprint({
    dossier,copyOnly:true,product:{name:'',category:''},brief:'',signal:new AbortController().signal,
    visualReview:veto ? async()=>({images:[],planDigest:'check',stages:[],accepts:async()=>false}) : undefined,
    request:async (_p,_i,_s,_f,phase)=>phase==='draft' ? draft :
      {teaching_checks:teachingChecks(draft),verdict:'revise',blueprint,note:'修订',...(veto?{visual_checks:[]}:{})},
  });
  const revised = structuredClone(plain);
  const [one,two] = revised.groups;
  one.visual_emphasis = {technique:'action_steps',detail:'连看杯缘的变化。'};
  one.replay_window = [0,1.5];
  one.callout_labels = ['Lihat bahagian tepi'];
  one.visible_action = '杯子朝向镜头。';
  one.narration_ms = 'Halakan gelas ke kamera supaya tepinya jelas kelihatan.';
  one.narration_zh = '把杯子朝向镜头，让杯缘看得更清楚。';
  two.callout_labels = ['Gelas'];
  two.visual_emphasis.detail = '定格 F003，留意杯口。';
  // The review fixed a bad label but broke a valid picture instruction in the same draft.
  const first = structuredClone(plain);
  first.groups[0].callout_labels = ['Gelas'];
  const accepted = await run(first,revised);
  assert.equal(accepted.review.status,'revised');
  assert.deepEqual(accepted.blueprint.groups[0],{...one,visual_emphasis:plain.groups[0].visual_emphasis});
  assert.deepEqual(accepted.blueprint.groups[1],{...two,replay_window:[4,dossier.transcription.duration_seconds],
    callout_labels:plain.groups[1].callout_labels});
  assert.match((await run(plain,revised,true)).review.note,/视觉计划/u);
  await assert.rejects(run(revised,revised),/blueprint_v2_validation/u);
  const long = structuredClone(plain);
  long.groups[0].visual_emphasis = {technique:'action_steps',detail:'连播 0–1.9 秒：展示杯口。'};
  assert.match((await run(long,revised)).review.note,/须落在本组/u);
  const outside = structuredClone(plain);
  outside.groups[0].visual_emphasis.detail = '定格 F002。';
  const expanded = structuredClone(revised);
  expanded.groups[0].replay_window = [0,5.5];
  await assert.rejects(run(outside,expanded),/已审回放窗/u);
  const numeric = structuredClone(plain);
  numeric.groups[1].callout_labels = ['Kod 01'];
  numeric.groups[1].visible_action = '帧中标有 Kod 01。';
  await assert.rejects(run(numeric,revised),/numeric_callout_visual_review_required/u);
  for (const invalid of [{narration_ms:'Pendek.'},{visible_action:'从未使用过的杯子。'},{frame_id:'F003'}]) {
    const broken = structuredClone(revised);
    Object.assign(broken.groups[0],invalid);
    assert.equal((await run(plain,broken)).review.issue,'revision_rejected');
  }
  // Insert two earlier segments and drop the swatches and CTA. G3 no longer teaches the glass shot.
  const five=structuredClone(plain);
  const [hook,drink]=five.groups;
  const swatches={...drink,mainline_role:'用手臂试色补充对照',frame_id:'F003',visible_action:'展示手臂上的试色。'};
  five.groups=[hook,{...hook,stage:'core_proof',mainline_role:'展示喝水前的杯缘'},drink,swatches,
    {...drink,stage:'advanced_cta',mainline_role:'由对照引出购买入口'}];
  const swapped=structuredClone(five);
  swapped.groups.splice(3,2);
  swapped.groups.splice(2,0,{...hook,stage:'core_proof',mainline_role:'展示手持瓶身的角度',visible_action:'手举瓶子。',callout_labels:['Botol']},
    {...hook,stage:'core_proof',mainline_role:'转动瓶身核对背面',visible_action:'转动瓶身。'});
  const mismatch=await run(five,swapped);
  assert.equal(mismatch.review.issue,'revision_rejected');
  assert.match(mismatch.review.note,/第 3 组/);
  assert.deepEqual(mismatch.blueprint.groups[2].callout_labels,drink.callout_labels);
  const shifted=structuredClone(plain);
  shifted.groups[0].callout_labels=['Gelas'];
  shifted.groups[0].replay_window=[0,4];
  assert.equal((await run(plain,shifted)).review.status,'revised','IoU exactly 0.5');
  shifted.groups[0].replay_window=[0,4.1];
  assert.equal((await run(plain,shifted)).review.issue,'revision_rejected','shared anchors alone do not suffice');
  // Identical windows still need a shared frame or a shared sentence.
  const wide=structuredClone(plain);
  wide.groups[0].replay_window=[0,6.7];
  const changed=structuredClone(wide);
  changed.groups[0].callout_labels=['Gelas'];
  changed.groups[0].frame_id='F002';
  assert.equal((await run(wide,changed)).review.status,'revised');
  changed.groups[0].sentence_ids=['S02'];
  assert.equal((await run(wide,changed)).review.issue,'revision_rejected');
  changed.groups[0].frame_id='F001';
  assert.equal((await run(wide,changed)).review.status,'revised');
  const extra = structuredClone(revised);
  extra.groups.push({...plain.groups[1],mainline_role:'回到最初的参照位置'});
  assert.equal((await run(plain,extra)).review.issue,'revision_rejected');
}
