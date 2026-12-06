import {applyEndingWords,inheritedEndingWords,isConfirmedEndings,isEndingRequests,unrequestedSpokenCommission} from './production-ending-copy';
import {panelSpokenReadings,readSpokenAnswers,editorSpokenReadback,recoverReadingSources,spokenReaderDigest,spokenReaderMessage,spokenTeachingComparison} from './production-spoken-readback';
import {firstCopySchemaForModel} from './production-first-copy';
import {publicEndingSpeechFor,publicEndingSpeechPending} from './blueprint-review-board-ending';
import Ajv from 'ajv';
import {creatorEditingAdvisories,creatorEditingFacts} from './creator-edit-calibration';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import grouped from '../../src/clipmentor/fixtures/grouped-registration-v1.json';
import {creatorFilmQuestions,creatorGroupQuestions} from '../../src/clipmentor/creator-teaching-quality';
import {deliverySectionsFromDoc,openingPerformanceHeadlines} from '../../src/clipmentor/delivery-bindings';
import {confirmedOpeningResultsMatch} from '../../src/clipmentor/delivery-sections';
import {revisionOf} from '../../src/agent/external-edit-session';
import {panelBlueprintConfirmation,readPanelSourceRegistration} from './production-panel-source-requirements';
import {runtimeProfile} from '../runtime-profile';
import {relative,isAbsolute} from 'node:path';
import type {ProjectDoc} from '../../src/editor/types';
import {parseProductionSourceCriteria,sourcePerformanceCriterion,sourceTeachingCriterion} from '../../shared/clipmentor-handoff';
import {productionReferenceSelection} from './production-references';
import {createTeachingRepairScope,writableTeachingUnits} from './production-teaching-repair-scope';
import {sourceBreakdownFailures} from './production-analysis-recovery';
import {planReviewBoards,requiredReviewViewIssues} from './blueprint-review-board';
import {blueprintRepairStopped,repeatedPictureRepair} from './production-decisions';
import {creatorExemplars} from './creator-exemplar-cards';
import {firstCopySpokenSentences,isSpokenViewTour,captureCreatorReference,creatorBlueprintFacts,creatorNarrationRelationships,creatorOpeningMetricsValid,creatorRegressionGaps,creatorReviewIssues,creatorAuthorInstruction,creatorRubricFindings,
 creatorReviewWorksheet,creatorWorksheetGaps,readCreatorChecks,type CreatorConfirmedReference} from './production-creator-quality';

// The performance opening and the two teaching lines are from the approved JUDYDOLL copy.
for (const expected of [
 ['Produk yang sama pun ada videonya.', 'Kenapa video ini boleh catat 339.32k tontonan, 135 unit terjual dan Revenue RM5.31k?', 'Jom tengok cara dia rakam.'],
 ['Dia pilih syot pendek ikut bahagian.', 'Alat dan tempatnya pada muka masuk satu syot, jadi pembeli tahu kat mana berus atau puff diletakkan.'],
 ['Pada 16.8 saat pipi kelihatan.', 'Pada 50.133 saat barulah tepi cawan kelihatan.'],
 ['En. Amir dan Pn. Lina tunjuk palet itu.', 'Dr. Lan bandingkan warnanya.'],
 ['Label itu tertera nama Seri Sdn. Bhd.', 'Lihat nombor pada kotak.'],
 ['Dia tanya, “Yang mana?” sebelum menunjukkan kotak (bukan palet).', 'Kemudian dua kod kelihatan.'],
 ['“Yang mana?”', '(Lihat nombor pada kotak.)', 'Inilah bezanya.'],
]) assert.deepEqual(firstCopySpokenSentences(expected.join(' ')),expected);
const placementLabels=['Luar pipi','Sisi batang hidung','Tepi cuping hidung','Bawah mata'];
assert(isSpokenViewTour('Mula di luar pipi sebelum beralih ke sisi batang hidung. Seterusnya tengok tepi cuping hidung kemudian bawah mata.',placementLabels));
assert(!isSpokenViewTour('Mula pilih klip luar pipi atau bawah mata mengikut bahagian. Kemudian pastikan sisi batang hidung atau tepi cuping hidung jelas bersama alat supaya kedudukan tak tertukar.',placementLabels));
assert(!isSpokenViewTour('Mula di luar pipi kemudian bawah mata.',placementLabels));
import {teachingSourceEvidence} from './production-teaching-baseline';
import {analogyEvidenceWriteFailure} from './teaching-baseline-source';
import {frozenTeachingTopics,sourceTeachingAdvice} from './production-source-policy';

let providerCalls=0;
globalThis.fetch=async()=>{providerCalls++;throw Error('Creator replay forbids provider calls');};
type Row=Record<string,any>;
function current(doc:ProjectDoc,id:string){
 const unit=doc.clipMentorAnalysis!.blueprint.find(entry=>entry.unit_id===id) as unknown as {internal_review:Row};
 const state=unit.internal_review;
 return {candidate:state[state.current_script_candidate],plan:state[state.current_picture_plan]};
}
const registeredEvidence=(doc:ProjectDoc)=>new Set(teachingSourceEvidence(doc.clipMentorAnalysis!).map(item=>item.id));
const shape=(doc:ProjectDoc)=>({value:doc,sha256:'0'.repeat(64),hashMode:'project' as const,assertUnchanged:async()=>{},
 embedded:true,qualityRules:'v1' as const});
const strictDoc=structuredClone(grouped) as unknown as ProjectDoc;
const contactExample=creatorExemplars.get('GM-P04')!;
assert.match(contactExample.limit,/接触被挡住时只写可见位置/u);
assert.match(creatorAuthorInstruction(strictDoc).judgment.join(' '),/决定句、教学方法和口播都须守住同一证据边界/u);
const unit=strictDoc.clipMentorAnalysis!.source_breakdown!.units[0];
const {plan,candidate}=current(strictDoc,unit.unit_id);
assert(candidate.lines.length>1);
delete plan.selected_narration;
const withoutMirror=creatorBlueprintFacts(strictDoc);
assert.equal(withoutMirror[0].lines.length,candidate.lines.length);
assert.deepEqual(creatorRegressionGaps(withoutMirror),[{code:'creator_conclusion_missing',id:unit.unit_id}]);
plan.creator_conclusion_line_id=candidate.lines.find((line:Row)=>line.point_ids.includes(unit.coverage[0].point_id)).id;
assert.equal(creatorRegressionGaps(creatorBlueprintFacts(strictDoc)).length,0);

const before=captureCreatorReference(strictDoc,'v3-00000000','a'.repeat(64),{[unit.unit_id]:'fixture-decision'});
assert(before.groups[0].pictures?.some(picture=>picture.stage==='explanation'&&picture.picture.trim()));
// The approved JUDYDOLL box is visible at 5–7 s within the 3.5–8 s segment.
{
 const doc=structuredClone(strictDoc),analysis=doc.clipMentorAnalysis!,ledger=analysis.source_breakdown!;
 const group=ledger.units[0],point=ledger.points[0],segment=ledger.segments.find(s=>s.segment_id===point.segment_ids[0])!;
 point.segment_ids=[segment.segment_id];
 segment.source_range_seconds=[3.5,8];
 segment.visible_evidence_ids=['box','still','failed'];
 segment.claim_evidence_ids=['speech'];
 point.teaching_basis={method:'举盒认产品',selling_point:'双盘',connection:'观众认出包装',exemplar:'buyer-first',
  must_capture:'包装',claim_limit:'不归属上脸色号',difference:'沿用本片包装',evidence_ids:['box','still','speech','failed']};
 const observation={observation_id:'frames',method:'source_frames_for_main_agent' as const,status:'images_returned' as const,
  source_hash:analysis.source.sourceContentHash!,requested_times_seconds:[7.5],frame_evidence_ids:['still'],at:1};
 analysis.observations=[observation];
 const records={status:'registered',supporting_evidence_ids:[],source_ids:[],text:'fixture'};
 analysis.evidence.push({...records,evidence_id:'box',kind:'visible_action',source_range_seconds:[5,7]},
  {...records,evidence_id:'still',kind:'source_frame',observation_id:'frames',time_seconds:7.5,call_status:'succeeded'},
  {...records,evidence_id:'speech',kind:'original_claim',source_range_seconds:[3.5,8]},
  {...records,evidence_id:'failed',kind:'visible_action',source_range_seconds:[3.5,8],call_status:'failed'});
 const read=(contract:true|'three-layers-v2')=>creatorReviewWorksheet(doc,true,registeredEvidence(doc),
  undefined,undefined,true,true,true,true,contract).groups[0].layers!.differences[0].windows;
 assert.deepEqual(read(true),[[3.5,8]],'the frozen first contract keeps its signed review subject');
 assert.deepEqual(read('three-layers-v2'),[[5,7],[7.5,7.5]],'new review receives only the observed interval or exact returned frame');
 const approval=captureCreatorReference(doc,'v3-00000000','a'.repeat(64),{[group.unit_id]:'approved'});
 assert.deepEqual(approval.groups[0].comparison!.differences[0].windows,read('three-layers-v2'));
 point.teaching_basis.evidence_ids=['speech','failed'];assert.deepEqual(read('three-layers-v2'),[]);
 point.teaching_basis.evidence_ids=['still'];observation.requested_times_seconds=[7.8];assert.deepEqual(read('three-layers-v2'),[]);
 observation.requested_times_seconds=[7.5];observation.source_hash='0'.repeat(64);assert.deepEqual(read('three-layers-v2'),[]);
}
const withDetail=structuredClone(strictDoc);
const detailPhase=current(withDetail,unit.unit_id).plan.phases.find((phase:Row)=>phase.mode==='explanation');
const detailWindow={segment_id:unit.explanation_segment_ids[0],source_range_seconds:detailPhase.source_range_seconds,
 purpose:'当前部位的单独回看',short_label:null};
detailPhase.detail_source_ranges=[detailWindow];
const detailPoint=withDetail.clipMentorAnalysis!.source_breakdown!.points[0];
Reflect.set(detailPoint,'teaching_basis',{...detailPoint.teaching_basis,claim_limit:'只确认画面可见的位置。'});
const withDetailReference=captureCreatorReference(withDetail,'v3-00000000','a'.repeat(64),{[unit.unit_id]:'fixture-decision'});
assert(withDetailReference.groups[0].pictures?.some(picture=>picture.selected?.some(selection=>
 selection.purpose===detailWindow.purpose&&selection.short_label===null)),
 'the first-copy detail window and explicit lack of a label survive confirmation');
const hostedFacts=creatorBlueprintFacts(strictDoc).map(group=>({...group,decision:'fixture-decision'}));
assert.equal(creatorRegressionGaps(hostedFacts,before).length,0);
const relationship={category:'teaching_decision',text:'Show both objects',source:{who:'Editor',reference:'Confirmed selection'},
 rationale:'The objects share a useful reference',reconsiderWhen:'Evidence changes',confirmedDecisionId:'fixture-decision',
 narrationRelationship:'Explain which judgment the shared reference supports'};
const criterion={kind:'source_teaching',source:{assetId:'source',sha256:'0'.repeat(64)},quote:'Confirmed selection',
 closing:{status:'none',note:'No source closing',evidenceRange:[0,1]},guidance:[relationship]};
assert.deepEqual(parseProductionSourceCriteria([criterion]),[criterion]);
const original=strictDoc.clipMentorAnalysis!.source;
const matchingCriterion={...criterion,source:{assetId:original.asset_id,sha256:original.sourceContentHash}};
const panelInput={sourceAssetId:original.asset_id,doneCriteria:[matchingCriterion],panelDelivery:{creatorReference:before,salesAssetHash:before.salesSha256}};
// Same voice and poster, different commissions brief. Text permissions belong to the current audience.
const invitation={narration_ms:'Hubungi kami.',meaning_zh:'联系我们。',caption_lines:['Hubungi kami.'],labels:[]};
const partner={...invitation,narration_ms:'Rujuk storyboard.',caption_lines:['Rujuk storyboard.']};
const endings={new_contact:invitation,existing_partner:partner};
assert(isConfirmedEndings(endings));
assert(!isConfirmedEndings({new_contact:{...invitation,caption_lines:['Komisen 11%.']}}));
const request={new_contact:'在新建联片尾口播报出海报佣金。'};
assert(isEndingRequests(request));
const ctaHash='e'.repeat(64);
const registered={...panelInput.panelDelivery,ctaAssetHash:ctaHash,
 creatorReference:{...before,endings,endingMaterialHashes:{new_contact:ctaHash}}};
const inherited=(delivery:typeof registered & {endingNarrationRequests?:typeof request})=>
 inheritedEndingWords(strictDoc,{...panelInput,panelDelivery:delivery} as never);
assert.deepEqual(inherited(registered),endings);
assert.deepEqual(inherited({...registered,endingNarrationRequests:request}),{existing_partner:partner});
assert.deepEqual(inherited({...registered,ctaAssetHash:'c'.repeat(64)}),{existing_partner:partner});
const compact={action:'set_copy_candidate',record:{delivery_sections:[{section_id:'new_contact',picture:{asset_id:2},evidence_ids:[3]}]}};
const saved=applyEndingWords(compact,inherited(registered),true);
assert.deepEqual(saved.record,{delivery_sections:[{...compact.record.delivery_sections[0],line:invitation}]});
assert(!('line' in compact.record.delivery_sections[0]));
const withRequest=applyEndingWords(compact,inherited({...registered,endingNarrationRequests:request}),true);
assert.deepEqual(withRequest,compact);
const commissioned={...invitation,narration_ms:'Poster Rootify tunjuk komisen 11%.',meaning_zh:'海报标示 11% 佣金。',
 caption_lines:['Poster Rootify tunjuk komisen 11%.']};
const invitationSections=[{section_id:'new_contact',kind:'creator_invitation',line:commissioned}];
const legacyReference={...before,endings:{new_contact:commissioned}};
assert.deepEqual(inheritedEndingWords(strictDoc,{...panelInput,panelDelivery:{...registered,creatorReference:legacyReference}}),
 {new_contact:commissioned},'historical writer still inherits its approved words');
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播报百分之五的佣金。'}),'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播报百分之十一的佣金。'}),undefined);
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播报佣金，比例是5%。'}),'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播可以说佣金，不要说11%。'}),'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections), 'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,{existing_partner:request.new_contact}), 'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播只邀请联系。海报标示11%佣金。'}), 'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'不要在口播里说佣金。'}), 'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,request), undefined);
assert.equal(unrequestedSpokenCommission(invitationSections,{new_contact:'片尾口播报 5% 佣金。'}), 'new_contact');
assert.equal(unrequestedSpokenCommission(invitationSections,undefined,{new_contact:commissioned}),undefined);
assert.equal(unrequestedSpokenCommission([{...invitationSections[0],line:{...commissioned,narration_ms:'Komisen dua puluh peratus.'}}],
 undefined,{new_contact:commissioned}), 'new_contact');
assert.equal(unrequestedSpokenCommission([{...invitationSections[0],line:invitation,picture:{description:'海报标示11%佣金。'}}]), undefined);
assert.equal(unrequestedSpokenCommission([{section_id:'performance_opening',line:commissioned}]),undefined);
{
 const fixture=JSON.parse(await readFile(new URL('./fixtures/blueprint-review-board-20261031.json',import.meta.url),'utf8'));
 const doc=fixture.cases.newBinding as ProjectDoc;
 const section=deliverySectionsFromDoc(doc).find(s=>s.kind==='creator_invitation')!;
 const board=planReviewBoards(shape(doc)).plans[0];
 const row=board.rows.find(row=>row.stage==='closing')!;
 const legacyScope={ctaAssetHash:section.picture.sha256,salesAssetHash:before.salesSha256,
   creatorReference:{...legacyReference,originalSha256:doc.clipMentorAnalysis!.source.sourceContentHash!,endings:{new_contact:section.line}}};
 assert.deepEqual(publicEndingSpeechFor(doc,{sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,panelDelivery:legacyScope}),[],
   'legacy writer inheritance alone does not authorize public commission copy on a different poster');
 const scope={audience:'new_contact' as const,ctaAssetHash:section.picture.sha256,endingNarrationRequests:request};
 const authority=publicEndingSpeechFor(doc,{sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,panelDelivery:scope});
 assert(publicEndingSpeechPending(row),'detached copy has no audience permission by default');
 assert(!publicEndingSpeechPending(row,authority),'the approved Green Makes spoken request is visible');
 assert(publicEndingSpeechPending({...row,asset_hash:'a'.repeat(64)},authority));
 assert(publicEndingSpeechPending({...row,unit_id:'existing_partner'},authority));
 assert(publicEndingSpeechPending({...row,lines:row.lines.map(line=>({...line,ms:line.ms+' Komisen dua puluh peratus.'}))},authority));
 assert(publicEndingSpeechPending({...row,lines:row.lines.map(line=>({...line,ms:'Hubungi kami.',zh:'联系合作。',cards:[['Komisen 11%.']]}))},authority));
}
const schema=firstCopySchemaForModel({name:'revise_clipmentor_analysis',input_schema:{type:'object'}},{new_contact:invitation});
const deliverySchema=(schema.input_schema.properties as Row).record.properties.delivery_sections.items;
const canSubmit=new Ajv({strict:false}).compile(deliverySchema);
const section={...compact.record.delivery_sections[0],picture:{asset_id:2,description:'海报'}};
assert(canSubmit(section));assert(!canSubmit({...section,section_id:'existing_partner'}));
assert(canSubmit({...section,section_id:'existing_partner',line:partner}));
const spoken=[{unit_id:'hidden-teaching-purpose',decision:'confirmed-choice',lines:[{narration:'Rakam dekat ikut bahagian muka.'}]}];
assert.deepEqual(spokenReaderMessage(spoken),[{group:1,lines:['Rakam dekat ikut bahagian muka.']}]);
{
 const script=[{unit_id:'confirmed-decision-hidden',decision:'never reveal the answer',
  lines:[{narration:'Pada kotak dan botol.'},{narration:'Tengok bunganya, bukan warna pink saja. Corak itu sama.'}]}];
 const rule='three-layers-v4';
 assert.deepEqual(spokenReaderMessage(script,rule),[{group:1,phrases:[
  {line:1,choice:1,text:'Pada kotak dan botol.'},{line:2,choice:2,text:'Tengok bunganya,'},
  {line:2,choice:3,text:'bukan warna pink saja.'},{line:2,choice:4,text:'Corak itu sama.'}]}]);
 const heard='下次我会先找盒瓶共同花纹，再来认款。';
 const reply=JSON.stringify([{group:1,heard,notice_choices:[2,2,99,{choice:3,words:[2,3]},{choice:4,words:[0,12]}]}]);
 const selected=readSpokenAnswers(reply,script,true,rule);
 const wordStart=script[0].lines[1].narration.indexOf('warna pink');
 assert.deepEqual(selected,[{unit_id:script[0].unit_id,heard,protectedSpans:[
   {line:2,sentence:1,start:0,end:'Tengok bunganya,'.length},{line:2,sentence:1,start:wordStart,end:wordStart+'warna pink'.length},
   {line:2,sentence:2,start:0,end:'Corak itu sama.'.length}]}],'the chosen phrase stands when a narrower word range cannot be located');
 assert.deepEqual(readSpokenAnswers(JSON.stringify([{group:1,heard,notice_choices:[{choice:99,words:[1,2]}]}]),script,true,rule)[0].protectedSpans,[]);
 assert.deepEqual(readSpokenAnswers(reply,script,true,'three-layers-v3'),[{unit_id:script[0].unit_id,heard}]);
 assert.deepEqual(readSpokenAnswers(JSON.stringify([{group:1,heard}]),script,true,rule)[0].protectedSpans,[]);
 assert.notEqual(spokenReaderDigest(script,rule),spokenReaderDigest([{...script[0],lines:script[0].lines.toReversed()}],rule));
 const v5='three-layers-v5';
 const message=spokenReaderMessage([...script,...script],v5);
 const expected={transcript:'Pada kotak dan botol.\nTengok bunganya, bukan warna pink saja. Corak itu sama.',choices:[[[1]],[[2,3],[4]]]};
 assert.deepEqual(message,[{group:1,...expected},{group:2,...expected}],'each group has one continuous transcript and a local, text-free locator');
 assert.deepEqual(readSpokenAnswers(reply,script,true,v5),selected,'the numeric choices still protect the exact spoken words');
 assert.notEqual(spokenReaderDigest(script,v5),spokenReaderDigest(script,rule));
 const echo='Botol itu, botol itu, botol itu masih kelihatan.';
 const repeated=[{unit_id:'repeated',lines:[{narration:echo}]}];
 const chosen=readSpokenAnswers(JSON.stringify([{group:1,heard,notice_choices:[{choice:3,words:[1,2]}]}]),repeated,true,v5)[0];
 const basis=[{sentences:[echo]}];
 assert.deepEqual(editorSpokenReadback(chosen,basis,v5).noticed,[{line:1,sentence:1,words:[5,6],quote:'botol itu'}]);
 assert.deepEqual(editorSpokenReadback(chosen,basis,rule).noticed,['botol itu'],'an archived reader uses its original editor projection');
 // Green Makes T: the two surfaces are visible before the narration explains what the buyer can check.
 const visible='Gelas tu mula-mula didekatkan ke bibir, tapi bila gelas beralih ke tepi, baru nampak semula bibir yang berkilat bersama rim gelas.';
 const purpose='Dua bahagian itulah yang pembeli boleh perhatikan untuk cari kesan warna,';
 const boundary='tapi tangan menutup bahagian yang mungkin bersentuh, jadi kita tak boleh pastikan gelas kena bibir atau warna berpindah.';
 const green={unit_id:'U03',lines:[{narration:visible+' '+purpose+' '+boundary}]};
 const greenRead=readSpokenAnswers(JSON.stringify([{group:1,heard:'我会等露出唇面和杯沿，让人找是否留色。',notice_choices:[4]}]),[green],true,v5)[0];
 assert.deepEqual(editorSpokenReadback(greenRead,[{sentences:[visible,purpose+' '+boundary]}],v5).noticed,
  [{line:1,sentence:2,words:[1,11],quote:purpose}],'the buyer’s observation purpose reaches the editor separately from the objects and the claim limit');
}
// Same words can be reviewed twice. Only the sealed answer from this review's blind request belongs on its board.
{
 const {digestValue}=await import('../agent-runs/store-values');
 const transcript=[...spoken,{unit_id:'another-group',lines:[{narration:'Lihat bahagian itu.'}]}];
 const digest=spokenReaderDigest(transcript),epoch='copy_review:initial:2:',key=epoch+'blind-spoken:'+digest,reviewKey=epoch+'teaching-baseline:original';
 const sealed=[{unit_id:spoken[0].unit_id,heard:'我能定位工具。'},{unit_id:'another-group',heard:'我能看清部位。'}];
 const raw=JSON.stringify(sealed.map((item,i)=>({group:i+1,heard:item.heard})));
 const events=[{id:1,type:'text-delta',data:{text:raw},rawTextDigest:digestValue(raw)},{id:2,type:'done',data:{status:'completed'}}];
 const task={projectId:'isolated',createdAt:1,input:{author:{model:'test',provider:'test'}},
  effects:{[key]:{kind:'model',status:'completed',operationId:'reader',result:sealed}}};
 const run={projectId:task.projectId,runId:'reader',createdAt:2,context:{transportStatus:'completed'},askOnly:true,
  backend:'api',provider:'test',modelId:'test',userInputDigest:digest,events:events.map(serverEvent=>({createdAt:3,summary:JSON.stringify({serverEvent})}))};
 // Previously signed blind readings must still resolve after updating the service.
 const historicalDigest='5c2be415772f266639d84470f26e6aab35bef1e1788f3ea40f0bf02c8062cb58';
 assert.equal(spokenReaderDigest(transcript,'three-layers-v2'),historicalDigest);
 const editorialDigest=spokenReaderDigest(transcript,'three-layers-v3');
 assert.equal(editorialDigest,'7c9f5e6cad973129923bcbbaf15c86b6a511240186b0ea17ce0f46a59438a190');
 assert.notEqual(editorialDigest,historicalDigest);
 const editorialKey=epoch+'blind-spoken:'+editorialDigest;
 const editorialTask={...task,input:{...task.input,blueprintGeneration:{spokenReview:'three-layers-v3'}},effects:{[editorialKey]:task.effects[key]}};
 assert.equal(recoverReadingSources(editorialTask as never,reviewKey,transcript).length,2);
 const newer={...editorialTask,input:{...task.input,blueprintGeneration:{spokenReview:'three-layers-v4'}}};
 assert.notEqual(spokenReaderDigest(transcript,'three-layers-v4'),editorialDigest);
 const v4Digest=spokenReaderDigest(transcript,'three-layers-v4');
 assert.equal(v4Digest,'dc9d432e9600b8d5ef47e182570bbe6f85f013fd009c779ffa7744e3d6817183');
 const v5Task={...newer,input:{...task.input,blueprintGeneration:{spokenReview:'three-layers-v5'}}};
 assert.equal(recoverReadingSources({...v5Task,effects:{[epoch+'blind-spoken:'+v4Digest]:task.effects[key]}} as never,reviewKey,transcript).length,0,
  'a new continuous reading cannot use an earlier indexed reading as its original verdict');
 const v5Key=epoch+'blind-spoken:'+spokenReaderDigest(transcript,'three-layers-v5');
 assert.equal(recoverReadingSources({...v5Task,effects:{[v5Key]:task.effects[key]}} as never,reviewKey,transcript).length,2);
 assert.equal(recoverReadingSources(newer as never,reviewKey,transcript).length,2,'an already sealed v4 free read remains readable');
 assert.equal(recoverReadingSources({...editorialTask,effects:task.effects} as never,reviewKey,transcript).length,0);
 const sources=recoverReadingSources(task as never,reviewKey,transcript);
 assert.equal(sources.length,2);
 const read=()=>panelSpokenReadings(task as never,[run] as never,sources,4);
 assert.deepEqual([...read().values()],sealed.map(r=>r.heard));
 assert.equal(panelSpokenReadings(task as never,[run] as never,sources,1).size,0);
 for(const event of run.events){
  for(const timestamp of [4,5,NaN,1]){
   event.createdAt=timestamp;
   assert.equal(read().size,0,'an unsealed or undatable blind answer cannot establish prior knowledge');
  }
  event.createdAt=3;
 }
 assert.equal(read().size,2);
 assert.equal(recoverReadingSources(task as never,reviewKey,transcript.toReversed()).length,0);
 assert.equal(recoverReadingSources(task as never,reviewKey.replace('initial:2','initial:3'),transcript).length,0);
 sealed.reverse();assert.equal(read().size,0);
 sealed.reverse();run.events[0].summary=JSON.stringify({serverEvent:{...events[0],rawTextDigest:'x'}});assert.equal(read().size,0);
}
const referenceLines=[{confirmedDecisionId:'confirmed-choice',phases:[{narration:{text:'Dia pilih syot pendek ikut bahagian.'}}]}];
assert.deepEqual(spokenTeachingComparison(spoken,[{unit_id:spoken[0].unit_id,heard:'按部位拍近景'}],referenceLines)[0],
 {unit_id:spoken[0].unit_id,current:['Rakam dekat ikut bahagian muka.'],heard:'按部位拍近景',confirmed:['Dia pilih syot pendek ikut bahagian.']});
assert(!('confirmed' in spokenTeachingComparison([{...spoken[0],decision:'another-choice'}],[],referenceLines)[0]));
const registeredOnly=[{confirmedDecisionId:'confirmed-choice',text:'按现行编辑决定给自己的观众示范一个用法'}];
assert.deepEqual(spokenTeachingComparison(spoken,[],[],true,registeredOnly)[0].confirmedTeaching,{registeredDecision:registeredOnly[0].text});
assert.equal(spokenTeachingComparison([{...spoken[0],decision:undefined}],[],[],true,registeredOnly)[0].confirmedTeaching,undefined);
const combined=spokenTeachingComparison(spoken,[],[{...referenceLines[0],comparison:{decision:'旧决定'}}],true,registeredOnly)[0].confirmedTeaching;
assert(combined && !('decision' in combined) && combined.registeredDecision===registeredOnly[0].text && combined.windows?.length===1);
const topics=frozenTeachingTopics(strictDoc,{input:panelInput as never})!;
const localAdvice=(doc:ProjectDoc,input=panelInput)=>sourceTeachingAdvice(topics,doc,{input:input as never});
assert('approvedPictures' in localAdvice(strictDoc));
const boundPhase=before.groups[0].pictures?.find(picture=>picture.narration);
assert(boundPhase?.narration&&candidate.lines.some((line:Row)=>line.narration_ms===boundPhase.narration?.text));
assert.deepEqual(withDetailReference.groups[0].claimLimits,['只确认画面可见的位置。']);
assert.deepEqual(panelBlueprintConfirmation(withDetailReference,[matchingCriterion]).fields,
 ['教学决定与顺序','回看窗口与选镜理由','口播原句与对应画面','事实边界']);
assert.deepEqual(panelBlueprintConfirmation(withDetailReference,[matchingCriterion],0).fields,['教学决定与顺序','事实边界'],
 'the workbench must not list unusable source windows or the narration bound to them');
assert(!('approvedPictures' in localAdvice(strictDoc,{...panelInput,panelDelivery:{...panelInput.panelDelivery,salesAssetHash:'b'.repeat(64)}})));
const compared=structuredClone(withDetailReference);
compared.groups[0].comparison={decision:'用近景看清落点',differences:[{
 method:'工具和脸入镜',product:'展示用法',effect:'能定位',comparison:'不同于只拍盘面',windows:[[1,2],[8,9]]}]};
assert(panelBlueprintConfirmation(compared,[matchingCriterion],4).fields.includes('同品类做法对照'));
assert(!panelBlueprintConfirmation(compared,[matchingCriterion],1).fields.includes('原片做法、产品依据与窗口'));
const v2Context=localAdvice(strictDoc,{...panelInput,panelDelivery:{...panelInput.panelDelivery,creatorReference:compared},
 blueprintGeneration:{qualityRules:'v1',spokenReview:'three-layers-v2'}} as typeof panelInput);
assert('approvedPictures' in v2Context);
const historic=v2Context.approvedPictures?.groups[0].comparison?.differences[0];
assert(historic&&'contextSegments' in historic);
assert.deepEqual(historic.windows,[]);assert.deepEqual(historic.contextSegments,[[1,2],[8,9]]);
const otherOriginal=structuredClone(strictDoc);
otherOriginal.clipMentorAnalysis!.source.sourceContentHash='b'.repeat(64);
assert(!('approvedPictures' in localAdvice(otherOriginal)));
const legacy=structuredClone(before);
delete legacy.groups[0].pictures;
assert(!('approvedPictures' in localAdvice(strictDoc,{...panelInput,panelDelivery:{...panelInput.panelDelivery,creatorReference:legacy}})));
for(const guidance of [{...relationship,narrationRelationship:' '},{...relationship,confirmedDecisionId:undefined},
 {...relationship,category:'fact_boundary'}])
 assert.throws(()=>parseProductionSourceCriteria([{...criterion,guidance:[guidance]}]),/source_criteria_invalid/);
const required=creatorNarrationRelationships(parseProductionSourceCriteria([criterion]).flatMap(entry=>'guidance' in entry?entry.guidance:[]));
assert.deepEqual(creatorRegressionGaps(hostedFacts,before,required),[]);
assert.deepEqual(creatorRegressionGaps(hostedFacts.map(group=>({...group,narrated:false,conclusion:undefined})),before,required),
 [{code:'creator_narration_relationship_missing',id:unit.unit_id}]);
assert.deepEqual(creatorRegressionGaps(creatorBlueprintFacts(strictDoc),undefined,required),
 [{code:'creator_narration_relationship_missing',id:'fixture-decision'}]);
const duplicateLine=structuredClone(strictDoc);
const duplicate=current(duplicateLine,unit.unit_id);
duplicate.candidate.lines.push(structuredClone(duplicate.candidate.lines.find((line:Row)=>line.id===plan.creator_conclusion_line_id)));
assert.deepEqual(creatorRegressionGaps(creatorBlueprintFacts(duplicateLine)),[],'existing declarations keep their earlier conclusion rules');
assert.deepEqual(creatorRegressionGaps(creatorBlueprintFacts(duplicateLine).map(group=>({...group,decision:'fixture-decision'})),undefined,required),
 [{code:'creator_narration_relationship_missing',id:unit.unit_id}]);
assert(creatorRegressionGaps([...hostedFacts,{...hostedFacts[0],unit_id:'extra',decision:undefined}],before)
 .some(issue=>issue.code==='creator_confirmed_group_order_changed'));
assert(creatorRegressionGaps(hostedFacts.map(group=>({...group,originalSeconds:group.originalSeconds*2})),before)
 .some(issue=>issue.code==='creator_original_expanded'));
candidate.lines.push({...candidate.lines[0],id:'overlong-copy',narration_ms:'ucapan '.repeat(110).trim()});
const expandedCopy=creatorBlueprintFacts(strictDoc).map(group=>({...group,decision:'fixture-decision'}));
assert(creatorRegressionGaps(expandedCopy,before)
 .some(issue=>issue.code==='creator_copy_expanded'));
assert(!creatorRegressionGaps(expandedCopy,before,undefined,true).some(issue=>issue.code==='creator_copy_expanded'));
const initialLength=candidate.lines.length;
assert(initialLength>5);
unit.coverage[0].treatment='visual_only';
unit.coverage[0].reason='视觉细节仅作支持。';
delete plan.creator_conclusion_line_id;
assert.equal(creatorBlueprintFacts(strictDoc)[0].narrated,true);
assert.equal(creatorRegressionGaps(creatorBlueprintFacts(strictDoc))[0].code,'creator_conclusion_missing');

assert.equal(creatorOpeningMetricsValid({views:'339.32k',units:'135',revenue:'RM5.31k'}),true);
assert.equal(creatorOpeningMetricsValid({views:'339,320',units:'1 235',revenue:'MYR 5,310.00'}),true);
assert.equal(creatorOpeningMetricsValid({views:'N/A',units:'135',revenue:'RM5.31k'}),false);
assert.equal(creatorOpeningMetricsValid(undefined),false);
assert(blueprintRepairStopped({status:'blocked',error:'Error: creator_quality_repair_no_progress U:opening'}));
assert(blueprintRepairStopped({status:'blocked',error:'Error: creator_opening_metrics_unconfirmed: 待核实'}));

{
 const known=structuredClone(grouped) as unknown as ProjectDoc;
 const ledger=known.clipMentorAnalysis!.source_breakdown!;
 const unit=ledger.units[0], currentUnit=current(known,unit.unit_id);
 const plan=currentUnit.plan, candidate=currentUnit.candidate;
 const phase=plan.phases.find((entry:Row)=>entry.mode==='explanation');
 assert(phase);
 const line=candidate.lines.find((entry:Row)=>entry.id===phase.line_id);
 assert(line);
 const point=ledger.points.find(item=>line.point_ids.includes(item.point_id))!;
 const segment=ledger.segments.find(item=>point.segment_ids.includes(item.segment_id)
  &&item.source_range_seconds[0]<=line.source_seconds[0]&&item.source_range_seconds[1]>=line.source_seconds[0])!;
 assert(segment);
 const position=line.source_seconds[0];
 const contextId='fixture-context-still';
 ledger.segments.push({...structuredClone(segment),segment_id:contextId});
 unit.explanation_segment_ids.push(contextId);
 phase.context_source_ranges=[{segment_id:contextId,source_range_seconds:[position,position],purpose:'辨认共同参照'}];
 plan.viewer_stage_cues.layout={placement:'top_strip'};
 plan.creator_conclusion_line_id=line.id;
 line.labels=['Rujukan bersama'];
 line.labels_zh=['共同参照'];
 delete plan.selected_narration;
 assert.equal(creatorEditingFacts(known).groups[0].stills[0].label,'Rujukan bersama');
 assert.deepEqual(creatorRubricFindings(known),[]);
 const termDoc=structuredClone(known);
 const termLine=current(termDoc,unit.unit_id).candidate.lines.find((item:Row)=>item.id===line.id);
 termLine.narration_ms='Dia tunjuk cara hubungi Customer Care pada label.';
 assert(!creatorRubricFindings(termDoc).some(gap=>gap.code==='creator_copy_buyer_term'));
 termLine.narration_ms='Masa jatuh, kekalkan kamera di tempat jatuh sampai angkat semula, baru nampak pecah ke tak.';
 assert(!creatorRubricFindings(termDoc).some(gap=>gap.code==='creator_copy_buyer_term'),'peer advice does not need a buyer noun');
 termLine.narration_ms='Kaedah ini buat pelanggan nampak perbezaannya.';
 assert(creatorRubricFindings(termDoc).some(gap=>gap.code==='creator_copy_buyer_term'));
 assert(!creatorRubricFindings(termDoc,undefined,true).some(gap=>gap.code==='creator_copy_buyer_term'));

 const suspect=structuredClone(known);
 const suspectUnit=current(suspect,unit.unit_id);
 const suspectLine=suspectUnit.candidate.lines.find((item:Row)=>item.id===line.id);
 suspectLine.labels=['Bahagian lain'];suspectLine.labels_zh=['另一位置'];
 const finding={code:'picture_plan_creator_still_annotation_missing',id:unit.unit_id,targets:[`${line.id} / ${contextId} / 源帧 ${Math.floor(position*known.clipMentorAnalysis!.source.fps)}`]};
 assert.deepEqual(creatorRubricFindings(suspect),[finding]);
 const sameFrame=structuredClone(known), collisionId='fixture-same-frame';
 const collision= sameFrame.clipMentorAnalysis!.source_breakdown!;
 collision.units[0].explanation_segment_ids.push(collisionId);
 collision.segments.push({...structuredClone(segment),segment_id:collisionId});
 const collidePlan=current(sameFrame,unit.unit_id).plan;
 collidePlan.phases.find((row:Row)=>row.line_id===line.id).context_source_ranges.push({
  segment_id:collisionId,source_range_seconds:[position,position],purpose:'辨认共同参照',
 });
 assert.deepEqual(creatorRubricFindings(sameFrame).map(gap=>gap.code),[finding.code,finding.code]);

 const issue=(...rows:Row[])=>'blueprint_stage_incomplete:'+JSON.stringify(rows);
 assert(repeatedPictureRepair(issue(finding,{code:'picture_plan_phase_range_invalid',id:unit.unit_id}),issue(finding)));
 assert.equal(repeatedPictureRepair(issue(finding),issue({...finding,targets:['other-line']})),undefined);
 const wrongColor=structuredClone(known);
 current(wrongColor,unit.unit_id).plan.viewer_stage_cues.layout.revisit={color:'#334455'};
 assert(creatorRubricFindings(wrongColor).some(gap=>gap.code==='picture_plan_creator_stage_visual_invalid'));
 const noWorksheet=creatorAuthorInstruction(known,[],undefined,true);
 assert(noWorksheet.exemplar_index?.some(entry=>entry.id==='GM-P06'));
 unit.teaching_selection={decision:'保留共同参照',first_glance:'看出差异',omission_loss:'看不出相对差异',basis:'observed',buyer_roles:['reassurance'],creator_quality:{next_decision:'下一条保留共同参照。',narration_why:'保证两边在同一参照。',still_focus:'停留看可见位置。',
  analogy:{entry:'BT-02',evidence_ids:[...registeredEvidence(known)].slice(0,1),application:'用共同参照辅助读图。',difference:'本片没有织物。'}}};
 assert.equal(creatorAuthorInstruction(known,[],undefined,true).groups?.[0].exemplar?.id,'BT-02');
 const worksheet=creatorReviewWorksheet(known,true,registeredEvidence(known),undefined,undefined,true);
 const row=(question:string)=>({question,status:'ok',answer:'符合现行稿和本片原料。'});
 const verdict={
  film:[...creatorFilmQuestions,'stage_visual'].map(row),
  groups:[{unit_id:unit.unit_id,checks:[...creatorGroupQuestions,'evidence_boundary','copy_form','picture_support'].map(row),
   conclusion_line_id:line.id,analogy:{status:'fix',answer:'只看到和弱范例的做法不同。'}}],
 };
 assert.deepEqual(creatorReviewIssues(readCreatorChecks(verdict,worksheet)),[]);
 // The same approved film can contain a useful demonstration and an explanation
 // a first-time viewer interpreted differently. Calibrate each selected example.
 for(const [entry,strength,inIndex] of [['GM-P01-first-view','weak',true],['GM-P02-first-view','weak',true],
   ['GM-P01','strong',false],['GM-P02','strong',false],['GM-P04','strong',true]] as const){
  assert.equal(noWorksheet.exemplar_index?.some(item=>item.id===entry),inIndex,entry+' fresh selection');
  const sample=structuredClone(known);
  sample.clipMentorAnalysis!.source_breakdown!.units[0].teaching_selection!.creator_quality!.analogy.entry=entry;
  const author=creatorAuthorInstruction(sample,[],undefined,true).groups![0].exemplar!;
  const review=creatorReviewWorksheet(sample,true,registeredEvidence(sample),undefined,undefined,true);
  assert.equal(author.anchor.strength,strength,entry+' author');
  assert.equal(review.groups[0].analogy?.strength,strength,entry+' reviewer');
  const analogies=creatorReviewIssues(readCreatorChecks(verdict,review)).map(issue=>issue.key);
  assert.deepEqual(analogies,strength==='weak'?[]:[unit.unit_id+':analogy']);
  const actualGap=structuredClone(verdict);
  const decision=actualGap.groups[0].checks.find(check=>check.question==='next_decision')!;
  Object.assign(decision,{status:'fix',answer:'只能复述人物经历，说不出自己会怎样示范。'});
  assert(creatorReviewIssues(readCreatorChecks(actualGap,review)).some(issue=>issue.key===unit.unit_id+':next_decision'));
 }
 const selection=creatorReviewWorksheet(known,false,registeredEvidence(known),undefined,undefined,true,false,false,false,'three-layers-v2');
 const selectionVerdict=structuredClone(verdict);
 selectionVerdict.film=selectionVerdict.film.filter(check=>creatorFilmQuestions.some(name=>name===check.question));
 for(const group of selectionVerdict.groups){
  Reflect.deleteProperty(group,'conclusion_line_id');
  group.checks=group.checks.filter(check=>creatorGroupQuestions.some(name=>name===check.question));
 }
 const expandedSelection=structuredClone(selectionVerdict);
 const extra={question:'evidence_boundary',status:'fix' as const,answer:'原片只能确认一位试闻者。'};
 expandedSelection.groups[0].checks.push(extra);
 assert.throws(()=>readCreatorChecks(expandedSelection,selection),/creator_review_criteria_invalid/,
  'an unaddressed negative finding cannot turn into a clean selection pass');
 const blockedSelection=readCreatorChecks(expandedSelection,selection,undefined,true);
 assert.deepEqual(blockedSelection,readCreatorChecks(selectionVerdict,selection),
  'an independently established selection rejection can retain valid scope despite an extra copy criterion');
 const harmless=structuredClone(expandedSelection);
 harmless.groups[0].checks.at(-1)!.status='ok';
 assert.deepEqual(readCreatorChecks(harmless,selection),blockedSelection);
 const missing=structuredClone(expandedSelection);
 missing.groups[0].checks.shift();
 assert.throws(()=>readCreatorChecks(missing,selection,undefined,true),/creator_review_criteria_invalid/);
 const duplicate=structuredClone(expandedSelection);
 duplicate.groups[0].checks.push(duplicate.groups[0].checks[0]);
 assert.throws(()=>readCreatorChecks(duplicate,selection,undefined,true),/creator_review_criteria_invalid/);
 const invented=structuredClone(expandedSelection);
 invented.groups[0].checks.at(-1)!.question='invented_question';
 assert.throws(()=>readCreatorChecks(invented,selection,undefined,true),/creator_review_criteria_invalid/);
 const withReadback=creatorReviewWorksheet(known,true,registeredEvidence(known),undefined,new Map(),true,true,true);
 assert.throws(()=>readCreatorChecks(verdict,withReadback),/creator_review_criteria_invalid/,
  'an old all-pass response cannot clear the new review without the independent readback');
 const generic=structuredClone(verdict);
 generic.groups[0].checks.push({question:'teaching_readback',status:'fix',answer:'有购买参照却漏讲哪一刻应保留两件对象同框。'});
 assert.deepEqual(creatorReviewIssues(readCreatorChecks(generic,withReadback)),
  [{key:unit.unit_id+':teaching_readback',reason:generic.groups[0].checks.at(-1)!.answer}]);
 const broken=structuredClone(verdict);
 broken.groups[0].checks.at(-1)!.status='fix';
 assert.deepEqual(creatorReviewIssues(readCreatorChecks(broken,worksheet)).map(item=>item.key),[unit.unit_id+':picture_support']);
 const playback=structuredClone(broken);
 Object.assign(playback.groups[0].checks.at(-1)!,{picture_repair:'group_playback'});
 assert.equal(readCreatorChecks(playback,worksheet).groups[0].checks.at(-1)?.picture_repair,'group_playback');
 playback.groups[0].checks.at(-1)!.status='ok';
 assert.equal(readCreatorChecks(playback,worksheet).groups[0].checks.at(-1)?.picture_repair,undefined);
 const unknown=structuredClone(verdict);
 unknown.groups[0].checks.at(-1)!.question='new_threshold_invented_by_reviewer';
 assert.throws(()=>readCreatorChecks(unknown,worksheet),/creator_review_criteria_invalid/);
 const bounds={originalShare:{low:.4,high:.6,margin:.12},stillsPerGroup:{low:0,high:2,margin:1}};
 assert.deepEqual(creatorEditingAdvisories({originalShare:.68,stillsPerGroup:2},bounds),[]);
 assert.deepEqual(creatorEditingAdvisories({originalShare:.86,stillsPerGroup:5},bounds).map(v=>v.question),['balance','picture_support']);
 assert.deepEqual(creatorEditingAdvisories({stillsPerGroup:1},undefined),[]);
 console.log('Creator v3 replay passed: same-line still annotation, phase colors, scoped repeated gaps, weak example, and outlier advisories.');
}

const [snapshot,reusablePath]=process.argv.slice(2);
if(snapshot&&reusablePath){
 const saved=JSON.parse(await readFile(snapshot,'utf8')) as ProjectDoc;
 const registration=JSON.parse(await readFile(reusablePath,'utf8'));
 const reference=registration.creatorReference as CreatorConfirmedReference;
 assert.equal(revisionOf(saved),reference.revision);
 const teaching=sourceTeachingCriterion(registration.doneCriteria);
 const performance=sourcePerformanceCriterion(registration.doneCriteria);
 assert(teaching&&'guidance' in teaching&&teaching.reviewViews&&performance);
 const local=relative(runtimeProfile().rootDir,reusablePath);
 if(!isAbsolute(local)&&!local.startsWith('..')&&process.env.OPENCHATCUT_DATA_DIR){
  const source={id:'incoming-original',sourceContentHash:reference.originalSha256};
  const sales={id:'incoming-sales',sourceContentHash:reference.salesSha256};
  const inherited=await readPanelSourceRegistration('new-replay-intake',source,sales);
  assert.deepEqual(inherited?.creatorReference,reference);
  assert.equal(sourcePerformanceCriterion(inherited?.doneCriteria??[])?.source.assetId,source.id);
  assert.equal(sourcePerformanceCriterion(inherited?.doneCriteria??[])?.evidence.assetId,sales.id);
  assert.equal(await readPanelSourceRegistration('new-replay-intake',{...source,sourceContentHash:'0'.repeat(64)},sales),undefined);
  assert.equal(await readPanelSourceRegistration('new-replay-intake',source,{...sales,sourceContentHash:'1'.repeat(64)}),undefined);
 }
 const ids=reference.groups.map(group=>group.id);
 const doc=structuredClone(saved), ledger=doc.clipMentorAnalysis!.source_breakdown!;
 const answers=[
  ['先亮妆面再亮带编号双盘','一眼看出两盘怎么对编号','不知道妆面悬念如何接到可比双盘','下条先露实际妆面，再让两盘和编号同框','先吊起产品好奇，再给两盘对号的共同参照','停留看两个编号和相邻棕色格','JD-opening-pair'],
  ['分部位近拍工具与落点','一眼看到工具该落在哪里','只看动作无法跟拍关键部位','下条为每个关键落点选能辨认位置的近镜','将面部位置和工具放在同一镜，省去观众猜测','看工具接触位置及各部位短标','JD-application'],
  ['示范后侧转露出颊面','妆面和脸颊轮廓一起可见','会错过怎样交代动作之后的结果','下条等手离开脸，再保留斜侧角','无遮挡斜角让颊面可读，和开场承担不同任务','看无遮挡的颊面及轮廓','JD-finish'],
 ];
 ledger.creator_quality={opening:'据实报播放、销量和成交额，用同款问题带进实际拍法。',
  balance:'原声让达人先看实际画面，短句讲清何时保留参照、示范落点和露出结果。'};
 for(const [index,group] of ledger.units.entries()){
  const [decision,first_glance,omission_loss,next_decision,narration_why,still_focus,entry]=answers[index];
  const point=ledger.points.find(item=>item.point_id===group.coverage.find(item=>item.treatment==='explain')?.point_id)!;
  const evidence=point.teaching_basis!.evidence_ids.filter(id=>registeredEvidence(doc).has(id));
  group.teaching_selection={...group.teaching_selection!,decision,first_glance,omission_loss,
   creator_quality:{next_decision,narration_why,still_focus,confirmed_decision_id:ids[index],
    analogy:{entry,evidence_ids:evidence,application:narration_why,difference:'画面仅证明本片可见关系与实际示范。'}}};
  const own=current(doc,group.unit_id);
  own.plan.creator_conclusion_line_id=own.candidate.lines[1].id;
 }
 assert.deepEqual(creatorWorksheetGaps(doc,ids,registeredEvidence(doc)),[]);
 const missingAnalogy=structuredClone(doc);
 const firstUnit=missingAnalogy.clipMentorAnalysis!.source_breakdown!.units[0];
 Reflect.deleteProperty(firstUnit.teaching_selection!.creator_quality!,'analogy');
 assert(creatorWorksheetGaps(missingAnalogy,ids,registeredEvidence(missingAnalogy)).includes(firstUnit.unit_id+':analogy'));
 const referenceMenu=productionReferenceSelection(()=>doc,doc.clipMentorAnalysis!.source.asset_id,new AbortController());
 const checkAnalogy=(proposed:typeof ledger,scope?:{editable:string[]})=>analogyEvidenceWriteFailure(doc,proposed,false,referenceMenu.evidenceChoices,scope);
 assert.equal(checkAnalogy(ledger),undefined);
 const crossed=structuredClone(ledger);
 const affected=crossed.units[2], analogy=affected.teaching_selection!.creator_quality!.analogy;
 const priorEvidence=[...analogy.evidence_ids];
 const foreign=crossed.units[0].teaching_selection!.creator_quality!.analogy.evidence_ids[0];
 analogy.evidence_ids.push(foreign);
 const rejected=checkAnalogy(crossed)!;
 assert.equal(rejected.blocking_issues.length,1);
 const issue=rejected.blocking_issues[0];
 assert.equal(issue.id,affected.unit_id);
 assert.deepEqual(issue.rejected.map(choice=>choice.id),[foreign]);
 assert(issue.choices.length>0&&issue.choices.every(choice=>choice.id!==foreign));
 assert(priorEvidence.every(id=>issue.choices.some(choice=>choice.id===id)));
 const scope=createTeachingRepairScope(doc,'frozen','rubric','blueprint',{feedback_scope:'baseline',units:[]},'isolated',[],
  [{unitId:crossed.units[0].unit_id,reason:'只修第一组'}]);
 const frozen=scope.groups.find(group=>group.id===affected.unit_id)!;
 frozen.draft=undefined;
 assert(writableTeachingUnits(scope).includes(frozen.id)&&!scope.editable.includes(frozen.id));
 assert.equal(checkAnalogy(crossed,scope),undefined);
 assert(checkAnalogy(crossed,{editable:[affected.unit_id]}));
 const controller=new AbortController(),track=sourceBreakdownFailures(controller);
 const attempt={action:'set_source_breakdown',expectedRevision:1};
 track('revise_clipmentor_analysis',attempt,rejected);
 assert.equal(controller.signal.aborted,false);
 track('revise_clipmentor_analysis',attempt,rejected);
 assert.equal(controller.signal.aborted,true);
 const scopeController=new AbortController(),trackScope=sourceBreakdownFailures(scopeController);
 const overfull={code:'teaching_selection_scope_invalid',error:'本轮不能写入 record.version。'};
 trackScope('revise_clipmentor_analysis',attempt,overfull);
 assert.equal(scopeController.signal.aborted,false);
 trackScope('revise_clipmentor_analysis',attempt,overfull);
 assert.equal(scopeController.signal.aborted,true,'the same scoped write rejection should stop within this turn');
 analogy.evidence_ids=priorEvidence;
 assert.equal(checkAnalogy(crossed),undefined);
 const oldView=requiredReviewViewIssues(planReviewBoards(shape(doc)).plans,teaching.reviewViews);
 assert.deepEqual(oldView.missing,['外颊']);
 // Add the already checked exterior cheek range only in the replay projection.
 const use=current(doc,'U-use'), line=use.candidate.lines[0];
 line.labels.unshift('Luar pipi');line.labels_zh.unshift('外颊');
 use.plan.selected_narration=structuredClone(use.candidate.lines);
 use.plan.phases.find((phase:Row)=>phase.line_id===line.id).context_source_ranges.push(
  {segment_id:'S4',source_range_seconds:[15.77,17.27],purpose:'外颊'});
 const headline=openingPerformanceHeadlines(performance.results);
 for(const entry of ledger.units){
  const own=current(doc,entry.unit_id);
  const section=own.plan.delivery_sections?.find((row:Row)=>row.kind==='performance_opening');
  if(section)section.picture.layout.headline=headline;
 }
 const visible=requiredReviewViewIssues(planReviewBoards(shape(doc)).plans,teaching.reviewViews);
 assert.deepEqual(visible,{unitIds:['U-use'],missing:[]});
 const opening=deliverySectionsFromDoc(doc).find(section=>section.kind==='performance_opening')!;
 assert.deepEqual(opening.picture.layout?.kind==='original_underlay'&&opening.picture.layout.headline,headline);
 assert(confirmedOpeningResultsMatch(opening,performance.results));
 const noViews=structuredClone(opening);
 noViews.line.narration_ms=noViews.line.narration_ms.replace(performance.results.views,'');
 assert.equal(confirmedOpeningResultsMatch(noViews,performance.results),false);
 assert.deepEqual(creatorRegressionGaps(creatorBlueprintFacts(doc),reference),[]);
 const wrongOrder=structuredClone(doc);
 const order=wrongOrder.clipMentorAnalysis!.blueprint;
 [order[0],order[1]]=[order[1],order[0]];
 assert(creatorRegressionGaps(creatorBlueprintFacts(wrongOrder),reference).some(gap=>gap.code==='creator_confirmed_group_order_changed'));
 const overflow=structuredClone(doc);
 overflow.clipMentorAnalysis!.source_breakdown!.units[1].original_source_ranges=[[0,49]];
 assert(creatorRegressionGaps(creatorBlueprintFacts(overflow),reference).some(gap=>gap.code==='creator_original_expanded'));
 const worksheet=creatorReviewWorksheet(doc,true,registeredEvidence(doc));
 const questions=(items:readonly string[])=>items.map(question=>({question,status:'ok',answer:'已核当前实拍与实句中的可学拍法。'}));
 const checked=readCreatorChecks({film:questions(creatorFilmQuestions),groups:worksheet.groups.map((group,index)=>({
  unit_id:group.unit_id,checks:questions(creatorGroupQuestions),conclusion_line_id:worksheet.copy![index].conclusion,
  analogy:{status:'ok',answer:'参考方法在当前可见范围内成立。',evidence_id:group.analogy!.evidence_ids[0]},
 }))},worksheet);
 assert.equal(checked.groups.length,3);
 assert.deepEqual(creatorReviewIssues(checked),[]);
 assert.equal(worksheet.groups.some(group=>Object.hasOwn(group.analogy!,'entry')),false);
 console.log(JSON.stringify({revision:reference.revision,groups:ids,headline,priorMissing:oldView.missing,actualViews:teaching.reviewViews.map(view=>view.labelZh),
  providerCalls,positive:'confirmed current narration plus isolated, previously checked exterior cheek and exact headline',
  rejects:['missing original exterior cheek','missing views number','wrong actual board order','overlong original','missing conclusion','overlong narration']}));
}else{
 assert(!snapshot&&!reusablePath,'Pass both a saved project and reusable declaration for the optional JUDYDOLL replay');
}
assert.equal(providerCalls,0);
console.log('Creator quality replay passed: canonical narration, required conclusions, numeric performance and bounded same-source regression.');

// Original model verdicts remain in the fixture. Replay their effect on the three independent
// conclusions, including a pending picture, a false positive and the authorized ending control.
{
 const {default:receipts}=await import('./fixtures/teaching-layer-receipt-excerpts.json');
 const {checkedNarration,creatorPictureReview,verifyTeachingReadbackPictures,waitingOnTeachingPicture}=await import('./production-teaching-baseline');
 const {teachingLayerOrder}=await import('../../src/clipmentor/teaching-layers');
 assert.equal(receipts.originalMisread.check.status,'ok');
 for(const sample of receipts.cases){
  for(const saved of sample.groups){
   const id=saved.unit,line=saved.frame.lineIds[0];
   const worksheet=creatorReviewWorksheet(strictDoc,true,registeredEvidence(strictDoc),undefined,undefined,true,true,true,false,true);
   const analogy={status:'fix',answer:'此对照仅核教学与画面。'};
   worksheet.groups[0]={...worksheet.groups[0],unit_id:id};
   worksheet.copy![0]={...worksheet.copy![0],unit_id:id,conclusion:line,lines:[{id:line,narration:saved.spoken[0],primary:true}]};
   const checks=[
    {question:'picture_support',status:saved.picture.status,answer:saved.picture.reason,frame_index:1,line_id:line},
    {question:'teaching_readback',status:saved.readback.status,answer:saved.readback.reason,line_id:line},
    {question:'evidence_boundary',status:'ok',answer:'本条对照只检验拍摄决定与实际画面的对应。',line_id:line},
   ];
   const raw={groups:[{unit_id:id,checks,analogy,conclusion_line_id:line}],film:['opening','balance','stage_visual'].map(question=>({question,status:'ok',answer:'沿用该项对照。'}))};
   const read=()=>readCreatorChecks(raw,worksheet);
   const judged=read();
   assert.deepEqual(judged.groups[0].checks.map(check=>check.question),[...teachingLayerOrder]);
   verifyTeachingReadbackPictures(judged,[saved.frame],true);
   const expected=sample.arm==='confirmed'?'ok':id==='U-use'?'fix':'unresolved';
   assert.equal(judged.groups[0].checks[1].status,expected,saved.readback.reason);
   const fresh=sample.threeQuestionReview.groups.find(item=>item.unit_id===id)!;
   const layers=structuredClone(raw);
   layers.groups[0].checks=teachingLayerOrder.map(question=>Object.assign(
     {question,answer:fresh[question].reason,status:fresh[question].status,line_id:line},
     question==='picture_support'?{frame_index:1,...(fresh.picture_support.comparison_pending?{pending_for:'category_comparison'}:{})}:{}));
   const checked=readCreatorChecks(layers,worksheet);
   if(sample.arm==='old'&&id==='U-use'){
    const {narration}=receipts.registeredRepair;
    const target={unit_id:id,point_id:narration.point_id,candidate_id:null,first_glance:'能看见下手位置',
     lines:[{line_id:narration.line_id,narration:narration.quote}]};
    const check=(evidence?:typeof checked)=>checkedNarration([narration],[target],undefined,evidence)[0];
    assert.equal(check(checked).status,'fix');
    assert.throws(()=>check(),/teaching_first_glance_checks_invalid/);
    const unrelated=structuredClone(checked);
    unrelated.groups[0].checks.find(item=>item.question==='teaching_readback')!.line_id='different-line';
    assert.throws(()=>check(unrelated),/teaching_first_glance_checks_invalid/);
   }
   verifyTeachingReadbackPictures(checked,[saved.frame],true);
   assert.deepEqual(checked.groups[0].checks.map(check=>check.status),
    ['unresolved',sample.arm==='confirmed'?'ok':'fix',sample.arm==='old'&&id==='U-finish'?'fix':'ok']);
   if(sample.arm==='confirmed'){
    const pendingComparison=structuredClone(raw);
    Object.assign(pendingComparison.groups[0].checks[0],{pending_for:'category_comparison',status:'unresolved'});
    const limited=readCreatorChecks(pendingComparison,worksheet);
    verifyTeachingReadbackPictures(limited,[saved.frame],true);
    assert.deepEqual(limited.groups[0].checks.map(item=>item.status),['unresolved','ok','ok']);
    assert.deepEqual(creatorPictureReview([{unit_id:id}],limited,[saved.frame]).pending,[]);
    const crossed={...saved.frame,lineIds:['another-line']};
    const wrong=read();
    verifyTeachingReadbackPictures(wrong,[crossed],true);
    assert.equal(wrong.groups[0].checks[1].status,'unresolved');
    assert.deepEqual(creatorPictureReview([{unit_id:id}],wrong,[crossed]).pending,[id]);
    worksheet.copy![0].lines.push({id:'second-line',narration:saved.spoken.at(-1)!,primary:true});
    checks[1].line_id='second-line';
    const otherSentence=read();
    verifyTeachingReadbackPictures(otherSentence,[saved.frame],true);
    assert.equal(otherSentence.groups[0].checks[1].status,'unresolved');
    assert.deepEqual(creatorPictureReview([{unit_id:id}],otherSentence,[saved.frame]).pending,[id]);
    const combined=readCreatorChecks(pendingComparison,worksheet);
    const reading=combined.groups[0].checks[1];
    reading.line_id='second-line';
    verifyTeachingReadbackPictures(combined,[saved.frame],true);
    const pending=creatorPictureReview([{unit_id:id}],combined,[saved.frame]).pending;
    assert.deepEqual(pending,[id]);
    assert.deepEqual(creatorReviewIssues(combined).filter(issue=>!waitingOnTeachingPicture(issue,pending,combined))
     .map(issue=>issue.key).filter(key=>!key.endsWith(':analogy')),[id+':picture_support']);
    reading.answer='口播没说清这两个对象指什么。';
    delete reading.pending_for;
    assert(!waitingOnTeachingPicture({key:id+':teaching_readback'},[id],combined));
    checks[1].line_id=line;
    Object.assign(checks[1],{corrects_readback:true});
    const noImage=read();
    assert.equal(noImage.groups[0].checks[1].corrects_readback,true);
    verifyTeachingReadbackPictures(noImage,[],true);
    assert.equal(noImage.groups[0].checks[1].corrects_readback,undefined);
    assert.equal(noImage.groups[0].checks[1].status,'unresolved');
    checks[1].answer='能理解';
    assert.throws(read,/creator_review_readback_missing/);
    checks[1].line_id='other-unit-line';
    checks[1].answer=saved.readback.reason;
    assert.throws(read,/creator_review_line_outside_group/);
   }
  }
 }
 const [old,approved,requested]=receipts.cases.map(sample=>sample.ending);
 assert.equal(old.speech,requested.speech);
 assert(!old.request&&requested.request?.new_contact.includes('11%'));
 assert.deepEqual(receipts.cases.map(sample=>sample.threeQuestionReview.ending.status),['fix','ok','ok']);
 for(const [ending,expected] of [[old,'fix'],[approved,'ok'],[requested,'ok']] as const){
  const issues=creatorReviewIssues({groups:[],film:[{question:'ending_speech',status:ending.verdict.status as 'ok'|'fix',answer:ending.verdict.reason}]});
  assert.deepEqual(issues.map(issue=>issue.key),expected==='fix'?['film:ending_speech']:[]);
 }
 console.log('Three-layer receipt replay passed: saved misread, missed teaching, unproved turn, both approved groups, wrong-line frame, missing images, generic readback and authorized commission.');
}

{
 const {bindBlueprintClaims}=await import('./production-blueprint-claim-review');
 type Boundary=Parameters<typeof bindBlueprintClaims>[1];
 type Line=Parameters<typeof bindBlueprintClaims>[2][number];
 const line:Line={line_id:'line-a',sentences:['Pada awal video, dia tunjukkan bekas yang sama.','Cuba lihat.'],
  claimSource:{sourceHash:'source-A',frames:[{frame_index:1,sha256:'first',seconds:2,entry:true,window:[2,5]},
   {frame_index:2,sha256:'later',seconds:4,entry:false,window:[2,5]}],originalClaims:[{id:'spoken',text:'Ini bekas semalam.',range:[5,7]}]}};
 const prior={line_id:'line-a',sentence:1,quote:'Pada awal video',frame:30,source_unit:'opening'};
 const bind=(items:unknown,l=line,saved=false,status:Boundary['status']='ok',citations=[prior])=>{
  const b:Boundary={status,answer:'决定待核',line_id:'line-a',earlier_citations:citations};
  bindBlueprintClaims(items,b,[l],saved);return b;
 };
 const none={line_id:'line-a',sentence:2,kind:'none',basis:'no_claim',status:'ok'};
 const claim={line_id:'line-a',sentence:1,kind:'timing',basis:'source_entry',status:'ok',frame_index:1};
 const entryVerdict=bind([claim,none]);
 assert.equal(entryVerdict.status,'ok');
 const duplicateTime=structuredClone(line);
 duplicateTime.claimSource!.frames.unshift({frame_index:3,sha256:'overview',seconds:2,entry:false,window:[2,5]});
 assert.equal(bind(entryVerdict.claim_checks,duplicateTime,true).claim_checks![0].frame_index,1);
 duplicateTime.claimSource!.frames.find(frame=>frame.frame_index===1)!.entry=false;
 assert.equal(bind(entryVerdict.claim_checks,duplicateTime,true).claim_checks![0].verdictValidity,'stale');
 assert.equal(bind([{...claim,frame_index:2},none]).status,'unresolved');
 assert.equal(bind([{...claim,frame_index:2,status:'fix'},none],line,false,'fix').status,'unresolved');
 assert.equal(bind([{...claim,basis:'speech_onset'},none]).status,'unresolved');
 const attributed={...claim,kind:'reference',basis:'attributed',original_claim_ids:['spoken']};
 const old=bind([attributed,none]);assert.equal(old.status,'ok');
 const added=structuredClone(line);added.sentences.push('Dia menambah satu fakta.');
 const extended=bind(old.claim_checks,added,true);
 assert.equal(extended.status,'unresolved');assert.deepEqual(extended.pending_claims,[{line_id:line.line_id,sentence:3,quote:added.sentences[2]}]);
 assert.deepEqual(extended.claim_checks!.map(c=>c.verdictValidity),['valid','valid']);
 const changed=structuredClone(line);changed.claimSource!.originalClaims[0].text='Different claim at the same range.';
 assert.equal(bind(old.claim_checks,changed,true).claim_checks![0].verdictValidity,'stale');
 assert.equal(bind(old.claim_checks,line,true,'ok',[]).status,'unresolved');
 const wrong=bind([{...claim,kind:'identity',basis:'endpoints',status:'fix'},none],line,false,'fix');
 assert.equal(wrong.status,'fix');
 assert.equal(bind([{...claim,kind:'identity',basis:'identifier'},none]).status,'unresolved');
 const renamed=structuredClone(line);renamed.sentences[0]='Dia pernah menceritakannya.';
 const stale=bind(wrong.claim_checks,renamed,true,'fix');
 assert.equal(stale.status,'unresolved');assert.equal(stale.claim_checks![0].quote,line.sentences[0]);
 assert.deepEqual(stale.claim_checks!.map(c=>c.verdictValidity),['stale','valid']);
 const bothWrong=bind([{...claim,status:'fix'},{...claim,sentence:2,kind:'existence',basis:'picture',status:'fix'}],line,false,'fix');
 const partlyStale=bind(bothWrong.claim_checks,renamed,true,'fix');
 assert.equal(partlyStale.status,'fix');assert.deepEqual(partlyStale.claim_checks!.map(c=>c.status),['unresolved','fix']);
 const existence=bind([{...claim,kind:'existence',basis:'picture',frame_index:2},none]);
 const swapped=structuredClone(line);swapped.claimSource!.frames.pop();
 assert.equal(bind(existence.claim_checks,swapped,true).claim_checks![0].verdictValidity,'valid','the original source frame remains inside the cut');
 swapped.claimSource!.frames[0].window=[2,4];
 assert.equal(bind(existence.claim_checks,swapped,true).claim_checks![0].verdictValidity,'stale','a frame at the exclusive cut end is no longer visible');
 console.log('Blueprint claim routing, original audio attribution, source-frame reuse and negative verdict invalidation passed.');
}
