import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,mkdir,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash,webcrypto} from 'node:crypto';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {runInNewContext,Script} from 'node:vm';
import {createServer,get} from 'node:http';import {once} from 'node:events';
import fixture from './fixtures/blueprint-review-board-20261031.json';
import type {BoardInput} from './blueprint-review-board';
import type {ProjectDoc} from '../../src/editor/types';
import {createMiniConnect} from '../../desktop/mini-connect';
import {blueprintNotices,readReviewIssue,reviewMessages} from '../../shared/clipmentor-review-feedback';
const root=await mkdtemp(join(tmpdir(),'review-board-check-')),priorData=process.env.OPENCHATCUT_DATA_DIR,realFetch=globalThis.fetch;
process.env.OPENCHATCUT_DATA_DIR=root;let networks=0;globalThis.fetch=async()=>{networks++;throw Error('Network forbidden');};
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex'),clone=<T>(v:T):T=>structuredClone(v),exec=promisify(execFile);
const tests:Array<{name:string;pass:boolean;error?:string}>=[];
const test=async(name:string,fn:()=>Promise<void>)=>{try{await fn();tests.push({name,pass:true});console.log('PASS',name);}catch(e){tests.push({name,pass:false,error:String(e)});console.error('FAIL',name,String(e));}};
const c=fixture.cases;
const input=(value:unknown,bindings?:ProjectDoc[]):BoardInput=>({value,sha256:hash(JSON.stringify(value)),hashMode:'file',assertUnchanged:async()=>{},bindings});
try{
 const {loadReviewBoardInput,planReviewBoards,renderReviewBoards,requiredReviewViewIssues,REVIEW_BOARD_FRAME_LIMIT}=await import('./blueprint-review-board');
 assert.equal((await import('../runtime-profile')).runtimeProfile().rootDir,root,'all server imports must bind to temporary storage');
 await test('Group readiness follows the heard decision and current pictures; a repeated hard failure never becomes an editor choice',async()=>{
  const {humanGroupReviewDisposition,groupProductionHold}=await import('./blueprint-review-board-disposition');
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const {plans,data,lint}=planReviewBoards(input(clone(c.newBinding)));
  const plan=plans[0];
  const row=plan.rows.find(row=>row.stage==='explanation')!;
  const id=row.unit_id, line=row.lines[0], ids=[line.id];
  const checks=['picture_support','teaching_readback','evidence_boundary'].map(question=>({
   question,status:'ok',line_id:line.id,frame_index:1,answer:'观众自己看两处变化。'}));
  const group={unit_id:id,checks};
  const verdict={units:[{unit_id:id,status:'ok',takeaway:'让粉丝自己看杯缘是否留下印子。'}],creator_checks:{groups:[group]}};
  const current={unitId:id,lineIds:ids,review:verdict,frameEvidence:[{unit:id,lineIds:ids,seconds:50.133}]};
  const rows=[{...row,line_ids:ids,lines:[line]}];
  const render=(d:ReturnType<typeof humanGroupReviewDisposition>)=>humanReviewBoardPage({...plan,rows},data,lint,[],[],true,undefined,[],{
   teachingGoals:new Map([[id,{decision:'登记里预期的做法',takeaway:''}]]),groupReview:()=>d});
  const ready=humanGroupReviewDisposition(current);
  assert.equal(ready.level,'green');
  assert.match(render(ready),/data-review-level="green"/);
  assert.match(render(ready),/教什么<\/span>让粉丝自己看杯缘是否留下印子。<\/h2>/);
  assert.doesNotMatch(render(ready),/教什么<\/span>登记里预期的做法/);
  const disputed={...verdict,creator_checks:{groups:[{...group,spoken_edits:[{
   kind:'listen',quote:line.ms,line_id:line.id,reason:'PRIVATE_REVIEW_REASON'}]}]}};
  const choice=humanGroupReviewDisposition({...current,review:disputed});
  assert.equal(choice.level,'yellow');
  assert.equal(groupProductionHold([{level:'red',locked:true}]),blueprintNotices.groupCorrection);
  assert.equal(groupProductionHold([{level:'green',locked:false},{level:'yellow',locked:false}]),blueprintNotices.groupChoice);
  assert.equal(groupProductionHold([{level:'green',locked:false},{level:'yellow',locked:true}]),undefined);
  assert.equal(groupProductionHold([]),blueprintNotices.groupCorrection);
  const still={...current,visualOnly:true,lineIds:[],frameEvidence:[{unit:id,lineIds:[],seconds:50.133}],
   review:{units:[{...verdict.units[0],point_checks:[{status:'ok'}]}],
    creator_checks:{groups:[{...group,checks:checks.map(({line_id:_,...check})=>check)}]}}};
  const pictureOnly=humanGroupReviewDisposition(still);
  assert.equal(pictureOnly.level,'green');
  assert.equal(groupProductionHold([{level:pictureOnly.level,locked:false}]),undefined);
  assert.equal(humanGroupReviewDisposition({...still,frameEvidence:[{unit:'other',lineIds:[],seconds:50.133}]}).level,'red');
  assert.equal(humanGroupReviewDisposition({...still,visualOnly:false}).level,'red');
  const changed={...line,zh:'本句中文大意待核对。',ms:'Pastikan tepi gelas boleh nampak.'};
  const awaiting=humanReviewBoardPage({...plan,rows:[{...row,lines:[changed]}]},data,lint,[],[],true);
  assert.match(awaiting,/教什么<\/span>口播已改，请对照画面确认本组教法。<\/h2>/);
  assert.match(awaiting,/Pastikan tepi gelas boleh nampak\./);
  assert.doesNotMatch(awaiting,/教什么<\/span>本句中文大意待核对/);
  assert.ok(choice.message.includes(line.ms));
  assert.doesNotMatch(render(choice),/PRIVATE_REVIEW_REASON/);
  for(const material of [
   {...current,frameEvidence:[{unit:'other',lineIds:ids,seconds:50.133}]}, {...current,lineIds:['different']},
   {...current,review:undefined}, {...current,lineIds:[]}, {...current,frameEvidence:[]}, {...current,pendingPicture:true,review:disputed},
   {...current,selfCheckIssues:[{status:'fix'}],review:disputed},
   {...current,review:{...verdict,creator_checks:{groups:[{...group,checks:checks.filter(x=>x.question!=='teaching_readback')}]}}},
   {...current,review:{...verdict,creator_checks:{groups:[{...group,checks:checks.map(x=>x.question==='evidence_boundary'?{...x,status:'fix'}:x)}]}}},
   {...current,review:{...verdict,creator_checks:{groups:[{...group,checks:checks.map(x=>x.question==='evidence_boundary'?
    {...x,claim_checks:[{status:'ok',verdictValidity:'stale'}]}:x)}]}}}
  ]){
   for(let retry=0;retry<3;retry++)assert.equal(humanGroupReviewDisposition(material).level,'red');
  }
  assert.equal(humanGroupReviewDisposition({...current,selfCheckIssues:[{status:'fix',text_locations:[{owner:'other'}]}]}).level,'green');
 });
 await test('Human replay gallery uses named source selections, preserves the draft and falls back on conflicts',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const {maintenanceReviewBoardPage}=await import('./blueprint-review-board-maintenance');
  const {inspectReviewReplay}=await import('./blueprint-review-board-human-context');
  const reviewReplayViews=(...args:Parameters<typeof inspectReviewReplay>)=>inspectReviewReplay(...args).views;
  const {plans,data,lint}=planReviewBoards(input(clone(c.newBinding)));
  const board=plans[0];
  const unit=board.rows.find(row=>row.stage==='explanation')!;
  const samples=[
   {key:'context',frame:10,seconds:1,label:'source',jpeg:'eA==',selection:{segmentId:'context-segment',start:1}},
   ...['一','二','三','四'].map((zh,index)=>({key:`step-${index}`,frame:20+index,seconds:2+index,label:'source',jpeg:'eA==',
    selection:{segmentId:`segment-${index}`,start:2+index,shortLabel:{zh,ms:`step ${index}`}}})),
  ];
  const rows=[{...unit,frames:samples,replayFrames:samples}];
  const parts=['外颊','鼻梁侧','鼻翼旁','眼下'];
  const named=parts.map((zh,index)=>({...samples[index+1],seconds:2+index+.25,
   selection:{...samples[index+1].selection,start:2+index,end:3+index,shortLabel:{zh,ms:'area '+index}}}));
  const requirements=parts.map((labelZh,index)=>({labelZh,labelMs:'area '+index,
   range:[2+index,3+index] as [number,number],kind:'moving' as const}));
  const projected={...board,rows:[{...unit,frames:named,replayFrames:named}]};
  assert.deepEqual(requiredReviewViewIssues([projected],requirements),{unitIds:[unit.unit_id],missing:[]});
  assert.deepEqual(requiredReviewViewIssues([{...projected,rows:[{...unit,frames:named.slice(1),replayFrames:named.slice(1)}]}],requirements),
   {unitIds:[],missing:['外颊']});
  assert.deepEqual(requiredReviewViewIssues([{...projected,rows:[
   {...unit,frames:named.slice(0,2),replayFrames:named.slice(0,2)},
   {...unit,stage_text:'另一阶段',frames:named.slice(2),replayFrames:named.slice(2)}]}],requirements),
   {unitIds:[],missing:parts});
  const still={...named[0],seconds:2,selection:{...named[0].selection,end:2}};
  const partial={...projected,rows:[{...unit,frames:[still,...named.slice(1)],replayFrames:[still,...named.slice(1)]}]};
  assert.deepEqual(requiredReviewViewIssues([partial],requirements).missing,['外颊'],'a still cannot take the place of the agreed moving evidence');
  assert.match(humanReviewBoardPage(partial,data,lint,[],[],true),/原片 2 秒（定格）/u);
  const structure=humanReviewBoardPage(projected,data,lint,[],[],true,undefined,[],{
   qualityRules:'v1'});
  for(const area of parts)assert.match(structure,new RegExp('data-show="[0-3]" aria-pressed="(?:false|true)">'+area));
  assert.doesNotMatch(structure,/蓝图规则|启动提交|未提交改动/u);
  const compactUnit={...unit,unit_id:'U03',line_ids:['L03']};
  const humanGoal={decision:'U03 的 L03 讲杯缘和唇面。',takeaway:'观察两处的变化。'};
  const humanPage=humanReviewBoardPage({...board,rows:[compactUnit]},data,lint,[],[],true,undefined,[],{
   teachingGoals:new Map([['U03',humanGoal]])});
  assert.match(humanPage,/第 1 组 的 第 1 句 讲杯缘和唇面/);
  assert.match(humanPage,/观察两处的变化/);
  assert.doesNotMatch(humanPage,/>[^<]*(?:U03|L03)[^<]*</u);
  const {displayCopy}=await import('./blueprint-review-board-controls');
  assert.equal(displayCopy('保留原判；调整 .phases[1]，复核杯缘和唇面。'),'保留原判；调整 第 2 段画面，复核杯缘和唇面。');
  assert.equal(displayCopy('请核对 $.clipMentorAnalysis.blueprint[2].internal_review["plan-3"].phases[1].picture。'),
    '请核对 第 3 组的第 2 段画面。');
  assert.equal(displayCopy('改 current_candidate.lines[0].narration_ms，保留 48.80 秒和 RM5.31k。'),'改 第 1 句口播，保留 48.80 秒和 RM5.31k。');
  assert.equal(displayCopy('请复核 .narration_ms，再保留原画面。'),'请复核 马来语口播，再保留原画面。');
  assert.equal(displayCopy('调整第 3 组 U03 的画面，复核 L03。',new Map([['U03','第 3 组'],['L03','第 1 句']])),
    '调整第 3 组 的画面，复核 第 1 句。');
  const missingPurpose=humanReviewBoardPage({...board,rows:[compactUnit]},data,lint,[],[],true,undefined,[],{
   teachingGoals:new Map([['U03',{...humanGoal,takeaway:''}]])});
  assert.doesNotMatch(missingPurpose,/<p class="gain">/u,'missing buyer purpose cannot be inferred from the picture or status');
  const review={units:[{unit_id:unit.unit_id,status:'ok',takeaway:'看清工具落在哪一带。'}],
   creator_checks:{groups:[{unit_id:unit.unit_id,checks:[{question:'teaching_readback',status:'fix',answer:'少了看哪个部位的判断。'}]}]}};
  const reviewPage=(judgment:unknown,pendingPictures:string[]=[],firstReadings?:ReadonlyMap<string,string>)=>maintenanceReviewBoardPage(projected,data,lint,[],[],true,undefined,[],{
   independentReview:{judgment,pendingPictures,firstReadings}});
  assert.match(reviewPage(review),/<h3>第 1 组 · 需修改<\/h3><p>少了看哪个部位的判断。<\/p>/u);
  assert.match(reviewPage({units:review.units},[unit.unit_id]),/<h3>第 1 组 · 待核<\/h3><p>本组有画面待核。<\/p>/u);
  const layerReview={units:review.units,creator_checks:{groups:[{unit_id:unit.unit_id,checks:[
   {question:'picture_support',status:'ok',answer:'同一画面可见两处边缘。'},
   {question:'teaching_readback',status:'ok',answer:'我会留下能同时看见工具和脸缘的一段。'},
   {question:'evidence_boundary',status:'ok',answer:'灰区的确切接触点未知。'},
  ]}]}};
  const pending=reviewPage(layerReview,[unit.unit_id]);
  assert.match(pending,/原片的不同点 · 待核/u);
  assert.match(pending,/达人学到的决定 · 待核/u);
  assert.match(pending,/口播的依据 · 通过/u);
  const cited=structuredClone(layerReview);
  Object.assign(cited.creator_checks.groups[0].checks[0],{line_id:unit.lines[0].id,frame_index:2});
  const citedFrame={unit:unit.unit_id,lineIds:[unit.lines[0].id],seconds:54.733333};
  const citedLocation=(frames:unknown[])=>maintenanceReviewBoardPage(projected,data,lint,[],[],true,undefined,[],{
   independentReview:{judgment:cited,frames}
  }).split('原片的不同点 · 通过</strong>')[1].split('同一画面可见')[0];
  assert.match(citedLocation([{...citedFrame,seconds:7.5},citedFrame]),/审核画面 54.73 秒/u);
  for(const frame of [undefined,{...citedFrame,unit:'another-unit'},{...citedFrame,lineIds:['another-line']},{...citedFrame,contextOnly:true}]){
   assert.doesNotMatch(citedLocation([citedFrame,frame]),/审核画面|[\d.]+–[\d.]+秒/u,'a missing cited frame cannot turn other planned windows into review evidence');
  }
  const onlyDecisionPending=structuredClone(cited);
  Object.assign(onlyDecisionPending.creator_checks.groups[0].checks[1],{status:'unresolved',pending_for:'picture'});
  const pendingPage=(frames:unknown[])=>maintenanceReviewBoardPage(projected,data,lint,[],[],true,undefined,[],{
   independentReview:{judgment:onlyDecisionPending,pendingPictures:[unit.unit_id],frames}
  });
  assert.match(pendingPage([null,citedFrame]),/原片的不同点 · 通过/u,'a verified source picture keeps its verdict when the decision awaits a different picture');
  onlyDecisionPending.creator_checks.groups[0].checks[0].status='fix';
  assert.match(pendingPage([null,citedFrame]),/第 1 组 · 需修改/u);
  assert.match(pendingPage([]),/原片的不同点 · 待核/u);
  const sourced=structuredClone(layerReview);
  const twoLines=[{...unit.lines[0],ms:'Lihat dua warna. Bandingkan keduanya.'},{...unit.lines[0],id:'another-line',ms:'Kod tertulis pada skrin.'}];
  const fullEditPage=(spoken_edits:unknown[])=>maintenanceReviewBoardPage({...projected,rows:[{...unit,line_ids:twoLines.map(line=>line.id),lines:twoLines}]},data,lint,[],[],true,undefined,[],{
   independentReview:{judgment:{...layerReview,creator_checks:{groups:[{...layerReview.creator_checks.groups[0],spoken_edits}]}}}
  });
  const editPage=(notes:unknown[])=>fullEditPage(notes).split('<section class="delivery" data-card="independent-review">')[1].split('</section>')[0];
  const editingNote={kind:'repeat',line:1,sentence:2,line_id:twoLines[0].id,quote:'Bandingkan keduanya.',reason:'两种颜色已经并排，这句只把眼前的动作又说了一次。'};
  const cutPage=editPage([editingNote]);
  assert.match(cutPage,/第 1 组 · 需修改/u);
  assert.match(cutPage,/口播需修改<\/strong>　第 1 段口播第 2 句/u);
  assert(cutPage.includes('lang="ms">Bandingkan keduanya.</blockquote><p>'+editingNote.reason+'</p>'));
  assert.match(cutPage,/达人学到的决定 · 通过/u,'a sentence edit preserves the reader’s teaching verdict');
  const keepPage=editPage([{...editingNote,kind:'notice',reason:'请留心两种颜色的深浅。'}]);
  assert.match(keepPage,/第 1 组 · 通过/u);
  assert(!keepPage.includes('口播需修改')&&keepPage.includes('请留心两种颜色的深浅。'));
  const audition={...editingNote,kind:'listen',reason:'请听一下第二句是否帮助你分清两种颜色。'};
  const listenPage=editPage([audition]);
  assert.match(listenPage,/第 1 组 · 通过/u);
  assert(listenPage.includes('建议听这一句')&&listenPage.includes(audition.reason)&&listenPage.includes('lang="ms">Bandingkan keduanya.</blockquote>'));
  assert(!listenPage.includes('口播需修改'));
  assert.doesNotMatch(fullEditPage([audition]),/data-(?:line-id|quote-line-id|source-evidence-id)=|spoken_edits|reference_protocol|line_id|creator_checks/u);
  assert.doesNotMatch(editPage([{...editingNote,reason:'reference_protocol: selection-v1'}]),/reference_protocol|selection-v1|spoken_edits/u);
  const staleNote=editPage([{...editingNote,line_id:'foreign-line',quote:'NOT_IN_THIS_DRAFT'}]);
  assert.match(staleNote,/口播需修改，对应原句待核/u);
  assert.doesNotMatch(staleNote,/foreign-line|NOT_IN_THIS_DRAFT/u);
  Object.assign(sourced.creator_checks.groups[0].checks[2],{line_id:twoLines[0].id,source_locations:[
   {line_id:twoLines[0].id,sentence:'Lihat dua warna.',kind:'picture',range:[2.75,2.75]},
   {line_id:twoLines[0].id,sentence:'Bandingkan keduanya.',kind:'picture',range:[3.5,3.5]},
   {line_id:twoLines[1].id,sentence:twoLines[1].ms,kind:'original_claim',range:[5,6]},
   {line_id:'foreign-line',sentence:'Lihat dua warna.',kind:'picture',range:[99,100]},
   {line_id:twoLines[0].id,sentence:'Kod tertulis pada skrin.',kind:'original_claim',range:[55,60]}
  ]});
  const linePage=maintenanceReviewBoardPage({...projected,rows:[{...unit,line_ids:twoLines.map(line=>line.id),lines:twoLines}]},data,lint,[],[],true,undefined,[],{
   independentReview:{judgment:sourced}
  });
  const lineSources=linePage.split('<summary>逐句查看原片依据</summary>')[1]?.split('</details>')[0];
  assert(lineSources?.includes('原片画面 2.75 秒</p><blockquote lang="ms">Lihat dua warna.</blockquote>'));
  assert(lineSources.includes('原片画面 3.5 秒</p><blockquote lang="ms">Bandingkan keduanya.</blockquote>'));
  assert(lineSources.includes('原片表述 5–6 秒')&&lineSources.includes('Kod tertulis pada skrin.'));
  assert.doesNotMatch(lineSources,/foreign-line|99–100|55–60|source_locations/u);
  assert(!reviewPage(layerReview).includes('逐句查看原片依据'));
  const oneMissing=structuredClone(sourced);
  Object.assign(oneMissing.creator_checks.groups[0].checks[2],{status:'unresolved',answer:'第二句的原片位置还需核对。'});
  const waitingEvidence=reviewPage(oneMissing);
  assert.match(waitingEvidence,/第 1 组 · 待核/u);
  assert.match(waitingEvidence,/达人学到的决定 · 通过/u);
  assert.match(waitingEvidence,/口播的依据 · 待核/u);
  assert(!waitingEvidence.includes('逐句查看原片依据')&&!waitingEvidence.includes('复审纠正了'));
  const decisionData={...data,selectedPlans:data.selectedPlans.map(selected=>({...selected,
   plan:{...selected.plan,creator_conclusion_line_id:unit.lines[0].id}}))};
  const disjoint={...projected,rows:[{...unit,range:[0,30] as [number,number],replayFrames:[named[0],named[3]]},
   {...unit,line_ids:['other-spoken-line'],range:[70,80] as [number,number],replayFrames:undefined}]};
  const decisionPage=maintenanceReviewBoardPage(disjoint,decisionData,lint,[],[],true);
  const decision=decisionPage.split('<h4>下一条怎么拍</h4>')[1].split('<h4>')[0];
  for(const embedded of [false,true]){
   const goal={decision:'近拍示范',takeaway:'让观众看清刷头如何走。'};
   const html=maintenanceReviewBoardPage(disjoint,decisionData,lint,[],[],embedded,undefined,[],{teachingGoals:new Map([[unit.unit_id,goal]])});
   assert(html.includes('<h4>下一条怎么拍</h4><p>'+goal.takeaway+'</p>'));
   assert(html.includes('结论句画面 2–3秒、5–6秒'));
  }
  assert.match(decision,/结论句画面 2–3秒、5–6秒/u);
  assert.doesNotMatch(decision,/0–30秒|70–80秒/u);
  const reading=new Map([[unit.unit_id,'我听懂了该把工具和落点拍进同一个镜头。']]);
  const disagreement=structuredClone(layerReview);
  const judgment=disagreement.creator_checks.groups[0].checks[1];
  Object.assign(judgment,{line_id:unit.lines[0].id,corrects_readback:true,status:'fix',answer:'原句只说明景别，选短镜头是读者自己补的。'});
  const corrected=reviewPage(disagreement,[],reading);
  assert.match(corrected,/<details class="picture-note" open><summary>复审纠正了首次理解/u);
  assert(corrected.includes(reading.get(unit.unit_id)!)&&corrected.includes('对应的口播原句'));
  assert(!reviewPage(disagreement).includes('纠正了首次理解'));
  assert(!reviewPage(disagreement,[],new Map([[unit.unit_id,'规则版本 creator-teaching-v3；调用预算 0 次。']])).includes('调用预算'));
  assert(!reviewPage(disagreement,[],new Map([[unit.unit_id,'分析结果 {"message":"维护日志"}。']])).includes('维护日志'));
  Object.assign(judgment,{corrects_readback:false});
  const agreed=reviewPage(disagreement,[],reading);
  assert(agreed.includes(judgment.answer+'</p><details')&&agreed.includes('对照首次理解与复审')&&!agreed.includes('纠正了首次理解'));
  Object.assign(judgment,{line_id:'foreign-line',corrects_readback:true});
  assert(!reviewPage(disagreement,[],reading).includes('纠正了首次理解'));
  const technical={units:[{unit_id:unit.unit_id,status:'fix',reason:'reference_protocol: selection-v1'}]};
  assert.match(reviewPage(technical),/<h3>第 1 组 · 需修改<\/h3>/u);
  assert.doesNotMatch(reviewPage(technical),/reference_protocol|selection-v1|本版审核原判/u);
  assert.doesNotMatch(reviewPage(undefined),/<h3>第 1 组 · 通过<\/h3>/u);
  const newTopic={status:'fix',finding_kind:'new_topic',focus:'另讲上脸选色',reason:'可补手背试色'};
  assert.match(reviewPage({whole_film:newTopic,units:review.units}),/整片主线 · 通过<\/h3><p>已保留本次确认的主线。/u);
  assert.doesNotMatch(reviewPage({whole_film:newTopic,units:review.units}),/另讲上脸选色|可补手背试色/u);
  assert.match(reviewPage({whole_film:{...newTopic,finding_kind:'confirmed_gap'}}),/整片主线 · 需修改/u);
  const withMoreContext=[...named,...Array.from({length:5},(_,index)=>({key:'extra-'+index,frame:100+index,
   seconds:7+index,label:'context',selection:{segmentId:'extra',start:7+index,end:8+index}}))];
  assert.deepEqual(requiredReviewViewIssues([{...projected,rows:[{...unit,frames:withMoreContext,replayFrames:withMoreContext}]}],requirements),
   {unitIds:[unit.unit_id],missing:[]},'unlabeled context cannot make a complete four-view gallery disappear');
  assert.deepEqual(reviewReplayViews(rows).map(({frame})=>frame.key),['context','step-0','step-1','step-2','step-3']);
  assert.deepEqual(reviewReplayViews([{...rows[0],frames:samples.slice(0,3)}]),[],'limited frames cannot appear as a complete recap');
  assert.deepEqual(reviewReplayViews([...rows,{...rows[0],stage_text:'another cue'}]),[],'never flatten two different stage cues');
  const conflict={...samples[1],selection:{...samples[1].selection,shortLabel:{zh:'错位',ms:'wrong place'}}};
  assert.deepEqual(reviewReplayViews([...rows,{...unit,frames:[conflict]}]),[],'same frame with conflicting labels cannot receive a guessed name');
  const conflictingBoard={...board,rows:[{...unit,frames:[...samples,conflict],replayFrames:[...samples,conflict]}]};
  for(const embedded of [false,true]){
   const html=humanReviewBoardPage(conflictingBoard,data,lint,[],[],embedded);
   assert.doesNotMatch(html,/画面短标待核|同一画面有不同的标注|短标冲突|segment-0/u);
   assert.doesNotMatch(html,/data-recap-frame=/);
  }
  assert.deepEqual(reviewReplayViews(rows.map(row=>({...row,frames:row.frames.map(frame=>({...frame,selection:{...frame.selection,shortLabel:undefined}}))}))),[],'registration order does not supply names');
  board.rows=board.rows.map(row=>row===unit?rows[0]:row);
  const before=JSON.stringify(board);
  const html=humanReviewBoardPage(board,data,lint,[],[],true);
  const gallery=html.match(/<div class="replay-gallery">.*?<\/div><\/div>/s)?.[0];
  assert(gallery,'fixture must render the real human board gallery');
  assert.equal((html.match(/ data-recap-frame/g)??[]).length,4);
  assert.match(html,/data-replay-frame="0"><button/);
  assert.match(html,/data-show="recap" aria-pressed="false">总览/);
  const alternate={...samples[1],key:'step-0-alternate',frame:30,seconds:6,
   selection:{...samples[1].selection,segmentId:'alternate-segment',start:6}};
  const alternateBoard={...board,rows:board.rows.map(row=>row===rows[0]?{...row,frames:[...samples,alternate],replayFrames:[...samples,alternate]}:row)};
  const alternateHtml=humanReviewBoardPage(alternateBoard,data,lint,[],[],true);
  assert.equal((alternateHtml.match(/data-recap-frame="0"/g)??[]).length,2,'two views of the same area share a recap slot');
  assert.match(alternateHtml,/一 · 原片 2 秒/);
  assert.match(alternateHtml,/一 · 原片 6 秒/);
  const views=[undefined,'0','1','2','3','0'].map((area,index)=>({
   dataset:{replayFrame:String(index),recapFrame:area},hidden:index!==0,current:false,
   toggleAttribute(name:string,enabled:boolean){assert.equal(name,'data-recap-current');this.current=enabled;},
  }));
  const actions=['recap','5'].map(show=>({dataset:{show},click:()=>{},
   addEventListener(_:string,click:()=>void){this.click=click;},setAttribute(){},
  }));
  const replay=alternateHtml.match(/<script>(\{\s*for\(const gallery of document\.querySelectorAll\('\.replay-gallery'\)\).*?)<\/script>/s)?.[1];
  assert(replay);
  runInNewContext(replay,{document:{querySelectorAll:()=>[{
   classList:{toggle(){}},querySelectorAll:(selector:string)=>selector==='[data-show]'?actions:views,
  }]}});
  actions[0].click();
  assert.deepEqual(views.flatMap((view,index)=>view.hidden?[]:[index]),[1,2,3,4]);
  actions[1].click();
  assert.deepEqual(views.flatMap((view,index)=>view.hidden?[]:[index]),[5]);
  actions[0].click();
  assert.deepEqual(views.flatMap((view,index)=>view.hidden?[]:[index]),[2,3,4,5]);
  assert.deepEqual(views.flatMap((view,index)=>view.current?[index]:[]),[5]);
  assert.equal((html.match(/data-blueprint-opinion="/g)??[]).length,new Set(board.rows.filter(row=>row.stage==='explanation').map(row=>row.unit_id)).size);
  assert.equal(JSON.stringify(board),before);
 });
 await test('Saved picture selections drive the same gallery in both human board formats',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const doc=clone(c.newBinding);
  const unit=doc.clipMentorAnalysis.blueprint.find(group=>group.unit_id==='GM-G2')!;
  const review=unit.internal_review as Record<string,any>;
  const line=review[review.current_script_candidate].lines[0];
  const phase=review[review.current_picture_plan].phases.find((phase:{line_id:string})=>phase.line_id===line.id);
  const labels=['Buka', 'Bahagian luar'];
  line.labels=labels;
  line.labels_zh=['翻开', '外观'];
  phase.context_source_ranges=[
   {segment_id:'GM-S02',source_range_seconds:[11.5,14],purpose:labels[0]},
   {segment_id:'GM-S02',source_range_seconds:[20,23.5],purpose:labels[1]},
  ];
  const html=[false,true].map(embedded=>{
   const {plans,data,lint}=planReviewBoards({...input(doc),embedded});
   const board=plans[0],row=board.rows.find(r=>r.line_ids.includes(line.id))!;
   assert.deepEqual(row.replayFrames?.map(f=>f.selection?.shortLabel?.ms),labels);
   row.frames=row.replayFrames!.map(frame=>({...frame,jpeg:'eA=='}));
   return humanReviewBoardPage(board,data,lint,[],[],embedded);
  });
  for(const board of html){
   assert.match(board,/data-show="0" aria-pressed="true">翻开/u);
   assert.match(board,/data-show="1" aria-pressed="false">外观/u);
   assert.match(board,/data-show="recap" aria-pressed="false">总览/u);
  }
  // First-copy details keep the main phase and must surface the same named views.
  phase.detail_source_ranges=phase.context_source_ranges.map((entry:Record<string,unknown>,index:number)=>({
   ...entry,purpose:'翻开后看外观，不提前显示另一处短标',short_label:{ms:labels[index],zh:line.labels_zh[index]},
  }));
  delete phase.context_source_ranges;
  const directPlans=planReviewBoards(input(doc)).plans;
  assert.deepEqual(requiredReviewViewIssues(directPlans,[
   {labelZh:'翻开',labelMs:labels[0],range:[11.5,14],kind:'moving'},
   {labelZh:'外观',labelMs:labels[1],range:[20,23.5],kind:'moving'},
  ]),{unitIds:[unit.unit_id],missing:[]});
  phase.detail_source_ranges[0].short_label=null;
  phase.detail_source_ranges[0].purpose=labels[0];
  phase.detail_source_ranges[1].short_label={ms:labels[0],zh:line.labels_zh[1]};
  phase.detail_source_ranges[1].purpose=labels[1];
  const unlabeled=planReviewBoards(input(doc)).plans[0].rows.find(row=>row.line_ids.includes(line.id))!;
  assert.deepEqual(unlabeled.replayFrames?.map(frame=>frame.selection?.shortLabel).filter(Boolean),[],
   'an intentional omission or stale pair does not fall back to prose');
  delete phase.detail_source_ranges;
  const {inspectReviewReplay}=await import('./blueprint-review-board-human-context');
  const second=346/30;
  const breakdown=doc.clipMentorAnalysis.source_breakdown!;
  const originalSegment=breakdown.segments.find(segment=>segment.segment_id==='GM-S02')!;
  breakdown.segments.push({...originalSegment,segment_id:'GM-S02-context'});
  breakdown.units.find(group=>group.unit_id==='GM-G2')!.explanation_segment_ids.push('GM-S02-context');
  phase.context_source_ranges=[
   {segment_id:'GM-S02-context',source_range_seconds:[11.51,11.51],purpose:labels[0]},
   {segment_id:'GM-S02-context',source_range_seconds:[second,second],purpose:labels[1]},
  ];
  const row=planReviewBoards(input(doc)).plans[0].rows.find(r=>r.line_ids.includes(line.id))!;
  assert.deepEqual(row.replayFrames?.filter(f=>f.seekSeconds!==undefined).map(f=>[f.frame,f.seekSeconds]),[[346,11.51],[346,second]]);
  assert.equal(row.replayFrames?.[0].key,row.replayFrames?.[1].key,'equivalent decoded stills have the same conflict identity');
  assert.equal(inspectReviewReplay([row],false).conflicts.length,1);
 });
 const {deliveryPictureBindings,deliverySectionsFromDoc}=await import('../../src/clipmentor/delivery-sections');
 const {extractOneFrame}=await import('../plugins/extract-frames'),{ffmpegBin}=await import('../media-binaries');
 await test('Saved blueprint opinions preserve untouched scopes and name the exact confirmed sentence',async()=>{
  const {prepareBlueprintOpinions,blueprintOpinionDifferences,guardBlueprintOpinionWrite,confirmedOutputCopyLocks,productionBlueprintDifferences}=await import('./production-blueprint-opinions');
  const {panelReviewIssue}=await import('./production-panel-review');
  const doc=clone(c.newBinding) as unknown as ProjectDoc;
  const units=doc.clipMentorAnalysis!.blueprint;
  const line=(current:ProjectDoc,index:number)=>{
   const review=current.clipMentorAnalysis!.blueprint[index].internal_review as Record<string,any>;
   return review[review.current_script_candidate].lines[0];
  };
  Object.assign(line(doc,1),{narration_ms:'Kod kekal. Ayat ini agak panjang.',zh:'编号保留。这句略长。'});
  const prepare=(entry:{unitId:string|null;text:string;keepPlacement?:true})=>prepareBlueprintOpinions(doc,[entry],'revision','board');
  const praise=prepare({unitId:units[1].unit_id,text:'这组很好'});
  assert.equal(praise.confirmation,undefined);
  assert.equal(praise.record?.opinions[0].edits,false);
  assert.deepEqual(praise.record?.opinions[0].keep,[]);
  for(const text of ['好极了','👍','这组挺好']){
   const note=prepare({unitId:units[1].unit_id,text});
   assert.equal(note.record?.opinions[0].edits,false,text);
   assert.equal(note.confirmation,undefined);
  }
  assert(prepare({unitId:units[1].unit_id,text:'第一句不要改，第二句再短点'}).confirmation);
  assert.equal(prepare({unitId:units[1].unit_id,text:'第一句写得很清楚'}).record?.opinions[0].edits,false);
  for(const text of ['第一句我觉得讲得很清楚，第二句改短','第一句写得很清楚但 第二句太长'])
   assert(prepare({unitId:units[1].unit_id,text}).confirmation,text);
  assert.throws(()=>prepare({unitId:units[1].unit_id,text:'第一句比较特别，第二句改短'}),/请写清/);
  assert.throws(()=>prepareBlueprintOpinions(doc,[
   {unitId:null,text:'改'.repeat(4000)},{unitId:units[1].unit_id,text:'补'.repeat(4000)},
  ],'revision','board'),/blueprint_opinion_total_too_long/);
  assert.throws(()=>prepare({unitId:units[1].unit_id,text:'很好，图有点糊'}),/请写清/);
  assert.throws(()=>prepareBlueprintOpinions(doc,[{unitId:units[1].unit_id,text:'很好',remove:[1]}],'revision','board'),
   /blueprint_opinion_binding_invalid/);
  const reversed=clone(doc),last=reversed.clipMentorAnalysis!.blueprint.at(-1)!;
  const review=last.internal_review as Record<string,any>;
  const plan=review[review.current_picture_plan];
  const [original,firstPhase,secondPhase]=plan.phases;
  plan.phases=[original,secondPhase,firstPhase];
  const reversedOpinion=prepareBlueprintOpinions(reversed,[{unitId:last.unit_id,text:'第一句保留，第二句改短'}],'revision','board');
  assert.match(reversedOpinion.confirmation!.rows[0].keep[0],/^第 1 句 Selepas membandingkan warna/u);
  plan.phases=[original,firstPhase,secondPhase];
  assert.throws(()=>blueprintOpinionDifferences({...reversedOpinion.record!,confirmed:true},reversed),/第 1 句已确认保留/);

  const bilingual=prepare({unitId:units.at(-1)!.unit_id,text:'第二句保留，第一句改短'});
  const changedMeaning=clone(doc);
  const lastReview=changedMeaning.clipMentorAnalysis!.blueprint.at(-1)!.internal_review as Record<string,any>;
  lastReview[lastReview.current_script_candidate].lines[1].zh='不应改动的整段译文。';
  assert.throws(()=>blueprintOpinionDifferences({...bilingual.record!,confirmed:true},changedMeaning),/第 2 句已确认保留/);
  const legacy=clone(c.barelyV5);
  const legacyOpinion=prepareBlueprintOpinions(legacy as unknown as ProjectDoc,[{unitId:null,text:'标题改短'}],'revision','board').record!;
  const legacyRow=legacy.estimated_picture_timeline.rows.find(row=>row.kind==='explanation')!;
  legacyRow.picture='Unrequested legacy picture change.';
  assert.throws(()=>blueprintOpinionDifferences(legacyOpinion,legacy as unknown as ProjectDoc),/未收到修改意见/);
  assert.equal(prepare({unitId:units[1].unit_id,text:'第 1 组改短'}).placements[0].unitId,units[0].unit_id);
  assert.equal(prepare({unitId:null,text:'第 2 组改短'}).placements[0].unitId,units[1].unit_id);
  assert.equal(prepare({unitId:units[1].unit_id,text:'整体改短'}).placements[0].unitId,null);
  assert(prepare({unitId:units[1].unit_id,text:'整体改短',keepPlacement:true}).record);

  const group=prepare({unitId:units[1].unit_id,text:'第一句写得很清楚，第二句改短'});
  assert.deepEqual(group.confirmation?.rows[0].keep,['第 1 句 Kod kekal.（编号保留。）']);
  const next=clone(doc);
  Object.assign(line(next,1),{narration_ms:'Kod kekal. Ayat pendek.',zh:'编号保留。这句短。'});
  assert.throws(()=>blueprintOpinionDifferences(group.record!,next),/blueprint_opinion_confirmation_required/);
  const confirmed={...group.record!,confirmed:true};
  const differences=blueprintOpinionDifferences(confirmed,next);
  const locks=confirmedOutputCopyLocks(confirmed,doc,doc)!;
  assert.doesNotThrow(()=>locks(next),'production can improve other wording without another confirmation');
  assert.equal(confirmedOutputCopyLocks(group.record,doc,doc),undefined,'an unconfirmed retention request is not a production lock');
  assert.equal(productionBlueprintDifferences(doc,doc),undefined);
  assert.deepEqual(productionBlueprintDifferences(doc,next)?.groups[0].changes,differences.groups[0].changes);
  assert.equal(differences.overall,undefined);
  assert.deepEqual(differences.groups[0].kept.slice(0,1),['Kod kekal.（编号保留。）']);
  assert.deepEqual(differences.groups[0].changes,[{before:'Ayat ini agak panjang.（这句略长。）',after:'Ayat pendek.（这句短。）'}]);
  const lockBroken=clone(next);
  line(lockBroken,1).zh='保留号码。这句短。';
  assert.throws(()=>blueprintOpinionDifferences(confirmed,lockBroken),/第 1 句已确认保留/);
  line(lockBroken,1).narration_ms='Kod berubah. Ayat pendek.';
  assert.throws(()=>locks(lockBroken),/第 1 句已确认保留/);
  assert.throws(()=>blueprintOpinionDifferences(confirmed,lockBroken),/第 1 句已确认保留/);
  assert.throws(()=>guardBlueprintOpinionWrite(confirmed,lockBroken),/^Error: blueprint_opinion_scope_locked/);
  assert.throws(()=>guardBlueprintOpinionWrite(clone(confirmed),lockBroken),error=>{
   assert.match(String(error),/blueprint_repair_no_progress/);
   assert.match(panelReviewIssue(error)?.message??'',/第 1 句已确认保留.*修改已暂停/);
   return true;
  });
  const otherGroup=clone(next);
  line(otherGroup,0).narration_ms='Unrequested edit.';
  assert.throws(()=>blueprintOpinionDifferences(confirmed,otherGroup),/第 1 组未收到修改意见/);
  const otherPicture=clone(next);
  const third=otherPicture.clipMentorAnalysis!.blueprint[2].internal_review as Record<string,any>;
  third[third.current_picture_plan].phases[0].picture='Unrequested picture edit.';
  assert.throws(()=>blueprintOpinionDifferences(confirmed,otherPicture),/第 3 组未收到修改意见/);
  const changedSpeech=clone(next);
  changedSpeech.clipMentorAnalysis!.evidence.push({evidence_id:'fixture-unlinked-claim',kind:'original_claim',text:'New wording in group one.',
   source_ids:[changedSpeech.clipMentorAnalysis!.source.asset_id],supporting_evidence_ids:[],status:'candidate',source_range_seconds:[1,2]});
  assert.throws(()=>blueprintOpinionDifferences(confirmed,changedSpeech),/第 1 组未收到修改意见/);
  assert.throws(()=>prepare({unitId:units[1].unit_id,text:'第一句保留第二句改短'}),/请写清/);
  assert.equal(prepare({unitId:units[1].unit_id,text:'第一句不要删'}).record?.opinions[0].edits,false);
  const overall=prepare({unitId:null,text:'改一下标题'}).record!;
  assert.throws(()=>blueprintOpinionDifferences(overall,next),/第 2 组未收到修改意见/);
  const titleOnly=clone(doc);
  titleOnly.clipMentorAnalysis!.product.name='New fixture title';
  assert.throws(()=>blueprintOpinionDifferences(confirmed,titleOnly),/整体、片头或片尾未收到修改意见/);
  const global=blueprintOpinionDifferences(overall,titleOnly);
  assert.equal(global.overall?.label,'整体意见');
  assert.deepEqual(global.groups,[]);
  const removal=prepare({unitId:units[1].unit_id,text:'第二句保留，删掉第一句'});
  const shorter=clone(doc);
  Object.assign(line(shorter,1),{narration_ms:'Ayat ini agak panjang.',zh:'这句略长。'});
  assert.deepEqual(blueprintOpinionDifferences({...removal.record!,confirmed:true},shorter).groups[0].changes,
   [{before:'Kod kekal.（编号保留。）',after:''}]);
 });
 await test('Legacy review never checkpoints a rejected scoped revision as complete',async()=>{
  const {prepareBlueprintOpinions}=await import('./production-blueprint-opinions');
  const {advanceProductionTask,createProductionTask,productionTaskStore}=await import('./production-task');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {setStoredEntry}=await import('../plugins/project-store');
  const projectId='scoped-opinion-publication',doc=clone(c.newBinding) as unknown as ProjectDoc;
  await setStoredEntry('project:'+projectId,doc);
  const base=(await loadOfflineStoredProject(projectId))!;
  const sourceAssetId=base.doc.clipMentorAnalysis!.source.asset_id;
  const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const};
  const task=await createProductionTask({projectId,sourceAssetId,product:{name:'Fixture',category:'test'},
   author:api,reviewer:api,brief:'Fixture',humanBlueprintReview:true,
   budget:{model:1,observation:0,review:0,tts:0,render:0,maxElapsedMs:60000,maxRepairs:0}});
  const unitId=base.doc.clipMentorAnalysis!.blueprint[1].unit_id;
  const prepared=prepareBlueprintOpinions(base.doc,[{unitId,text:'第二句改短'}],base.revision,'fixture-board');
  task.blueprintOpinions=prepared.record;
  const bad=clone(base.doc);
  bad.clipMentorAnalysis!.product.name='Unrequested overall change';
  await setStoredEntry('project:'+projectId,bad);
  const changed=(await loadOfflineStoredProject(projectId))!;
  task.stage='copy_review';task.projectRevision=changed.revision;
  await productionTaskStore.save(task);
  await advanceProductionTask(task,async current=>{
   assert.equal(current.stage,'copy_review');
   return {artifact:{revision:changed.revision,authorSelfCheck:'passed',gate:{allowed:true}}};
  });
  const blocked=await productionTaskStore.load(projectId,task.taskId);
  assert.equal(blocked.status,'blocked');
  assert.match(blocked.error??'',/blueprint_opinion_scope_overall/);
  assert.equal(blocked.completed.copy_review,undefined);
 });
 await test('A2/A3 real v3 current pointers, exact phases and prose-only frame conflict',async()=>{
  const v=clone(c.green),before=JSON.stringify(v),result=planReviewBoards(input(v,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[]));assert.equal(result.plans.length,2);
  for(const plan of result.plans){assert.equal(plan.rows.length,13);assert.deepEqual(plan.rows.map(r=>r.stage),['opening','original','explanation','original','explanation','original','explanation','original','explanation','original','explanation','explanation','closing']);assert.equal(plan.rows.flatMap(r=>r.lines).length,8);assert.equal(plan.frame_count,35);const g1=plan.rows.find(r=>r.line_ids.includes('GM-L01'))!;assert.deepEqual(g1.range,[0,10.5]);assert.deepEqual(g1.frames.map(f=>f.frame),[0,157,314]);assert(g1.picture.includes('源帧21')&&g1.picture.includes('195'));assert(g1.notices.some(s=>/散文提到具体帧|画面说明提到指定画面/u.test(s)));assert(!g1.frames.some(f=>f.frame===21||f.frame===195));assert.deepEqual(g1.colors,['#FFD83D','#111111']);}
  const {blueprintPictureNotices}=await import('../../src/clipmentor/blueprint-picture-notices');
  const prepared=planReviewBoards(input(v,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])),{humanBoardQuestions}=await import('./blueprint-review-board-maintenance');
  for(const plan of prepared.plans){const notices=blueprintPictureNotices(plan.rows.map(r=>({...r,location:r.key}))),reported=prepared.lint.findings.filter(f=>f.rule_id==='B10'||f.rule_id==='B11');assert(notices.length>0);assert.deepEqual(notices.map(n=>n.message),reported.map(n=>n.message));const questions=humanBoardQuestions(plan);for(const notice of notices)for(const key of notice.row_keys){const row=plan.rows.find(r=>r.key===key)!;assert(!questions.get(row.unit_id)?.has(notice.message));assert(row.notices.includes(notice.message));}}
  assert.equal(JSON.stringify(v),before);
 });
 await test('Shared notices remain identical for current and legacy saved plans',async()=>{
  const {blueprintPictureNotices}=await import('../../src/clipmentor/blueprint-picture-notices'),{humanBoardQuestions}=await import('./blueprint-review-board-maintenance');
  for(const [value,materials]of [[c.green,[c.newBinding,c.existingBinding]],[c.barelyFour,undefined],[c.barelyV5,[c.barelyFour]]] as const){
   const result=planReviewBoards(input(value,materials as unknown as ProjectDoc[]));
   for(const plan of result.plans){
    const notices=blueprintPictureNotices(plan.rows.map(r=>({...r,location:r.key}))),findings=result.lint.findings.filter(f=>f.rule_id==='B10'||f.rule_id==='B11'),questions=humanBoardQuestions(plan);
    assert.deepEqual(notices.map(n=>n.message),findings.map(f=>f.message));
    for(const notice of notices)for(const key of notice.row_keys){const row=plan.rows.find(r=>r.key===key)!;assert(!questions.get(row.unit_id)?.has(notice.message));}
   }
  }
 });
 await test('Human board keeps capacity estimates and binding repairs out of business decisions',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const {PanelReviewIssue,panelReviewIssue}=await import('./production-panel-review');
  const {plans,data,lint}=planReviewBoards(input(c.green,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[]));
  const group=lint.groups.find(g=>g.line_ids.includes('GM-L02'))!;
  const report={...lint,groups:[{...group,complete:true,estimated_seconds:13.73,picture_seconds:2.9,empirical_lower_seconds:12.1}],
   findings:[...lint.findings,{rule_id:'DELIVERY_BINDING',level:'warn' as const,location:'delivery_sections.fixture',excerpt:'fixture',message:'existing_partner_pdf_binding'}]};
  const html=humanReviewBoardPage(plans[0],data,report);
  assert.doesNotMatch(html,/估算可能偏长|是否偏紧|缺独立 Storyboard PDF 交付绑定|画面说明相同，是否/);
  assert.doesNotMatch(html,/模型听写|未经人工听审/);
  const explanation=plans[0].rows.find(row=>row.stage==='explanation')!;
  explanation.picture='PRIVATE_PICTURE_PLAN 复核回执没有绑定';
  explanation.stage_text='未登记阶段标识';
  const answers=[{unit_id:explanation.unit_id,line_id:explanation.line_ids[0],status:'ok' as const,
   decision:'PRIVATE_REVIEW_DECISION',viewer_basis:'PRIVATE_REVIEW_REASON',quote:'PRIVATE_REVIEW_QUOTE'}];
  assert.doesNotMatch(humanReviewBoardPage(plans[0],data,report,[],[],false,undefined,answers),/PRIVATE_REVIEW_/);
  const legacyData=clone(data);
  legacyData.analysis.product={name:'Green Makes Lip & Cheek'};
  for(const embedded of [false,true]){
   const html=humanReviewBoardPage(plans[0],legacyData,report,[],[],embedded);
   assert.match(html,/<title>Green Makes Lip &amp; Cheek · 剪辑蓝图<\/title>/);
   assert.match(html,/<h1>Green Makes Lip &amp; Cheek · 剪辑蓝图<\/h1>/);
  }
  legacyData.analysis.product={name:'示例商品（内部名称待核）'};
  const appendix=legacyData.analysis.evidence as Array<{kind:string;text:string;meaning_zh?:string}>;
  const speech=appendix.find(item=>item.kind==='original_claim')!;
  speech.text='PRIVATE_ASR_NOTE 原片识别模型的内部记录';
  appendix.find(item=>item.kind==='original_claim'&&item.text.includes('Transferproof'))!.meaning_zh='PRIVATE_TRANSLATION 译文审核回执';
  appendix.filter(item=>item.kind==='visible_action').forEach(item=>{item.text='PRIVATE_OBSERVATION 内部观察摘要';});
  const embedded=humanReviewBoardPage(plans[0],legacyData,report,[],[],true,undefined,answers);
  assert.match(embedded,/<h1>剪辑蓝图<\/h1>/);
  assert.doesNotMatch(embedded,/内部名称待核|PRIVATE_REVIEW_|PRIVATE_PICTURE_PLAN|PRIVATE_ASR_NOTE|PRIVATE_TRANSLATION|PRIVATE_OBSERVATION|existing_partner_pdf_binding|证据边界与未知|未登记阶段标识|短标译文未登记|const identity=/);

  assert(!embedded.includes(plans[0].candidate_sha256));
  assert.match(embedded,/第 1 组意见/);
  assert.doesNotMatch(embedded,/附录 · 原片听写|source-speech"[^>]*><summary>/);
  assert.equal(panelReviewIssue('blueprint_opinion_scope_locked: 第 1 组第 2 句已确认保留。')?.message,'第 1 组第 2 句已确认保留。');
  assert.equal(panelReviewIssue('blueprint_opinion_scope_locked: 内部回执 /本地/工程')?.message,'请刷新后查看当前版本。');
  assert.equal(panelReviewIssue('provider error blueprint_opinion_scope_group: 第 2 组未收到修改意见。')?.message,'请刷新后查看当前版本。');
  const referenceRetryIssue=panelReviewIssue("Error: I couldn't complete the requested operation because a tool failed (revise_clipmentor_analysis: reference_retry_binding_changed). No success was recorded for the failed operation.");
  assert.deepEqual(readReviewIssue(referenceRetryIssue),{kind:'binding',message:'同一处引用补调后仍未通过。已保留回执，待维护侧核对。'});
  const limited=panelReviewIssue('Error: 已用完自动返修额度。未解决：本组现行口播没有交代观察用途。');
  assert.deepEqual(readReviewIssue(limited),{kind:'content',message:reviewMessages.paused});
  assert.equal(panelReviewIssue('Error: model budget exhausted')?.message,undefined,'technical limits stay separate from content repair exhaustion');
  assert.equal(panelReviewIssue('copy_review_reference_binding_changed')?.message,'请刷新后查看当前版本。');
  const clarification='第 2 组，请写清要改的是第几句。';
  assert.equal(panelReviewIssue(new PanelReviewIssue('content',clarification))?.message,clarification);
  assert.equal(panelReviewIssue(new PanelReviewIssue('content',clarification+' 内部记录 /本地/目录'))?.message,'请查看当前蓝图，按需提交修改意见。');
 });
 await test('A4 actual four-group middle and historical full v5 reuse retain separate source facts',async()=>{
  const four=planReviewBoards(input(c.barelyFour)).plans[0];assert.equal(four.rows.filter(r=>r.stage==='original').length,4);assert(four.reuse.some(r=>r.row_keys.some(k=>four.rows.find(v=>v.key===k)?.line_ids.includes('BT-L04'))&&r.row_keys.some(k=>four.rows.find(v=>v.key===k)?.line_ids.includes('BT-L06'))));
  // Historical v5 has a source-video invitation; the saved four-group middle
  // contains no invitation. Never fabricate one in the four-group record.
  const old=planReviewBoards(input(c.barelyV5,[c.barelyFour as unknown as ProjectDoc])).plans[0];assert(old.reuse.some(r=>{const rows=r.row_keys.map(k=>old.rows.find(v=>v.key===k)!);return rows.some(v=>v.stage==='original')&&rows.some(v=>v.line_ids.includes('BT-L01'))&&rows.some(v=>v.line_ids.includes('BT-L05'));}));
 });
 await test('Declared point ranges retain a single frame and show repeated still reuse',async()=>{
  const value=clone(c.green),i=value.clipMentorAnalysis.blueprint[0].internal_review as any;i[i.current_picture_plan].phases[1].source_range_seconds=[0.7,0.7];
  const board=planReviewBoards(input(value,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])).plans[0],still=board.rows.find(r=>r.line_ids.includes('GM-L01'))!;assert.deepEqual(still.frames.map(f=>f.frame),[21]);assert(board.reuse.some(r=>r.range[0]===0.7&&r.range[1]===0.7&&r.row_keys.includes(still.key)));
 });
 await test('R1 current candidate wins and conflicting convenience copies are rejected',async()=>{
  const v=clone(c.green);v.narration_and_captions.find(l=>l.id==='GM-L01')!.narration_ms='A stale convenience copy';assert.throws(()=>planReviewBoards(input(v,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])),/INPUT.*冲突/);
 });
 await test('A6 exact original binding geometry is reused before new audio or approval',async()=>{
  const d=c.newBinding as unknown as ProjectDoc,binding=deliveryPictureBindings(d,deliverySectionsFromDoc(d)),board=planReviewBoards(input(c.green,[d,c.existingBinding as unknown as ProjectDoc])).plans[0];
  for(const row of board.rows.filter(r=>r.crop)){const expected=binding.find(b=>'asset_id'in b&&b.asset_id===row.asset_id&&'tool_crop_px'in b)!;assert('tool_crop_px'in expected);assert.deepEqual(row.tool_crop_px,expected.tool_crop_px);}
 });
 await test('A7 missing pointers and excessive frame requests refuse before extraction/publication',async()=>{
  const v=clone(c.green),i=v.clipMentorAnalysis.blueprint[0].internal_review as any;i.current_script_candidate='missing';assert.throws(()=>planReviewBoards(input(v,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])),/INPUT/);
  const many=clone(c.green),j=many.clipMentorAnalysis.blueprint[0].internal_review as any,p=j[j.current_picture_plan];p.phases=Array.from({length:REVIEW_BOARD_FRAME_LIMIT},()=>p.phases[0]);assert.throws(()=>planReviewBoards(input(many,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])),/INPUT/);
 });
 await test('A7 malformed bindings, wrong source references and unknown variant reject',async()=>{
  assert.throws(()=>planReviewBoards(input(c.green,[c.newBinding,null] as unknown as ProjectDoc[])),/INPUT/);
  const wrong=clone(c.green),internal=wrong.clipMentorAnalysis.blueprint[0].internal_review as any;internal[internal.current_picture_plan].phases[0].source_asset_id='wrong-video';assert.throws(()=>planReviewBoards(input(wrong,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[])),/INPUT/);
  assert.throws(()=>planReviewBoards(input(c.green,[c.newBinding,c.existingBinding] as unknown as ProjectDoc[]),'missing-variant'),/INPUT/);
  const broken=join(root,'broken.json');await writeFile(broken,'{not JSON');await assert.rejects(loadReviewBoardInput(broken),/INPUT/);
 });
 // Real extraction only on temporary, explicitly synthetic source/media.
 const media=join(root,'media/uploads');await mkdir(media,{recursive:true});
 const bindings=[clone(c.newBinding),clone(c.existingBinding)] as unknown as ProjectDoc[];
 let green=clone(c.green) as unknown as Record<string,unknown>;
 for(const asset of bindings[0].assets){const path=join(media,asset.src.split('/').at(-1)!);if(asset.kind==='video')await exec(ffmpegBin(),['-v','error','-y','-f','lavfi','-i','testsrc2=size=96x160:rate=30:duration=69.2','-c:v','libx264','-pix_fmt','yuv420p',path]);else await exec(ffmpegBin(),['-v','error','-y','-f','lavfi','-i',`testsrc=size=${asset.width}x${asset.height}:rate=1`,'-frames:v','1',path]);const original=asset.sourceContentHash!,replacement=hash(await readFile(path));green=JSON.parse(JSON.stringify(green).replaceAll(original,replacement));for(let k=0;k<bindings.length;k++)bindings[k]=JSON.parse(JSON.stringify(bindings[k]).replaceAll(original,replacement));}
 const source=bindings[0].assets.find(a=>a.kind==='video')!,sourceFile=join(media,source.src.split('/').at(-1)!);
 await test('Conflicting short labels still send an unlabelled context frame without certifying the layout',async()=>{
  const doc=clone(bindings[0]);
  const unit=doc.clipMentorAnalysis!.blueprint.find(group=>group.unit_id==='GM-G2')!;
  const review=unit.internal_review as Record<string,any>;
  const line=review[review.current_script_candidate].lines[0];
  const phase=review[review.current_picture_plan].phases.find((row:{line_id:string})=>row.line_id===line.id);
  line.labels=['Buka','Bahagian luar'];line.labels_zh=['翻开','外观'];
  const breakdown=doc.clipMentorAnalysis!.source_breakdown!;
  const original=breakdown.segments.find(segment=>segment.segment_id==='GM-S02')!;
  const context={...original,segment_id:'GM-S02-label-context'};
  breakdown.segments.push(context);
  breakdown.units.find(group=>group.unit_id===unit.unit_id)!.explanation_segment_ids.push(context.segment_id);
  const frameSecond=346/30;
  phase.context_source_ranges=[11.51,frameSecond].map((seconds,index)=>({
   segment_id:context.segment_id,source_range_seconds:[seconds,seconds],purpose:line.labels[index],
  }));
  const {blueprintReviewPictures}=await import('./blueprint-review-board');
  const neighbor=doc.clipMentorAnalysis!.blueprint.find(group=>group.unit_id!==unit.unit_id)!;
  const pictures=await blueprintReviewPictures(doc,undefined,[unit.unit_id,neighbor.unit_id]);
  const affected=pictures.filter(frame=>frame.unit===unit.unit_id);
  assert.equal(affected.filter(frame=>frame.seconds===frameSecond).length,1,'send one frame where the two labels conflict');
  assert(affected.every(frame=>frame.contextOnly&&!frame.shortLabel),'conflicted pictures are raw context only');
  assert(pictures.some(frame=>frame.unit!==unit.unit_id&&!frame.contextOnly),'other groups remain eligible for review');
 });
 await test('An overlapping registered range cannot precede the saved explanation entry',async()=>{
  const doc=clone(bindings[0]);
  const ledger=doc.clipMentorAnalysis!.source_breakdown!;
  const base=ledger.segments.find(segment=>segment.segment_id==='GM-S03')!;
  const narrow={...base,segment_id:'overlapping-cue',source_range_seconds:[24,40.75] as [number,number]};
  ledger.segments.unshift(narrow);
  const unit=ledger.units.find(unit=>unit.unit_id==='GM-G3')!;
  unit.explanation_segment_ids.unshift(narrow.segment_id);
  ledger.points.filter(point=>point.segment_ids.includes(base.segment_id)).forEach(point=>point.segment_ids.unshift(narrow.segment_id));
  const board=planReviewBoards(input(doc)).plans[0];
  const row=board.rows.find(row=>row.unit_id===unit.unit_id&&row.stage==='explanation')!;
  assert.equal(row.range?.[0],23.5);
  assert.deepEqual(row.replayFrames?.map(frame=>frame.seconds),[23.5,24]);
  const {blueprintReviewPictures}=await import('./blueprint-review-board');
  const pictures=await blueprintReviewPictures(doc,undefined,[unit.unit_id]);
  assert.equal(pictures[0].seconds,23.5);
  const entry=doc.clipMentorAnalysis!.blueprint.find(group=>group.unit_id===unit.unit_id)!.internal_review as any;
  const phase=entry[entry.current_picture_plan].phases.find((p:any)=>p.mode==='explanation');
  phase.detail_source_ranges=[{segment_id:base.segment_id,source_range_seconds:[25,26],purpose:'局部补看'}];
  const selected=await blueprintReviewPictures(doc,undefined,[unit.unit_id],'source-claims-v1');
  assert(selected.some(f=>f.window[0]===25),'detail is present in the actual reviewer input');
  assert.deepEqual(selected.filter(f=>f.entryLineIds?.length).map(f=>f.seconds),[23.5],'the main cut anchors the entry, even when a detail is listed first');

 });
 await test('Author pairing adds only media and preserves the first actual explanation window',async()=>{
  const {prepareAuthorPictures}=await import('./production-author-pictures');
  const doc=clone(bindings[0]);
  const ledger=doc.clipMentorAnalysis!.source_breakdown!;
  const [unit,another]=ledger.units;
  const [point]=ledger.points;
  const [segment]=ledger.segments;
  segment.source_range_seconds=[10,16];
  unit.explanation_segment_ids=[segment.segment_id];
  unit.coverage=[{point_id:point.point_id,treatment:'explain'}];
  point.segment_ids=[segment.segment_id];
  const signal=new AbortController().signal;
  const text=(await prepareAuthorPictures(doc,'text',signal,[unit.unit_id]))!;
  const images=(await prepareAuthorPictures(doc,'images',signal,[unit.unit_id]))!;
  const textParts=text.content({brief:'same across arms'});
  const imageParts=images.content({brief:'same across arms'});
  assert(Array.isArray(textParts)&&Array.isArray(imageParts));
  assert.deepEqual(imageParts.filter(part=>part.type==='text'),textParts);
  const [card]=images.audit.context.groups[0].windows;
  assert(card.alternative);
  assert.deepEqual(imageParts.flatMap(part=>part.type==='image'?[hash(Buffer.from(part.image as Uint8Array))]:[]),
   card.frames.map(frame=>frame.sha256));
  assert.equal(images.audit.metrics.cacheHits,card.frames.length);
  const phase={mode:'explanation',line_id:'L-test',window_choice:card.alternative.selection,window_reason:'可同时对照。'};
  const later={mode:'explanation',line_id:'L-test',source_range_seconds:[14,16]};
  const lines=[{id:'L-test',point_ids:[point.point_id]}];
  const write={action:'set_copy_candidate',id:unit.unit_id,record:{lines,plan:{phases:[phase,later]}}};
  const chosen=images.resolve(write,doc);
  assert(!chosen.failure);
  assert.deepEqual(chosen.selections?.[0].range,card.alternative.source_range_seconds);
  assert.deepEqual((chosen.args.record as typeof write.record).plan.phases[0],{
   mode:'explanation',line_id:'L-test',source_range_seconds:card.alternative.source_range_seconds});
  assert.equal(images.resolve({...write,id:another.unit_id},doc).failure?.code,'picture_pairing_selection');
  assert.equal(images.resolve({...write,record:{lines,plan:{phases:[later,phase]}}},doc).failure?.code,'picture_pairing_phase');
  assert.equal(images.resolve({...write,record:{lines,plan:{phases:[later]}}},doc).failure?.code,'picture_pairing_required');
  assert.equal(images.resolve({action:'revise',collection:'blueprint',id:unit.unit_id,record:{}},doc).failure?.code,'picture_pairing_whole_blueprint');
  const changed=clone(doc);
  changed.clipMentorAnalysis!.source_breakdown!.segments[0].source_range_seconds=[9,16];
  assert.equal(images.resolve(write,changed).failure?.code,'picture_pairing_selection');
  assert(images.evidenceWriteChangesChoices({action:'set_source_breakdown',record:changed.clipMentorAnalysis!.source_breakdown},doc));
  const sameWindows=clone(ledger);
  sameWindows.units[0].revisit_purpose='把并排位置留给观众回看。';
  assert(!images.evidenceWriteChangesChoices({action:'set_source_breakdown',record:sameWindows},doc));
  const noWindow=clone(doc);
  noWindow.clipMentorAnalysis!.source_breakdown!.units[0].explanation_segment_ids=[];
  const unavailable=(await prepareAuthorPictures(noWindow,'images',signal,[unit.unit_id]))!;
  assert.equal(unavailable.audit.metrics.pictureCount,0);
  assert.equal(unavailable.audit.context.groups[0].windows.length,0);
  assert(!unavailable.resolve({...write,record:{lines,plan:{phases:[later]}}},noWindow).failure);
  assert.equal(networks,0);
 });
 await test('Author tool frames reuse only identical JPEGs still visible in the first paired prompt',async()=>{
  const {reusePairedToolFrames}=await import('./author-frame-reuse');
  const {toolResultModelOutput}=await import('../../src/agent/tool-result-output');
  const one=Buffer.from('first JPEG fixture'),two=Buffer.from('second JPEG fixture');
  const first={role:'user',content:[
   {type:'text',text:JSON.stringify({picturePairing:{groups:[]}})},
   {type:'text',text:JSON.stringify({source_frame:5})},
   {type:'image',mediaType:'image/jpeg',image:new Uint8Array(one)},
  ]} as const;
  const output=toolResultModelOutput({__images:[
   {frame:5,base64:one.toString('base64')},
   {frame:5,base64:two.toString('base64')},
   {frame:6,base64:one.toString('base64')},
  ]});
  const result={type:'tool-result',toolCallId:'check',toolName:'view_asset_frames',output} as const;
  const tool={role:'tool',content:[result,{...result,toolName:'view_timeline_frames'}]} as const;
  const original=[{...first,content:[...first.content]},{...tool,content:[...tool.content]}];
  const [sentFirst,sentTool]=reusePairedToolFrames(original);
  assert.equal(sentFirst,original[0]);
  assert(sentTool.role==='tool'&&sentTool.content[0].type==='tool-result');
  const projected=sentTool.content[0].output;
  assert(output.type==='content'&&projected.type==='content');
  assert.equal(projected.value[0].type,'text');
  assert.match((projected.value[0] as {text:string}).text,new RegExp('source_frame=5.*'+hash(one)));
  assert.deepEqual(projected.value.slice(1),output.value.slice(1));
  assert.equal(output.value[0].type,'file');
  assert.equal(sentTool.content[1],tool.content[1]);
  const compacted=original.slice(1);
  assert.equal(reusePairedToolFrames(compacted),compacted);
  const {chatSourceFrameContext}=await import('../agent-runs/chat-source-frames');
  const transport=chatSourceFrameContext(original);
  const native=transport.outgoing(transport.history,reusePairedToolFrames).at(-1);
  assert(native?.role==='user'&&Array.isArray(native.content));
  assert.equal(native.content.filter(part=>part.type==='file').length,2,'paired duplicate omitted, distinct frames kept');
  assert(transport.mediaTokens(transport.history,reusePairedToolFrames)<transport.mediaTokens(transport.history),
   'reserve only the media left in the outbound request');
  const withoutInitial=transport.history.slice(1);
  assert.equal(transport.mediaTokens(withoutInitial,reusePairedToolFrames),transport.mediaTokens(withoutInitial),
   'after compaction removes the initial frame, account for its replacement');
 });
 await test('Panel Storyboard creates a reusable local image from the bound original',async()=>{
  const {createPanelStoryboard}=await import('./production-panel-delivery');
  const project=clone(bindings[0]),signal=new AbortController().signal;
  const a=project.clipMentorAnalysis!,duration=a.source.duration_seconds;
  a.evidence.push({evidence_id:'source-quote',kind:'original_claim',text:'Ini contoh warna.',source_ids:[a.source.asset_id],supporting_evidence_ids:[],status:'candidate',source_range_seconds:[0,duration]});
  a.source_breakdown!.segments=[{segment_id:'whole',source_range_seconds:[0,duration],claim_evidence_ids:['source-quote'],visible_evidence_ids:[],interpretation_evidence_ids:[],unknowns:[]}];
  a.source_breakdown!.units.forEach(u=>{u.original_segment_ids=['whole'];u.original_source_ranges=[[0,duration]];});
  await (await import('./creator-storyboard.verify-fixtures')).writeStoryboardFixtureReceipt(project,root);
  const asset=await createPanelStoryboard(project,signal);assert(asset);
  assert.equal(asset.props?.clipmentorStoryboardSource,source.id);
  assert.equal(asset.props?.clipmentorStoryboardHash,source.sourceContentHash);
  const times=asset.props?.clipmentorStoryboardTimes as number[];
  assert.equal(times.length,1);assert(times.every((time,index)=>index===0||time>times[index-1]));
  const bytes=await readFile(join(media,asset.src.split('/').at(-1)!));
  assert(bytes.length>1000);assert.equal(hash(bytes),asset.sourceContentHash);
  project.assets.push(asset);
  assert.equal(await createPanelStoryboard(project,signal),undefined,'identical valid assets are reused');
  await assert.rejects(createPanelStoryboard(bindings[0],AbortSignal.abort(Error('fixture abort'))),/fixture abort/);
 });
 await test('A5 source request decodes exact known 30fps frame and full resolution',async()=>{
  for(const frame of [0,21,195,2075]){const actual=join(root,'actual.jpg'),reference=join(root,'reference.jpg');await extractOneFrame(sourceFile,Math.floor(frame/30*1000),actual,false);await exec(ffmpegBin(),['-v','error','-y','-i',sourceFile,'-vf','select=eq(n\\,'+frame+')','-frames:v','1','-q:v','4',reference]);assert.deepEqual(await readFile(actual),await readFile(reference));}
 });
 await test('A6 actual cropped pixels match the original-image approved margins',async()=>{
  const board=planReviewBoards(input(green,bindings)).plans[0];
  for(const [index,row]of board.rows.filter(r=>r.crop).entries()){
   const asset=bindings[0].assets.find(a=>a.id===row.asset_id)!,section=deliverySectionsFromDoc(bindings[0]).find(s=>s.picture.asset_id===row.asset_id)!,crop=section.picture.crop!;
   const width=asset.width!,height=asset.height!,expected={x:Math.round(width*crop.left),y:Math.round(height*crop.top),w:Math.round(width*(1-crop.left-crop.right)),h:Math.round(height*(1-crop.top-crop.bottom))};
   const actual=join(root,'crop-'+index+'.jpg'),reference=join(root,'reference-crop-'+index+'.jpg'),source=join(media,asset.src.split('/').at(-1)!);
   await extractOneFrame(source,0,actual,false,row.crop);await exec(ffmpegBin(),['-v','error','-y','-i',source,'-vf',`crop=${expected.w}:${expected.h}:${expected.x}:${expected.y}:exact=1`,'-frames:v','1','-q:v','4',reference]);assert.deepEqual(await readFile(actual),await readFile(reference));
  }
 });
 await test('F4 actual human-board pixels keep a second full picture with a repeated section ID',async()=>{
  const copies=clone(bindings);const ending=(doc:ProjectDoc)=>deliverySectionsFromDoc(doc).find(s=>s.kind==='creator_invitation')!;
  for(const doc of copies){const ir=(doc.clipMentorAnalysis!.blueprint[0] as any).internal_review;ir[ir.current_picture_plan].delivery_sections.find((s:any)=>s.kind==='creator_invitation').section_id='shared-invitation';}
  const ir=(copies[1].clipMentorAnalysis!.blueprint[0] as any).internal_review;ir[ir.current_picture_plan].delivery_sections.find((s:any)=>s.kind==='creator_invitation').picture.crop={left:0,top:0,right:0,bottom:0};
  const result=await renderReviewBoards({...input(green,copies),mediaDir:media},join(root,'repeated-id-human'),undefined,'human');
  assert.equal(result.artifacts.length,1);const page=await readFile(result.artifacts[0].path,'utf8');
  const pictures=[...page.matchAll(/<article class="ending">([\s\S]*?)<\/article>/gu)].map(match=>Buffer.from(match[1].match(/src="data:image\/jpeg;base64,([^"]+)"/u)![1],'base64'));
  assert.equal(pictures.length,2);
  const section=ending(copies[1]),source=join(media,section.picture.src.split('/').at(-1)!),reference=join(root,'second-ending-full.jpg');
  await exec(ffmpegBin(),['-v','error','-y','-i',source,'-frames:v','1','-q:v','4',reference]);
  assert.deepEqual(pictures[1],await readFile(reference));
  assert.notDeepEqual(pictures[0],pictures[1]);
 });
 const candidate=join(root,'candidate.json'),materialPaths:string[]=[];await writeFile(candidate,JSON.stringify(green));for(const [index,doc]of bindings.entries()){const p=join(root,`bindings-${index}.json`);await writeFile(p,JSON.stringify(doc));materialPaths.push(p);}
 const generateInput=()=>loadReviewBoardInput(candidate,{bindings:materialPaths,mediaDir:media});let html='';
 await test('A1/A2 real generation is offline, atomic and leaves all inputs identical',async()=>{
  const before=await Promise.all([candidate,...materialPaths,sourceFile].map(async p=>hash(await readFile(p))));const result=await renderReviewBoards(await generateInput(),join(root,'boards'),undefined,'planner');assert.equal(result.artifacts.length,2);assert(result.artifacts.every(a=>a.frame_count===35));html=await readFile(result.artifacts[0].path,'utf8');assert(html.includes('data:image/jpeg;base64,'));assert(!/src=["']https?:/i.test(html));assert(html.includes('connect-src &#39;none&#39;')||html.includes("connect-src 'none'"));assert.deepEqual(await Promise.all([candidate,...materialPaths,sourceFile].map(async p=>hash(await readFile(p)))),before);assert.equal(networks,0);
 });
 await test('A7 absent or changed original refuses without any half board',async()=>{
  const empty=join(root,'refused');await assert.rejects(renderReviewBoards({...await generateInput(),mediaDir:join(root,'absent')},empty),/INPUT/);await assert.rejects(readdir(empty));const bytes=await readFile(sourceFile);await writeFile(sourceFile,'wrong bytes');try{await assert.rejects(renderReviewBoards(await generateInput(),empty),/INPUT/);await assert.rejects(readdir(empty));}finally{await writeFile(sourceFile,bytes);}
 });
 await test('A7 invalid dimensions and changed inputs leave no partial artifact',async()=>{
  const invalid=clone(bindings);invalid.forEach(d=>d.assets.forEach(a=>{if(a.kind==='video')a.width=0;}));
  const out=join(root,'invalid-dimensions');await assert.rejects(renderReviewBoards({...input(green,invalid),mediaDir:media},out),/INPUT.*尺寸/);await assert.rejects(readdir(out));
  const changed=join(root,'changed-input');await assert.rejects(renderReviewBoards({...await generateInput(),assertUnchanged:async()=>{throw Error('INPUT: changed');}},changed),/INPUT.*changed/);await assert.rejects(readdir(changed));
  const changedMedia=join(root,'changed-media-during-render');
  const sourceBytes=await readFile(sourceFile);
  try{
   await assert.rejects(renderReviewBoards({...await generateInput(),assertUnchanged:async()=>{
    await writeFile(sourceFile,'changed during frame production');
   }},changedMedia),/生成中素材已变化/);
   await assert.rejects(readdir(changedMedia));
  }finally{await writeFile(sourceFile,sourceBytes);}
 });
 await test('A8 local selected file checks SHA without network, expired file is explicit',async()=>{
  const script=html.match(/<script>([\s\S]*?)<\/script>/)![1];new Script(script);let listener:(e:any)=>Promise<void>=async()=>{};const nodes=new Map<string,any>();const document={getElementById:(id:string)=>{if(!nodes.has(id))nodes.set(id,{textContent:'',className:'',addEventListener:(_n:string,fn:any)=>{listener=fn;}});return nodes.get(id);},querySelectorAll:()=>[]};runInNewContext(script,{document,crypto:webcrypto,TextDecoder,TextEncoder,Uint8Array});
  const send=async(bytes:Buffer)=>listener({target:{files:[{arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}]}});
  await send(await readFile(candidate));assert.match(nodes.get('freshness').textContent,/与此候选一致/);await send(Buffer.from(JSON.stringify({...green,status:'changed'})));assert.match(nodes.get('freshness').textContent,/已过期/);
  let release!:(v:ArrayBuffer)=>void;const slow=listener({target:{files:[{arrayBuffer:()=>new Promise<ArrayBuffer>(r=>{release=r;})}]}});await send(Buffer.from(JSON.stringify({...green,status:'newer'})));const bytes=await readFile(candidate);release(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer);await slow;assert.match(nodes.get('freshness').textContent,/已过期/,'older selection must never overwrite newer result');assert.equal(networks,0);
 });
 await test('A9 generator preparation never adds board data to independent review input',async()=>{
  const {copyTeachingPacketFromDoc,buildCopyTeachingReviewRequest}=await import('../../src/clipmentor/production-gate');const d=bindings[0];const before=buildCopyTeachingReviewRequest([{case_id:'unchanged',packet:await copyTeachingPacketFromDoc(d)}]);planReviewBoards(input(d));(d as any).author_self_check={remaining_gaps:'BOARD_AUTHOR_SENTINEL'};assert.deepEqual(buildCopyTeachingReviewRequest([{case_id:'unchanged',packet:await copyTeachingPacketFromDoc(d)}]),before);
 });
 await test('H2-H6 human has one body, Chinese first, illustration boundaries and neutral warnings',async()=>{
  const {humanBoardQuestions}=await import('./blueprint-review-board-maintenance');const prepared=planReviewBoards(input(green,bindings)),questions=humanBoardQuestions(prepared.plans[0]);
  assert(![...questions.get('GM-G1')??[]].some(q=>q.includes('指定画面')));assert(![...questions.get('GM-G5')??[]].some(q=>q.includes('画面说明相同')));for(const id of ['GM-G2','GM-G3','GM-G4'])assert(!questions.has(id));
  const result=await renderReviewBoards(await generateInput(),join(root,'human'),undefined,'human');assert.equal(result.artifacts.length,1);assert.equal(result.artifacts[0].frame_count,38);const page=await readFile(result.artifacts[0].path,'utf8');
  assert.equal((page.match(/data-card="group-/g)??[]).length,5);assert.equal((page.match(/class="narration" lang="ms"/g)??[]).length,prepared.data.lines.length-1);assert.equal((page.match(/class="ending"/g)??[]).length,2);assert(page.includes('<h2>片头</h2>'));assert(!page.includes('版式示意，非渲染'));assert(!page.includes('text-shadow'));
  const visible=page.split('<footer>')[0].replace(/<style>[\s\S]*?<\/style>/g,'').replace(/<details[\s\S]*?<\/details>/g,'').replace(/<[^>]+>/g,'');assert(!/[a-f0-9]{64}|#[a-f0-9]{6}|\bf\d+\b|Reference only|tool_crop_px|asset_id|B05/iu.test(visible));assert(!/画面已匹配|审核通过|验收通过/.test(visible));assert(!/data-verdict=/.test(page));assert(!page.includes('<details id="technical"')&&!page.includes('候选业务登记'));
  const escaped=(t:string)=>t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  assert.doesNotMatch(page,/data-(?:line-id|quote-line-id|source-evidence-id)=/u);
  const pendingEnding=prepared.plans.find(plan=>plan.variant==='new_contact')!.rows.find(row=>row.stage==='closing')!;
  assert.equal(pendingEnding.lines.length,1);
  assert(page.includes('这段片尾口播需要修改。'));
  assert(!page.includes(escaped(pendingEnding.lines[0].ms))&&!page.includes(escaped(pendingEnding.lines[0].zh)));
  for(const line of prepared.data.lines.filter(line=>line.id!==pendingEnding.lines[0].id)){
   const pair='<div class="line-copy"><p class="meaning">'+escaped(line.zh)+'</p><p class="narration" lang="ms">'+escaped(line.text)+'</p>';
   assert(page.includes(pair),'the human board keeps each Chinese meaning with its original Malay line');
  }
  assert(!page.includes('核对现行稿件')&&!page.includes('class="version-note"'));
  assert.equal(networks,0);
 });
 await test('Maintenance can compare the original ending crops without exposing its checks on the human board',async()=>{
  const {maintenanceReviewBoardPage}=await import('./blueprint-review-board-maintenance');
  const prepared=planReviewBoards(input(green,bindings));
  const first=prepared.plans[0].rows.find(r=>r.stage==='closing')!;
  const second=structuredClone(first);
  first.key='ending/new';first.ending_variant='new_contact';first.unit_id='new_contact';
  second.key='ending/existing';second.ending_variant='existing_partner';second.unit_id='existing_partner';second.asset_id='separate-upload-same-bytes';
  const board={...prepared.plans[0],rows:[...prepared.plans[0].rows,second]};
  const page=()=>maintenanceReviewBoardPage(board,prepared.data,prepared.lint);
  assert(page().includes('同一张原图与同一裁切'));
  assert(page().includes('请核对佣金等合作数字是否正确。'));
  assert(page().includes('产品图＋Storyboard'));
  second.asset_hash='a'.repeat(64);
  assert(!page().includes('同一张原图与同一裁切'));
  second.asset_hash=first.asset_hash;
  second.crop={left:0,top:0,right:0,bottom:0};
  assert(!page().includes('同一张原图与同一裁切'));
  board.rows.pop();
  assert(!page().includes('同一张原图与同一裁切'));
  first.unit_id='unclassified';
  assert(!page().includes('请核对佣金等合作数字是否正确。'));
  assert(!page().includes('产品图＋Storyboard'));
  const output=await renderReviewBoards(await generateInput(),join(root,'ending-source-proof'),undefined,'human');
  const html=await readFile(output.artifacts[0].path,'utf8');
  assert.doesNotMatch(html,/核对未裁原图|请核对佣金等合作数字是否正确/);
  assert.equal(networks,0);
 });
 await test('H6 visible quantities remain reviewable while picture diagnostics stay with the planner',async()=>{
  const {humanBoardQuestions}=await import('./blueprint-review-board-maintenance');
  const board=clone(planReviewBoards(input(green,bindings)).plans[0]);
  const last=board.rows.find(r=>r.line_ids.includes('GM-L06'))!;
  last.range=[53,56];
  last.lint.push({rule_id:'B04',level:'warn',location:'GM-L06',excerpt:'RM20,000',message:'visible amount'});
  last.lint.push({rule_id:'B04',level:'warn',location:'GM-L060',excerpt:'RM99,999',message:'different sentence'});
  const q=[...humanBoardQuestions(board).get('GM-G5')??[]];
  assert.equal(q.length,1);
  assert.match(q[0],/RM20,000/);
  assert(last.notices.some(n=>n.includes('B05')),'the planner retains the estimate');
 });
 await test('Adversarial H6 includes opening and ending visible-quantity questions',async()=>{
  const {humanBoardQuestions}=await import('./blueprint-review-board-maintenance');
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');const p=planReviewBoards(input(green,bindings)),board=clone(p.plans[0]);
  for(const stage of ['opening','closing']){const row=board.rows.find(r=>r.stage===stage)!;row.lint.push({rule_id:'B04',level:'warn',location:row.line_ids[0],excerpt:'RM20,000',message:'Visible quantity absent'});const questions=humanBoardQuestions(board);assert([...questions.get(row.key)??[]].some(q=>q.includes('RM20,000')),stage+' must retain its warning');}
  const page=humanReviewBoardPage(board,p.data,p.lint);const opening=page.slice(page.indexOf('data-card="opening"'),page.indexOf('data-card="group-1"')),ending=page.slice(page.indexOf('data-card="endings"'),page.indexOf('<footer>'));assert(!opening.includes('计划上屏有RM20,000'));assert(!ending.includes('计划上屏有RM20,000'));
  const first=board.rows.find(r=>r.stage==='closing')!,second=clone(p.plans[1].rows.find(r=>r.stage==='closing')!);first.unit_id=second.unit_id='shared-closing-section';first.key='closing/new';second.key='closing/existing';second.lint=[];board.rows.push(second);const scoped=humanBoardQuestions(board);assert([...scoped.get(first.key)??[]].some(q=>q.includes('RM20,000')));assert(![...scoped.get(second.key)??[]].some(q=>q.includes('RM20,000')),'one ending warning must not leak into the other with same section ID');
 });
 await test('A short label on another sentence cannot move that window into the first sentence',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const prepared=planReviewBoards(input(c.newBinding)),board=prepared.plans[0];
  const row=board.rows.find(item=>item.stage==='explanation')!;
  const words=['Lihat tona di pipi.','Perhatikan bentuk bibir.'];
  board.rows=words.map((ms,index)=>{
   const id='fixture-line-'+index;
   const frame={key:'frame-'+index,frame:index,seconds:index,label:'source',jpeg:Buffer.from('window '+index).toString('base64'),
    selection:{segmentId:'segment-'+index,start:index,end:index+1,shortLabel:{ms:'Area '+index,zh:'位置'+index}}};
   return {...row,lines:[{...row.lines[0],id,ms}],line_ids:[id],frames:[frame],replayFrames:[frame]};
  });
  for(const embedded of [true,false]){
   const html=humanReviewBoardPage(board,prepared.data,prepared.lint,[],[],embedded);
   const positions=board.rows.flatMap((row,i)=>[html.indexOf('src="data:image/jpeg;base64,'+row.frames[0].jpeg),html.indexOf(words[i])]);
   assert(positions.every(position=>position>=0),'show both saved windows and both spoken sentences');
   assert.deepEqual(positions,[...positions].sort((a,b)=>a-b),'keep each narration beside the actual window that supports it');
  }
 });
 await test('Two lines sharing a picture remain together and keep their original narration',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const p=planReviewBoards(input(green,bindings)),board=clone(p.plans[0]);
  const rows=board.rows.filter(r=>r.stage==='explanation'),lastUnit=rows.at(-1)!.unit_id;
  const [first,second]=rows.filter(row=>row.unit_id===lastUnit);
  first.lines.push(...second.lines);first.line_ids.push(...second.line_ids);
  first.frames=first.frames.map(f=>({...f,jpeg:'Z3JvdXAtZml2ZQ=='}));board.rows=board.rows.filter(r=>r!==second);
  const page=humanReviewBoardPage(board,p.data,p.lint);
  const group=page.slice(page.indexOf('data-card="group-5"'),page.indexOf('data-card="endings"'));
  assert(group.includes('src="data:image/jpeg;base64,Z3JvdXAtZml2ZQ=="'));
  for(const line of first.lines)assert.equal(group.split(line.ms.replaceAll("'",'&#39;')).length,2,'display both saved lines once');
  assert(!/data-zoom="-1"/.test(page));
 });
 await test('Private source observations cannot replace the source pictures or change their times',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');const p=planReviewBoards(input(green,bindings)),before=JSON.stringify(p.data),page=humanReviewBoardPage(p.plans[0],p.data,p.lint),card=(s:string,id:string)=>s.split('data-card="'+id+'"')[1].split('</section>')[0];
  const evidence=(p.data.analysis.evidence as any[]).find(e=>e.evidence_id==='GM-E09-V');
  assert(!card(page,'group-4').includes(evidence.text));
  assert.equal(JSON.stringify(p.data),before);
  const legacy=clone(p.plans[0]);
  const original=legacy.rows.find(row=>row.stage==='original')!;
  original.stage_text='Macam mana nak guna palet ni?';
  for(const row of legacy.rows)for(const frame of [...row.frames,...(row.replayFrames??[])]){
   frame.jpeg='Y3JvcA==';
   if(frame.selection)frame.selection.shortLabel={zh:'维护日志 {"raw":1}',ms:'author_evidence'};
  }
  for(const embedded of [true,false]){
   const html=humanReviewBoardPage(legacy,p.data,p.lint,[],[],embedded);
   assert.match(html,/Video asal<\/span>/);
   assert.match(html,/<summary>画面字幕<\/summary><p lang="ms">Macam mana nak guna palet ni\?<\/p>/);
   assert.doesNotMatch(html,/维护日志|author_evidence/);
  }
  for(const range of [[41,48.5],[41,51.5]]){
   const copy=clone(p.data),item=(copy.analysis.evidence as any[]).find(e=>e.evidence_id==='GM-E09-V');
   item.text='PRIVATE_SOURCE_OBSERVATION';
   item.source_range_seconds=range;
   const section=card(humanReviewBoardPage(p.plans[0],copy,p.lint),'group-4');
   assert.doesNotMatch(section,/原片观察摘录|只描述其中|PRIVATE_SOURCE_OBSERVATION/);
   assert.match(section,/Video asal/);
  }
 });
 await test('Human source observations without valid evidence timestamps stay hidden',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');const p=planReviewBoards(input(green,bindings));for(const time of [undefined,null,[-1,3],[48,41],[41,'48.5'],[NaN,48.5],[41]]){const data=clone(p.data),e=(data.analysis.evidence as any[]).find(e=>e.evidence_id==='GM-E09-V');e.text='NO_TIME_OBSERVATION_SENTINEL';if(time===undefined)delete e.source_range_seconds;else e.source_range_seconds=time;const original=p.plans[0].rows.find(row=>row.stage==='original'&&row.unit_id==='GM-G4')!;original.frames.forEach(frame=>{frame.jpeg='c291cmNlLWZyYW1l';});const page=humanReviewBoardPage(p.plans[0],data,p.lint),group=page.split('data-card="group-4"')[1].split('</section>')[0];assert(!group.includes('NO_TIME_OBSERVATION_SENTINEL'));assert(!group.includes('原片观察摘录'));assert(group.includes('src="data:image/jpeg;base64,c291cmNlLWZyYW1l"'),'the raw pictures must remain');}
 });
 await test('H8 planner HTML is byte-identical apart from the authorized board name',async()=>{
  const {transformSync}=await import('esbuild'),{blueprintReviewBoardPage}=await import('./blueprint-review-board-page');const original=await readFile(join(process.cwd(),'server/clipmentor/fixtures/planner-page-before-human-20261102.txt'),'utf8');const module={exports:{}};runInNewContext(transformSync(original,{loader:'ts',format:'cjs'}).code,{module,exports:module.exports});const render=(module.exports as any).blueprintReviewBoardPage;for(const board of planReviewBoards(input(green,bindings)).plans){board.generated_at='2026-11-02T00:00:00Z';assert.equal(blueprintReviewBoardPage(board),render(board).replaceAll('蓝图审片板','策划自查板'));}
 });
 await test('H1 human CLI publishes the exact immutable artifact via the existing product cache',async()=>{
  const {runReviewBoardCli}=await import('./blueprint-review-board-cli.mts'),{reviewBoardArtifactRoot}=await import('./blueprint-review-board-artifacts');const before=await readFile(candidate),r=await runReviewBoardCli([candidate,'--out',join(root,'human-cli'),'--view','human',...materialPaths.flatMap(p=>['--bindings',p]),'--media-dir',media]);const a=r.artifacts[0] as any;assert.equal(r.artifacts.length,1);assert(a.url);const url=new URL(a.url,'http://localhost'),cache=join(reviewBoardArtifactRoot(url.searchParams.get('projectId')!),url.searchParams.get('artifact')!);assert.deepEqual(await readFile(cache),await readFile(a.path));assert.equal(hash(await readFile(cache)),a.cached_sha256);assert(url.searchParams.get('projectId')!.endsWith(a.cached_sha256));assert.deepEqual(await readFile(candidate),before);assert.equal(networks,0);
 });
 await test('Human review never asks the reviewer for a candidate file or embeds its fingerprint',async()=>{
  const {humanReviewBoardPage}=await import('./blueprint-review-board-human');
  const prepared=planReviewBoards(input(green,bindings));
  for(const embedded of [false,true]){
   const plan=prepared.plans[0];
   const page=humanReviewBoardPage(plan,prepared.data,prepared.lint,[],[],embedded);
   assert(!page.includes(plan.candidate_sha256));
   assert.doesNotMatch(page,/candidate-file|核对现行稿件|未核对现行版本|type="file"/);
  }
 });
 await test('Human view and CLI reject unknown views or quietly omitted endings',async()=>{
  const {runReviewBoardCli}=await import('./blueprint-review-board-cli.mts');await assert.rejects(runReviewBoardCli([candidate,'--out',join(root,'bad-view'),'--view','typo']),/INPUT/);await assert.rejects(renderReviewBoards(await generateInput(),join(root,'bad-view'),'new_contact','human'),/INPUT/);await assert.rejects(readdir(join(root,'bad-view')));
 });
 await test('A10 original read-only tool/HTTP saves artifact, cold project stays unchanged',async()=>{
  const {withSerializedProjectStore}=await import('../plugins/project-store'),{loadOfflineStoredProject}=await import('../external-agent/offline-project-store'),{clipMentorProductionPlugin}=await import('../plugins/clipmentor-production'),{executeTool}=await import('../../src/agent/tools'),{makeDraft}=await import('../../src/editor/store');
  const doc=bindings[0];await withSerializedProjectStore(s=>s.writeEntry('project:review-board-test',doc));const before=await loadOfflineStoredProject('review-board-test');assert(before,'test fixture must actually be a valid saved project');const app=createMiniConnect(e=>{throw e;}),server=createServer((req,res)=>app.handle(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address() as {port:number},origin='http://127.0.0.1:'+address.port;
  (clipMentorProductionPlugin(async()=>{throw Error('No worker permitted');}).configureServer as any)({httpServer:server,config:{server:{}},middlewares:{use:(route:string,fn:any)=>app.use(route,fn)}});
  const {revisionOf}=await import('../../src/agent/external-edit-session');
  const {reviewBoardArtifactRoot,reviewBoardArtifactUrl}=await import('./blueprint-review-board-artifacts');
  try{
   const navigation=new URL('/api/clipmentor/production-task',origin);
   navigation.search=new URLSearchParams({view:'review_board',projectId:'review-board-test',expectedRevision:revisionOf(doc)}).toString();
   for(const [artifact,httpStatus] of [[undefined,400],['bad-artifact',409]] as const){
    if(artifact)navigation.searchParams.set('artifact',artifact);
    const nav=get(navigation,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Sec-Fetch-Mode':'navigate'}});
    const [response]=await once(nav,'response');
    assert.equal(response.statusCode,httpStatus);
    assert(response.headers['content-type']?.includes('text/plain'));
    const body:Buffer[]=[];
    for await(const chunk of response)body.push(chunk);
    const notice=Buffer.concat(body).toString();
    assert(notice.includes('工作台')&&!/artifacts|candidate_sha256|INPUT:|project_revision|\/Users\/|\/home\//u.test(notice));
   }
   // Requests that know the actual saved revision still cannot obtain maintenance views.
   for(const boardView of ['planner','maintenance']){
    const url=new URL('/api/clipmentor/production-task',origin);
    url.search=new URLSearchParams({view:'review_board',projectId:'review-board-test',expectedRevision:revisionOf(doc),boardView}).toString();
    const response=await realFetch(url,{headers:{Origin:origin}});
    assert(!response.ok,boardView+' must be local only');
   }
   // An old human artifact was immutable and publicly addressable on the former route.
   const oldBytes='<html>PRIVATE_LEGACY_REVIEW</html>';
   const oldKey='local-board-'+hash(oldBytes),oldName='审片板-old-human.html';
   await mkdir(reviewBoardArtifactRoot(oldKey),{recursive:true});
   await writeFile(join(reviewBoardArtifactRoot(oldKey),oldName),oldBytes);
   const historic=await realFetch(new URL(reviewBoardArtifactUrl(oldKey,oldName),origin),{headers:{Origin:origin}});
   assert(!historic.ok);
   assert(!(await historic.text()).includes('PRIVATE_LEGACY_REVIEW'));
   for(const [text,status] of [['保留口播，调整 .phases[1]。',410],['原片 48.80 秒。',200]] as const){
    const legacy='<!doctype html><html lang="zh-CN" class="teaching-review-board"><body>'+text+'</body></html>';
    const key='local-board-'+hash(legacy);
    await mkdir(reviewBoardArtifactRoot(key),{recursive:true});
    await writeFile(join(reviewBoardArtifactRoot(key),oldName),legacy);
    const response=await realFetch(new URL(reviewBoardArtifactUrl(key,oldName),origin),{headers:{Origin:origin}});
    assert.equal(response.status,status);
    assert(!(await response.text()).includes('.phases[1]'));
   }
   const draft=makeDraft(doc),ctx={...draft,templates:[],audio:[],getProjectId:()=> 'review-board-test',getCreativeMode:()=> 'clipmentor',
    hostFetch:async(path:string,init:RequestInit)=>realFetch(new URL(path,origin),{...init,headers:{Origin:origin}})};
   const result=await executeTool('render_clipmentor_review_board',{},ctx as never) as any;
   assert(!result.error,JSON.stringify(result));
   assert.equal(result.review_approved,false);
   const beforeDraft=JSON.stringify(draft.getDoc());
   const blocked=await executeTool('set_aspect_ratio',{ratio:'1:1'},ctx as never) as any;
   assert(blocked.production_gate?.code,'reading does not approve a draft');
   assert.equal(JSON.stringify(draft.getDoc()),beforeDraft);
   const human=await executeTool('render_clipmentor_review_board',{view:'human'},ctx as never) as any;
   assert(!human.error,JSON.stringify(human));
   assert.equal(human.artifacts.length,1);
   const getArtifact=(path:string)=>realFetch(new URL(path,origin),{headers:{Origin:origin}});
   const humanPage=await getArtifact(human.artifacts[0].url);
   assert.equal(humanPage.status,200);
   const humanBytes=await humanPage.text();
   assert(humanBytes.includes('教什么')&&humanBytes.includes('Video asal'));
   assert(!/candidate-file|独立审核|审核依据|原片观察摘录|附录 · 原片听写|本组的拍法与依据|证据边界与未知/.test(humanBytes));
   const changed=clone(doc);
   (changed.clipMentorAnalysis!.product as any).name='QA later board only';
   await withSerializedProjectStore(s=>s.writeEntry('project:review-board-test',changed));
   try{
    const next=await executeTool('render_clipmentor_review_board',{view:'human'},{...ctx,getDoc:()=>changed} as never) as any;
    assert(!next.error,JSON.stringify(next));
    assert.notEqual(next.artifacts[0].url,human.artifacts[0].url,'distinct saved boards have independent links');
    assert.equal(await (await getArtifact(human.artifacts[0].url)).text(),humanBytes,'opening an older link preserves its inspected bytes');
   }finally{await withSerializedProjectStore(s=>s.writeEntry('project:review-board-test',doc));}
   const wrongView=await executeTool('render_clipmentor_review_board',{view:'typo'},ctx as never) as any;
   assert(wrongView.error);
   const stale=await getArtifact('/api/clipmentor/production-task?'+new URLSearchParams({view:'review_board',projectId:'review-board-test',expectedRevision:'stale'}));
   assert.equal(stale.status,409);
   const defaultPage=await getArtifact(result.artifacts[0].url);
   assert.equal(defaultPage.status,200);
   assert((await defaultPage.text()).includes('教什么'));
   assert.deepEqual(await loadOfflineStoredProject('review-board-test'),before);
   assert.equal((await realFetch(origin+'/api/clipmentor/production-task?view=review_board&projectId=review-board-test')).status,403);
  }finally{await new Promise<void>(r=>server.close(()=>r()));}
 });
 await test('Representative video is local, lazy, coalesced and scoped to the checked blueprint',async()=>{
  const {createProductionPanel}=await import('./production-panel');
  const {representativeTeachingExcerpt}=await import('./blueprint-teaching-excerpt');
  const {withSerializedProjectStore}=await import('../plugins/project-store');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {createProductionTask,productionTaskStore,panelBlueprintRequirementsDigest}=await import('./production-task');
  const doc=clone(bindings[0]),projectId='excerpt-panel-fixture';
  const first=doc.clipMentorAnalysis!.blueprint[0] as any;
  const plan=first.internal_review[first.internal_review.current_picture_plan];
  plan.phases[1].context_source_ranges=[{segment_id:'GM-S01',source_range_seconds:[0,1],purpose:'first object'},
   {segment_id:'GM-S01',source_range_seconds:[9,10.5],purpose:'second object'}];
  assert(representativeTeachingExcerpt(doc)?.state.items.every(i=>i.kind==='video'),'a source comparison does not impose stage strip styling');
  plan.viewer_stage_cues.layout={placement:'top_strip',height_fraction:.03};
  const before=JSON.stringify(doc);
  const selected=representativeTeachingExcerpt(doc);
  assert(selected);
  assert.equal(JSON.stringify(doc),before);
  assert.deepEqual(selected.state.items.filter(i=>i.kind==='video').map(i=>[i.startFrame,i.srcInFrame,i.durationInFrames,i.volume]),
   [[0,270,45,1],[45,0,30,0],[75,270,45,0]],'preview does not play gaps or choose the arbitrary tail');
  assert.equal(selected.state.items.find(i=>i.id==='stage-0')?.props?.backgroundColor,'#0D5EA6');
  const replay=selected.state.items.find(i=>i.id==='stage-1')?.props;
  assert.equal(replay?.backgroundColor,'#E6C46F');
  assert.equal(replay?.stripHeightFraction,.03,'sample and export resolve the same saved strip size');
  const mismatch=clone(doc);
  const mismatchReview=(mismatch.clipMentorAnalysis!.blueprint[0] as any).internal_review;
  mismatchReview[mismatchReview.current_picture_plan].phases[1].context_source_ranges[0].segment_id='GM-S00';
  assert.equal(representativeTeachingExcerpt(mismatch),null,'same window in another segment is not sufficient');
  assert.equal(representativeTeachingExcerpt(bindings[0]),null,'legacy unregistered motion keeps its stills');
  await withSerializedProjectStore(s=>s.writeEntry('project:'+projectId,doc));
  const saved=(await loadOfflineStoredProject(projectId))!;
  let renders=0,launches=0,release:()=>void=()=>{};
  let entered:()=>void=()=>{};
  const started=new Promise<void>(resolve=>{entered=resolve;});
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const payload=Buffer.from('fixture-preview');
  const panel=createProductionPanel(()=>{launches++;},()=>false,new Set(),async exact=>{
   assert.equal(exact.unitId,selected.unitId);renders++;entered();await hold;return payload;
  });
  const origin='http://127.0.0.1';
  const server=createServer((req,res)=>{void panel(projectId,origin,new URL(req.url!,origin).searchParams,req,res,async()=>({}))
   .catch(()=>{res.statusCode=409;res.end();});});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
  try{
   const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin:base};
   const task=await createProductionTask({projectId,sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,product:{name:'Fixture',category:'test'},
    author:api,reviewer:api,brief:'Fixture',humanBlueprintReview:true,
    budget:{model:10,observation:0,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:120_000,maxRepairs:2}});
   task.input.panelDelivery={productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64)};
   task.status='awaiting_blueprint';task.stage='copy_review';task.projectRevision=saved.revision;
   task.completed.blueprint={at:Date.now(),artifact:{revision:saved.revision,authorSelfCheck:'passed',
    author_self_check_source_digest:'c'.repeat(64),teaching_baseline_digest:'d'.repeat(64),requirementsDigest:panelBlueprintRequirementsDigest(null)}};
   await productionTaskStore.save(task);
   const checked=(await (await realFetch(base+'/?view=panel')).json()).task;
   const url=base+'/?'+new URLSearchParams({view:'panel_board',revision:saved.revision,boardIdentity:checked.boardIdentity});
   const html=await (await realFetch(url)).text();
   assert.equal((html.match(/播放回看片段/g)??[]).length,1);
   const boundStrip=html.split('data-card="group-1"')[1].split('</section>')[0].split('<h3>讲解</h3>')[1]?.match(/<div class="thumb-strip[^"]*">([\s\S]*?)<\/div>/u)?.[1];
   assert(boundStrip);
   assert.deepEqual([...boundStrip.matchAll(/<figcaption>原片 ([^<]+)<\/figcaption>/gu)].map(match=>match[1].replace(/\s+/gu,'')),['0秒','9秒']);
   assert(!html.includes('data:video')&&!html.includes('fixture-preview'));
   assert.equal(renders,0);
   assert.equal((await realFetch(url.replace(checked.boardIdentity,'wrong')+'&excerpt=1')).status,409);
   assert.equal(renders,0);
   const interrupted=realFetch(url+'&excerpt=1',{signal:AbortSignal.timeout(10_000)});
   await Promise.race([started,interrupted.then(()=>{throw Error('The current preview did not start');})]);
   const currentDigest=task.completed.blueprint.artifact.requirementsDigest;
   task.completed.blueprint.artifact.requirementsDigest='f'.repeat(64);
   await productionTaskStore.save(task);
   release();
   assert.equal((await interrupted).status,409,'late render bytes cannot cross a changed review receipt');
   task.completed.blueprint.artifact.requirementsDigest=currentDigest;
   await productionTaskStore.save(task);
   const requests=Array.from({length:2},()=>realFetch(url+'&excerpt=1',{signal:AbortSignal.timeout(10_000)}));
   for(const response of await Promise.all(requests)){
    assert.equal(response.status,200);
    assert.equal(response.headers.get('X-ClipMentor-Board-Identity'),checked.boardIdentity);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),payload);
   }
   assert.equal(renders,2);
   const assetFile=join(media,selected.asset.src.split('/').at(-1)!);
   const original=await readFile(assetFile);await writeFile(assetFile,'changed fixture bytes');
   try{assert.equal((await realFetch(url+'&excerpt=1')).status,409,'warm cache cannot serve mismatched media');}
   finally{await writeFile(assetFile,original);}
   task.completed.blueprint.artifact.requirementsDigest='f'.repeat(64);
   await productionTaskStore.save(task);
   assert.equal((await realFetch(url+'&excerpt=1')).status,409,'warm cache cannot bypass the current check receipt');
   assert.equal(launches,0);assert.equal(networks,0);
  }finally{release();await new Promise<void>(r=>server.close(()=>r()));}
 });
 await test('Shared panel admits only the checked current blueprint across all browser actions',async()=>{
  const {seedKeystore}=await import('../keystore');
  seedKeystore({ROOTIFY_GATEWAY_API_KEY:'local-fixture-only'});
  const {withSerializedProjectStore}=await import('../plugins/project-store');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {clipMentorProductionPlugin}=await import('../plugins/clipmentor-production');
  const {createProductionTask,productionTaskStore,requeuePanelAuthorCheck}=await import('./production-task');
  const {digestValue}=await import('../agent-runs/store-values');
  const projectId='checked-panel-board',doc=clone(bindings[0]);
  doc.clipMentorAnalysis!.source_breakdown!.units[0].teaching_selection={
   decision:'按当前原片决定拍法。',omission_loss:'略去会少了解第一个拍摄选择。',
   buyer_roles:['interest'],basis:'observed',first_glance:'当前组的拍摄选择和作用。',
  };
  const planOf=(value:ProjectDoc)=>{
   const ir=value.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,any>;
   return ir[ir.current_picture_plan];
  };
  const firstEnding=planOf(doc).delivery_sections.find((section:{kind:string})=>section.kind==='creator_invitation');
  firstEnding.section_id='new_contact';
  const secondEnding=clone(planOf(bindings[1]).delivery_sections.find((section:{kind:string})=>section.kind==='creator_invitation'));
  secondEnding.section_id='existing_partner';
  planOf(doc).delivery_sections.push(secondEnding);
  const sibling=bindings[1];
  for(const asset of sibling.assets)if(!doc.assets.some(candidate=>candidate.id===asset.id))doc.assets.push(clone(asset));
  for(const evidence of sibling.clipMentorAnalysis!.evidence){
   const prior=doc.clipMentorAnalysis!.evidence.find(candidate=>candidate.evidence_id===evidence.evidence_id);
   if(prior)prior.source_ids=[...new Set([...prior.source_ids,...evidence.source_ids])];
   else doc.clipMentorAnalysis!.evidence.push(clone(evidence));
  }
  await withSerializedProjectStore(s=>s.writeEntry('project:'+projectId,doc));
  const snapshot=(await loadOfflineStoredProject(projectId))!;
  const app=createMiniConnect(e=>{throw e;}),server=createServer((req,res)=>app.handle(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
  let launched=0;
  const dispatched=Promise.withResolvers<[string,string]>();
  (clipMentorProductionPlugin(async task=>{launched++;dispatched.resolve([task.input.author.origin,task.input.reviewer.origin]);throw Error('Fixture stops before review');}).configureServer as any)({httpServer:server,config:{server:{}},middlewares:{use:(route:string,fn:any)=>app.use(route,fn)}});
  const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin};
  try{
   const task=await createProductionTask({projectId,sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,product:{name:'Fixture',category:'test'},
    author:api,reviewer:api,brief:'Fixture',humanBlueprintReview:true,
    budget:{model:10,observation:0,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:120_000,maxRepairs:2}});
   task.input.voice={provider:'minimax',voiceId:'fixture-voice'};
   const originalCreatedAt=task.createdAt;
   task.input.panelDelivery={productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64)};
   task.status='awaiting_blueprint';task.stage='copy_review';task.projectRevision=snapshot.revision;
   task.completed.blueprint={at:Date.now(),artifact:{revision:snapshot.revision}};
   const panel=origin+'/api/clipmentor/production-task?view=panel&projectId='+projectId;
   const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
   const status=async()=>(await (await realFetch(panel,{headers})).json()).task;
   const board=(identity?:string)=>realFetch(origin+'/api/clipmentor/production-task?'+new URLSearchParams({
    view:'panel_board',projectId,revision:snapshot.revision,...(identity?{boardIdentity:identity}:{})}),{headers});
   let boardPresentation:string|undefined;
   const action=(action:string,boardIdentity:string,text='核对本组卖点',blueprintReview?:unknown,presentation=boardPresentation)=>
    realFetch(panel,{method:'POST',headers,body:JSON.stringify({
     action,revision:snapshot.revision,boardIdentity,boardPresentation:presentation,text,feedbackTarget:{scope:'whole',confirmed:true},blueprintReview})});
   await productionTaskStore.save(task);
   assert.equal((await status()).blueprintRevision,undefined,'legacy structure-only checkpoint is not presented for review');
   assert.equal((await board()).status,409,'direct HTML access cannot bypass the check');
   assert.equal((await action('produce_versions','stale')).status,409);
   assert.equal((await action('revise_blueprint','stale')).status,409);
   const originalAttempts=structuredClone(task.attempts);
   const staleCheckpoint=clone(task);
   assert.equal(await requeuePanelAuthorCheck(task),true);
   await assert.rejects(requeuePanelAuthorCheck(staleCheckpoint),/production_control_subject_changed/);
   assert.equal((await status()).blueprintRevision,undefined);
   assert.deepEqual(task.attempts,originalAttempts);
   task.status='awaiting_blueprint'; // Simulate the worker's publication.
   Object.assign(task.completed.blueprint.artifact,{authorSelfCheck:'passed',author_self_check_source_digest:'c'.repeat(64),teaching_baseline_digest:'d'.repeat(64),requirementsDigest:digestValue({objective:null,doneCriteria:[]})});
   await productionTaskStore.save(task);
   const checked=await status();
   boardPresentation=checked.boardPresentation;
   assert(boardPresentation);
   assert.equal(checked.blueprintRevision,snapshot.revision);
   assert.equal(checked.canConfirmBlueprint,true);
   assert.equal(checked.canApproveBlueprint,false,'an author check cannot count as independent approval');
   const originalGeneration=task.input.blueprintGeneration;
   task.input.blueprintGeneration={...originalGeneration,qualityRules:'v1',spokenReview:'three-layers-v5',visualReview:'candidate-frames-v1'};
   await productionTaskStore.save(task);
   const missingReview=await status();
   assert.notEqual(missingReview.boardIdentity,checked.boardIdentity,'frozen review rules bind the board identity');
   assert.equal(missingReview.canConfirmBlueprint,false,'a current contract needs current group evidence before production');
   const currentBoard=await board(missingReview.boardIdentity);
   assert.equal(currentBoard.status,200);
   assert.match(await currentBoard.text(),/data-review-level="red"/);
   const rejected=await action('produce_versions',missingReview.boardIdentity,undefined,{scope:'whole_blueprint'},missingReview.boardPresentation);
   assert.equal(rejected.status,409);
   const refusal=await rejected.text();
   assert([blueprintNotices.groupCorrection,blueprintNotices.groupPicturesUnavailable].some(message=>refusal.includes(message)),refusal);
   assert.equal(launched,0);
   task.input.blueprintGeneration=originalGeneration;
   await productionTaskStore.save(task);
   assert.equal((await status()).boardIdentity,checked.boardIdentity,'the legacy task retains its frozen release contract');
   const publishedAt=task.completed.blueprint.at;
   task.createdAt=Date.now()-task.input.budget.maxElapsedMs-60_000;
   task.completed.blueprint.at=task.createdAt+1_000;
   await productionTaskStore.save(task);
   const overnight=await status();
   assert.equal(overnight.boardIdentity,checked.boardIdentity);
   assert.equal(overnight.canConfirmBlueprint,true,'waiting for a human does not expire a checked dual blueprint');
   const checkedArtifact=task.completed.blueprint.artifact;
   task.completed.blueprint.artifact={...checkedArtifact,authorSelfCheck:'pending',
    authorSelfCheckReferenceIssues:[{field:'S7.reference_ids[0]',material:'current_author_check_source'}]};
   await productionTaskStore.save(task);
   assert.equal((await status()).canConfirmBlueprint,true,'a draft already eligible for human review keeps that eligibility overnight');
   task.completed.blueprint.artifact=checkedArtifact;
   task.attempts.model=task.input.budget.model;
   await productionTaskStore.save(task);
   assert.equal((await status()).canConfirmBlueprint,false,'a checked blueprint does not renew exhausted model calls');
   task.attempts=structuredClone(originalAttempts);
   task.completed.blueprint.at=Date.now();
   await productionTaskStore.save(task);
   assert.equal((await status()).canConfirmBlueprint,false,'a late blueprint is not an on-time saved checkpoint');
   task.createdAt=originalCreatedAt;
   task.completed.blueprint.at=publishedAt;
   await productionTaskStore.save(task);
   const opened=await board(checked.boardIdentity);
   assert.equal(opened.status,200,await (opened.ok?Promise.resolve(''):opened.text()));
   const page=await opened.text();
   assert.match(page,/data-card="group-1"/);
   assert.match(page,/当前组的拍摄选择和作用。/u);
   const oldPresentation=await action('produce_versions',checked.boardIdentity,undefined,{scope:'whole_blueprint'},'older-presentation');
   assert.equal(oldPresentation.status,409);
   assert.equal((await oldPresentation.json()).reason,'review_board_changed','an obsolete heading cannot be silently confirmed or retried');
   assert.match(page,/<h3>新建联达人<\/h3>/);
   assert.match(page,/<h3>已合作达人<\/h3>/);
   assert.equal(checked.reviewEndings,undefined,'ending assets are displayed, not submitted as choices');
   assert.doesNotMatch(page,/请核对佣金等合作数字是否正确。|本组的拍法与依据|独立审核|核对现行稿件/u);
   assert.doesNotMatch(page,/内部审稿使用|需要你看一眼|独立口播审核|证据边界与未知|共用片头与教学主体/);
   assert.equal(checked.manualNarrationReview,undefined);
   assert.match(page,/data-blueprint-opinion=/);
   assert.doesNotMatch(page,/type="checkbox"|选择表态|保存表态/);
   const suppliedReview={groups:checked.reviewGroups.map((group:{id:string})=>({id:group.id,decision:'先展示上嘴效果',stance:'accepted'})),endingIds:['new_contact']};
   const partialEnding=await action('produce_versions',checked.boardIdentity,undefined,suppliedReview);
   assert.equal(partialEnding.status,409);
   assert.equal((await partialEnding.json()).issue.kind,'binding');
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).productionChildren,undefined);
   const pass=structuredClone(task.completed.blueprint.artifact);
   task.completed.blueprint.artifact={...pass,authorSelfCheck:'needs_human_review',
    authorSelfCheckNotice:'PRIVATE_S7_SENTINEL：片头成绩与字幕信息待核对',
    authorSelfCheckFinding:{id:'S7',status:'unresolved',reason:'需要核对片头已经引用的数字'},
    authorSelfCheckReferenceIssues:[{field:'S1.reference_ids[0]',material:'current_author_check_source'}]};
   const priorModelAttempts=task.attempts.model;
   task.attempts.model=task.input.budget.model;
   await productionTaskStore.save(task);
   const needsBusiness=await status();
   assert.equal(needsBusiness.canConfirmBlueprint,false);
   assert.match(needsBusiness.blueprintMessage,/请核对片尾的佣金/,'a spent model budget does not hide the actionable business check');
   assert.doesNotMatch(JSON.stringify(needsBusiness),/PRIVATE_S7_SENTINEL|片尾合作条款待核实|片尾有待确认|authorSelfCheckNotice/);
   const unresolved=await action('produce_versions',needsBusiness.boardIdentity,undefined,{scope:'whole_blueprint'});
   assert.equal(unresolved.status,409);
   assert.doesNotMatch(await unresolved.text(),/PRIVATE_S7_SENTINEL|待核实|自检|回执/);
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).productionChildren,undefined);
   task.createdAt=Date.now()-task.input.budget.maxElapsedMs-1;
   await productionTaskStore.save(task);
   assert.match((await status()).blueprintMessage,/蓝图检查已暂停/,'the CTA prompt does not hide an expired task');
   task.createdAt=originalCreatedAt;
   task.attempts.model=priorModelAttempts;
   assert.equal(task.completed.blueprint.artifact.authorSelfCheckNotice,'PRIVATE_S7_SENTINEL：片头成绩与字幕信息待核对');
   task.completed.blueprint.artifact=structuredClone(pass);
   // A saved but unprocessed edit invalidates confirmation even at the same revision.
   task.repairContext={pending_blueprint_feedback:{text:'核对本组卖点',revision:snapshot.revision}};
   await productionTaskStore.save(task);
   assert.equal((await status()).canConfirmBlueprint,false);
   assert.equal((await action('produce_versions',checked.boardIdentity,undefined,{scope:'whole_blueprint'})).status,409);
   task.completed.blueprint.artifact.requirementsDigest='d'.repeat(64);
   await productionTaskStore.save(task);
   assert.equal((await status()).blueprintRevision,undefined);
   assert.equal((await board(checked.boardIdentity)).status,409,'a warm HTML cache cannot resurrect a stale receipt');
   assert.equal(await requeuePanelAuthorCheck(task),true,'a missing current policy receipt can be rechecked under the original authority');
   assert.equal(task.status,'queued');assert.equal(task.stage,'blueprint');
   assert.equal(task.blueprintFeedback,'核对本组卖点','a pending business correction goes to the author before rechecking');
   assert.deepEqual(task.attempts,originalAttempts);
   task.status='awaiting_blueprint';task.stage='copy_review';task.createdAt=Date.now()-task.input.budget.maxElapsedMs-1;
   task.completed.blueprint={at:Date.now(),artifact:{revision:snapshot.revision}};
   await productionTaskStore.save(task);
   assert.equal(await requeuePanelAuthorCheck(task),false,'expired authority is never silently extended');
   task.completed.blueprint.artifact={...pass,authorSelfCheck:'needs_human_review',
    authorSelfCheckNotice:'PRIVATE_S7_SENTINEL：有待核实的上屏事实'};
   delete task.repairContext;
   await productionTaskStore.save(task);
   const feedbackBoard=await status();
   const feedbackHtml=await board(feedbackBoard.boardIdentity);
   assert.equal(feedbackHtml.status,200,await (feedbackHtml.ok?Promise.resolve(''):feedbackHtml.text()));
   const feedbackText='核对片头上屏事实';
   const feedbackResponse=await action('revise_blueprint',feedbackBoard.boardIdentity,feedbackText);
   assert.equal(feedbackResponse.status,200,await feedbackResponse.clone().text());
   assert.deepEqual(await feedbackResponse.json(),{accepted:true,saved:true,dispatched:false,reason:'limit'});
   const savedFeedback=await productionTaskStore.load(projectId,task.taskId);
   assert.equal(savedFeedback.blueprintFeedback,feedbackText);
   assert.deepEqual(savedFeedback.repairContext?.pending_blueprint_feedback,{text:feedbackText,revision:snapshot.revision});
   assert.equal(savedFeedback.productionChildren,undefined);
   assert.deepEqual(savedFeedback.attempts,originalAttempts);
   assert.equal(launched,0);
   savedFeedback.createdAt=originalCreatedAt;
   const referenceIssues=[{field:'S7.reference_ids[0]',material:'current_author_check_source'}];
   savedFeedback.completed.blueprint!.artifact={...pass,authorSelfCheck:'pending',
    authorSelfCheckReferenceIssues:referenceIssues};
   delete savedFeedback.repairContext;
   await productionTaskStore.save(savedFeedback);
   assert.equal((await status()).canConfirmBlueprint,true,'an incomplete author attachment does not prevent whole-board approval');
   // Exact legacy checkpoint shape from an invalid attachment with no bound business finding.
   Object.assign(savedFeedback.completed.blueprint!.artifact,{authorSelfCheck:'needs_human_review',
    authorSelfCheckNotice:'片尾素材中的合作条款还需核实。'});
   await productionTaskStore.save(savedFeedback);
   const previous=await status();
   assert.equal(previous.canConfirmBlueprint,true,'a previously misclassified attachment is readable without a new review');
   savedFeedback.blueprintReview={
    revision:snapshot.revision,boardIdentity:previous.boardIdentity,
    groups:[{id:checked.reviewGroups[0].id,decision:'旧版表态',stance:'changes'}],endings:[],
   };
   await productionTaskStore.save(savedFeedback);
   const ready=await status();
   assert.equal(ready.boardIdentity,previous.boardIdentity);
   const readyBoard=await board(ready.boardIdentity);
   assert.equal(readyBoard.status,200);await readyBoard.arrayBuffer();
   assert.equal((await action('produce_versions','stale',undefined,{scope:'whole_blueprint'})).status,409);
   assert.equal((await action('approve_blueprint',ready.boardIdentity,undefined,{scope:'whole_blueprint'})).status,409);
   assert.equal((await action('produce_versions',ready.boardIdentity,undefined,{scope:'whole_blueprint',endingIds:['new_contact']})).status,409);
   assert.equal(ready.savedReview,undefined);
   const legacyWrite=await action('save_blueprint_review',ready.boardIdentity,undefined,suppliedReview);
   assert.equal(legacyWrite.status,409);
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).blueprintReview?.groups[0]?.stance,'changes');
   assert.equal(launched,0);
   const {createBlueprintContinuation}=await import('./production-continuation');
   const {productionWorkDeadline}=await import('./production-shared-clock');
   const orphan=await createBlueprintContinuation(savedFeedback,snapshot,'existing_partner',null,'http://127.0.0.1:1');
   orphan.createdAt=Date.now()-orphan.input.budget.maxElapsedMs-60_000;
   await productionTaskStore.save(orphan);
   assert.equal(orphan.status,'awaiting_blueprint');
   assert(productionWorkDeadline(orphan)<Date.now());
   const approved=await action('produce_versions',ready.boardIdentity,undefined,{scope:'whole_blueprint'});
   assert.equal(approved.status,200,await approved.clone().text());
   const {setTimeout:timeout}=await import('node:timers/promises');
   assert.deepEqual(await Promise.race([dispatched.promise,timeout(5000,null,{ref:false})]),[origin,origin],
    'the previously staged producer reaches the worker through the current service');
   const published=await productionTaskStore.load(projectId,task.taskId);
   assert.equal(published.blueprintReview?.scope,'whole_blueprint');
   assert.deepEqual(published.completed.blueprint?.artifact.authorSelfCheckReferenceIssues,referenceIssues);
   assert.equal(published.completed.blueprint?.artifact.authorSelfCheck,'needs_human_review','the human review does not rewrite the original checkpoint');
   assert.deepEqual(published.blueprintReview?.groups,[],'empty opinions and no stances can confirm');
   const {blueprintReviewEndings}=await import('./production-panel-review');
   assert.deepEqual(published.blueprintReview?.endings,blueprintReviewEndings(doc),'the host binds both actual endings');
   assert.deepEqual(published.productionChildren?.map(child=>child.audience),['existing_partner','new_contact']);
   const producer=await productionTaskStore.load(orphan.projectId,orphan.taskId);
   assert.equal(producer.createdAt,orphan.createdAt,'confirmation reuses the original producer checkpoint');
   assert(productionWorkDeadline(producer)>Date.now(),'first admission gives the recovered producer a usable work window');
   assert.equal((await action('produce_versions','stale',undefined,{scope:'whole_blueprint'})).status,409);
   assert.equal((await action('produce_versions',ready.boardIdentity,undefined,suppliedReview)).status,409);
   assert.equal((await action('produce_versions',ready.boardIdentity,undefined,{scope:'whole_blueprint'})).status,200);
   assert.equal(launched,1,'common body starts once and the second ending waits');
  }finally{await new Promise<void>(r=>server.close(()=>r()));}
 });
 await test('Panel reads the saved candidate after the original observation 502 without opening production',async()=>{
  const {withSerializedProjectStore}=await import('../plugins/project-store');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {clipMentorProductionPlugin}=await import('../plugins/clipmentor-production');
  const {createProductionTask,productionTaskStore}=await import('./production-task');
  const {copyReviewSubject}=await import('../../src/clipmentor/production-gate');
  const projectId='observation-502-board',doc=clone(bindings[0]);
  const source=doc.clipMentorAnalysis!.source;
  await withSerializedProjectStore(s=>s.writeEntry('project:'+projectId,doc));
  const app=createMiniConnect(e=>{throw e;}),server=createServer((req,res)=>app.handle(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+(server.address() as {port:number}).port;
  let launches=0;
  (clipMentorProductionPlugin(async()=>{launches++;throw Error('unexpected launch');}).configureServer as any)({httpServer:server,config:{server:{}},middlewares:app});
  const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin};
  try{
   const task=await createProductionTask({projectId,sourceAssetId:source.asset_id,product:{name:'Fixture',category:'test'},
    author:api,reviewer:api,brief:'Fixture',humanBlueprintReview:true,
    panelDelivery:{productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),
     editorialPolicy:'exemplar-v1',selectionPolicy:'v1',firstGlanceWriting:true,blueprintQuality:'v1',creatorQuality:'v1'},
    budget:{model:10,observation:1,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:120_000,maxRepairs:0,firstPassOnly:true}});
   task.status='blocked';task.stage='blueprint';task.error='Error: source_observation_failed_or_unknown';
   task.projectRevision=(await loadOfflineStoredProject(projectId))!.revision;
   task.completed.analysis={at:task.createdAt,artifact:{revision:task.projectRevision}};
   task.createdAt-=240_000;task.attempts.observation=1;
   doc.clipMentorAnalysis!.analysis_id='production:'+task.taskId;
   await withSerializedProjectStore(s=>s.writeEntry('project:'+projectId,doc));
   const saved=(await loadOfflineStoredProject(projectId))!;
   const {revision,digest,units}=await copyReviewSubject(saved.doc);
   const subject={revision,digest,units:units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))};
   const operationId='61f399f5-62b3-4fde-96cb-20b9ecdbaf1d';
   const stored={projectId,subject,source_hash:source.sourceContentHash,status:'failed',phase:'gateway_request',http_status:502,requests_attempted:1};
   const receipt={...stored,operationId,upstream_http_status:502,requestsAttempted:1,requestsSent:1,receipt_persisted:true,raw_response_available:false};
   task.effects['blueprint:initial:0:'+operationId]={kind:'observation',status:'completed',operationId,result:{body:{receipt}}};
   await productionTaskStore.save(task);
   const dir=join(root,'clipmentor-source-video'),path=join(dir,operationId+'.json');
   await mkdir(dir,{recursive:true});await writeFile(path,JSON.stringify(stored));
   const url=(query:Record<string,string>)=>origin+'/api/clipmentor/production-task?'+new URLSearchParams({projectId,...query});
   const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
   const info=async()=>(await (await realFetch(url({view:'panel'}),{headers})).json()).task;
   const board=()=>realFetch(url({view:'panel_board',revision:saved.revision,boardIdentity:result.boardIdentity}),{headers});
   const result=await info();
   assert.equal(result.blueprintRevision,saved.revision);
   assert.equal(result.blueprintMessage,blueprintNotices.sourceObservationStopped);
   assert.equal(Object.hasOwn(result,'automaticRepairLimit'),false);
   assert.equal(result.canConfirmBlueprint,false);
   assert.equal(result.canApproveBlueprint,false);
   assert.equal(result.canSubmitBlueprintOpinions,false);
   const html=await board();
   assert.equal(html.status,200);
   const page=await html.text();
   assert.match(page,/教什么/u);
   assert.doesNotMatch(page,/独立审核|原片核对暂停了。/u);
   await writeFile(path,JSON.stringify({...stored,subject:{...subject,digest:'f'.repeat(64)}}));
   assert.equal((await info()).blueprintRevision,undefined,'a mismatched stored receipt cannot bind this candidate');
   assert.equal((await board()).status,409,'a cached board cannot bypass the bound receipt');
   assert.deepEqual(await productionTaskStore.load(projectId,task.taskId),task);
   await writeFile(path,JSON.stringify(stored));
   const retryId='76ce40be-a6a5-4b03-bf85-157aaac46655';
   task.sourceObservationContinuation={priorOperationId:operationId,operationId:retryId,analysisRevision:revision,reason:'Offline fixture'};
   task.attempts.observation=2;
   task.projectRevision=saved.revision;
   task.error='Error: source_observation_continuation_repeated_502';
   task.effects['blueprint:initial:0:'+retryId]={kind:'observation',status:'completed',operationId:retryId,
    result:{body:{receipt:{...receipt,operationId:retryId}}}};
   await productionTaskStore.save(task);
   assert.equal((await info()).blueprintRevision,undefined,'the second failure must have its own bound receipt');
   await writeFile(join(dir,retryId+'.json'),JSON.stringify(stored));
   const retried=await info();
   assert.equal(retried.blueprintRevision,saved.revision);
   assert.equal(retried.canConfirmBlueprint,false);
   assert.equal(retried.canSubmitBlueprintOpinions,false);
   assert.deepEqual(await productionTaskStore.load(projectId,task.taskId),task);
   delete task.sourceObservationContinuation;
   delete task.effects['blueprint:initial:0:'+retryId];
   task.attempts.observation=1;
   task.error='Error: source_observation_failed_or_unknown';
   const truncatedCandidate={finishReason:'MAX_TOKENS',content:{parts:[{text:'{"windows":['}]}};
   const cut={...stored,phase:'validate_response',http_status:200,
    raw_response:{candidates:[truncatedCandidate]},error:'source_observation_failed_or_unknown'};
   const observedCut={...receipt,phase:'validate_response',upstream_http_status:200,raw_response_available:true,error:cut.error};
   task.effects['blueprint:initial:0:'+operationId]={kind:'observation',status:'completed',operationId,result:{body:{receipt:observedCut}}};
   await writeFile(path,JSON.stringify(cut));
   await productionTaskStore.save(task);
   const truncated=await info();
   assert.equal(truncated.blueprintRevision,saved.revision);
   assert.equal(truncated.canConfirmBlueprint,false);
   assert.equal((await realFetch(url({view:'panel_board',revision:saved.revision,boardIdentity:truncated.boardIdentity}),{headers})).status,200);
   assert.equal(launches,0);assert.equal(networks,0);
  }finally{await new Promise<void>(r=>server.close(()=>r()));}
 });
 await test('Blocked panel blueprint feedback starts the saved revision without a resume request',async()=>{
  const {withSerializedProjectStore}=await import('../plugins/project-store');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {clipMentorProductionPlugin}=await import('../plugins/clipmentor-production');
  const {createProductionTask,productionTaskStore}=await import('./production-task');
  const projectId='feedback-board-recovery',doc=clone(bindings[0]);
  const {default:savedProjects}=await import('../../src/clipmentor/fixtures/production-saved-projects-20261028.json');
  const priorDoc=savedProjects.cases[0].doc as unknown as ProjectDoc;
  const priorReview=clone(priorDoc.clipMentorAnalysis!.production_copy_review!);
  assert(priorReview);
  doc.clipMentorAnalysis!.production_copy_review={...priorReview,verdict:'needs_revision'};
  await withSerializedProjectStore(s=>s.writeEntry('project:'+projectId,doc));
  const snapshot=(await loadOfflineStoredProject(projectId))!;
  const {assertBlueprintOpinionScope}=await import('./production-blueprint-opinions');
  const secondUnit=doc.clipMentorAnalysis!.blueprint[1];
  const secondLine=(current:ProjectDoc)=>{
   const review=current.clipMentorAnalysis!.blueprint[1].internal_review as Record<string,any>;
   return review[review.current_script_candidate].lines[0];
  };
  const app=createMiniConnect(e=>{throw e;}),server=createServer((req,res)=>app.handle(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address() as {port:number},origin='http://127.0.0.1:'+address.port;
  const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  const received:Array<{stage:string;feedback?:string;revision?:string}>=[];
  (clipMentorProductionPlugin(async item=>{
   if(item.stage==='copy_review')throw Error('fixture: stop at the new draft checkpoint');
   received.push({stage:item.stage,feedback:item.blueprintFeedback,revision:item.projectRevision});
   entered.resolve();await release.promise;
   const {openHeadlessEditor}=await import('./headless-editor');
   const editor=await openHeadlessEditor({projectId:item.projectId,runId:item.taskId,origin,review:api,
    assertCanvas:candidate=>{assert(item.blueprintOpinions);assertBlueprintOpinionScope(item.blueprintOpinions,candidate);},
    fetch:async()=>{throw Error('unexpected request');},effect:async()=>{throw Error('unexpected effect');}});
   try{
    const wrong=clone(editor.getDoc());
    secondLine(wrong).narration_ms='Baris ini tidak patut diubah. Ayat pendek.';
    editor.context.commands.applyDoc(wrong);
    await assert.rejects(editor.commit(),/第 1 句已确认保留/);
    assert.equal((await loadOfflineStoredProject(projectId))!.revision,snapshot.revision);
    const next=clone(editor.getDoc()),line=secondLine(next);
    const first=line.caption_lines[0];
    Object.assign(line,{narration_ms:`${first} Hasil itu memperkenalkan produk.`,caption_lines:[first,'Hasil itu memperkenalkan produk.']});
    next.clipMentorAnalysis!.revision++;
    editor.context.commands.applyDoc(next);
    return {artifact:await editor.commit()};
   }finally{await editor.close();}
  }).configureServer as any)({httpServer:server,config:{server:{}},middlewares:{use:(route:string,fn:any)=>app.use(route,fn)}});
  const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin};
  try{
   const task=await createProductionTask({projectId,sourceAssetId:doc.clipMentorAnalysis!.source.asset_id,product:{name:'Fixture',category:'test'},
    author:api,reviewer:api,brief:'Fixture',humanBlueprintReview:true,
    budget:{model:10,observation:0,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:60_000,maxRepairs:2}});
   task.status='blocked';task.stage='copy_review';task.projectRevision=snapshot.revision;task.error='fixture old block';
   await productionTaskStore.save(task);
   const panel=origin+'/api/clipmentor/production-task?view=panel&projectId='+projectId;
   const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
   const {task:visible}=await (await realFetch(panel,{headers})).json();
   const boardUrl=origin+'/api/clipmentor/production-task?'+new URLSearchParams({view:'panel_board',projectId,revision:snapshot.revision,boardIdentity:visible.boardIdentity});
   const board=await realFetch(boardUrl,{headers});
   assert.equal(board.status,200,await (board.ok?Promise.resolve(''):board.text()));
   const panelHtml=await board.text();
   assert(!panelHtml.includes('id="candidate-file"')&&!panelHtml.includes('id="freshness"')&&!panelHtml.includes('class="version-note"'));
   assert(panelHtml.includes('data-card="group-1"')&&panelHtml.includes('id="zoom"')&&!panelHtml.includes("getElementById('candidate-file')"));
   const text='第一句保留，第二句改短';
   const submit=(boardIdentity:string,opinionConfirmation?:string)=>realFetch(panel,{method:'POST',headers,body:JSON.stringify({
    action:'revise_blueprint',revision:snapshot.revision,boardIdentity,blueprintOpinions:[{unitId:secondUnit.unit_id,text}],opinionConfirmation,
   })});
   const stale=await submit('wrong');assert.equal(stale.status,409);assert.equal(received.length,0);
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).blueprintFeedback,undefined);
   const proposal=await (await submit(visible.boardIdentity)).json();
   assert.match(proposal.opinionConfirmation.rows[0].keep[0],/第 1 句 Dia bercerita/);
   const wrongToken=await (await submit(visible.boardIdentity,'old-confirmation')).json();
   assert.deepEqual(wrongToken,proposal);
   assert.equal(received.length,0);
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).sequence,task.sequence);
   const action=await submit(visible.boardIdentity,proposal.opinionConfirmation.token);
   assert.equal(action.status,200);
   assert.deepEqual(await action.json(),{accepted:true,saved:true,dispatched:true});
   await entered.promise;
   const running=await productionTaskStore.load(projectId,task.taskId);
   assert.equal(proposal.opinionConfirmation.rows[0].label,'第 2 组');
   assert.deepEqual(received,[{stage:'blueprint',feedback:`［第 2 组］${text}`,revision:snapshot.revision}]);
   assert.deepEqual(running.blueprintFeedbackUnitIds,[secondUnit.unit_id]);
   assert.equal(running.blueprintOpinions?.confirmed,true);
   assert.equal(running.status,'running');assert.equal(running.repairs,task.repairs+1);
   assert.deepEqual(running.attempts,task.attempts);assert.deepEqual(running.effects,task.effects);
   assert.equal(running.blueprintApproval,undefined);
   assert.equal((await submit(visible.boardIdentity)).status,409,'a duplicate POST cannot start a parallel author');
   assert.equal(received.length,1);
   const {task:panelStatus}=await (await realFetch(panel,{headers})).json();
   assert.equal(panelStatus.status,'running');assert.equal(panelStatus.hasBlueprintFeedback,true);
   release.resolve();
   let final=running;
   for(let i=0;final.status!=='blocked'&&i<200;i++){
    await new Promise(resolve=>setTimeout(resolve,5));
    final=await productionTaskStore.load(projectId,task.taskId);
   }
   const revised=(await loadOfflineStoredProject(projectId))!;
   assert.equal(final.stage,'copy_review');assert.equal(final.status,'blocked');
   assert.equal(final.projectRevision,revised.revision);
   assert.notEqual(revised.revision,snapshot.revision);
   assert.equal(secondLine(revised.doc).narration_ms,`${secondLine(snapshot.doc).caption_lines[0]} Hasil itu memperkenalkan produk.`);
   assert.deepEqual(revised.doc.clipMentorAnalysis!.blueprint[0],snapshot.doc.clipMentorAnalysis!.blueprint[0]);
   assert.deepEqual(revised.doc.clipMentorAnalysis!.product,snapshot.doc.clipMentorAnalysis!.product);
   assert.equal(revised.doc.clipMentorAnalysis!.production_copy_review?.verdict,'needs_revision');
   assert.deepEqual(revised.doc.clipMentorAnalysis!.production_copy_review,snapshot.doc.clipMentorAnalysis!.production_copy_review);
   assert.deepEqual(final.attempts,task.attempts);

   // Saved-only feedback still changes the subject even when the project revision cannot advance.
   final.attempts.model=final.input.budget.model;
   await productionTaskStore.save(final);
   const currentBoard=async()=>{
    const {task:current}=await (await realFetch(panel,{headers})).json();
    const link=origin+'/api/clipmentor/production-task?'+new URLSearchParams({view:'panel_board',projectId,revision:revised.revision,boardIdentity:current.boardIdentity});
    const response=await realFetch(link,{headers});assert.equal(response.status,200);await response.arrayBuffer();
    return current.boardIdentity as string;
   };
   const reviseCurrent=(boardIdentity:string,text:string)=>realFetch(panel,{method:'POST',headers,body:JSON.stringify({action:'revise_blueprint',revision:revised.revision,boardIdentity,text,feedbackTarget:{scope:'whole',confirmed:true}})});
   const first=await currentBoard();
   assert.deepEqual(await (await reviseCurrent(first,'旧意见')).json(),{accepted:true,saved:true,dispatched:false,reason:'limit'});
  const checkedBeforeOtherWrites=await productionTaskStore.load(projectId,task.taskId);
   const second=await currentBoard();
   assert.notEqual(first,second);
   assert.deepEqual(await (await reviseCurrent(second,'新意见')).json(),{accepted:true,saved:true,dispatched:false,reason:'limit'});
   assert.equal((await reviseCurrent(first,'旧意见')).status,409,'late A cannot overwrite B on the same project revision');
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).blueprintFeedback,'新意见');
   const third=await currentBoard();
   assert.equal((await reviseCurrent(third,'旧意见')).status,200,'a deliberate repeat on the fresh board is a new submission');
   assert.notEqual(await currentBoard(),second,'repeating the text cannot revive an older board control token');
   assert.equal((await reviseCurrent(second,'新意见')).status,409,'the previous middle request stays stale after A-B-A');
  const {queueDraftBlueprintFeedback}=await import('./production-task');
  await assert.rejects(queueDraftBlueprintFeedback(checkedBeforeOtherWrites,revised.revision,'跨进程迟到的意见',productionTaskStore,[]),
   /production_control_subject_changed/,'a request that already validated the first A cannot commit after A-B-A');
  assert.equal((await productionTaskStore.load(projectId,task.taskId)).blueprintFeedback,'旧意见');
   assert.equal(received.length,1);

  }finally{
   release.resolve();
   await new Promise<void>(r=>server.close(()=>r()));
   const {productionExecutionActive,latestPanelProductionTask}=await import('./production-task');
   const task=await latestPanelProductionTask(projectId);
   for(let i=0;task&&productionExecutionActive(projectId,task.taskId)&&i<200;i++)await new Promise(resolve=>setTimeout(resolve,5));
  }
 });
 await test('P5 optional Chinese persists through the original temporary project store and cold read',async()=>{
  const {withSerializedProjectStore}=await import('../plugins/project-store'),{loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const doc=clone(bindings[0]);for(const e of doc.clipMentorAnalysis!.evidence)if(e.kind==='original_claim')e.meaning_zh='测试策划译文';
  for(const u of doc.clipMentorAnalysis!.blueprint){const ir=(u as any).internal_review;for(const l of ir[ir.current_script_candidate].lines)l.labels_zh=(l.labels??[]).map(()=> '测试短标译文');for(const l of ir[ir.current_picture_plan].selected_narration??[])l.labels_zh=(l.labels??[]).map(()=> '测试短标译文');for(const section of ir[ir.current_picture_plan].delivery_sections??[])section.line.labels_zh=section.line.labels.map(()=> '测试短标译文');}
  await withSerializedProjectStore(s=>s.writeEntry('project:human-translation-cold',doc));
  const cold=await loadOfflineStoredProject('human-translation-cold');assert(cold);assert.deepEqual(cold.doc,doc);
  const loaded=await loadReviewBoardInput('human-translation-cold');const ready=planReviewBoards(loaded);const claims=ready.data.analysis.evidence.filter(e=>e.kind==='original_claim');assert(claims.length>0&&claims.every(e=>e.meaning_zh==='测试策划译文'));
 });
 assert.equal(networks,0);
}finally{globalThis.fetch=realFetch;if(priorData===undefined)delete process.env.OPENCHATCUT_DATA_DIR;else process.env.OPENCHATCUT_DATA_DIR=priorData;await rm(root,{recursive:true,force:true});}
if(tests.some(t=>!t.pass))throw Error(JSON.stringify(tests.filter(t=>!t.pass)));console.log('Blueprint review board:',tests.length,'checks passed, external/provider calls=0');
