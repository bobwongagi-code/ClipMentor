import assert from 'node:assert/strict';
import Ajv from 'ajv';
import {bindTeachingLine} from '../../src/clipmentor/teaching-line-binding';
import {firstCopyAuthor,firstCopyFrameSchema,firstCopyPreviewFrames,firstCopySchemaForModel} from './production-first-copy';
import type {ProjectDoc} from '../../src/editor/types';
import type {AnalysisEvidence} from '../../src/clipmentor/analysis';
import {groupedPlaybackRelations,type SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {openingSpokenMetrics} from '../../src/clipmentor/opening-spoken-metrics';

const hash='a'.repeat(64);
const evidence=(id:string,range:[number,number],extra:Partial<AnalysisEvidence>={}):AnalysisEvidence=>({
  evidence_id:id,kind:'visible_action',text:id,source_range_seconds:range,status:'candidate',
  source_ids:[],supporting_evidence_ids:[],call_status:'unknown',...extra,
});
const frame=(time:number)=>evidence('frame-'+time,[time,time],{kind:'source_frame',time_seconds:time,source_frame:time*30,observation_id:'obs',call_status:'succeeded'});
const selected=(id:string,ids:string[])=>({point_id:id,segment_ids:['display'],role:'primary',teaching_basis:{evidence_ids:ids}});
const breakdown={version:1,segments:[{segment_id:'display',source_range_seconds:[0,10],
  visible_evidence_ids:['name','pair','sequence','adjacent','failed','broken','unregistered-receipt','historical'],claim_evidence_ids:[],interpretation_evidence_ids:[],unknowns:[]}],
  points:[selected('name',['name']),selected('pair',['pair']),selected('unselected',['name']),selected('legacy-without-visual',[]),selected('missing-source',['nonexistent'])],
  units:[{unit_id:'group',original_segment_ids:['display'],explanation_segment_ids:['display'],original_source_ranges:[[0,10]],
    coverage:[{point_id:'name',treatment:'explain'},{point_id:'pair',treatment:'explain'},
      {point_id:'unselected',treatment:'omit'},{point_id:'legacy-without-visual',treatment:'explain'},{point_id:'missing-source',treatment:'explain'}]}]} as unknown as SourceBreakdown;
const doc={assets:[{id:'source',kind:'video',sourceContentHash:hash}],clipMentorAnalysis:{source:{asset_id:'source',sourceContentHash:hash,fps:30,duration_seconds:10},
  source_breakdown:breakdown,observations:[{observation_id:'obs',source_hash:hash,status:'images_returned',
    requested_times_seconds:[1,8],frame_evidence_ids:['frame-1','frame-8']}],transcripts:[],audit:[],
  evidence:[evidence('name',[1,2]),evidence('pair',[7,8]),evidence('adjacent',[2,7]),
    evidence('sequence',[1,8],{observation_id:'obs',supporting_evidence_ids:['frame-1','frame-8'],observation_method:'main_agent_direct_image_read_not_independently_verified'}),
    evidence('failed',[1,2],{call_status:'failed'}),
    evidence('broken',[1,2],{supporting_evidence_ids:['failed']}),
    evidence('unregistered-receipt',[1,2],{observation_method:'saved_source_video_model_receipt',source_ids:['missing']}),
    evidence('historical',[1,2],{source_ids:['external'],observation_id:'external',call_status:'succeeded',
      status:'model_observed_source_not_independent_quality_approval',observation_method:'full_original_mp4_with_synchronized_audio_5fps_model_observation'}),
    frame(1),frame(8)]}} as unknown as ProjectDoc;

const original=firstCopyAuthor(()=>doc).choices[0];
const scoped=firstCopyAuthor(()=>doc,undefined,{},true).choices[0];
const placement=({windows}:typeof scoped)=>windows.map(w=>[w.choice,w.seconds,w.original,w.explanation,'detail_only' in w?w.detail_only:undefined]);
const surrounding=(w:typeof scoped.windows[number])=>'surrounding_observations' in w?w.surrounding_observations??[]:[];
assert.deepEqual(placement(scoped),placement(original));
assert.deepEqual(scoped.original_playback_choices,original.original_playback_choices);
const window=(start:number,end:number)=>scoped.windows.find(w=>w.seconds[0]===start&&w.seconds[1]===end)!;
assert.deepEqual(window(1,2).visible,['name']);
assert.deepEqual(window(1,2).point_choices,[1,4]);
assert.deepEqual(window(7,8).visible,['pair']);
assert.equal(surrounding(window(2,7)).length,0,'sparse observations either side of this window do not describe its contents');
assert.deepEqual(surrounding(window(1,2)),[{text:'sequence',source_range_seconds:[1,8],sampled_in_window:[1]}]);
assert.deepEqual(window(0,10).visible,['name','pair','adjacent']);
assert.deepEqual(surrounding(window(0,10)),[{text:'sequence',source_range_seconds:[1,8],sampled_in_window:[1,8]}]);
assert(!window(1,1).point_choices.includes(2),'an unpaired still cannot promise a different point');
for(const replacement of [{sourceContentHash:'b'.repeat(64)},{kind:'image'}]){
  const stale=structuredClone(doc);
  Object.assign(stale.assets[0],replacement);
  const choices=firstCopyAuthor(()=>stale,undefined,{},true).choices[0];
  assert.deepEqual(choices.windows.map(w=>[w.choice,w.seconds]),scoped.windows.map(w=>[w.choice,w.seconds]));
  assert(choices.windows.every(w=>!w.visible?.length&&!surrounding(w).length&&!w.point_choices.length));
}
const archived=structuredClone(doc);
archived.clipMentorAnalysis!.audit.push({action:'native_blueprint_import',actor:{executor:'external_planner'}} as never);
const historical=firstCopyAuthor(()=>archived,undefined,{},true).choices[0].windows.find(w=>w.seconds.join()==='1,2')!;
assert.deepEqual(historical.visible,['name']);
assert(surrounding(historical).some(e=>e.text==='historical'&&e.historical_candidate));
const subframe=structuredClone(doc);
subframe.clipMentorAnalysis!.evidence.push(evidence('between two frames',[0.041,0.049]));
subframe.clipMentorAnalysis!.source_breakdown!.segments[0].visible_evidence_ids.push('between two frames');
assert(!firstCopyAuthor(()=>subframe,undefined,{},true).choices[0].windows.some(w=>w.seconds[0]===0.041&&w.seconds[1]===0.049));
// A forward cut can start inside the last original segment. Sampled frames
// support only their own instant, and must be inside the half-open playback range.
const forwardDoc=structuredClone(doc);
const forwardAnalysis=forwardDoc.clipMentorAnalysis!;
const forwardUnit=forwardAnalysis.source_breakdown!.units[0];
forwardUnit.original_source_ranges=[[0,5.1]];
forwardAnalysis.source_breakdown!.segments[0].visible_evidence_ids=['frame-8','failed'];
const beforeForward=firstCopyAuthor(()=>forwardDoc,undefined,{},true).choices[0];
forwardUnit.revisit_purpose=null;
const forward=firstCopyAuthor(()=>forwardDoc,undefined,{},true).choices[0];
assert.deepEqual(placement(forward).slice(0,beforeForward.windows.length),placement(beforeForward));
const cut=forward.windows.at(-1)!;
assert.deepEqual(cut.seconds,[5.1,241/30]);
assert(forward.after_original_choices?.includes(cut.choice));
assert.deepEqual(firstCopyPreviewFrames(cut.seconds,30,10,true),[153,240]);
forwardAnalysis.source_breakdown!.segments[0].visible_evidence_ids=['failed'];
assert.equal(firstCopyAuthor(()=>forwardDoc,undefined,{},true).choices[0].after_original_choices?.length,0);
// An explanation may follow any original, or another explanation. A sampled
// instant is usable only if it is inside the half-open segment being played.
const forwardAuthor = (originals:[number,number][], ids:string[], segmentEnd=10, splitEvidence=false,
  requireConclusion=false, frozenDelivery?:object[], openingMetrics?: ReturnType<typeof openingSpokenMetrics>) => {
  const project=structuredClone(forwardDoc);
  if (openingMetrics) project.assets.push({id:'sales',kind:'image',src:'/media/uploads/sales.jpg',sourceContentHash:hash,name:'Sales'});
  const analysis=project.clipMentorAnalysis!;
  analysis.blueprint=[{unit_id:'group',point_ids:['name'],intent_zh:'同框示范',line_guidance:'对应句子'}];
  if(frozenDelivery)Object.assign(analysis.blueprint[0],{internal_review:{current_picture_plan:'saved',saved:{delivery_sections:frozenDelivery}}});
  const b=analysis.source_breakdown!;
  b.units[0].original_source_ranges=originals;
  b.segments[0].visible_evidence_ids=ids;
  b.points[0].teaching_basis!.evidence_ids=ids;
  b.segments[0].source_range_seconds=[0,segmentEnd];
  if (splitEvidence) {
    b.segments[0].visible_evidence_ids=ids.slice(0,1);
    b.segments.push({...b.segments[0],segment_id:'later',source_range_seconds:[0.4,9],visible_evidence_ids:ids.slice(1)});
    b.units[0].explanation_segment_ids.push('later');
    b.points[0].segment_ids.push('later');
  }
  return firstCopyAuthor(()=>project,undefined,{},true,undefined,requireConclusion,undefined,!frozenDelivery,openingMetrics);
};

{
  const metrics=openingSpokenMetrics({views:'2.6m',units:'4.87k',revenue:'RM71.18k'});
  assert.deepEqual(metrics,{views:'dua perpuluhan enam juta tontonan',units:'empat ribu lapan ratus tujuh puluh unit terjual',
    revenue:'hasil jualan tujuh puluh satu ribu seratus lapan puluh ringgit'});
  const writer=forwardAuthor([[0,0.5]],['frame-1','frame-8'],10,false,false,undefined,metrics);
  const short='Buat video untuk produk sama, macam mana dapat 2.6m tontonan, 4.87k unit terjual dan Revenue RM71.18k? Jom tengok.';
  const spoken='Buat video untuk produk sama, macam mana dapat '+metrics.views+', '+metrics.units+' dan '+metrics.revenue+'? Jom tengok.';
  const submit=(narration_ms:string,caption_lines?:string[])=>writer.resolve({action:'set_copy_candidate',group:1,record:{
    line_guidance:'保持同框',lines:[{narration_ms:'Tunjuk kedua-duanya.',zh:'同时展示两者。',point_choices:[1]}],
    phases:[{window_choice:writer.choices[0].after_original_choices![0],sentence:1,picture:'讲解'}],
    delivery_sections:[{section_id:'opening',line:{narration_ms,meaning_zh:'展示成绩',caption_lines},
      evidence_ids:[1],picture:{asset_id:1,description:'成绩图'}}],
  }},'opening',{}, {provider:'minimax',voiceId:'fixture'},(_tool,args)=>({args:{...args,record:{
    ...args.record as object,
    delivery_sections:(args.record as {delivery_sections:Array<{picture:object}>}).delivery_sections.map(section=>({
      ...section,picture:{...section.picture,asset_id:'sales'},evidence_ids:['sales-evidence'],
    })),
  }}}));
  assert.equal(submit(short).failure?.code,'first_copy_delivery');
  assert.equal(submit(spoken,[short]).failure?.code,'first_copy_delivery');
  assert.equal(submit(spoken.replace('seratus lapan puluh','seratus lapan')).failure?.code,'first_copy_delivery');
  const result=submit(spoken);
  assert(!result.failure,JSON.stringify(result.failure));
  const plan=(result.args.record as {plan:{delivery_sections:Array<{line:{narration_ms:string;caption_lines:string[]}}>}}).plan;
  assert.equal(plan.delivery_sections[0].line.narration_ms,spoken);
  assert.equal(plan.delivery_sections[0].line.caption_lines.join(' '),spoken);
}
for (const {originals,split} of [
  {originals:[[0,0.5],[5,6]],split:false}, {originals:[[0,0.5]],split:false}, {originals:[[0,0.5]],split:true},
] as {originals:[number,number][];split:boolean}[]) {
  const writer=forwardAuthor(originals,['frame-1','frame-8'],10,split);
  const menu=writer.choices[0];
  const endBefore=originals[1]?.[0]??8;
  const first=menu.windows.find(w=>w.explanation&&w.seconds[0]>=0.5&&w.seconds[0]<=1&&1<w.seconds[1]&&w.seconds[1]<=endBefore);
  assert(first,'the first explanation must contain its own sample before the next original or explanation');
  const previousEnd=originals[1]?.[1]??first.seconds[1];
  const last=menu.windows.find(w=>w.explanation&&w.seconds[0]>=previousEnd&&w.seconds[0]<=8&&8<w.seconds[1]&&w.point_choices.includes(1));
  assert(last,'the second explanation must still have its own playable window');
  assert(first.point_choices.includes(1)&&last.point_choices.includes(1));
  const cue={text:'Ulasan',enter:'开始',exit:'结束'};
  const lines=[1,2].map(i=>({narration_ms:'Contoh '+i,zh:'示范'+i,point_choices:[1],cue}));
  const phases=[{window_choice:menu.original_playback_choices[0],picture:'原声'},
    {window_choice:first.choice,picture:'讲解一',sentence:1},
    ...menu.original_playback_choices.slice(1).map(window_choice=>({window_choice,picture:'原声'})),
    {window_choice:last.choice,picture:'讲解二',sentence:2}];
  const record={lines,original_cue:cue,line_guidance:'对应句子',phases};
  const save=(request:typeof record)=>writer.resolve({action:'set_copy_candidate',group:1,record:request},'forward', {});
  const saved=save(record);
  assert(!saved.failure,JSON.stringify(saved.failure));
  const strict=forwardAuthor(originals,['frame-1','frame-8'],10,split,true);
  const select=(number?:number)=>strict.resolve({action:'set_copy_candidate',group:1,
    record:{...record,...(number===undefined?{}:{conclusion_sentence:number})}},'bind', {});
  const ambiguous=select().failure;
  assert.equal(ambiguous?.code,'first_copy_conclusion');
  assert.match(String(ambiguous?.error),/1「Contoh 1」、2「Contoh 2」/);
  assert.equal(select(3).failure?.code,'first_copy_conclusion');
  for (const number of [1,2]) {
    const choice=select(number);
    assert(!choice.failure);
    assert.equal((choice.args.record as {plan:{creator_conclusion_line_id:string}}).plan.creator_conclusion_line_id,'group-L'+number);
  }
  assert.equal((saved.args.record as {plan:{creator_conclusion_line_id?:string}}).plan.creator_conclusion_line_id,undefined);
  const plan=(saved.args.record as {plan:{phases:unknown[]}}).plan;
  const playback=groupedPlaybackRelations(plan.phases,['group-L1','group-L2'],'group');
  assert.deepEqual(playback?.originals,originals);
  assert.deepEqual(playback?.backwardCuts,[]);
  const alternatives=menu.windows.filter(w=>w.explanation&&w.seconds[0]>=previousEnd).map(w=>w.choice);
  for (const invalid of [first.choice,999]) {
    const wrong=structuredClone(record);
    wrong.phases.at(-1)!.window_choice=invalid;
    assert.equal(save(wrong).failure?.error?.toString().split('可选编号：').at(-1),alternatives.join('、'));
  }
}
{
  const delivery=['opening','new_contact','existing_partner'].map(section_id=>({section_id,line:{narration_ms:section_id}}));
  const writer=forwardAuthor([[0,0.5]],['frame-1','frame-8'],10,false,true,delivery);
  const window=writer.choices[0].after_original_choices![0];
  const body={action:'set_copy_candidate',group:1,record:{line_guidance:'保持同框',
    lines:[{narration_ms:'Tunjuk kedua-duanya.',zh:'同时展示两者。',point_choices:[1]}],
    phases:[{window_choice:window,sentence:1,picture:'讲解'}]}};
  const submitted={...body,record:{...body.record,delivery_sections:[{section_id:'opening',line:{narration_ms:'Rewritten'}}]}};
  const schema=firstCopySchemaForModel({name:'revise_clipmentor_analysis',input_schema:{type:'object'}}, {}, true, true, [], false);
  const validateBody=new Ajv({strict:false}).compile(schema.input_schema);
  assert(validateBody(body));
  assert(!validateBody(submitted));
  assert(!schema.description?.includes('delivery_sections'));
  for(const input of [body,submitted]){
    const resolved=writer.resolve(input,'repair',{});
    assert(!resolved.failure,JSON.stringify(resolved.failure));
    const {lines,plan}=resolved.args.record as {lines:{narration_ms:string}[];plan:{delivery_sections:object[]}};
    assert.equal(lines[0].narration_ms,body.record.lines[0].narration_ms);
    assert.deepEqual(plan.delivery_sections,delivery);
  }
}
{
  const writer=forwardAuthor([[0,0.5]],['frame-1','frame-8'],10,false,true);
  const window=writer.choices[0].after_original_choices![0];
  const cue={text:'Ulasan',enter:'开始',exit:'结束'};
  const line={narration_ms:'Lihat warnanya. Bandingkan.',zh:'看颜色。作比较。',point_choices:[1],cue};
  const args={action:'set_copy_candidate',group:1,record:{line_guidance:'对应句子',lines:[line],
    phases:[{window_choice:window,sentence:1,picture:'讲解'}]}};
  const schema=firstCopySchemaForModel({name:'revise_clipmentor_analysis',input_schema:{type:'object'}});
  assert(new Ajv({strict:false}).compile(schema.input_schema)(args),'the first-copy tool accepts omission');
  const single=writer.resolve(args,'binding',{});
  assert(!single.failure,JSON.stringify(single.failure));
  const readOriginal=(result:typeof single)=>(result.args.record as {plan:{viewer_stage_cues:{original:unknown}}}).plan.viewer_stage_cues.original;
  assert.deepEqual(readOriginal(single),{text:'Video asal',zh:'原片',enter:'原片开始（0 秒）',exit:'原片结束（0.5 秒）'});
  const legacy=writer.resolve({...args,record:{...args.record,original_cue:cue}},'legacy',{});
  assert.deepEqual(readOriginal(legacy),cue);
  const generated=single.args.record as {candidate_id:string; plan_id:string; lines:{id:string}[];
    plan:{phases:{line_id?:string}[]; viewer_stage_cues:{layout:{placement:string};revisit:{line_ids:string[]}[]}}};
  assert.deepEqual(generated.plan.viewer_stage_cues.layout,{placement:'top_strip'});
  assert.match(generated.candidate_id,/^script_candidate_/);
  assert.match(generated.plan_id,/^picture_plan_/);
  assert.deepEqual(generated.plan.viewer_stage_cues.revisit[0].line_ids,[generated.lines[0].id]);
  assert.equal(generated.plan.phases.at(-1)?.line_id,generated.lines[0].id);
  assert.equal((single.args.record as {plan:{creator_conclusion_line_id?:string}}).plan.creator_conclusion_line_id,'group-L1',
    'the sole eligible saved line binds even when it contains two spoken sentences');
}
{
  const primary={id:'main',point_ids:['name'],narration_ms:'Lihat warna.'};
  const other={id:'other',point_ids:['unselected'],narration_ms:'Kemudian.'};
  const bind=(lines:unknown[],selection:{id:undefined}|{number:number}={id:undefined})=>
    bindTeachingLine(breakdown,breakdown.units[0],lines,selection);
  assert.deepEqual(bind([other,primary]),{id:'main'});
  assert.deepEqual(bind([other,primary],{number:2}),{id:'main'});
  assert('error' in bind([other,primary],{number:1}));
  assert('error' in bind([other]));
  assert('error' in bind([primary,{...primary,narration_ms:''}]));
}
// A product-independent two-view gallery. Its opening line in playback is the second
// submitted text row. Original sound between the views breaks the gallery.
{
  const project=structuredClone(doc), analysis=project.clipMentorAnalysis!;
  const unit=analysis.source_breakdown!.units[0];
  analysis.blueprint=[{unit_id:'group',point_ids:['name'],intent_zh:'两处对照',line_guidance:'对应句子'}];
  Object.assign(unit,{original_source_ranges:[[0,0.5],[0.5,0.9]],teaching_selection:{creator_quality:{confirmed_decision_id:'gallery'}}});
  const required={decisionId:'gallery',views:[
    {labelMs:'Awal',labelZh:'前',range:[1,2],kind:'moving'},
    {labelMs:'Akhir',labelZh:'后',range:[7,8],kind:'moving'},
  ]} satisfies NonNullable<Parameters<typeof firstCopyAuthor>[1]>;
  const author=firstCopyAuthor(()=>project,required);
  const menu=author.choices[0];
  const original=menu.original_playback_choices.map(window_choice=>({window_choice,picture:'原声'}));
  const explanation=menu.required_views!.map((view,i)=>{
    const window_choice=view.detail_choices.find(choice=>menu.windows[choice-1].explanation)!;
    assert(window_choice);
    return {sentence:2-i,window_choice,picture:view.label_zh,detail:[{window_choice,purpose:view.label_zh,label_choice:1}]};
  });
  const lines=required.views.map((view,i)=>({narration_ms:view.labelMs,zh:view.labelZh,point_choices:[1],
    labels:[view.labelMs],labels_zh:[view.labelZh],cue:{text:view.labelMs,zh:view.labelZh,enter:'开始'+i,exit:'结束'+i}})).reverse();
  const record={original_cue:{text:'Video asal',enter:'开始',exit:'结束'},line_guidance:'对应句子',lines,
    phases:[...original,...explanation]};
  const save=(data:Record<string,unknown>)=>author.resolve({action:'set_copy_candidate',group:1,record:data},'gallery',{});
  const {original_cue,...noOriginalCue}=record;
  assert.match(String(save(noOriginalCue).failure?.error),/original_cue/);
  assert.equal(save({...record,phases:[...original].reverse().concat(explanation)}).failure?.code,'first_copy_original');
  assert.equal(save({...record,phases:explanation}).failure?.code,'first_copy_original');
  const readCues=(result:ReturnType<typeof save>)=>{
    assert(!result.failure,JSON.stringify(result.failure));
    return (result.args.record as {plan:{viewer_stage_cues:{revisit:unknown[]}}}).plan.viewer_stage_cues.revisit;
  };
  assert.deepEqual(readCues(save(record)),[{text:'Lihat semula',zh:'回看讲解',enter:lines[1].cue.enter,exit:lines[0].cue.exit,line_ids:['group-L2','group-L1']}]);
  const omitted=lines.map(({cue: _cue,...line})=>line);
  assert.deepEqual(readCues(save({...record,lines:[omitted[0],lines[1]]})),[
    {...lines[1].cue,exit:'讲解结束',line_ids:['group-L2','group-L1']},
  ]);
  const schema = firstCopySchemaForModel({name:'revise_clipmentor_analysis',input_schema:{type:'object',properties:{},required:['action']}},{},true,true);
  const validateSubmission = new Ajv({strict:false}).compile(schema.input_schema);
  assert(validateSubmission({action:'set_copy_candidate',group:1,record:{...record,lines:omitted}}));
  assert(schema.description?.includes('set it once on the opening line or omit it'));
  assert.deepEqual(readCues(save({...record,lines:omitted})),[
    {text:'Lihat semula',zh:'回看讲解',enter:'讲解开始',exit:'讲解结束',line_ids:['group-L2','group-L1']},
  ]);
  assert.match(String(save({...record,phases:[original[0],explanation[0],original[1],explanation[1]]}).failure?.error),/不要插入原声/);
  assert.match(String(save({...record,phases:[...original,explanation[0],{...explanation[1],detail:[]}]}).failure?.error),/待选：后/);
}
const outside=forwardAuthor([[0,5]],['frame-8'],8).choices[0];
assert.deepEqual(outside.after_original_choices,[],'a frame at the exclusive segment end cannot support the preceding cut');
const staleForward=structuredClone(forwardDoc);
staleForward.clipMentorAnalysis!.source_breakdown!.segments[0].visible_evidence_ids=['frame-8'];
staleForward.assets[0].sourceContentHash='b'.repeat(64);
assert.deepEqual(firstCopyAuthor(()=>staleForward,undefined,{},true).choices[0].after_original_choices,[]);
const exportedSchema=firstCopySchemaForModel({name:'revise_clipmentor_analysis',input_schema:{type:'object',properties:{},required:['action']}},{},true,true);
const phaseSchema=(exportedSchema.input_schema.properties!.record as {properties:{phases:{items:object}}}).properties.phases.items;
const acceptsPhase=new Ajv({strict:false}).compile(phaseSchema);
const originalPhase={window_choice:1,picture:'Show the product'};
const focus={window_choice:2,purpose:'Show the print'};
assert(acceptsPhase(originalPhase));
assert(acceptsPhase({...originalPhase,detail:[]}));
assert(!acceptsPhase({...originalPhase,detail:[focus]}));
assert(acceptsPhase({...originalPhase,sentence:1,detail:[focus]}));
const frameTool={name:'view_asset_frames',input_schema:{type:'object' as const,properties:{assetId:{type:'string'}}}};
const frameValidator=new Ajv({strict:false});
const called={group:1,window_choice:1,sample:'boundaries'};
const oldFrames=frameValidator.compile(firstCopyFrameSchema(frameTool).input_schema);
const newFrames=frameValidator.compile(firstCopyFrameSchema(frameTool,true).input_schema);
assert(!oldFrames(called));
assert(newFrames(called));
assert(!newFrames({sample:'boundaries'}));
assert(newFrames({group:1,window_choice:1})&&newFrames({assetId:'source'}));
assert(!newFrames({...called,sample:'all'}));
assert.deepEqual(firstCopyPreviewFrames([14.5,15.6],30,20),[435,451]);
assert.deepEqual(firstCopyPreviewFrames([14.5,15.6],30,20,true),[435,467]);
assert.deepEqual(firstCopyPreviewFrames([14.5,15.61],30,20,true),[435,468]);
assert.deepEqual(firstCopyPreviewFrames([0.041,0.049],30,20,true),[]);
assert.deepEqual(firstCopyPreviewFrames([15,15],30,20,true),[450]);
assert.deepEqual(firstCopyPreviewFrames([19.95,20],30,20,true),[599]);
assert(!firstCopyAuthor(()=>doc).isWindowRequest({sample:'boundaries'}));
assert(firstCopyAuthor(()=>doc,undefined,{},true).isWindowRequest({sample:'boundaries'}));
console.log('PASS first-copy evidence respects registered windows, sparse frames, omitted points and unchanged playback choices');
