import {readProductionRepairContext} from './production-repair-state';
import assert from 'node:assert/strict';
import saved from '../../src/clipmentor/fixtures/production-saved-projects-20261028.json';
import type {ProjectDoc} from '../../src/editor/types';
import {pictureRepairWriteError,productionCapacityFacts} from './production-capacity-repair';
import {productionRepairContext} from './production-task';
import {groupProductionHold} from './blueprint-review-board-disposition';
import {blueprintTimingFindings,pictureTimingDecision,withPictureTiming,wavSeconds} from './blueprint-picture-timing';
import {exclusiveLineWindow} from './blueprint-line-audio';
const doc=structuredClone(saved.cases[0].doc) as unknown as ProjectDoc;
const unit=doc.clipMentorAnalysis!.blueprint[0];
const internal=(unit as unknown as {internal_review:Record<string,any>}).internal_review;
const plan=structuredClone(internal[internal.current_picture_plan]);
const args={action:'set_picture_plan',id:unit.unit_id,record:{plan}};
const groups=[{unit_id:unit.unit_id}];
assert.equal(pictureRepairWriteError(doc,args,groups),undefined);
for(const action of ['set_copy_candidate','revise','set_source_breakdown','append'])assert.match(pictureRepairWriteError(doc,{...args,action},groups)!,/only_set_picture_plan/);
assert.match(pictureRepairWriteError(doc,{...args,id:'another-unit'},groups)!,/affected_unit/);
assert.match(pictureRepairWriteError(doc,{...args,record:{plan:{...plan,delivery_sections:[{line:'changed CTA'}]}}},groups)!,/preserve_delivery/);
assert.match(pictureRepairWriteError(doc,{...args,record:{}},groups)!,/current_plan_missing/);
const before=JSON.stringify(doc),facts=await productionCapacityFacts(doc);
assert.equal(JSON.stringify(doc),before);
assert(facts.length>0);assert(facts.every(f=>Number.isFinite(f.measured_audio_seconds)&&f.registered_dynamic_seconds>=0));
for(const f of facts)assert.equal(f.measured_audio_seconds,f.lines.reduce((n,l)=>n+l.audio.durationSeconds,0));
const context={audio_picture_repair:{groups},pending_review_repair:{reason:'original verdict'},final_feedback:{text:'keep'}};
const next=productionRepairContext(readProductionRepairContext(context),{revision:'next'});
assert.deepEqual(next.activeRepair?.audio_picture_repair,context.audio_picture_repair);
assert.deepEqual(next.activeRepair?.pending_review_repair,context.pending_review_repair);
assert.deepEqual(next.activeRepair?.final_feedback,context.final_feedback);
{
 const sample=structuredClone(doc);
 const review=sample.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,any>;
 const picture=review[review.current_picture_plan];
 const line=review[review.current_script_candidate].lines[0].id;
 const range=[0,1.03];
 const explanation={mode:'explanation',line_id:line,source_range_seconds:range,picture:'保留画面'};
 picture.phases=[{mode:'original',source_range_seconds:range,picture:'原片'},explanation];
 const window=()=>exclusiveLineWindow(sample,unit.unit_id,line);
 const official=new Map([[line,13.71]]);
 const report=await blueprintTimingFindings(sample,undefined,undefined,official);
 assert.equal(report.get(unit.unit_id)?.level,'red');
 assert.match(report.get(unit.unit_id)!.message,/口播 13\.71 秒.*1\.03 秒/);
 assert.equal(window(),undefined,'source footage alone does not establish a fixed output window');
 Object.assign(explanation,{output_duration_seconds:5.20});
 assert.equal(window(),5.20,'the saved exclusive output window can be compared with audition audio');
 picture.phases.push({mode:'explanation',picture:'停留',source_range_seconds:range});
 assert.equal(window(),undefined,'a held phase without an assigned sentence and output duration cannot enlarge its neighbour');
 picture.phases.pop();
 Object.assign(explanation,{line_ids:[line,'second-line']});
 assert.equal(window(),undefined,'two lines cannot each claim the whole shared playback window');
}
{
 const sample=structuredClone(doc);
 const analysis=sample.clipMentorAnalysis!;
 analysis.import_origin='blueprint_v2';
 analysis.blueprint=analysis.blueprint.slice(0,1);
 const review=structuredClone(internal);
 Object.assign(analysis.blueprint[0],{internal_review:review});
 const line={id:'G4-narration',narration_ms:'Senang padankan warna dengan kod. Dari kanan, tunjuk 05, 02, 04 satu-satu.'};
 review[review.current_script_candidate].lines=[line];
 const range=[0,119/30];
 const original={mode:'original',source_range_seconds:range,picture:'手背试色'};
 const explanation={mode:'explanation',line_id:line.id,source_range_seconds:range,picture:'closeup_focus · 放大手背试色'};
 const picture=review[review.current_picture_plan];
 picture.phases=[original,explanation];
 const frame={evidence_id:unit.unit_id+'-frame',kind:'visible_action' as const,time_seconds:1,source_frame:30,
  text:'手背三道试色',status:'structured_blueprint_observation',source_ids:[analysis.source.asset_id],supporting_evidence_ids:[]};
 analysis.evidence=[frame];
 let auditions=0;
 const check=async(seconds?:number)=>{
  const measured=seconds===undefined?undefined:new Map([[line.id,seconds]]);
  const findings=await blueprintTimingFindings(sample,async()=>{auditions++;throw Error('unexpected audition');},undefined,measured);
  return findings.get(unit.unit_id)?.reason;
 };
 for(const seconds of [undefined,7.50,13.71])assert.equal(await check(seconds),undefined);
 for(const technique of ['freeze_overlay','action_steps','split_compare']){
  explanation.picture=technique+' · 试色';
  assert.equal(await check(),undefined);
 }
 explanation.picture='closeup_focus_invalid · 试色';
 assert.equal(await check(),'unresolved');
 explanation.picture='closeup_focus · 试色';
 analysis.evidence=[];
 assert.equal(await check(),'unresolved');
 analysis.evidence=[{...frame,time_seconds:range[1]}];
 assert.equal(await check(),'unresolved');
 analysis.evidence=[frame];
 picture.phases=[explanation];
 assert.equal(await check(),'unresolved');
 picture.phases=[original,{...explanation,source_range_seconds:[1,1]}];
 assert.equal(await check(),'unresolved');
 picture.phases=[original,explanation];
 line.narration_ms='  ';
 assert.equal(await check(),'unresolved');
 review[review.current_script_candidate].lines=[];
 assert.equal(await check(),'unresolved');
 assert.equal(auditions,0);
 console.log('V2 timing: 119 frames, 7.50s / 13.71s accepted, no audition, malformed structures unresolved');
}
console.log('capacity repair: current saved facts, readonly, unrelated writes/CTA mutation rejected, recovery context retained');

// Saved reference reads and source windows; the final edit still has to show the evidence.
assert.equal(pictureTimingDecision(13.71,1.03,1.03,false)?.level,'red'); // Cottonday, original
assert.equal(pictureTimingDecision(5.54,1.03,1.03,false)?.level,'red'); // short alone
assert.equal(pictureTimingDecision(6.14,6.20,1.03,true),undefined); // approved reading card
assert.equal(pictureTimingDecision(6.14,1.03,1.03,true,false),undefined); // same intent before the cut has a duration
assert.equal(pictureTimingDecision(6.14,6.20,1.03,false)?.level,'red'); // allocating blank time is insufficient
for(const [speech,window] of [[6.22,5.20],[4.09,2.40],[7.2,6.4],[8.70,5.20],[5,18],[6,3],[3,1]]){
 assert.equal(pictureTimingDecision(speech,window,window,false),undefined);
}
for(const [speech,window] of [[8.89,5.20],[8.701,5.20],[15,10],[19,10]]){
 assert.equal(pictureTimingDecision(speech,window,window,false)?.reason,'capacity');
}
assert.equal(pictureTimingDecision(3.01,1,1,false)?.level,'red');
assert.equal(pictureTimingDecision(10.01,5,5,false)?.level,'red');
assert.equal(pictureTimingDecision(NaN,5,5,false)?.level,'red');
assert.throws(()=>wavSeconds(Buffer.from('not an audio stream')));

const teaching={level:'green' as const,message:'可确认本组',takeaway:'脸下留出完整裤图'};
const timed=withPictureTiming(teaching,pictureTimingDecision(13.71,1.03,1.03,false));
assert.equal(timed.takeaway,teaching.takeaway);
assert.equal(timed.level,'red');
assert(groupProductionHold([{level:timed.level,locked:true}]),'a past editorial lock cannot approve severe padding');
