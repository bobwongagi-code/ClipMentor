import assert from 'node:assert/strict';
import {promisify} from 'node:util';
import {execFile,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ffmpegBin} from '../media-binaries';
import {validateAgentToolInvocation} from '../../src/agent/execution-policy';
import {FRAMES_TOOL_SCHEMAS} from '../../src/agent/tools/schemas/frames-tool';
import {nativeExecutionMapping,checkSourceBreakdown,registerGroupedPlayback} from '../../src/clipmentor/source-breakdown';
import {deliveryTimeline,deliverySectionsFromDoc} from '../../src/clipmentor/delivery-sections';
import {productionPreviewFacts,productionPreviewReviewInput} from './production-preview-facts';
import {productionTeachingPresentation} from './production-teaching-presentation';
import {currentExecutionView} from './execution-view';
import {verifyProductionNarration} from './production-readiness';
import {productionPreviewChapters,productionPreviewCues} from './production-preview-chapters';
import {stageCuePalette,stageCueTopStripProps} from '../../src/clipmentor/blueprint-picture-notices';
import {makeDraft} from '../../src/editor/store';
import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';
import {applyProductionCaptionCards,captionCardTiming,mobileCaptionIssues,plannedCaptionCardY,productionCaptionTrack,readMobileCaptionPlans} from './production-caption-cards';
import {teachingPictureIssues} from './production-teaching-checks';
import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import type {SpeechAnchors} from './word-anchors';
import {nativeTextStyle} from '../../shared/native-text-style';
import {timelineTrackIds,type ProjectDoc} from '../../src/editor/types';
import bookends from '../../src/agent/tools/fixtures/barely-there-bookend-replacement-20261029.json';
const hash='a'.repeat(64);
export const nativeFixture={version:3,activeTimelineId:'tl',mediaFolders:[],assets:[
 {id:'source',kind:'video',name:'source',src:'/media/uploads/source.mp4',sourceContentHash:hash,width:576,height:1024,durationInFrames:120},
 ...[1,2].map(n=>({id:'a'+n,kind:'audio',name:'a'+n,src:'/media/uploads/a'+n+'.mp3',sourceContentHash:'b'.repeat(64),durationInFrames:n===1?90:60,
 props:{generation:{text:'Line '+n,provider:'fixture',voiceId:'fixture',speed:1,durationSeconds:n===1?3:2}}})),
 {id:'reference',kind:'image',name:'source reference',src:'/media/uploads/ref.png',sourceContentHash:'c'.repeat(64),width:576,height:1024,durationInFrames:1,props:{sourceAssetId:'source',sourceHash:hash,sourceSeconds:1}},
],timelines:[{id:'tl',name:'test',order:0,fps:30,width:576,height:1024,selectedId:null,trackOrder:['V2','V1','A1'],tracks:{V1:{kind:'video'},V2:{kind:'video'},A1:{kind:'audio'}},items:[
 {id:'original',kind:'video',sourceAssetId:'source',src:'/media/uploads/source.mp4',sourceContentHash:hash,startFrame:0,durationInFrames:120,srcInFrame:0,track:'V1'},
 {id:'line1',kind:'audio',sourceAssetId:'a1',src:'/media/uploads/a1.mp3',startFrame:120,durationInFrames:90,track:'A1'},
 {id:'line2',kind:'audio',sourceAssetId:'a2',src:'/media/uploads/a2.mp3',startFrame:210,durationInFrames:60,track:'A1'},
 {id:'revisit1',kind:'video',sourceAssetId:'source',src:'/media/uploads/source.mp4',sourceContentHash:hash,startFrame:120,durationInFrames:60,srcInFrame:0,volume:0,track:'V1'},
 {id:'ref',kind:'image',sourceAssetId:'reference',src:'/media/uploads/ref.png',startFrame:180,durationInFrames:30,track:'V1'},
 {id:'revisit2',kind:'video',sourceAssetId:'source',src:'/media/uploads/source.mp4',sourceContentHash:hash,startFrame:210,durationInFrames:60,srcInFrame:60,volume:0,track:'V1'},
]}],clipMentorAnalysis:{schema_version:1,analysis_id:'test',revision:1,source:{asset_id:'source',sourceContentHash:hash,duration_seconds:4,fps:30},product:{name:'test',category:'test'},import_origin:'synthetic_test',points:[],transcripts:[],reviews:[],audit:[],
 evidence:[1,2].map(n=>({evidence_id:'E'+n,kind:'source_frame',text:'Synthetic visible object',status:'historical_unknown',source_ids:['source'],supporting_evidence_ids:[],time_seconds:n===1?1:3,source_frame:n===1?30:90})),
 blueprint:[1,2].map(n=>({unit_id:'U'+n,point_ids:['P'+n],intent_zh:'Synthetic teaching',line_guidance:'unchanged',internal_review:{current_script_candidate:'copy',current_picture_plan:'plan',copy:{lines:[{id:'L'+n,point_ids:['P'+n],narration_ms:'Line '+n,caption_lines:['Line '+n],zh:'示例'+n,source_seconds:n===1?[0,2]:[2,4],labels:[]}]},plan:{script_candidate_id:'copy',composition:{detail:'Reviewed picture prose, not a JSON production timeline'},phases:[{mode:'original',source_range_seconds:n===1?[0,2]:[2,4],picture:'Original'},{mode:'explanation',line_id:'L'+n,source_range_seconds:n===1?[0,2]:[2,4],picture:'Revisit with source reference'}],viewer_stage_cues:{original:{text:'Video asal',enter:'start',exit:'end'},revisit:[{line_ids:['L'+n],text:'Lihat semula',enter:'start',exit:'end'}]}}}})),
 source_breakdown:{version:1,segments:[1,2].map(n=>({segment_id:'S'+n,source_range_seconds:n===1?[0,2]:[2,4],visible_evidence_ids:['E'+n],claim_evidence_ids:[],interpretation_evidence_ids:[],unknowns:[]})),
 points:[1,2].map(n=>({point_id:'P'+n,segment_ids:['S'+n],buying_concern:'Synthetic concern',teaching_question:'What is visible?',filming_conditions:['Object visible'],role:'primary',importance:'must_explain'})),
 units:[1,2].map(n=>({unit_id:'U'+n,original_segment_ids:['S'+n],original_source_ranges:[n===1?[0,2]:[2,4]],explanation_segment_ids:['S'+n],coverage:[{point_id:'P'+n,treatment:'explain'}],revisits:[{from_segment_id:'S'+n,to_segment_id:'S'+n,reason:'Revisit'}]}))}}} as unknown as ProjectDoc;
const project=nativeFixture;
{
 const narration='Dia angkat barang itu perlahan, tunjuk bahagian tepi kepada kamera, kemudian letak semula di atas meja. Penonton sempat tengok kedudukan tangan serta beza antara dua sudut sebelum dia sambung bercakap, jadi setiap langkah masih jelas bila kita lihat semula.';
 const pages=teachingCaptionLines(narration);
 const flat=(text:string)=>text.replace(/\s+/gu,' ').trim();
 const cards=captionCardTiming(pages,3);
 assert.equal(flat(pages.join(' ')),narration);
 assert(pages.length>2&&pages.every(page=>page.split('\n').length<=2&&Array.from(flat(page)).length<=45));
 assert.equal(cards[0].start_seconds,0);
 assert.equal(cards.at(-1)!.end_seconds,3);
 assert(cards.every((card,index)=>!index||card.start_seconds===cards[index-1].end_seconds));
 const cut=structuredClone(project);
 const tl=cut.timelines[0];
 tl.width=720;tl.height=1280;
 const lesson=cut.clipMentorAnalysis!.blueprint[0].internal_review as {copy:{lines:Array<Record<string,unknown>>}};
 Object.assign(lesson.copy.lines[0],{narration_ms:narration,caption_lines:pages,labels:['Fokus bahagian tepi']});
 Object.assign(cut.assets.find(asset=>asset.id==='a1')!.props!.generation!,{text:narration});
 const textBase={kind:'text' as const,track:'V2',startFrame:120,durationInFrames:90};
 tl.items.push({...textBase,id:'old-caption',props:{text:narration}},
  {...textBase,id:'old-partial-caption',props:{text:'Dia angkat barang itu perlahan,'}},
  {...textBase,id:'key-label',durationInFrames:30,props:{text:'Fokus bahagian tepi',
   boxMode:'pill',backgroundColor:'#141821',borderRadius:14,paddingY:10,shadow:0,textShadow:'0 2px 3px black'}});
 const visual=tl.items.find(item=>item.id==='ref')!;
 visual.transform={scale:1.1};
 tl.items.find(item=>item.id==='revisit1')!.durationInFrames=50;
 const other={...cut.assets.find(asset=>asset.id==='reference')!,id:'second-view',src:'/media/uploads/second.png'};
 other.props={...other.props,sourceSeconds:1.4};
 cut.assets.push(other);
 tl.items.push({...visual,id:'ref-detail',sourceAssetId:other.id,src:other.src,startFrame:170,durationInFrames:10});
 const plans=[{line_id:'L1',assetId:'a1',text:narration,durationSeconds:3,
  caption_cards:cards,approvedCaptions:pages,labels:['Fokus bahagian tepi']}];
 const implicitOrder=structuredClone(cut);
 delete implicitOrder.timelines[0].trackOrder;
 assert.deepEqual(timelineTrackIds(applyProductionCaptionCards(implicitOrder,plans).timelines[0]),
  [productionCaptionTrack,...timelineTrackIds(implicitOrder.timelines[0])],
  'caption insertion must preserve the order of source, matte and foreground tracks');
 const shortAnchorPlans=structuredClone(plans);
 shortAnchorPlans[0].caption_cards[0].start_seconds=.002;
 shortAnchorPlans[0].caption_cards[0].end_seconds=.008;
 const quantized=applyProductionCaptionCards(cut,shortAnchorPlans).timelines[0];
 const firstCard=quantized.items.find(item=>item.id==='clipmentor-caption-L1-0')!;
 assert.equal(firstCard.startFrame,120);
 assert.equal(firstCard.durationInFrames,1);
 assert.deepEqual(mobileCaptionIssues(quantized,shortAnchorPlans),[]);
 const next=applyProductionCaptionCards(cut,plans);
 const items=next.timelines[0].items;
 const placed=items.filter(i=>i.track===productionCaptionTrack);
 assert.equal(flat(placed.map(i=>i.props!.text).join(' ')),narration);
 assert(placed.every((i,k)=>i.props?.fontSize===36&&i.props?.fontWeight===700
  && (!k||i.startFrame===placed[k-1].startFrame+placed[k-1].durationInFrames)));
 for(const item of placed){
  assert.deepEqual(item.props,{text:item.name,align:'center',fontSize:36,fontWeight:700,color:'#FFFFFF',
   boxMode:'pill',backgroundColor:'#141821',backgroundOpacity:.8,borderRadius:12,paddingX:22,paddingY:8,shadow:0});
  assert.equal(nativeTextStyle(item.props!).backgroundColor,'color-mix(in srgb, #141821 80%, transparent)');
  assert.equal(nativeTextStyle(item.props!).textShadow,'none');
 }
 assert.equal(placed.at(-1)!.startFrame+placed.at(-1)!.durationInFrames,210);
 assert(!items.some(i=>i.id==='old-caption'));
 assert(!items.some(i=>i.id==='old-partial-caption'));
 const keyLabel=items.find(i=>i.id==='key-label')!;
 assert.deepEqual(keyLabel.transform,{y:16});
 assert.deepEqual(keyLabel.props,{text:'Fokus bahagian tepi',align:'center',fontSize:30,fontWeight:700,color:'#FFF4CC',
  boxMode:'pill',backgroundColor:'#141821',backgroundOpacity:.78,borderRadius:10,paddingX:18,paddingY:6,shadow:0});
 assert.equal(nativeTextStyle(keyLabel.props!).backgroundColor,'color-mix(in srgb, #141821 78%, transparent)');
 assert.equal(nativeTextStyle(keyLabel.props!).textShadow,'none');
 for(const position of [undefined,{x:8,y:-17,scale:.9}]){
  const positioned=structuredClone(cut);
  positioned.timelines[0].items.find(i=>i.id==='key-label')!.transform=position;
  const styled=applyProductionCaptionCards(positioned,plans).timelines[0];
  assert.deepEqual(styled.items.find(i=>i.id==='key-label')?.transform,position??{y:16});
 }
 assert.deepEqual(nativeExecutionMapping(next).issues,[]);
 const presentation=productionTeachingPresentation(next).units[0];
 assert.equal(presentation.matchedCaptionCards,cards.length);
 assert.equal(presentation.sourceStills.length,2);
 assert.deepEqual(mobileCaptionIssues(next.timelines[0],plans),[]);
 const restyled=structuredClone(next.timelines[0]);
 const restyledCard=restyled.items.find(i=>i.id===placed[0].id)!;
 for(const [key,value] of Object.entries({backgroundOpacity:.82,backgroundColor:'#121212',borderRadius:13,
  paddingX:23,paddingY:9,shadow:1,textShadow:'0 2px 3px black'})){
  restyledCard.props={...placed[0].props,[key]:value};
  assert(mobileCaptionIssues(restyled,plans).some(issue=>issue.id===restyledCard.id),key);
 }
 restyledCard.props={...placed[0].props};
 delete restyledCard.props.boxMode;
 assert(mobileCaptionIssues(restyled,plans).some(issue=>issue.id===restyledCard.id));
 restyledCard.props={...placed[0].props,placement:'top_strip'};
 assert(mobileCaptionIssues(restyled,plans).some(issue=>issue.id===restyledCard.id),
  'top-strip rendering would change the box and move the card');
 const fullHd=applyProductionCaptionCards({...cut,timelines:[{...tl,width:1080,height:1920}]},plans).timelines[0];
 const fullHdCard=fullHd.items.find(i=>i.id===placed[0].id)!;
 assert.deepEqual(fullHdCard.props,{...placed[0].props,fontSize:54,borderRadius:18,paddingX:33,paddingY:12});
 assert.deepEqual(fullHd.items.find(i=>i.id==='key-label')!.props,
  {...keyLabel.props,fontSize:45,borderRadius:15,paddingX:27,paddingY:9});
 assert.deepEqual(mobileCaptionIssues(fullHd,plans),[]);
 const mistimed=structuredClone(next.timelines[0]);
 mistimed.items.find(i=>i.id===placed[1].id)!.startFrame--;
 assert(mobileCaptionIssues(mistimed,plans).some(issue=>issue.id===placed[1].id));
 const duplicated=structuredClone(next.timelines[0]);
 duplicated.items.push({...textBase,id:'extra',props:{text:'Dia angkat barang itu perlahan,'}});
 assert(mobileCaptionIssues(duplicated,plans).some(issue=>issue.code==='mobile_caption_duplicate'));
 const noPages=structuredClone(next.timelines[0]);
 noPages.items=noPages.items.filter(item=>item.track!==productionCaptionTrack);
 assert(mobileCaptionIssues(noPages,plans).length>=placed.length);
 const switchedOff={...next.timelines[0],captionsHidden:true};
 assert(mobileCaptionIssues(switchedOff,plans).some(issue=>issue.code==='mobile_caption_track_mismatch'));
 const shared=structuredClone(next);
 shared.timelines[0].items.push({...textBase,id:'stage-title',props:{text:'Original',placement:'top_strip'}});
 const sharedBefore=shared.timelines[0];
 const ending='Hubungi kami.';
 const bothPlans=[...plans,{line_id:'ending-voice',assetId:'a2',text:ending,
  durationSeconds:2,caption_cards:captionCardTiming([ending],2),approvedCaptions:[ending],labels:[]}];
 for(const item of sharedBefore.items.filter(item=>item.track===productionCaptionTrack)){
  Object.assign(item.props!,{backgroundColor:'#121212',backgroundOpacity:.82,textShadow:'none'});
 }
 const legacy=sharedBefore.items.find(item=>item.id===placed[0].id)!;
 legacy.props={text:legacy.name,align:'center',fontSize:36,fontWeight:700,color:'#FFFFFF',
  backgroundOpacity:0,paddingX:42,textShadow:'-2px 0px 0 #000, 2px 0px 0 #000'};
 assert(mobileCaptionIssues(sharedBefore,plans).some(issue=>issue.id===legacy.id));
 const edited=applyProductionCaptionCards(shared,bothPlans,210).timelines[0];
 assert.deepEqual(edited.items.filter(item=>item.startFrame<210),sharedBefore.items.filter(item=>item.startFrame<210));
 assert.deepEqual(edited.trackOrder,sharedBefore.trackOrder);
 assert.deepEqual(edited.tracks,sharedBefore.tracks);
 assert(edited.items.some(item=>item.track===productionCaptionTrack&&item.startFrame===210&&item.props?.text===ending));
 assert.deepEqual(mobileCaptionIssues(edited,bothPlans,210),[],
  'a bound common body keeps its paint while a new ending uses the current style');
 {
  const recruitment=structuredClone(shared);
  Object.assign(recruitment.timelines[0],{width:720,height:1280});
  const poster=recruitment.assets.find(a=>a.id==='reference')!;
  Object.assign(poster,{width:1587,height:2003});
  const section={section_id:'new_contact',kind:'creator_invitation',
   picture:{asset_id:poster.id,layout:{kind:'recruitment_card',poster:{asset_id:poster.id}}},
   line:{line_id:'ending-voice',narration_ms:ending,caption_lines:[ending],labels:[]}};
  const packet={units:[],delivery_sections:[section]} as unknown as TeachingPacket;
  assert.equal(plannedCaptionCardY(recruitment,packet,'L1'),25);
  assert.equal(plannedCaptionCardY(recruitment,packet,'opening-voice'),25);
  const [plan]=await readMobileCaptionPlans(recruitment,packet,[{lineId:'ending-voice',assetId:'a2',durationSeconds:2}]);
  assert(plan.y && plan.y>42 && plan.y<43);
  const middle=1280*(.5+plan.y/100),half=36*1.2+8;
  assert(middle-half>=1095 && middle+half<=1280);
  const rendered=applyProductionCaptionCards(recruitment,[plan]).timelines[0];
  const card=rendered.items.find(i=>i.id==='clipmentor-caption-ending-voice-0')!;
  assert.equal(card.transform?.y,plan.y);
  assert.deepEqual(mobileCaptionIssues(rendered,[plan]),[]);
  card.transform!.y=25;
  assert.deepEqual(mobileCaptionIssues(rendered,[plan]),[{code:'mobile_caption_card_mismatch',id:card.id}]);
  section.section_id='existing_partner';
  assert.equal(plannedCaptionCardY(recruitment,packet,'ending-voice'),25);
  section.section_id='new_contact';
  Object.assign(poster,{width:720,height:1080}); // A 100px margin fits the old outline but clips the new box.
  assert.equal(plannedCaptionCardY(recruitment,packet,'ending-voice'),25);
  Object.assign(poster,{width:720,height:1280});
  assert.equal(plannedCaptionCardY(recruitment,packet,'ending-voice'),25);
  assert(1280*.75+half<=1280);
 }
 const sharedCheck=structuredClone(edited);
 sharedCheck.items.find(item=>item.id===placed[0].id)!.startFrame++;
 assert(mobileCaptionIssues(sharedCheck,bothPlans,210).some(issue=>issue.id===placed[0].id));
 sharedCheck.items.find(item=>item.id==='clipmentor-caption-ending-voice-0')!.props!.backgroundOpacity=.82;
 assert(mobileCaptionIssues(sharedCheck,bothPlans,210).some(issue=>issue.id==='clipmentor-caption-ending-voice-0'));

 const {bindings}=nativeExecutionMapping(next);
 next.clipMentorAnalysis!.import_origin='blueprint_v2';
 const packet={units:[{unit_id:'U1',lines:[{line_id:'L1',narration_ms:narration,labels:['Fokus bahagian tepi']}],
  picture_plan:{execution_plan:{content:{phases:[{mode:'explanation',picture:'freeze_overlay · hold the source picture'}]}}}}]} as unknown as TeachingPacket;
 assert.deepEqual(teachingPictureIssues(next,packet,bindings,plans),[]);
 const spokenLabel = structuredClone(next);
 const spokenLine = (spokenLabel.clipMentorAnalysis!.blueprint[0].internal_review as typeof lesson).copy.lines[0];
 spokenLine.labels = ['bahagian tepi', 'Model A-1'];
 const callout = spokenLabel.timelines[0].items.find(item => item.id === 'key-label')!;
 callout.props!.text = 'bahagian tepi';
 spokenLabel.timelines[0].items.push({...callout, id:'different-code', props:{text:'Model A.1'}});
 const readback = productionPreviewCues(spokenLabel,9)!.groups[0].lines[0].cues;
 assert.deepEqual(readback,[{text:'bahagian tepi',seconds:4}],
   'locate an approved callout spoken in the narration, and preserve punctuation in identifiers');
 callout.track = productionCaptionTrack;
 assert.deepEqual(productionPreviewCues(spokenLabel,9)!.groups[0].lines[0].cues,[],
   'a mobile subtitle alone cannot locate a teaching callout');
 const sameCopy=structuredClone(next);
 Object.assign(sameCopy.assets.find(asset=>asset.id==='a2')!.props!.generation!,{text:narration});
 sameCopy.timelines[0].items.find(item=>item.id==='key-label')!.startFrame=210;
 assert(teachingPictureIssues(sameCopy,packet,bindings,plans).some(issue=>issue.code==='teaching_callout_missing'),
   'a label under a different recording of the same text cannot cover this line');
 const boundRecording=structuredClone(next);
 delete boundRecording.assets.find(asset=>asset.id==='a1')!.props!.generation;
 assert.deepEqual(teachingPictureIssues(boundRecording,packet,bindings,plans),[],
   'the measured binding identifies the audio even without generation metadata');
 const offscreen=structuredClone(next);
 for(const item of offscreen.timelines[0].items.filter(item=>['ref','ref-detail','key-label'].includes(item.id))){
  item.transform={...item.transform,x:200};
 }
 const unseen=teachingPictureIssues(offscreen,packet,bindings,plans);
 assert(unseen.some(issue=>issue.code==='teaching_picture_technique_missing'));
 assert(unseen.some(issue=>issue.code==='teaching_callout_missing'));
 const replayOnly=bindings.filter(binding=>!['ref','ref-detail'].includes(binding.item_id));
 assert(teachingPictureIssues(next,packet,replayOnly,plans).some(issue=>issue.code==='teaching_picture_technique_missing'));
 const actionPacket=structuredClone(packet);
 actionPacket.units[0].picture_plan!.execution_plan!.content.phases=[{mode:'explanation',picture:'action_steps · state change'}];
 const moving=structuredClone(next);
 const shot=moving.timelines[0].items.find(item=>item.id==='revisit1')!;
 const label=moving.timelines[0].items.find(item=>item.id==='key-label')!;
 actionPacket.units[0].lines[0].labels=[' Fokus  bahagian tepi '];
 const half = Math.round(shot.durationInFrames * 0.5);
 label.startFrame = shot.startFrame + 3;
 label.durationInFrames = shot.durationInFrames - 6;
 assert.deepEqual(teachingPictureIssues(moving,actionPacket,replayOnly,plans),[]);
 label.durationInFrames = half;
 assert.deepEqual(teachingPictureIssues(moving,actionPacket,replayOnly,plans),[]);
 label.durationInFrames--;
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_picture_technique_missing'));
 label.startFrame = shot.startFrame + shot.durationInFrames;
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_picture_technique_missing'));
 assert(teachingPictureIssues(moving,actionPacket,bindings,plans).some(issue=>issue.code==='teaching_picture_technique_missing'),
   'adding a still must not exempt a dynamic demonstration from callout coverage');
 // Two separated callouts reach the threshold together; frames after the shot do not count.
 label.startFrame = shot.startFrame + 2;
 label.durationInFrames = Math.floor(half / 2);
 const tail = {...label,id:'tail-label',startFrame:shot.startFrame + shot.durationInFrames - (half - label.durationInFrames),
   durationInFrames:half};
 moving.timelines[0].items.push(tail);
 assert.deepEqual(teachingPictureIssues(moving,actionPacket,replayOnly,plans),[]);
 tail.startFrame++;
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_picture_technique_missing'));
 moving.timelines[0].items.pop();
 label.startFrame = shot.startFrame;
 label.durationInFrames = shot.durationInFrames;
 moving.timelines[0].items.push({...label,id:'overlapping-label'});
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_callout_overlap'));
 const overlapping=moving.timelines[0].items.at(-1)!;
 overlapping.startFrame = shot.startFrame - 2;
 overlapping.durationInFrames = 6;
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_callout_overlap'),
   'a brief callout crossing the voice boundary is still visible beside the approved one');
 overlapping.durationInFrames = 2;
 assert.deepEqual(teachingPictureIssues(moving,actionPacket,replayOnly,plans),[],
   'a label that exits on entry of the next label does not overlap it');
 moving.timelines[0].items.pop();
 const three=structuredClone(actionPacket);
 three.units=['U1','U2','U3'].map(unit_id=>({...actionPacket.units[0],unit_id}));
 const threeBindings=three.units.flatMap(({unit_id})=>replayOnly.filter(b=>b.unit_id==='U1').map(b=>({...b,unit_id})));
 assert.deepEqual(teachingPictureIssues(moving,three,threeBindings,plans).map(issue=>issue.id),['U3']);
 const mixedBindings=three.units.flatMap(({unit_id})=>bindings.filter(b=>b.unit_id==='U1').map(b=>({...b,unit_id})));
 assert.deepEqual(teachingPictureIssues(moving,three,mixedBindings,plans).map(issue=>issue.id),['U3']);
 const stillBindings=bindings.filter(binding=>['ref','ref-detail'].includes(binding.item_id));
 const detail=moving.timelines[0].items.find(item=>item.id==='ref-detail')!;
 detail.startFrame-=2;
 detail.durationInFrames+=2;
 assert.deepEqual(teachingPictureIssues(moving,actionPacket,stillBindings,plans),[]);
 shot.durationInFrames=label.durationInFrames=181;
 moving.timelines[0].items.find(item=>item.id==='line1')!.durationInFrames=181;
 assert(teachingPictureIssues(moving,actionPacket,replayOnly,plans).some(issue=>issue.code==='teaching_picture_technique_missing'));
 assert(teachingPictureIssues(moving,actionPacket,bindings,plans).some(issue=>issue.code==='teaching_picture_technique_missing'),
   'a supporting still cannot extend the six-second demonstration limit');
 next.timelines[0].items.find(item=>item.id==='key-label')!.startFrame=0;
 assert(teachingPictureIssues(next,packet,bindings,plans).some(issue=>issue.code==='teaching_callout_missing'));
}
{
 const pages=['Lihat gambar ini','Banding dua sudut'];
 const anchors:SpeechAnchors={status:'ready',basis:'minimax_reported_word_times',independently_listened:false,
  authority:'timing_only_not_picture_or_review_approval',binding:{version:1,provider:'minimax',subtitleType:'word',
   subtitlePath:'/media/uploads/timing.json',subtitleSha256:hash,audioSha256:hash,textSha256:hash,durationSeconds:3},
  placements:[],words:[],caption_anchors:[
   {text:pages[0],status:'ready',start_word:0,end_word:2,start_seconds:.2,end_seconds:1.1},
   {text:pages[1],status:'ready',start_word:3,end_word:5,start_seconds:1.4,end_seconds:2.7},
  ]};
 assert.deepEqual(captionCardTiming(pages,3,anchors).map(c=>[c.start_seconds,c.end_seconds]),[[.2,1.1],[1.4,2.7]]);
 const [first,last]=anchors.caption_anchors;
 assert(first.status==='ready'&&last.status==='ready');
 const missing=(text:string)=>({text,status:'unavailable',reason:'phrase_missing_or_ambiguous'} as const);
 const timed=(...entries:typeof anchors.caption_anchors)=>captionCardTiming(entries.map(a=>a.text),3,
  {...anchors,caption_anchors:entries});
 const bounds=(...entries:typeof anchors.caption_anchors)=>timed(...entries).map(c=>[c.start_seconds,c.end_seconds]);
 assert.deepEqual(bounds(first,missing(pages[1])),[[.2,1.1],[1.1,3]]);
 assert.deepEqual(bounds(missing(pages[0]),last),[[0,1.4],[1.4,2.7]]);
 assert.deepEqual(bounds({...first,end_seconds:1},missing('a'),missing('bcd'),{...last,start_seconds:2}),
  [[.2,1],[1,1.25],[1.25,2],[2,2.7]]);
 assert.deepEqual(bounds(first,{...last,start_seconds:1.1}),[[.2,1.1],[1.1,2.7]]);
 const expectFallback=(...entries:typeof anchors.caption_anchors)=>{
  const cards=timed(...entries);
  assert.deepEqual(cards,captionCardTiming(entries.map(a=>a.text),3));
  assert.equal(cards[0].start_seconds,0);
  assert.equal(cards.at(-1)!.end_seconds,3);
  assert(cards.every((c,i)=>c.start_seconds<c.end_seconds&&(!i||cards[i-1].end_seconds===c.start_seconds)));
 };
 expectFallback(first,missing('gap'),{...last,start_seconds:1.1});
 expectFallback(first,missing('gap'),{...last,start_seconds:1});
 expectFallback(missing('head'),{...last,start_seconds:0});
 expectFallback({...first,end_seconds:3},missing('tail'));
 expectFallback(last,first);
 expectFallback(first,{...last,start_seconds:1});
 expectFallback({...first,start_seconds:-.1},last);
 expectFallback(first,{...last,end_seconds:3.1});
 expectFallback(first,{...last,end_seconds:1.4});
 expectFallback(missing('a'),missing('b'));
}
{
 const cut=structuredClone(project);
 const analysis=cut.clipMentorAnalysis!;
 analysis.import_origin='blueprint_v2';
 const items=cut.timelines[0].items;
 const first=items.find(item=>item.id==='original')!;
 first.durationInFrames=60;
 items.find(item=>item.id==='line1')!.startFrame=60;
 items.find(item=>item.id==='revisit1')!.startFrame=60;
 items.find(item=>item.id==='ref')!.startFrame=120;
 items.find(item=>item.id==='line2')!.startFrame=211;
 items.find(item=>item.id==='revisit2')!.startFrame=211;
 const secondRange:[number,number]=[59/30,4];
 analysis.source_breakdown!.units[1].original_source_ranges=[secondRange];
 analysis.source_breakdown!.segments[1].source_range_seconds=secondRange;
 const secondPlan=analysis.blueprint[1].internal_review as {plan:{phases:Array<{source_range_seconds:[number,number]}>}};
 secondPlan.plan.phases[0].source_range_seconds=secondRange;
 items.push({...first,id:'second-original',startFrame:150,durationInFrames:61,srcInFrame:59});
 const mapping=nativeExecutionMapping(cut);
 assert.deepEqual(mapping.issues,[],'adjacent groups can replay one shared source frame in their own output slots');
 assert.deepEqual(mapping.teachingPhases.U1.original,[[0,60]]);
 assert.deepEqual(mapping.teachingPhases.U2.original,[[150,211]]);
}
// A short narration may use two representative extracts from one approved source window.
{
 const cut=structuredClone(project);
 const items=cut.timelines[0].items;
 const voice=items.find(item=>item.id==='line2')!;
 const picture=items.find(item=>item.id==='revisit2')!;
 const audio=cut.assets.find(asset=>asset.id==='a2')!;
 voice.durationInFrames=30;
 audio.durationInFrames=30;
 Object.assign(audio.props!.generation!,{durationSeconds:1});
 picture.durationInFrames=15;
 items.push({...picture,id:'second-detail',startFrame:picture.startFrame+15,srcInFrame:90});
 assert.deepEqual(nativeExecutionMapping(cut).issues,[],'the unused middle of a demonstration can be omitted at normal speed');
}
// A pure source insert still occupies an exact position on the production timeline.
{
 const cut=structuredClone(project);
 const last=cut.clipMentorAnalysis!.source_breakdown!.units.at(-1)!;
 cut.clipMentorAnalysis!.source.duration_seconds=5;
 cut.assets[0].durationInFrames=150;
 last.coverage[0]={...last.coverage[0],treatment:'visual_only',reason:'Original picture carries the visible detail'};
 const edited=cut;
 const saved=edited.clipMentorAnalysis!.blueprint.find(unit=>unit.unit_id===last.unit_id)!;
 const review=saved.internal_review as Record<string,any>;
 const candidate=review[review.current_script_candidate];
 candidate.lines=[];
 const plan=review[review.current_picture_plan];
 plan.selected_narration=[];
 const [originalRange]=last.original_source_ranges??[edited.clipMentorAnalysis!.source_breakdown!.segments
  .find(segment=>segment.segment_id===last.original_segment_ids[0])!.source_range_seconds];
 plan.phases=[{mode:'original',source_range_seconds:originalRange,picture:'Source evidence'}];
 last.revisits=[];
 last.revisit_purpose=null;
 const timeline=edited.timelines[0];
 const original=timeline.items.find(item=>item.id==='original')!;
 original.durationInFrames=60;
 const readback={...original,id:'second-original',srcInFrame:60,startFrame:210};
 const staleVoice=timeline.items.find(item=>item.id==='line2')!;
 timeline.items=timeline.items.filter(item=>!['line2','revisit2'].includes(item.id));
 timeline.items.push(readback);
 const mapping=nativeExecutionMapping(edited);
 assert.deepEqual(checkSourceBreakdown(edited).issues,[]);
 assert.deepEqual(mapping.issues,[]);
 assert.deepEqual(mapping.placements.U2,{timeline_id:'tl',original_frames:[210,270],explanation_frames:[270,270]});
 assert.deepEqual(mapping.teachingPhases.U2.explanation,[]);
 timeline.items.push(staleVoice);
 assert(nativeExecutionMapping(edited).issues.some(issue=>issue.code==='native_mapping_unplanned_visual_narration'&&issue.id==='U2'));
 timeline.items=timeline.items.filter(item=>item.id!==staleVoice.id);
 const extra={...original,id:'unregistered-tail',srcInFrame:120,startFrame:210,durationInFrames:15};
 readback.startFrame=225;timeline.items.push(extra);
 assert(nativeExecutionMapping(edited).issues.some(issue=>issue.code==='native_mapping_original_outside_selected_replay'&&issue.id==='U2'));
 timeline.items=timeline.items.filter(item=>item.id!==extra.id);
 readback.startFrame=60;
 assert(nativeExecutionMapping(edited).issues.some(issue=>issue.code==='unit_output_order_invalid'&&issue.id==='U2'));
 timeline.items=timeline.items.filter(item=>item.id!==readback.id);
 assert(nativeExecutionMapping(edited).issues.some(issue=>issue.code==='native_mapping_original_incomplete_or_repeated'&&issue.id==='U2'));
}
const before=JSON.stringify(project),good=nativeExecutionMapping(project);
assert.deepEqual(good.issues,[]);assert.deepEqual(good.placements.U1,{timeline_id:'tl',original_frames:[0,60],explanation_frames:[120,210]});
assert.deepEqual(good.placements.U2,{timeline_id:'tl',original_frames:[60,120],explanation_frames:[210,270]});
assert.equal(good.bindings.length,5);assert.equal(JSON.stringify(project),before,'actual inspection cannot revise or restamp the blueprint');
assert.deepEqual(productionPreviewChapters(project,9),[
 {id:'U1',label:'第 1 组',seconds:0},{id:'U2',label:'第 2 组',seconds:2},
]);
{
 const shared=structuredClone(project);
 shared.clipMentorAnalysis!.source_breakdown!.units[0].placement=good.placements.U1;
 shared.clipMentorAnalysis!.source_breakdown!.units[1].placement={...good.placements.U2,original_frames:[0,60]};
 assert.deepEqual(productionPreviewChapters(shared,9).map(chapter=>chapter.seconds),[0,7],
  'a chapter anchored on shared original playback jumps to its own explanation');
 assert.equal(productionPreviewChapters(shared,6).length,1,'a chapter never points beyond the file');
}
assert.equal(checkSourceBreakdown(project,true).status,'structurally_ready',JSON.stringify(checkSourceBreakdown(project,true).issues));
{
 const scheduled=structuredClone(project);
 const t=scheduled.timelines[0];
 const analysis=scheduled.clipMentorAnalysis!;
 const {copy}=analysis.blueprint[0].internal_review as any;
 copy.lines[0].labels=['Contact position','Detail recap','Line 1','Hidden cue','Crossing cue'];
 analysis.source_breakdown!.units[0].placement={timeline_id:'tl',original_frames:[0,60],explanation_frames:[120,240]};
 t.tracks!.captions={kind:'caption',hidden:true};
 t.captionsHidden=false;
 const label=(id:string,text:string,startFrame:number,track='V2')=>({
  id,kind:'text' as const,name:text,track,startFrame,durationInFrames:15,props:{text},
 });
 t.items.push(label('anchor','Contact position',125),label('recap','Detail recap',220),label('subtitle','Line 1',135),
  label('hidden','Hidden cue',135,'captions'),label('crossing-scope','Crossing cue',115));
 const first=productionTeachingPresentation(scheduled).units[0];
 assert.deepEqual(first.labelReadback,[
  {lineId:'L1',text:'Contact position',voiceWindow:[4,7],textWindows:[[125/30,140/30]],timing:'overlaps_voice'},
  {lineId:'L1',text:'Detail recap',voiceWindow:[4,7],textWindows:[[220/30,235/30]],timing:'elsewhere_in_explanation'},
  {lineId:'L1',text:'Line 1',voiceWindow:[4,7],textWindows:[],timing:'native_text_unlocated'},
  {lineId:'L1',text:'Hidden cue',voiceWindow:[4,7],textWindows:[],timing:'native_text_unlocated'},
  {lineId:'L1',text:'Crossing cue',voiceWindow:[4,7],textWindows:[[4,130/30]],timing:'overlaps_voice'},
 ]);
 const actual=productionPreviewCues(scheduled,9)!;
 assert.deepEqual(actual.groups[0].lines[0],{id:'L1',narration:'Line 1',seconds:4,end:7,picture:{replaySeconds:2,stillSeconds:1},
  cues:[{text:'Contact position',seconds:125/30},{text:'Detail recap',seconds:220/30},{text:'Crossing cue',seconds:4}]});
 for(const change of ['overlap','gap','overrun']){
  const uncertain=structuredClone(scheduled);
  const clips=uncertain.timelines[0].items;
  if(change==='gap')clips.find(clip=>clip.id==='ref')!.startFrame++;
  else if(change==='overrun')clips.find(clip=>clip.id==='revisit1')!.srcInFrame=110;
  else clips.push({...clips.find(clip=>clip.id==='ref')!,id:'inset'});
  assert.equal(productionPreviewCues(uncertain,9)!.groups[0].lines[0].picture,undefined);
 }
 const archived=structuredClone(scheduled);
 const archivePlan=(archived.clipMentorAnalysis!.blueprint[0] as any).internal_review.plan;
 archivePlan.composition.detail=JSON.stringify({measured_audio_bindings:[{
  lineId:'L1',text:'Line 1',assetId:'a1',src:'/media/uploads/a1.mp3',audioSha256:'b'.repeat(64),
  playback_rate:1,full_file_untrimmed:true,durationSeconds:3,
 }]});
 delete archived.assets.find(asset=>asset.id==='a1')!.props!.generation;
 archived.timelines[0].items.push({...label('archived-focus','Connector underline',150),kind:'motion-graphic',props:{}});
 const archiveCues=productionPreviewCues(archived,9)!;
 assert.equal(archiveCues.groups[0].lines[0].narration,'Line 1','legacy measured audio locates the saved line');
 assert(archiveCues.overlays.some(cue=>cue.text==='Connector underline'&&cue.seconds===5),
  'native motion graphics remain inspectable alongside a recognized narration line');
 delete archived.clipMentorAnalysis!.source_breakdown!.units[0].placement;
 archived.timelines[0].items=archived.timelines[0].items.filter(item=>item.kind!=='video');
 assert.deepEqual(nativeExecutionMapping(archived).teachingPhases,{});
 assert.equal(productionPreviewCues(archived,9)!.groups[0].lines[0].seconds,4,
  'without an archived picture placement, the existing bound sound locates the output time');
 assert.deepEqual(first.sourceStills,[{sourceSeconds:1,startsAt:6,seconds:1}],
  'actual source holds stay inspectable even when the plan did not describe a hold');
 t.captionsHidden=true;
 assert.equal(productionTeachingPresentation(scheduled).units[0].labelReadback[0].timing,'native_text_unlocated',
  'caption visibility also hides text on a video track in the actual renderer');
 t.captionsHidden=false;
 t.tracks!.A1.muted=true;
 assert.equal(productionTeachingPresentation(scheduled).units[0].labelReadback[0].timing,'voice_unbound');
 t.tracks!.A1.muted=false;
 t.items.find(item=>item.id==='line1')!.srcInFrame=15;
 assert(!productionPreviewCues(scheduled,9)!.groups.some(group=>group.lines.some(line=>line.id==='L1')),
  'a shortened soundtrack cannot locate the complete approved line');
}
{
 const compact=structuredClone(project);
 const analysis=compact.clipMentorAnalysis!;
 const unit=analysis.source_breakdown!.units[0];
 const plan=(analysis.blueprint[0] as any).internal_review.plan;
 unit.original_source_ranges=[[.5,1.5]];
 plan.phases[0].source_range_seconds=[.5,1.5];
 plan.original_playback={mode:'selected_cuts',ranges:[[.5,1.5]],purpose:'Keep the visible action'};
 registerGroupedPlayback(unit,plan,(analysis.blueprint[0] as any).internal_review.copy);
 assert.equal(checkSourceBreakdown(compact).status,'structurally_ready',JSON.stringify(checkSourceBreakdown(compact).issues));
 assert(nativeExecutionMapping(compact).issues.some(i=>i.code==='native_mapping_original_outside_selected_replay'),
  'retaining the old full clip cannot pass as the short playback');
 const phaseOwned=structuredClone(compact);
 phaseOwned.clipMentorAnalysis!.source_breakdown!.units[0].revisit_purpose='让观众回到刚才的动作，看清动作的位置。';
 delete (phaseOwned.clipMentorAnalysis!.blueprint[0] as any).internal_review.plan.original_playback;
 assert(nativeExecutionMapping(phaseOwned).issues.some(i=>i.code==='native_mapping_original_outside_selected_replay'),
  'modern phases are enough to authorize the trim and to reject the extra original audio');
 const timeline=compact.timelines[0];
 const source=timeline.items.shift()!;
 timeline.items.unshift(
  {...source,id:'short-original',startFrame:15,srcInFrame:15,durationInFrames:30},
  {...source,id:'other-original',startFrame:60,srcInFrame:60,durationInFrames:60});
 assert.deepEqual(nativeExecutionMapping(compact).issues,[]);
 phaseOwned.timelines=structuredClone(compact.timelines);
 assert.equal(checkSourceBreakdown(phaseOwned,true).status,'structurally_ready');
 const mixed=structuredClone(compact);
 mixed.timelines[0].items.push({...source,id:'unauthorized-overlapping-original',startFrame:15,srcInFrame:0,durationInFrames:12});
 assert(nativeExecutionMapping(mixed).issues.some(i=>i.code==='native_mapping_original_outside_selected_replay'),
  'a separate unselected audible layer cannot hide underneath a legal replay');
 assert.equal(checkSourceBreakdown(compact,true).status,'structurally_ready','the saved short edit must be valid with the same evidence');
 assert.deepEqual(analysis.source_breakdown!.segments,project.clipMentorAnalysis!.source_breakdown!.segments);
 delete plan.original_playback.mode;
 assert(checkSourceBreakdown(compact).issues.some(i=>i.code==='original_segment_outside_playback'),'legacy playback notes cannot be treated as authorization to trim');
 plan.original_playback={mode:'selected_cuts',ranges:[[.5,2.5]],purpose:'Remove loops'};
 unit.original_source_ranges=[[.5,2.5]];
 plan.phases[0].source_range_seconds=[.5,2.5];
 assert(checkSourceBreakdown(compact).issues.some(i=>i.code==='picture_plan_original_outside_evidence'),'a neighboring group cannot authorize an extra source stretch');
}
{
 const authored=structuredClone(project);
 const timeline=authored.timelines[0];
 const [first,second]=authored.clipMentorAnalysis!.blueprint.map(unit=>(unit as any).internal_review.plan);
 const text=(id:string,text:string,startFrame:number,durationInFrames:number)=>({
  id,name:id,kind:'text' as const,track:'V2',startFrame,durationInFrames,props:{text,color:'#ffffff',backgroundColor:'#000000'},transform:{y:24},
 });
 timeline.items.push(text('original-cue','Video asal',3,30),text('explanation-cue','Lihat semula',120,90),
  text('second-cue','Lihat semula',210,60),text('caption','Line 1',121,89),
  text('other-caption','Line 1',211,59),text('ending-copy','Line 1',270,30),
  text('crossing','Lihat semula',200,40));
 first.viewer_stage_cues.layout={original:'#2563A8 #FFFFFF'};
 assert.equal(productionTeachingPresentation(authored,{apply:true}).doc,authored,'a valid alternative layout keeps every authored layer');
 first.viewer_stage_cues.layout={placement:'top_strip',height_fraction:.03,revisit:{color:'#E6C46F',text_color:'#2F261A'}};
 second.viewer_stage_cues.layout={placement:'top_strip',height_fraction:.03,revisit:{text_color:'#222222'}};
 const before=JSON.stringify(authored),style=productionTeachingPresentation(authored,{apply:true});
 const get=(id:string)=>style.doc.timelines[0].items.find(item=>item.id===id)!;
 const badge={placement:'top_strip',variant:'badge'};
 assert.deepEqual(stageCueTopStripProps(badge,'original'),{
  placement:'top_strip',stripVariant:'badge',color:'#FFFFFF',backgroundColor:'#163B63',backgroundOpacity:.8});
 assert.deepEqual(stageCueTopStripProps(badge,'explanation'),{
  placement:'top_strip',stripVariant:'badge',color:'#F3D27A',backgroundColor:'#1E232D',backgroundOpacity:.82});
 assert.deepEqual(stageCueTopStripProps({...badge,height_fraction:.03,original:{color:'#123456'}},'original'),{
  placement:'top_strip',stripVariant:'badge',color:'#FFFFFF',backgroundColor:'#123456',backgroundOpacity:.8,stripHeightFraction:.03});
 assert.deepEqual(stageCueTopStripProps({placement:'top_strip'},'original'),{
  placement:'top_strip',backgroundColor:'#0D5EA6',color:'#FFFFFF',backgroundOpacity:1});
 assert.deepEqual(stageCuePalette(undefined,'original'),{backgroundColor:'#0D5EA6',color:'#FFFFFF'});
 assert.deepEqual(stageCueTopStripProps({placement:'top_strip',height_fraction:.03},'explanation'),{
  color:'#2F261A',backgroundColor:'#E6C46F',placement:'top_strip',backgroundOpacity:1,stripHeightFraction:.03,
 });
 assert.deepEqual(stageCuePalette({color:'invalid',text_color:'#222222'},'explanation'),{backgroundColor:'#E6C46F',color:'#222222'});
 assert.deepEqual(stageCuePalette({color:'#24212A'},'explanation'),{backgroundColor:'#24212A',color:'#FFFFFF'});
 assert.equal(get('original-cue').props?.backgroundColor,'#0D5EA6');
 assert.equal(get('original-cue').props?.placement,'top_strip');
 assert.equal(get('original-cue').transform,undefined);
 assert.equal(get('explanation-cue').props?.color,'#2F261A');
 assert.equal(get('explanation-cue').props?.stripHeightFraction,.03);
 assert.equal(get('second-cue').props?.color,'#222222');
 assert.equal(get('clipmentor-stage-U2-original-0').props?.placement,'top_strip','missing but approved phase cues are recovered');
 for(const id of ['caption','other-caption','ending-copy','crossing'])assert.deepEqual(get(id),timeline.items.find(item=>item.id===id));
 assert.equal(JSON.stringify(authored),before);
 assert.deepEqual(productionTeachingPresentation(style.doc,{apply:true}).doc,style.doc);
 assert.deepEqual(productionTeachingPresentation(authored).doc,authored);
 assert.deepEqual(style.units.map(unit=>[unit.originalSeconds,unit.explanationSeconds]),[[2,3],[2,2]]);
 first.viewer_stage_cues.revisit[0].text='Line 1';
 const ambiguous=productionTeachingPresentation(authored,{apply:true}).doc.timelines[0];
 assert.deepEqual(ambiguous.items.find(item=>item.id==='caption'),timeline.items.find(item=>item.id==='caption'));
 assert(!ambiguous.items.some(item=>item.id==='clipmentor-stage-U1-explanation-0'),'do not duplicate an ambiguous caption as a stage title');
}
const combined=structuredClone(project);
const combinedAnalysis=combined.clipMentorAnalysis!;
const combinedUnit=combinedAnalysis.source_breakdown!.units[1];
combinedUnit.original_source_ranges=[[2,2.5],[2.5,4]];
const lastSegment={...combinedAnalysis.source_breakdown!.segments[1],segment_id:'S2-tail',source_range_seconds:[2.5,4] as [number,number]};
combinedAnalysis.source_breakdown!.segments.push(lastSegment);
combinedUnit.original_segment_ids.push(lastSegment.segment_id);
combinedUnit.revisits[0].from_segment_id=lastSegment.segment_id;
const combinedPlan=(combinedAnalysis.blueprint[1] as any).internal_review.plan;
combinedPlan.phases.splice(0,1,...combinedUnit.original_source_ranges.map(range=>({mode:'original',source_range_seconds:range,picture:'Original'})));
assert.equal(checkSourceBreakdown(combined,true).status,'structurally_ready','both source windows precede a shared explanation');
const disordered=structuredClone(combined);
const combinedOriginal=disordered.timelines[0].items.shift()!;
disordered.timelines[0].items.push(
 {...combinedOriginal,id:'first-unit-source',startFrame:0,srcInFrame:0,durationInFrames:60},
 {...combinedOriginal,id:'second-unit-tail',startFrame:60,srcInFrame:75,durationInFrames:45},
 {...combinedOriginal,id:'second-unit-start',startFrame:105,srcInFrame:60,durationInFrames:15});
assert(nativeExecutionMapping(disordered).issues.some(issue=>issue.id==='U2'&&issue.code==='unit_output_order_invalid'));
assert.notEqual(checkSourceBreakdown(disordered,true).status,'structurally_ready','reversing the two windows still blocks delivery');
const middleSwap=structuredClone(combined);
const middleReview=(middleSwap.clipMentorAnalysis!.blueprint[1] as any).internal_review;
for(const [index,id] of ['L3','L4','L5'].entries()){
 const text='Additional '+id,start=270+index*30;
 const sample=middleSwap.assets.find(asset=>asset.id==='a2')!;
 const voice={...sample,id:'a'+id,src:'/media/uploads/'+id+'.mp3',durationInFrames:30,
  props:{generation:{...sample.props!.generation,text,durationSeconds:1}}};
 middleSwap.assets.push(voice);
 middleReview.copy.lines.push({...middleReview.copy.lines[0],id,narration_ms:text,caption_lines:[text]});
 middleReview.plan.phases.push({...middleReview.plan.phases.at(-1),line_id:id});
 middleReview.plan.viewer_stage_cues.revisit.push({line_ids:[id],text:'Lihat semula',enter:'start',exit:'end'});
 middleSwap.timelines[0].items.push(
  {...middleSwap.timelines[0].items.find(item=>item.id==='line2')!,id,sourceAssetId:voice.id,src:voice.src,startFrame:start,durationInFrames:30},
  {...middleSwap.timelines[0].items.find(item=>item.id==='revisit2')!,id:'picture-'+id,startFrame:start,durationInFrames:30});
}
assert.deepEqual(nativeExecutionMapping(middleSwap).issues,[]);
const silentBeat=structuredClone(middleSwap);
const silentTimeline=silentBeat.timelines[0];
 (silentBeat.clipMentorAnalysis!.blueprint[1] as any).internal_review.plan.viewer_stage_cues.layout={placement:'top_strip'};
const secondLine= silentTimeline.items.find(item=>item.id==='line2')!;
const sourceStart=secondLine.startFrame;
for(const item of silentTimeline.items)if(item.startFrame>=270)item.startFrame+=10;
silentTimeline.items.push({id:'cue-over-silent-beat',name:'teaching cue',kind:'text',track:'V2',startFrame:sourceStart,
 durationInFrames:370-sourceStart,props:{text:'Lihat semula'}});
const silentCue=productionTeachingPresentation(silentBeat,{apply:true}).doc.timelines[0].items.find(item=>item.id==='cue-over-silent-beat');
assert.equal(silentCue?.props?.placement,'top_strip','a silent product-identification beat keeps the teaching-phase strip');
const endOfSecondLine=sourceStart+secondLine.durationInFrames;
const tailCaption={id:'caption-tail',name:'Caption',kind:'text' as const,track:'V2',startFrame:endOfSecondLine-6,
 durationInFrames:11,props:{text:'Line 2',backgroundColor:'#191919'},transform:{y:24}};
const silentPlan=(silentBeat.clipMentorAnalysis!.blueprint[1] as any).internal_review.plan;
silentPlan.viewer_stage_cues.revisit[0].text='Line 2';
silentTimeline.items.push(tailCaption);
assert.deepEqual(nativeExecutionMapping(silentBeat).issues,[]);
assert.deepEqual(productionTeachingPresentation(silentBeat,{apply:true}).doc.timelines[0].items.find(item=>item.id==='caption-tail'),
 tailCaption,'a caption can end just after its measured voice without becoming a stage title');
[middleReview.plan.phases[3],middleReview.plan.phases[4]]=[middleReview.plan.phases[4],middleReview.plan.phases[3]];
assert(nativeExecutionMapping(middleSwap).issues.some(issue=>issue.id==='U2'&&issue.code==='unit_output_order_invalid'));
// Editor defaults may persist an empty gap-cap map; only actual gap edits are nonlinear.
const emptyGaps=structuredClone(project);
for(const item of emptyGaps.timelines[0].items.filter(i=>i.kind==='video'))item.gapCapsMs={};
assert.deepEqual(nativeExecutionMapping(emptyGaps).issues,[],'empty editor gap maps preserve native mapping');
assert.deepEqual(nativeExecutionMapping(emptyGaps).placements,good.placements);
assert.equal(checkSourceBreakdown(emptyGaps,true).status,'structurally_ready','empty gap maps do not block export');
const packet={units:[1,2].map(n=>({unit_id:'U'+n,
 points:[{point_id:'P'+n,question:'Synthetic teaching',buying_concern:'Concern',filming_conditions:['Object visible'],
  teaching_basis:{connection:'Buyer can judge the actual contrast'}}],
 lines:[{line_id:'L'+n,narration_ms:'Line '+n,labels:['Cue '+n]}],
 picture_plan:{execution_plan:{content:(project.clipMentorAnalysis!.blueprint[n-1] as any).internal_review.plan}},
}))} as any;
const preview=productionPreviewFacts(project,makeDraft(project).getState(),packet);
assert.deepEqual(preview.input.units.map(u=>u.output_range_seconds),[[0,7],[2,9]]);
assert(preview.executionManifest.review_window_basis.every(r=>r.basis==='actual_native_source_and_audio'));
const reviewInput=productionPreviewReviewInput(project,preview.input,packet);
assert.deepEqual(reviewInput.units.map(u=>u.approved_teaching_ranges),[[[0,2],[4,7]],[[2,4],[7,9]]],
 'overlapping unit envelopes must not authorize evidence from a neighboring group');
assert.equal(reviewInput.points[0].approved_connection,'Buyer can judge the actual contrast');
assert.deepEqual(reviewInput.points[0].filming_conditions,['Object visible']);
assert.deepEqual(reviewInput.units[0].approved_cues,[
 {text:'Video asal',phase:'original',output_ranges:[[0,2]]},
 {text:'Lihat semula',phase:'explanation',narration:['Line 1'],output_ranges:[[4,7]]},
 {text:'Cue 1',phase:'explanation',narration:['Line 1'],output_ranges:[[4,7]]},
]);
const oddCue=structuredClone(packet);
oddCue.units[0].picture_plan.execution_plan.content.viewer_stage_cues.revisit.push({line_ids:42,text:'Legacy extra cue'});
assert.deepEqual(productionPreviewReviewInput(project,preview.input,oddCue),reviewInput,'malformed optional rows cannot invalidate the approved cue');
const exactCue=structuredClone(packet);
exactCue.units[0].picture_plan.execution_plan.content.composition.detail=JSON.stringify({production_rows:[
 {unit_id:'U1',kind:'explanation',stage_label:'Lihat semula · Kain'},
]});
assert.deepEqual(productionPreviewReviewInput(project,preview.input,exactCue).units[0].approved_cues?.map(c=>c.text),
 ['Video asal','Lihat semula · Kain','Cue 1'],'exact reviewed labels are authoritative over generic cues');
assert.equal('approved_connection' in preview.input.points[0],false,'old export facts stay stable');

const withContext=structuredClone(project),contextAnalysis=withContext.clipMentorAnalysis!;
contextAnalysis.source_breakdown!.units[0].explanation_segment_ids.push('S2');
const contextReview=(contextAnalysis.blueprint[0] as any).internal_review;
contextReview.copy.lines[0].source_seconds=[0,4];
contextReview.plan.phases[1].context_source_ranges=[{segment_id:'S2',source_range_seconds:[2,4],purpose:'Extra picture context'}];
withContext.timelines[0].items.find(item=>item.id==='revisit1')!.srcInFrame=60;
assert.deepEqual(checkSourceBreakdown(withContext,true).issues,[],'approved context plus a source-bound evidence still is valid');
const contextOnly=structuredClone(withContext);
contextOnly.assets.find(asset=>asset.id==='reference')!.props!.sourceSeconds=3;
assert.deepEqual(checkSourceBreakdown(contextOnly,true).issues,[{code:'native_mapping_point_evidence_missing',id:'L1:P1'}],
 'continuous approved context cannot stand in for direct point evidence');
const contextState=makeDraft(contextOnly).getState();
assert.throws(()=>productionPreviewFacts(contextOnly,contextState,packet),/native_mapping_point_evidence_missing/);
assert.deepEqual(productionPreviewFacts(contextOnly,contextState,packet,{legacyExport:true}).input.units,
 preview.input.units,'readback of a legacy export retains its earlier time ranges');
const twoPoints=structuredClone(withContext),twoBreakdown=twoPoints.clipMentorAnalysis!.source_breakdown!;
twoBreakdown.points.push({...twoBreakdown.points[1],point_id:'P3'});
(twoPoints.clipMentorAnalysis!.blueprint[0] as any).internal_review.copy.lines[0].point_ids.push('P3');
assert.deepEqual(nativeExecutionMapping(twoPoints).issues,[],'one line can use a source-bound frame and a second moving evidence window');
twoPoints.timelines[0].items.find(item=>item.id==='revisit1')!.srcInFrame=0;
assert.deepEqual(nativeExecutionMapping(twoPoints).issues,[{code:'native_mapping_point_evidence_missing',id:'L1:P3'}],
 'enough footage for one linked point cannot stand in for the second one');
const reject=(name:string,change:(d:ProjectDoc)=>void,code:RegExp)=>{const d=structuredClone(project);change(d);assert(nativeExecutionMapping(d).issues.some(i=>code.test(i.code)),name);assert.notEqual(checkSourceBreakdown(d,true).status,'structurally_ready',name+' still blocks export');};
reject('missing narration',d=>{d.timelines[0].items=d.timelines[0].items.filter(i=>i.id!=='line1');},/narration_missing/);
reject('duplicate narration',d=>{d.timelines[0].items.push({...d.timelines[0].items.find(i=>i.id==='line1')!,id:'duplicate'});},/narration_missing_or_ambiguous/);
reject('truncated narration',d=>{d.timelines[0].items.find(i=>i.id==='line1')!.durationInFrames--;},/narration_modified/);
reject('wrong source window',d=>{d.timelines[0].items.find(i=>i.id==='revisit2')!.srcInFrame=0;},/outside_frozen_selection/);
reject('missing reference',d=>{d.timelines[0].items=d.timelines[0].items.filter(i=>i.id!=='ref');},/picture_missing/);
reject('wrong reference identity',d=>{d.assets.find(a=>a.id==='reference')!.props!.sourceHash='d'.repeat(64);},/reference_unbound/);
reject('wrong reference time',d=>{d.assets.find(a=>a.id==='reference')!.props!.sourceSeconds=3;},/reference_unbound/);
reject('original source incomplete',d=>{d.timelines[0].items.find(i=>i.id==='original')!.durationInFrames--;},/original_incomplete/);
reject('original muted',d=>{d.timelines[0].items.find(i=>i.id==='original')!.volume=0;},/original_audio_missing/);

{
 const staged=structuredClone(project),analysis=staged.clipMentorAnalysis!;
 const original=staged.timelines[0].items.find(item=>item.id==='original')!;
 for (const [index,point] of analysis.source_breakdown!.points.entries()) {
  point.teaching_basis={selling_point:'Inspect the form',evidence_ids:['E'+(index+1)],method:'Show the object',
    connection:'See its shape',must_capture:'Keep the shape visible',claim_limit:'Appearance only',
    exemplar:'complete-demo',difference:'The clip shows the object'};
 }
 original.volume=0;
 assert.deepEqual(nativeExecutionMapping(staged).issues,[],'a visual teaching choice survives removal of incidental speech');
 assert.equal(checkSourceBreakdown(staged,true).status,'structurally_ready');
 const originalSpeech={...analysis.evidence[0],evidence_id:'speech',kind:'original_claim' as const,source_range_seconds:[0,1] as [number,number]};
 analysis.evidence.push(originalSpeech);
 analysis.source_breakdown!.segments[0].claim_evidence_ids=['speech'];
 analysis.source_breakdown!.points[0].teaching_basis!.evidence_ids.push('speech');
 assert(nativeExecutionMapping(staged).issues.some(issue=>issue.code==='native_mapping_original_audio_missing'),
   'muting a teaching choice that cites original speech remains blocked');
}

reject('slow motion',d=>{d.timelines[0].items.find(i=>i.id==='revisit2')!.playbackRate=0.5;},/nonlinear/);
for(const id of ['original','revisit2'])reject('actual source gap edit '+id,d=>{d.timelines[0].items.find(i=>i.id===id)!.gapCapsMs={0:100};},/nonlinear/);
reject('cross-unit narration swapped',d=>{d.timelines[0].items.find(i=>i.id==='line1')!.startFrame=210;d.timelines[0].items.find(i=>i.id==='line2')!.startFrame=120;},/narration_order/);
reject('original repeated',d=>{d.timelines[0].items.push({...d.timelines[0].items.find(i=>i.id==='original')!,id:'duplicate-original',startFrame:300});},/original_incomplete_or_repeated/);
reject('reference hidden',d=>{d.timelines[0].items.find(i=>i.id==='ref')!.transform={opacity:0};},/picture_missing/);
reject('source on non-picture track',d=>{d.timelines[0].items.find(i=>i.id==='revisit2')!.track='A1';},/picture_missing/);

reject('narration wrong order',d=>{d.timelines[0].items.find(i=>i.id==='line1')!.startFrame=0;},/unit_output_order/);
{
 const approved=structuredClone(bookends.before) as unknown as ProjectDoc;
 const sections=deliverySectionsFromDoc(approved);
 const execution=await currentExecutionView(approved);
 const verified=await verifyProductionNarration(approved);
 for(const section of sections){
  const authored=execution.audio.find(line=>line.line_id===section.line.line_id)!;
  const measured=verified.find(line=>line.lineId===section.line.line_id)!;
  const asset=approved.assets.find(entry=>entry.id===measured.assetId)!;
  assert.notEqual(authored.durationSeconds,asset.durationInFrames/approved.timelines[0].fps);
  assert.equal(measured.durationSeconds,authored.durationSeconds,
   'delivery caption placement and verification must use the same measured seconds');
 }
}
// Existing strict reviewed display ranges still take priority. Without exact
// times the frozen layered layout permits an initial covered score stage and
// a clear exit, never an all-film score card or an unshaded background.
const layered=structuredClone(bookends.before) as unknown as ProjectDoc,t=layered.timelines.find(t=>t.id===layered.activeTimelineId)!;
const ir=(layered.clipMentorAnalysis!.blueprint[0] as any).internal_review,s=ir[ir.current_picture_plan].delivery_sections.find((s:any)=>s.kind==='performance_opening');
const photo=t.items.find(i=>i.kind==='image'&&i.sourceAssetId===s.picture.asset_id)!,source=t.items.find(i=>i.kind==='video')!,asset=layered.assets.find(a=>a.id===source.sourceAssetId)!;
const [top,middle,lower]=t.trackOrder!;s.picture.layout={kind:'original_underlay',source:{asset_id:asset.id,src:asset.src,sha256:asset.sourceContentHash},range:[0,10],shade:0.63,show_sales:true,headline:['Score'],transition:['View']};delete s.picture.display;
photo.track=top;photo.startFrame=0;photo.durationInFrames=157;
t.items.push({...source,id:'opening-video',track:lower,startFrame:0,srcInFrame:0,durationInFrames:275},{id:'matte',kind:'solid',name:'shade',track:middle,startFrame:0,durationInFrames:157,props:{color:'#000000'},transform:{opacity:0.63}});
assert.deepEqual(deliveryTimeline(layered,[s]).issues,[]);
const openingIssue=(code:string)=>assert(deliveryTimeline(layered,[s]).issues.some(issue=>issue.startsWith(code)));
photo.durationInFrames=275;openingIssue('delivery_opening_transition_missing');photo.durationInFrames=157;
t.items.find(i=>i.id==='matte')!.durationInFrames=1;openingIssue('delivery_opening_matte_foreground_timing_mismatch');
t.items.find(i=>i.id==='matte')!.durationInFrames=157;s.picture.display={fps:30,ranges:[[0,200]]};
openingIssue('delivery_opening_foreground_display_mismatch');
openingIssue('delivery_opening_matte_display_uncovered');
assert.equal(JSON.stringify(project),before,'positive and negative tests leave the saved source unchanged');
console.log('native execution mapping: shared original block, measured audio, dynamic/reference coverage, empty gap maps, no blueprint writes; 16 invalid variants refused; layered opening exits and exact display protection passed');

{
 const {normalizeFrameSamplingArgs:normalize}=await import('./production-v2-assembly');
 const timeline='view_timeline_frames',asset='view_asset_frames';
 const valid=(name:string,args:Record<string,unknown>)=>validateAgentToolInvocation(
  FRAMES_TOOL_SCHEMAS.find(tool=>tool.name===name)!,args,FRAMES_TOOL_SCHEMAS).ok;
 for(const [name,key,length,expected] of [
  [timeline,'frames',12,[0,2,3,5,6,8,9,11]],
  [timeline,'seconds',10,[0,1,3,4,5,6,8,9]],
  [asset,'sourceTimesMs',11,[0,1,3,4,6,7,9,10]],
 ] as const){
  const metadata=name===timeline?{timelineId:'tl'}:{assetId:'source'};
  const values=Array.from({length},(_,i)=>i);
  const args={...metadata,[key]:values};
  assert(!valid(name,args));
  const sampled=normalize(name,args);
  assert.deepEqual(sampled,{...metadata,[key]:expected});
  assert(valid(name,sampled));
  assert.equal(values.length,length);
  assert.equal(normalize(name,sampled),sampled);
  assert.equal(normalize('edit_item',args),args);
  for(const invalid of [NaN,Infinity,'bad']){
   const bad={...args,[key]:values.map(i=>i===2?invalid:i)};
   assert.equal(normalize(name,bad),bad);
   assert(!valid(name,bad));
  }
 }
 const short={frames:[1,1,4]};
 assert.equal(normalize(timeline,short),short);
 const malformed={frames:'bad',seconds:Array(10).fill(1)};
 assert.equal(normalize(timeline,malformed),malformed);
 assert(!valid(timeline,malformed));
 assert.deepEqual(normalize(asset,{frames:[7,7,6,5,4,3,2,1,0]}),{frames:[7,6,5,3,2,1,0]});
}

// The upload root is bound at import time, so isolate the production reader in a fresh profile.
{
 const root=await mkdtemp(join(tmpdir(),'clipmentor-loudness-'));
 try{
  const media=join(root,'media','uploads');
  await mkdir(media,{recursive:true});
  const sources=['mono.wav','stereo.wav'];
  for(const file of sources){
   execFileSync(ffmpegBin(),['-v','error','-f','lavfi','-i','sine=frequency=1000:sample_rate=48000:duration=1',
    '-af',file==='mono.wav'?'anull':'pan=stereo|c0=c0|c1=c0',join(media,file)]);
  }
  const script=`import {measuredGain} from './server/clipmentor/production-audio-loudness.ts';
   const gains=await Promise.all(process.argv.slice(1).map(file=>measuredGain('/media/uploads/'+file)));
   console.log(JSON.stringify(gains));`;
  const gains:number[]=JSON.parse(execFileSync(process.execPath,['--import','tsx','--input-type=module','-e',script,...sources],{
   env:{...process.env,OPENCHATCUT_DATA_DIR:root,OPENCHATCUT_DEV_PROFILE_ID:randomUUID()},encoding:'utf8',
  }));
  assert(Math.abs(gains[0]/gains[1]-Math.SQRT2)<.02);
  for(const [i,file] of sources.entries()){
   const output=join(root,file);
   execFileSync(ffmpegBin(),['-v','error','-i',join(media,file),'-ac','2','-af',`volume=${gains[i]}`,'-c:a','pcm_s16le',output]);
   const {stderr}=await promisify(execFile)(ffmpegBin(),[
    '-hide_banner','-i',output,'-af','volumedetect','-f','null','-',
   ]);
   const mean=Number(/mean_volume: (-?[\d.]+) dB/.exec(stderr)?.[1]);
   const peak=Number(/max_volume: (-?[\d.]+) dB/.exec(stderr)?.[1]);
   assert(Math.abs(mean+20)<=.15 && peak<=-1.5);
   console.log(file,{gain:gains[i],mean,peak});
  }
 }finally{
  await rm(root,{recursive:true,force:true});
 }
}

// Assemble from measured audio and approved windows. A follower may replace only the ending.
{
 const {assembleV2Timeline,assemblyToolSchema,refineV2Timeline}=await import('./production-v2-assembly');
 const {commonProductionDigest}=await import('./production-continuation');
 const schema=assemblyToolSchema({name:'edit_item',input_schema:{type:'object'}});
 assert.deepEqual(Object.keys(schema.input_schema.properties!),['updates']);
 assert.doesNotMatch(JSON.stringify(schema),/edit_track|volume|adds|removes/);
 const before=structuredClone(nativeFixture);
 before.timelines[0].items=[];
 const analysis=before.clipMentorAnalysis!;
 analysis.import_origin='blueprint_v2';
 Object.assign(analysis.blueprint[0],{v2:{visual_emphasis:{detail:'定格 F001'},teachingFrames:[{id:'F001',seconds:1}]}});
 const opening={kind:'performance_opening',line:{line_id:'intro'},picture:{asset_id:'reference',layout:{
  kind:'original_underlay',source:{asset_id:'source'},range:[0,4],shade:.5,show_sales:true,headline:[],transition:[],
 }}};
 const ending={kind:'creator_invitation',line:{line_id:'outro'},picture:{asset_id:'reference'}};
 const unit={unit_id:'U1',lines:[{line_id:'lesson',labels:['Fokus']}],picture_plan:{original_source_ranges:[[0,2]],
  line_source_ranges:[{line_id:'lesson',source_range_seconds:[0,2]}],
  execution_plan:{content:{phases:[{mode:'explanation',picture:'freeze_overlay · F001'}]}},
 }};
 const view={source:{asset_id:'source'},packet:{delivery_sections:[opening,ending],units:[unit]},
  audio:['intro','lesson','outro'].map((line_id,i)=>({line_id,status:'reusable',assetId:i===1?'a1':'a2',durationSeconds:i===1?3:2}))
 } as unknown as Parameters<typeof assembleV2Timeline>[1];
 const frame=async (seconds:number)=>{
  assert.equal(seconds,1);
  return before.assets.find(a=>a.id==='reference')!;
 };
 const {doc,placement,editable,endingStart}=await assembleV2Timeline(before,view,frame);
 assert.equal(before.timelines[0].items.length,0);
 assert.deepEqual(placement.U1,{original:[60,120],explanation:[120,210]});
 assert.equal(endingStart,210);
 const items=doc.timelines[0].items;
 assert.deepEqual(items.filter(i=>i.kind==='audio').map(i=>[i.startFrame,i.durationInFrames]),[[0,60],[120,90],[210,60]]);
 {
  const longer=structuredClone(before),longView=structuredClone(view);
  const intro=longView.audio.find(a=>a.line_id==='intro')!;
  const voice=longer.assets.find(a=>a.id==='a2')!;
  longer.assets.push({...voice,id:'long-opening',durationInFrames:390});
  Object.assign(intro,{assetId:'long-opening',durationSeconds:13});
  const layout=longView.packet.delivery_sections![0].picture.layout;
  assert(layout?.kind==='original_underlay');
  layout.headline=['Headline'];
  layout.transition=['Transition'];
  layout.range=[2,51];
  longer.assets.find(a=>a.id==='source')!.durationInFrames=51*30;
  const longOpening=await assembleV2Timeline(longer,longView,frame);
  const titles=longOpening.doc.timelines[0].items.filter(item=>item.track==='cm-title');
  assert.deepEqual(titles.map(item=>item.props?.text),['Headline','Transition']);
  for(const item of titles){
   assert.deepEqual(item.transform,{y:-24});
   assert.equal(item.props?.backgroundColor,undefined);
   assert.equal(item.props?.backgroundOpacity,0);
   assert.equal(item.props?.textShadow,'0 4px 18px rgba(0,0,0,0.78), 0 1px 4px rgba(0,0,0,0.9)');
  }
  const label=items.find(item=>item.track==='cm-labels')!;
  assert.equal(label.props?.boxMode,'pill');
  assert.equal(label.props?.backgroundColor,'#141821');
  assert.equal(label.props?.backgroundOpacity,.78);
  assert.equal(nativeTextStyle(label.props!).textShadow,'none');
  assert.equal(label.props?.color,'#FFF4CC');
  assert.deepEqual(label.transform,{y:16});
  assert(longOpening.doc.timelines[0].items.some(i=>i.kind==='video' && i.volume===0 && i.srcInFrame===60 && i.durationInFrames===390));
  layout.range=[0,12];
  longer.assets.find(a=>a.id==='source')!.durationInFrames=12*30;
  await assert.rejects(assembleV2Timeline(longer,longView,frame),/production_opening_underlay_shortfall/);
 }
 const original=items.find(i=>i.kind==='video'&&i.volume===1)!;
 assert.equal(original.startFrame,60);
 const update={itemId:editable[0].itemId,startFrame:130,durationInFrames:80};
 const refined=refineV2Timeline(doc,editable,{updates:[update]});
 assert.deepEqual(refined.timelines[0].items.filter(i=>i.kind!=='text'),items.filter(i=>i.kind!=='text'));
 for(const invalid of [{...update,startFrame:119},{...update,itemId:original.id},{...update,volume:0}])
  assert.throws(()=>refineV2Timeline(doc,editable,{updates:[update,invalid]}),/production_assembly_locked/);
 assert.equal(items.find(i=>i.id===update.itemId)?.startFrame,120);
 const digest=commonProductionDigest(refined,endingStart);
 refined.timelines[0].items=refined.timelines[0].items.filter(i=>i.startFrame<endingStart);
 const follower=await assembleV2Timeline(refined,view,async()=>assert.fail('no body recomputation'),endingStart);
 assert.equal(commonProductionDigest(follower.doc,endingStart),digest);
 assert.equal(follower.editable.length,0);
 assert.equal(follower.doc.timelines[0].items.filter(i=>i.startFrame>=endingStart).length,2);
 await assert.rejects(assembleV2Timeline(doc,view,frame),/target_not_empty/);
 // F001 already occupies the quarter point. The fallback must skip duplicates and respect the exclusive end.
 const assembleStills=async(technique:string,seconds:number,range:[number,number])=>{
  const source=structuredClone(before);
  source.assets.find(a=>a.id==='a1')!.durationInFrames=seconds*30;
  const lesson=structuredClone(unit);
  lesson.picture_plan.original_source_ranges=[range];
  lesson.picture_plan.line_source_ranges[0].source_range_seconds=range;
  lesson.picture_plan.execution_plan.content.phases[0].picture=technique+' · F001';
  const input=structuredClone(view);
  Object.assign(input.packet.units[0],lesson);
  Object.assign(input.audio[1],{durationSeconds:seconds});
  const saved:number[]=[];
  const assembled=await assembleV2Timeline(source,input,async time=>{
   saved.push(time);
   return {...source.assets.find(a=>a.id==='reference')!,id:'still-'+time};
  });
  const [start,stop]=assembled.placement.U1.explanation;
  assert.equal(stop-start,seconds*30);
  const stills=assembled.doc.timelines[0].items.filter(i=>i.track==='cm-source'&&i.kind==='image'
    &&i.startFrame>=start&&i.startFrame<stop);
  assert.deepEqual(stills.map(i=>i.sourceAssetId),saved.map(t=>'still-'+t));
  assert.ok(saved.every(t=>t>=range[0]&&t<range[1]));
  assert.equal(stills[0].startFrame,start);
  assert.deepEqual(stills.map(i=>i.startFrame+i.durationInFrames),[...stills.slice(1).map(i=>i.startFrame),stop]);
  return saved;
 };
 for(const technique of ['closeup_focus','freeze_overlay']){
  assert.deepEqual(await assembleStills(technique,8,[0,4]),[1]);
  assert.deepEqual(await assembleStills(technique,10,[0,4]),[1,3]);
  assert.deepEqual(await assembleStills(technique,10,[1,31/30]),[1]);
 }
 await assert.rejects(assembleStills('split_compare',10,[1,31/30]),/production_assembly_stills_missing/);
 console.log('V2 stills: 8s unchanged, 10s switches inside 4s, one-frame fallback, split minimum preserved');
 const motionDoc=structuredClone(before);
 Object.assign(motionDoc.clipMentorAnalysis!.blueprint[0],{v2:{visual_emphasis:{detail:'连播 0–2 秒，定格 F001'},teachingFrames:[{id:'F001',seconds:1}]}});
 unit.picture_plan.execution_plan.content.phases[0].picture='action_steps · F001';
 {
  const {measuredGain,playbackGain}=await import('./production-audio-loudness');
  assert.equal(playbackGain({meanDb:-10.7,maxDb:-.2}),.343);
  assert.equal(playbackGain({meanDb:-25.2,maxDb:-7.5}),1.82);
  assert.equal(playbackGain({meanDb:-25.2,maxDb:-6.8}),1.738);
  assert.equal(playbackGain({meanDb:-25.2,maxDb:-5.3}),1.462,'peak ceiling overrides target mean');
  assert.equal(playbackGain({meanDb:-50,maxDb:-31}),2);
  assert.equal(playbackGain({meanDb:-1,maxDb:0}),.15);
  assert.equal(await measuredGain('/media/uploads/missing-volume-fixture.mp3'),1);
  assert.equal(await measuredGain('fixture',undefined,async()=>{throw Error('detector failed');}),1);
  assert.equal(await measuredGain('fixture',undefined,async()=>undefined),1);
  const segments=structuredClone(view);
  segments.packet.units[0].picture_plan!.original_source_ranges=[[0,.999],[1.001,2]];
  const cuts:Array<{start:number;duration:number}>=[];
  const balanced=await assembleV2Timeline(motionDoc,segments,frame,0,async(_src,slice)=>{
   if(!slice)return {meanDb:-30,maxDb:-.2};
   cuts.push(slice);
   return slice.start===0?{meanDb:-10.7,maxDb:-.2}:{meanDb:-25.2,maxDb:-6.8};
  });
  assert.deepEqual(cuts,[{start:0,duration:1},{start:1,duration:1}]);
  const clips=balanced.doc.timelines[0].items;
  assert.deepEqual(clips.filter(i=>i.kind==='video').map(i=>i.volume),[0,.343,1.738,0]);
  assert.deepEqual(clips.filter(i=>i.track==='cm-voice').map(i=>i.volume),[.813,.813,.813]);
  const measured:string[]=[];
  const follow=await assembleV2Timeline(refined,view,frame,endingStart,async src=>{
   measured.push(src);
   return {meanDb:-30,maxDb:-10};
  });
  assert.deepEqual(measured,['/media/uploads/a2.mp3']);
  assert.equal(commonProductionDigest(follow.doc,endingStart),digest);
  assert.equal(follow.doc.timelines[0].items.find(i=>i.track==='cm-voice'&&i.startFrame===endingStart)?.volume,2);
  console.log('V2 loudness: per-cut original, peak cap, muted replay, unity fallback and shared ending passed');
 }
 const motion=await assembleV2Timeline(motionDoc,view,frame);
 const slip=motion.editable.find(slot=>slot.source)!;
 const label=motion.editable.find(slot=>!slot.source)!;
 const adjust=(durationInFrames:number)=>refineV2Timeline(motion.doc,motion.editable,
  {updates:[{itemId:label.itemId,durationInFrames}]});
 assert.throws(()=>adjust(29),/motion label coverage/);
 assert.doesNotThrow(()=>adjust(30));
 assert.throws(()=>refineV2Timeline(motion.doc,motion.editable,{updates:[{itemId:slip.itemId,srcInFrame:1}]}),/source range/);
 assert.equal(motion.doc.timelines[0].items.find(i=>i.id===label.itemId)?.durationInFrames,90);
 await assert.rejects(assembleV2Timeline(before,{...view,audio:[]},frame),/voice_missing/);
}
