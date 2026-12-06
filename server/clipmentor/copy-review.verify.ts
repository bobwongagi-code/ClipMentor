import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';
import { verifyIsolatedCopyReviewRunner } from './copy-review-runner.verify-suite';
import {verifyGroupedReviewReceipts} from './copy-review-groups.verify-suite';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { ProjectDoc } from '../../src/editor/types';
import type { AgentContext } from '../../src/agent/context';
import { isCopyReviewFailure, type CopyReviewRequest } from '../../shared/clipmentor-copy-review';
import viewerChainResponse from '../../src/clipmentor/fixtures/viewer-chain-raw-review-20261029.json';
import { makeDraft, replayActions } from '../../src/editor/store';
import { executeTool } from '../../src/agent/tools';
import { policyForTool } from '../../src/agent/execution-policy';
import { isExternalDraftTool } from '../../src/agent/external-tool-policy';
import { projectServerRunToolResult } from '../../src/agent/serverRunToolResult';
import { copyReviewSubject, copyTeachingPacketFromDoc, checkCopyProduction, normalizeGroupReview } from '../../src/clipmentor/production-gate';
import groupedProject from '../../src/clipmentor/fixtures/grouped-registration-v1.json';
import groupedRawResponse from '../../src/clipmentor/fixtures/four-group-raw-review-20261028.json';
import { CopyReviewError, reviewClipMentorCopy, revalidateStoredCopyReview, type CopyReviewDependencies, type ReviewFrame } from './copy-review';
import { externalCall } from './external-call';
import { clipMentorCopyReviewPlugin } from '../plugins/clipmentor-copy-review';
import type { ViteDevServer } from 'vite';
import regression from '../../src/clipmentor/fixtures/copy-teaching-blind-v2-20261019.json';
import contract171 from '../../src/clipmentor/fixtures/copy-review-r171-contract.json';
import { createMiniConnect } from '../../desktop/mini-connect';
import { agentRunsPlugin } from '../agent-runs/routes';
import { createRunWithCapability, flushRunPersistence, setRunStatus } from '../agent-runs/store';
import { executeServerCodexTurn } from '../agent-runs/codex-turn';
import { codexTurnManager } from '../codex/turn-manager';
import { ToolActivation } from '../../src/agent/tool-activation';
import { TOOL_SCHEMAS } from '../../src/agent/tools';
import { ToolFailureTracker, isFailedToolResult, structuredToolFailure } from '../../src/agent/toolFailure';
import { createAcceptanceLoop } from '../agent-runs/acceptance-loop';
import sharp from 'sharp';
import type {BoundVisualCriteria} from './visual-done-criteria';
import {handoffDigest} from '../../shared/clipmentor-handoff';
import { ServerRunToolExecutor } from '../../src/agent/serverRunToolExecutor';
import { FakeLockManager, MemoryStorage } from '../../src/agent/serverRunToolExecutor.verify-helpers';
import { saveStoredServerRun, readStoredServerRun } from '../../src/agent/serverRunSessionStorage';
import { runtimeEvent } from '../agent-runs/store-values';
import { saveServerRunDraftBase, saveServerRunDraftTool, loadServerRunDraft } from '../../src/agent/serverRunDraftStore';
import { migrateProjectDoc } from '../../src/persist/projectStore';
import {selectedCopyReviewReferences} from './copy-review-reference-selection';

const oracle = regression.regression_oracles.find((o) => o.label === 'qualified_scent_excerpt_from_revision95')!;
const positive = regression.blind_input.cases.find((c) => c.case_id === oracle.case_id)!.packet.units[0];
const rawPoint = regression.raw_review.cases.find((c) => c.case_id === oracle.case_id)!.units[0].points[0];
const line = positive.lines[0];
const base: ProjectDoc = {
  version: 3, activeTimelineId: 'tl', mediaFolders: [],
  assets: [{ id: 'source', name: 'synthetic source', kind: 'video', src: '/media/uploads/review-test.mp4', sourceContentHash: 'a'.repeat(64), durationInFrames: 3000 }],
  timelines: [{ id: 'tl', name: 'test', order: 0, fps: 30, width: 576, height: 1024, items: [], selectedId: null }],
  clipMentorAnalysis: { schema_version: 1, analysis_id: 'synthetic-review-test', revision: 1,
    source: { asset_id: 'source', sourceContentHash: 'a'.repeat(64), duration_seconds: 100, fps: 30 },
    product: { name: 'Test soap', category: 'soap' }, import_origin: 'synthetic_test', points: [], transcripts: [], reviews: [], audit: [],
    evidence: [{ evidence_id: 'F1', kind: 'source_frame', text: 'Test position; not a real observation', status: 'historical_unknown',
      supporting_evidence_ids: [], source_ids: [], time_seconds: 60, source_frame: 1800,
      observation_method: 'synthetic_test', call_status: 'historical_unknown' }],
    blueprint: [{ unit_id: 'U1', point_ids: ['P1'], intent_zh: 'test use experience', line_guidance: '',
      ...{ internal_review: { current_script_candidate: 'copy', current_picture_plan: 'picture_plan_test',
        copy: { lines: [{ id: line.line_id, point_ids: ['P1'], narration_ms: line.narration_ms, caption_lines: line.caption_lines,
          zh: line.meaning_zh, source_seconds: [59.4, 62.2], labels: line.labels }] },
        picture_plan_test: { script_candidate_id: 'copy', source_range: [59.4, 62.2], composition: 'CURRENT_PLAN_CONTENT',
          viewer_stage_cues: { layout: { original: 'ORIGINAL_LAYOUT', revisit: 'REVISIT_LAYOUT', safe_area: 'SAFE_AREA' },
            original: { text: 'Video asal', enter: 'ORIGINAL_ENTER', exit: 'ORIGINAL_EXIT' },
            revisit: [{ line_ids: [line.line_id], text: 'Ulang lihat', enter: 'REVISIT_ENTER', exit: 'REVISIT_EXIT' }],
            handoff: 'CURRENT_HANDOFF' },
          phases: [{ line_id: line.line_id, source_seconds: [59.4, 62.2], picture: 'CURRENT_PICTURE',
            purpose: 'CURRENT_USE', constraints: ['CURRENT_CONSTRAINT'], details: { text: 'AUTHOR_PHASE_WRAPPER' } }],
          knownIssue: 'AUTHOR_SINGULAR_MUST_NOT_LEAK', selfEvaluation: 'AUTHOR_SELF_MUST_NOT_LEAK',
          context: [{ kind: 'previous_drafts', text: 'AUTHOR_WRAPPED_MUST_NOT_LEAK' }],
          self_review: 'AUTHOR_VERDICT_MUST_NOT_LEAK', reason: 'AUTHOR_REASON_MUST_NOT_LEAK', production_allowed: true,
          known_issues: ['AUTHOR_EXPECTATION_MUST_NOT_LEAK'], previous_drafts: ['AUTHOR_HISTORY_MUST_NOT_LEAK'],
          user_feedback: 'AUTHOR_PREFERRED_ANSWER_MUST_NOT_LEAK', expected_answer: 'AUTHOR_PASS_MUST_NOT_LEAK',
          details: { knownIssues: ['AUTHOR_CAMEL_CASE_MUST_NOT_LEAK'], expectedAnswer: 'AUTHOR_NESTED_MUST_NOT_LEAK' } } } } }],
    source_breakdown: { version: 1, review_scope: { kind: 'local_ranges', source_ranges: [[59.4, 62.2]], instruction: 'Synthetic local task boundary, independent of playback choices' },
      segments: [{ segment_id: 'S1', source_range_seconds: [59.4, 62.2], visible_evidence_ids: ['F1'], claim_evidence_ids: [], interpretation_evidence_ids: [], unknowns: ['Scent quality unknown'] }],
      points: [{ point_id: 'P1', segment_ids: ['S1'], buying_concern: 'Use experience', teaching_question: positive.points[0].question,
        filming_conditions: ['Near-nose gesture'], role: 'primary', importance: 'must_explain' }],
      units: [{ unit_id: 'U1', original_segment_ids: ['S1'], original_source_ranges: [[59.4, 62.2]], explanation_segment_ids: ['S1'],
        coverage: [{ point_id: 'P1', treatment: 'explain' }], revisits: [{ from_segment_id: 'S1', to_segment_id: 'S1', reason: 'AUTHOR_REVISIT_REASON_MUST_NOT_LEAK' }] }],
    },
  },
};
const goodRaw = () => ({ cases: [{ case_id: 'current', units: [{ unit_id: 'U1', points: [{ ...structuredClone(rawPoint), point_id: 'P1' }] }] }],
  copy_units: [{ unit_id: 'U1', verdict: 'pass', findings: [],
    group_checks: { scope: 'planned_group_teaching_only',
      source_relations: [{ relation: 'Synthetic source relation', evidence_ids: ['F1'], point_ids: ['P1'], line_ids: [line.line_id], assessment: 'covered', reason: 'Synthetic protocol fixture; not real semantic approval' }],
      L1: { verdict: 'pass', learner_takeaway: 'Synthetic group relationship', reason: 'Synthetic teaching coverage, not a real semantic result' },
      L2: { verdict: 'pass', viewer_chain: 'Synthetic original then revisit', stage_cues: 'Synthetic visible revisit title', reason: 'Synthetic planned handoff, not actual viewing' } },
    narration_checks: [{ line_id: line.line_id, necessity: 'necessary',
    omission_loss: 'Synthetic test: scent-use relation would be lost', naturalness: 'natural', reason: 'Synthetic reviewer only, not a real naturalness judgment' }] }] });
assert(migrateProjectDoc(base), 'the runtime fixture must be a readable persisted project, not just a tool-shaped object');
const root = await mkdtemp(join(tmpdir(), 'clipmentor-copy-review-test-'));
let calls = 0, extracted = 0;
let mode: 'pass' | 'fail' | 'unknown' | 'copy_block' | 'copy_unmatched' | 'throw' | 'invalid' | 'chain_invalid' | 'frames' = 'pass';
const sensitive = 'synthetic-credential-must-not-appear';
const deps: CopyReviewDependencies = {
  directory: root, resolve: (name) => name === 'review-test.mp4' ? 'mock-original' : null,
  hash: async () => 'a'.repeat(64),
  frame: async () => { extracted++; if(mode==='frames')throw Error(sensitive);return 'aGVsbG8='; },
  async run(prompt, frames, runId, projectId) {
    calls++;
    assert(prompt.includes('CURRENT_PLAN_CONTENT'));
    for (const marker of ['CURRENT_HANDOFF', 'ORIGINAL_ENTER', 'REVISIT_ENTER', 'CURRENT_PICTURE', 'CURRENT_USE', 'CURRENT_CONSTRAINT', 'SAFE_AREA']) assert(prompt.includes(marker), 'retain current operational evidence: ' + marker);
    assert(!prompt.includes('AUTHOR_'));
    for(const example of ['人工拆解单元：同一主题怎样讲得具体','BT-02 · Barely There','GM-04 · Green Makes','TS-05 · TeaShell','NM-04 · NIUMO']){
      assert(!prompt.includes(example),`independent copy review receives author material: ${example}`);
    }
    assert(prompt.includes('"omission_views"'));
    assert(prompt.includes('"target_line_id":"' + line.line_id + '"'));
    assert(prompt.includes('"remaining_line_ids":[]'), 'single-line group deletion still reaches the actual review entry');
    assert(prompt.includes('删去目标口播及其同文字幕'));
    assert(prompt.includes('重点保留不等于每个重点独占一句旁白'));
    assert(prompt.includes('有表达作用不等于值得独立占用旁白'));
    assert(prompt.includes('独立发声的必要性'), 'the server asks for deletion loss, not just expressive function');
    for (const field of ['group_checks', 'planned_group_teaching_only', 'learner_takeaway', 'viewer_chain', 'stage_cues']) assert(prompt.includes(field));
    for (const rule of ['covered 必须有本组 point_ids', '可记 optional_depth，point_ids 和 line_ids 可空', '本组确实缺少关键落点则记 material_gap'])
      assert(prompt.includes(rule), 'the actual reviewer sees how to account for a relation without a local teaching landing');
    for (const question of ['值得讲吗？', '讲得直接吗？', '说得自然吗？', '证据支持吗？']) {
      assert(prompt.includes(question), `the actual independent review request must include ${question}`);
    }
    assert.equal(frames.length, 6);
    assert.deepEqual(frames.map((f) => f.phase), ['original', 'original', 'original', 'explanation', 'explanation', 'explanation']);
    assert(runId.startsWith('clipmentor-review:')); assert.equal(projectId, 'test-project');
    if (mode === 'throw') throw new Error(sensitive);
    if (mode === 'invalid') return {};
    const raw = goodRaw();
    if (mode === 'chain_invalid') Object.assign(raw.copy_units[0].group_checks.L2, {viewer_chain:['Original',5]});
    if (mode === 'copy_block') return { ...raw, copy_units: [{ ...raw.copy_units[0], verdict: 'pass', findings: [{ severity: 'blocking', quote: line.narration_ms, reason: 'Synthetic copy error' }] }] };
    if (mode === 'copy_unmatched') {
      raw.copy_units[0].verdict = 'needs_revision';
      (raw.copy_units[0].findings as unknown[]).push({ severity: 'blocking', quote: 'THIS QUOTE IS NOT IN THE CURRENT COPY', reason: 'Synthetic unmatched finding' });
    }
    if (mode === 'fail') raw.cases[0].units[0].points[0].connection = 'action_only';
    if (mode === 'unknown') raw.cases[0].units[0].points[0].source_support = 'uncertain';
    return raw;
  },
};
async function request(operationId = randomUUID()): Promise<CopyReviewRequest> {
  const subject = await copyReviewSubject(base);
  return { operationId, maxRequests: 1, projectId: 'test-project', authorRunId: 'host-author-run',
    source: { src: base.assets[0].src, hash: 'a'.repeat(64), fps: 30, duration: 100 },
    subject: { revision: subject.revision, digest: subject.digest, units: subject.units.map(({ unit_id, candidate_id }) => ({ unit_id, candidate_id })) },
    packet: await copyTeachingPacketFromDoc(base) };
}
const nativeFetch = globalThis.fetch;
try {
  await verifyGroupedReviewReceipts({root,deps,base,request,goodRaw});
  const teachingBrief={instruction:'拆解原作者怎样展示产品购买理由。',objective:'读证据判断原片的表达关系。',feedback:'讲清效果如何引出两盘比较。'};
  let currentTeachingBrief=teachingBrief;
  const teachingRequest=await request();
  let teachingRequests=0;
  let currentPrompt='';
  const teachingAnswer=()=>{
    const raw=goodRaw();
    Object.assign(raw.copy_units[0].group_checks.L1,{evidence:[{kind:'copy',channel:'narration',line_id:line.line_id,quote:line.narration_ms}]});
    return raw;
  };
  const teachingDeps={...deps,requirements:async()=>({policy:null,teachingBrief:currentTeachingBrief}),frame:async()=> 'aGVsbG8=',async run(prompt:string){
    teachingRequests++;
    currentPrompt=prompt;
    assert(prompt.includes(JSON.stringify(teachingBrief)));
    assert(prompt.includes(teachingPurpose.review_question)&&prompt.includes(teachingPurpose.audience));
    for(const boundary of teachingPurpose.boundaries)assert(prompt.includes(boundary));
    assert(prompt.includes('有口播的主讲先读现行口播并选择承担这个决定的句子编号'));
    assert(!prompt.includes('quote:稿中原句')&&!prompt.includes('"text":"逐字摘录"'));
    assert(!prompt.includes('same_product_words'),'an unregistered opening has no generated quote contract');
    assert(!prompt.includes('AUTHOR_REVISIT_REASON_MUST_NOT_LEAK'));
    return teachingAnswer();
  }};
  const rawTeaching=await reviewClipMentorCopy(teachingRequest,teachingDeps);
  assert.equal(rawTeaching.receipt.verdict,'pass');
  {
    const variant=structuredClone(teachingRequest);
    const confirmedGroups=variant.packet.units.map(unit=>({id:unit.unit_id,decision:'Preserve the fixture decision',
      points:unit.points.map(point=>({id:point.point_id,question:point.question,treatment:point.treatment??'explain'}))}));
    const briefing={...teachingBrief,confirmedGroups};
    const picture=async(name:string,color:string)=>{
      const asset_id=name,src='/media/uploads/'+name+'.png';
      const bytes=await sharp({create:{width:24,height:32,channels:3,background:color}}).png().toBuffer();
      await writeFile(join(root,name+'.png'),bytes);
      return {asset_id,src,sha256:createHash('sha256').update(bytes).digest('hex')};
    };
    const [openingImage,partnerImage,storyboard,recruitImage]=await Promise.all([
      picture('opening','blue'),picture('partner','red'),picture('storyboard','yellow'),picture('recruit','green')]);
    const makeSection=(section_id:string,kind:'performance_opening'|'creator_invitation',p:typeof openingImage)=>({
      section_id,kind,line:{line_id:'line-'+section_id,narration_ms:'Lihat sini.',caption_lines:['Lihat sini.'],meaning_zh:'看这里。',labels:[]},
      evidence_ids:['F1'],picture:{...p,description:'Synthetic review fixture'},voice:{provider:'fixture',voiceId:'fixture',speed:1 as const},
    });
    const opening=makeSection('opening','performance_opening',openingImage);
    const partner=makeSection('existing_partner','creator_invitation',partnerImage);
    const recruit=makeSection('new_contact','creator_invitation',recruitImage);
    const existing={...partner,picture:{...partner.picture,layout:{kind:'product_storyboard' as const,
      product:partnerImage,storyboard,attachment:storyboard}}};
    const following={...recruit,picture:{...recruit.picture,layout:{kind:'recruitment_card' as const,poster:recruitImage}}};
    const answer=(section:typeof opening,visible:'yes'|'no'='yes')=>({section_id:section.section_id,
      verdict:'pass',claims_supported:'supported',purpose_clear:true,reason:'Synthetic check for this exact section.',
      evidence_ids:section.evidence_ids,narration_checks:[{line_id:section.line.line_id,necessity:'necessary',naturalness:'natural',
        omission_loss:'It announces the next step.',reason:'Synthetic review.'}],
      ...(section.kind==='creator_invitation'?{ending_picture:{asset_id:section.picture.asset_id,
        view:'planned_composition',both_visible:visible,observation:'Synthetic evidence'}}:{})});
    const first={...variant,operationId:randomUUID(),packet:{...variant.packet,delivery_sections:[opening,existing]}};
    const second=()=>({...variant,operationId:randomUUID(),packet:{...structuredClone(variant.packet),delivery_sections:[opening,following]}});
    let producerCalls=0,endingCalls=0;
    const io={...deps,requirements:async()=>({policy:null,teachingBrief:briefing,endingPictures:true}),
      resolve:(name:string)=>name==='review-test.mp4'?'mock-original':join(root,name),
      hash:async(file:string)=>file==='mock-original'?first.source.hash:createHash('sha256').update(await readFile(file)).digest('hex'),
      frame:async()=> 'YQ=='};
    const producer=await reviewClipMentorCopy(first,{...io,run:async(prompt,frames)=>{
      producerCalls++;
      assert(frames.some(frame=>frame.phase==='original'));
      assert(frames.some(frame=>frame.unit_id==='existing_partner'&&frame.asset_id===partnerImage.asset_id));
      assert(prompt.includes('原商品图自带的印字是固定素材，只核商品辨识与构图'));
      assert(prompt.includes('新增的口播、字幕、短标及 Storyboard 自写内容仍须核实'));
      return {...teachingAnswer(),delivery_checks:[answer(opening),answer(existing)]};
    }});
    assert.equal(producer.receipt.verdict,'pass');
    const reviewSource={...base.clipMentorAnalysis!.source,fps:first.source.fps,duration_seconds:first.source.duration,sourceContentHash:first.source.hash};
    const former={receipt:producer.receipt,visual:undefined,briefing,source:reviewSource,sourceSrc:first.source.src};
    const follower={...io,sharedBodyReview:async()=>former,
      run:async(prompt:string,frames:ReviewFrame[])=>{
        endingCalls++;
        assert(!prompt.includes('CURRENT_PLAN_CONTENT')&&!prompt.includes('existing_partner')&&prompt.includes('confirmedGroups'));
        assert(!prompt.includes('read_review_frames'));
        assert(prompt.includes('固定新建联片尾只审新增口播、同文字幕、短标'));
        assert(!prompt.includes('新建联同一屏必须认得商品')&&!prompt.includes('必须看给定素材图片及裁切'));
        assert.deepEqual(frames,[],'the intact poster is bound by bytes and does not enter the copy judgment');
        return {delivery_checks:[{...answer(following),ending_picture:undefined}]};
    }};
    const next=second(),completed=await reviewClipMentorCopy(next,follower);
    assert.equal(completed.receipt.verdict,'pass');
    assert.equal(completed.receipt.shared_body_review?.reviewer_run_id,producer.receipt.reviewer_run_id);
    assert.deepEqual(completed.receipt.units,producer.receipt.units);
    assert.deepEqual(completed.receipt.delivery_checks,[answer(opening),{...answer(following),ending_picture:undefined}]);
    assert.equal((await reviewClipMentorCopy(next,follower,undefined,true)).cached,true);
    assert.equal(producerCalls,1);assert.equal(endingCalls,1);
    const unauthorized=second();
    const claim='Produk ini buang toksin.';
    unauthorized.packet.delivery_sections[1].line={...following.line,narration_ms:claim,caption_lines:[claim]};
    const rejectedEnding=await reviewClipMentorCopy(unauthorized,{...follower,run:async(prompt,frames)=>{
      assert(prompt.includes(claim));assert.deepEqual(frames,[]);
      return {delivery_checks:[{...answer(following),verdict:'needs_revision',claims_supported:'contradicted',
        reason:'Unsupported authored claim: '+claim,ending_picture:undefined}]};
    }});
    assert.equal(rejectedEnding.receipt.verdict,'needs_revision','a valid shared body cannot clear an unsupported statement');
    await assert.rejects(reviewClipMentorCopy(second(),{...follower,hash:async(file)=>
      file.endsWith('recruit.png')?'f'.repeat(64):io.hash(file),run:async()=>{assert.fail('poster bytes must be checked before dispatch');}}),/frames_unavailable/);
    const explicitPoster:BoundVisualCriteria={digest:'b'.repeat(64),entries:[{
      criterion:{id:'poster-fit',sectionId:'new_contact',layout:'recruitment_card',pictureStage:'完整招商卡',
        quote:'完整保留原海报',question:'画面是否完整保留原海报？',reference:{assetId:recruitImage.asset_id,fileName:'recruit.png',seconds:0}},
      src:recruitImage.src,sha:recruitImage.sha256,
    }]};
    const clipped=await reviewClipMentorCopy(second(),{...follower,requirements:undefined,visualCriteria:async()=>explicitPoster,
      run:async(prompt,frames)=>{
        assert(prompt.includes('完整保留原海报'));
        assert(frames.some(frame=>frame.unit_id==='new_contact'&&frame.delivery_view==='planned_composition'));
        return {...teachingAnswer(),delivery_checks:[answer(opening),{...answer(following),ending_picture:undefined}],
          visual_criteria_checks:[{id:'poster-fit',picture_stage:'完整招商卡',answer:'no',observation:'Explicit visual criterion failed.'}]};
      }});
    assert.equal(clipped.receipt.verdict,'needs_revision','an explicit picture obligation remains reviewable separately');
    await assert.rejects(reviewClipMentorCopy(second(),{...follower,run:async()=>({delivery_checks:[answer(opening),answer(following)]})}),/response_scope_invalid/);
    const changedBody=second();
    changedBody.packet.units[0].lines[0].meaning_zh='Changed candidate body.';
    const checked=await reviewClipMentorCopy(changedBody,{...follower,run:async(prompt,frames)=>{
      assert(prompt.includes('Changed candidate body.')&&frames.some(frame=>frame.phase==='original'));
      assert(!prompt.includes('新建联同一屏必须认得商品'));
      return {...teachingAnswer(),delivery_checks:[answer(opening),answer(following)]};
    }});
    assert.equal(checked.receipt.shared_body_review,undefined);
    const unsupported=second(),unsupportedLine='Serbuk sudah disapu di bawah mata.';
    const oldLine=unsupported.packet.units[0].lines[0];
    oldLine.narration_ms=unsupportedLine;oldLine.caption_lines=[unsupportedLine];
    const rejected=await reviewClipMentorCopy(unsupported,{...follower,run:async(prompt,frames)=>{
      assert(prompt.includes(unsupportedLine)&&frames.some(frame=>frame.phase==='original'));
      const raw=teachingAnswer();
      return {...raw,copy_units:raw.copy_units.map(unit=>({...unit,verdict:'needs_revision',findings:[
        {severity:'blocking',line_id:oldLine.line_id,channel:'narration',quote:unsupportedLine,reason:'Brush position does not establish that the powder was applied.'},
      ]})),delivery_checks:[answer(opening),answer(following)]};
    }});
    assert.notEqual(rejected.receipt.verdict,'pass','changed copy cannot borrow approval of an unsupported application claim');

    const unknown=second();
    unknown.packet.units[0].points[0].question='New scope';
    await assert.rejects(reviewClipMentorCopy(unknown,follower),/production_confirmed_groups_changed/);
    let forbidden=0;
    await assert.rejects(reviewClipMentorCopy(second(),{...follower,
      requirements:async()=>{throw Error('production_confirmed_groups_missing');},
      run:async()=>{forbidden++;throw Error('must not dispatch');}}),/production_confirmed_groups_missing/);
    assert.equal(forbidden,0);
    await assert.rejects(reviewClipMentorCopy(second(),{...follower,
      hash:async(file:string)=>file===join(root,'opening.png')?'f'.repeat(64):io.hash(file),
      run:async()=>{forbidden++;throw Error('must not dispatch');}}),/source_unavailable_or_changed/);
    assert.equal(forbidden,0,'a replaced shared opening cannot inherit an old review');

    console.log('Shared review: one body, independently observed endings, changed body rechecked, missing scope never dispatched.');
  }
  const withSelections=teachingAnswer();
  const selectedReceipt={...withSelections,reference_protocol:'selection-v1',
    cases:withSelections.cases.map(entry=>({...entry,units:entry.units.map(unit=>({...unit,
      points:unit.points.map(point=>({...point,quotes:point.quotes.map(({text:_,...pick})=>pick)})),
    }))})),
    copy_units:withSelections.copy_units.map(unit=>({...unit,group_checks:{...unit.group_checks,L1:{...unit.group_checks.L1,
      evidence:[{kind:'copy',line_id:line.line_id,channel:'narration'}]}}}))};
  const selectedReceiptRequest={...teachingRequest,operationId:randomUUID()};
  const hydrated=await reviewClipMentorCopy(selectedReceiptRequest,{...teachingDeps,run:async()=>selectedReceipt});
  assert.equal(hydrated.receipt.verdict,'pass');
  const wrongUnit=structuredClone(selectedReceipt);
  wrongUnit.copy_units[0].group_checks.L1.evidence[0].line_id='different-unit-line';
  assert.throws(()=>selectedCopyReviewReferences(wrongUnit,teachingRequest.packet),/current_unit_narration/);
  const multiCard=structuredClone(teachingRequest.packet);
  multiCard.units[0].lines[0].caption_lines=['First card.','Second card.'];
  multiCard.units[0].lines[0].labels=['02'];
  const claimPicks=[{line_id:line.line_id,channel:'caption',caption_index:1},{line_id:line.line_id,channel:'label',label_index:0}];
  const rawPicks=structuredClone(selectedReceipt) as any;
  rawPicks.copy_units[0].group_checks.source_relations[0].claim_impact={claims:claimPicks};
  const normalized=selectedCopyReviewReferences(rawPicks,multiCard) as any;
  assert.deepEqual(normalized.copy_units[0].group_checks.source_relations[0].claim_impact.claims,[
    {line_id:line.line_id,channel:'caption',quote:'Second card.'},{line_id:line.line_id,channel:'label',quote:'02'},
  ]);
  assert.equal(normalized.reference_protocol,undefined,'a canonical receipt is not parsed as a selection again');
  delete rawPicks.copy_units[0].group_checks.source_relations[0].claim_impact.claims[0].caption_index;
  assert.throws(()=>selectedCopyReviewReferences(rawPicks,multiCard),/caption_index/);
  const noCitation=structuredClone(selectedReceipt) as any;
  const noCitationPacket=structuredClone(teachingRequest.packet);
  noCitationPacket.units[0].points[0].teaching_basis={evidence_ids:[noCitationPacket.source_evidence[0].evidence_id]} as any;
  noCitation.cases[0].units[0].points[0].source_support='uncertain';
  assert.equal((selectedCopyReviewReferences(noCitation,noCitationPacket) as any).cases[0].units[0].points[0].source_quote,undefined);
  assert.equal((await reviewClipMentorCopy(teachingRequest,teachingDeps)).receipt.verdict,rawTeaching.receipt.verdict);
  assert.equal(teachingRequests,1,'reopening the original review does not ask an independent reviewer again');
  {
    // Preserve the earlier prompt bytes for an interrupted old operation. An
    // authenticated old response should settle without starting a new review.
    const operationId=teachingRequest.operationId;
    const completed=JSON.parse(await readFile(join(root,operationId+'.json'),'utf8'));
    const legacyPrompt=currentPrompt.replace(/教学目标（[^\n]+\n/u,'').replace(/\n核对具体拍摄决定：[^\n]+\n/u,'');
    assert.notEqual(legacyPrompt,currentPrompt);
    const promptSha=createHash('sha256').update(legacyPrompt).digest('hex');
    const directory=join(root,'archived-before-teaching-purpose');
    const identity={fingerprint:completed.fingerprint,prompt_sha256:promptSha,inspection:rawTeaching.inspection};
    await externalCall({directory,kind:'review',purpose:'independent-copy-review-v1',requestId:operationId,identity,
     execute:async()=>({version:'copy-review-response-v1',...identity,raw_review:completed.raw_review})});
    const ledgerPath=join(directory,operationId+'.json');
    const reserved={fingerprint:identity.fingerprint,status:'reserved',requests_attempted:1,source_hash:teachingRequest.source.hash,
     prompt_sha256:promptSha,review_contract:completed.review_contract,image_inspection:identity.inspection};
    const archivedDeps={...teachingDeps,directory,run:async()=>{throw Error('historical review attempted a new dispatch');}};
    const bytes=JSON.stringify(reserved);
    await writeFile(ledgerPath,bytes);
    const recovered=await reviewClipMentorCopy(teachingRequest,archivedDeps,undefined,true);
    assert.equal(recovered.receipt.verdict,'pass');
    assert.equal(recovered.cached,true);
    assert.equal(await readFile(ledgerPath,'utf8'),bytes);
    await writeFile(ledgerPath,JSON.stringify({...reserved,prompt_sha256:'f'.repeat(64)}));
    await assert.rejects(reviewClipMentorCopy(teachingRequest,archivedDeps,undefined,true),/legacy_failure_details_missing/);
  }
  const newerTeachingBrief={...teachingBrief,feedback:'补写薄涂怎样回应怕显色太深。'};
  const reviewed=structuredClone(base);
  reviewed.clipMentorAnalysis!.production_copy_review=rawTeaching.receipt;
  assert.equal((await checkCopyProduction(reviewed,'clipmentor',undefined,undefined,false,await handoffDigest(teachingBrief))).allowed,true);
  assert.equal((await checkCopyProduction(reviewed,'clipmentor',undefined,undefined,false,await handoffDigest(newerTeachingBrief))).code,
    'copy_teaching_brief_review_stale');
  currentTeachingBrief=newerTeachingBrief;
  const changedRequirements=(attempts:number)=>(e:unknown)=>e instanceof CopyReviewError
    &&e.diagnostic.code==='review_requirements_changed'&&e.diagnostic.requestsAttempted===attempts;
  await assert.rejects(reviewClipMentorCopy(teachingRequest,teachingDeps),changedRequirements(1),
    'same pictures and bookends cannot revive a pass for a different teaching brief');
  assert.deepEqual(await reviewClipMentorCopy(teachingRequest,teachingDeps,undefined,true),{...rawTeaching,cached:true});
  assert.equal(teachingRequests,1);
  const racingRequest=await request();
  currentTeachingBrief=teachingBrief;
  await assert.rejects(reviewClipMentorCopy(racingRequest,{...teachingDeps,async frame(){
    currentTeachingBrief=newerTeachingBrief;
    return 'aGVsbG8=';
  }}),changedRequirements(0),'a change before sending must cost zero calls');
  assert.equal(teachingRequests,1);
  const submittedRequest=await request();
  currentTeachingBrief=teachingBrief;
  const submittedDeps={...teachingDeps,async run(){teachingRequests++;currentTeachingBrief=newerTeachingBrief;return teachingAnswer();}};
  await assert.rejects(reviewClipMentorCopy(submittedRequest,submittedDeps),changedRequirements(1),'a late answer must remain history');
  assert.equal((await reviewClipMentorCopy(submittedRequest,submittedDeps,undefined,true)).receipt.verdict,'pass');
  assert.equal(teachingRequests,2);
  const diagnosticEnvelope = { error: 'Offline saved failure', operationId: contract171.request.operationId,
    diagnostic: contract171.diagnostic, requestsAttempted: 1, production_approved: false };
  assert.deepEqual(structuredToolFailure({ ...diagnosticEnvelope, raw_review: 'must-not-reach-author', private_path: '/private' }), diagnosticEnvelope,
    'only closed failure metadata may cross the rejected-promise bridge');
  for (const bad of [
    { ...diagnosticEnvelope, operationId: randomUUID() },
    { ...diagnosticEnvelope, requestsAttempted: 0 },
    { ...diagnosticEnvelope, ok: true },
    { ...diagnosticEnvelope, diagnostic: { ...contract171.diagnostic, private_path: '/private' } },
    { ...diagnosticEnvelope, diagnostic: { ...contract171.diagnostic, retryable: true } },
  ]) assert.equal(structuredToolFailure(bad), undefined, 'invalid or successful envelopes must not acquire trusted failure metadata');
  assert.equal(policyForTool('request_clipmentor_copy_review').effect, 'irreversible_external');
  assert(isExternalDraftTool('request_clipmentor_copy_review'));
  const noTaskScope = structuredClone(base);
  delete noTaskScope.clipMentorAnalysis!.source_breakdown!.review_scope;
  const missingScope = await request(); missingScope.packet = await copyTeachingPacketFromDoc(noTaskScope);
  await assert.rejects(reviewClipMentorCopy(missingScope, deps), (e: unknown) => e instanceof CopyReviewError
    && e.diagnostic.code === 'source_review_scope_missing' && e.diagnostic.requestsAttempted === 0);
  assert.equal(calls, 0, 'missing task scope fails locally before a paid turn');
  const absentContext = await request();delete absentContext.packet.units[0].source_context;
  await assert.rejects(reviewClipMentorCopy(absentContext, {...deps,resolve:()=>{throw Error('preflight must not run');}}),
    (e:unknown)=>e instanceof CopyReviewError&&e.diagnostic.code==='source_review_scope_missing'&&e.diagnostic.requestsAttempted===0);
  assert.equal(calls,0);

  const first = await request();
  const pass = await reviewClipMentorCopy(first, deps);
  assert.equal(pass.receipt.verdict, 'pass'); assert.equal(calls, 1);
  assert.deepEqual(pass.receipt.units[0].group_checks, goodRaw().copy_units[0].group_checks);
  for(const selection of [false,true]){
    const req = await request(), raw = selection?structuredClone(selectedReceipt):goodRaw();
    const relation = {...raw.copy_units[0].group_checks.source_relations[0],assessment:'uncertain',
      relation:'Unresolved extra source detail',reason:'The current statement does not assert that detail; its visible relation remains covered.'};
    raw.copy_units[0].group_checks.source_relations.push(relation);
    let modelCalls=0;
    const localDeps={...deps,frame:async()=>Buffer.from('offline-fixture').toString('base64'),run:async()=>{modelCalls++;return raw;}};
    const original=await reviewClipMentorCopy(req,localDeps);
    assert.equal(original.receipt.verdict,'insufficient_evidence');
    const ledgerPath=join(root,req.operationId+'.json'),bytes=await readFile(ledgerPath,'utf8');
    const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
    const annotation={originalLedgerSha256:hash(bytes),actor:'authorized-operator-fixture',scopes:[{
      unit_id:raw.copy_units[0].unit_id,relation_index:1,relation_sha256:hash(JSON.stringify(relation)),
      reviewer_reason_quote:relation.reason,claim_impact:{status:'does_not_affect_current_claim',unknown_detail:'Extra source detail',
        reason:'Only the covered visible relation is asserted in the exact checked sentence.',
        claims:[{line_id:req.packet.units[0].lines[0].line_id,channel:'narration',quote:req.packet.units[0].lines[0].narration_ms}]}}]};
    const noCalls={...localDeps,run:async()=>{throw Error('offline revalidation must not call a provider');}};
    await assert.rejects(revalidateStoredCopyReview(req,noCalls,{...annotation,originalLedgerSha256:'0'.repeat(64)}),/binding_invalid/);
    await assert.rejects(revalidateStoredCopyReview({...req,projectId:'unbound-project'},noCalls,annotation),/original_unavailable/);
    const badQuote=structuredClone(annotation);badQuote.scopes[0].reviewer_reason_quote='invented reviewer approval';
    await assert.rejects(revalidateStoredCopyReview(req,noCalls,badQuote),/scope_invalid/);
    const resolved=await revalidateStoredCopyReview(req,noCalls,annotation);
    assert.equal(resolved.receipt.verdict,'pass');assert.equal(modelCalls,1);
    assert.equal(await readFile(ledgerPath,'utf8'),bytes,'raw response and original failed receipt are immutable');
    assert.deepEqual((await reviewClipMentorCopy(req,noCalls,undefined,true)).receipt,original.receipt,'original read remains the original verdict');
    assert.deepEqual(await revalidateStoredCopyReview(req,noCalls,annotation),resolved,'same offline annotation is idempotent, not a new operation');
    const overwrite=structuredClone(annotation);overwrite.scopes[0].claim_impact.reason+=' changed';
    await assert.rejects(revalidateStoredCopyReview(req,noCalls,overwrite),/already_recorded/);
    const projectedDoc=structuredClone(base);projectedDoc.clipMentorAnalysis!.production_copy_review=resolved.receipt;
    assert.equal((await checkCopyProduction(projectedDoc,'clipmentor')).allowed,true);
    projectedDoc.clipMentorAnalysis!.revision++;
    assert.equal((await checkCopyProduction(projectedDoc,'clipmentor')).allowed,false,'changed copy cannot reuse offline scope projection');
    const revalidatedPath=join(root,req.operationId+'.revalidated-source-impact-v1.json');
    const corrupt=JSON.parse(await readFile(revalidatedPath,'utf8'));
    corrupt.result.receipt.verdict='needs_revision';
    await writeFile(revalidatedPath,JSON.stringify(corrupt));
    await assert.rejects(revalidateStoredCopyReview(req,noCalls,annotation),/revalidation_record_invalid/);
  }
  const oldRequest=await request();delete oldRequest.packet.units[0].source_context;
  const oldResult=structuredClone(pass);oldResult.operationId=oldRequest.operationId;
  delete oldResult.receipt.teaching_review!.packet.units[0].source_context;
  delete oldResult.receipt.units[0].group_checks!.source_relations;
  const oldFingerprint=createHash('sha256').update('isolated-codex-copy-and-picture-v1'+JSON.stringify(oldRequest)).digest('hex');
  await writeFile(join(root,oldRequest.operationId+'.json'),JSON.stringify({fingerprint:oldFingerprint,status:'completed',requests_attempted:1,result:oldResult}));
  const oldRead=await reviewClipMentorCopy(oldRequest,{...deps,resolve:()=>{throw Error('history must not preflight');},run:async()=>{throw Error('history must not rerun');}},undefined,true);
  assert.deepEqual(oldRead,{...oldResult,cached:true},'consumed legacy receipt remains readable without restamping task scope');
  assert.equal(pass.inspection.continuous_viewing, false); assert.equal(pass.inspection.listening, false);
  assert.equal(pass.inspection.input_policy, 'independent_current_subject_v1');
  assert.equal(JSON.parse(await readFile(join(root, first.operationId + '.json'), 'utf8')).input_policy, pass.inspection.input_policy);
  assert.deepEqual(await reviewClipMentorCopy(first, deps), { ...pass, cached: true });
  assert.equal(calls, 1); assert.equal(extracted, 6, 'completed replay does not repeat extraction or model turn');
  const contextFrames=await request();contextFrames.packet.units[0].source_context!.source_ranges=[[0,100]];
  await reviewClipMentorCopy(contextFrames,{...deps,run:async(prompt,frames)=>{
    assert(prompt.includes('context相位是全任务背景'));
    assert(frames.some(f=>f.phase==='context'&&f.source_seconds===0));
    assert(frames.filter(f=>f.phase==='original').every(f=>f.source_seconds>=59.4&&f.source_seconds<62.2),'background never proves original playback');
    assert.equal(frames.filter(f=>f.phase==='context').length,3);return goodRaw();
  }});

  // The real r171 response returned a list of visible stage cues, not a scalar.
  // Replay the frozen evidence in a temporary ledger only; do not amend its old failure.
  const savedRequest = structuredClone(contract171.request) as CopyReviewRequest;
  for (const u of savedRequest.packet.units) u.source_context = {scope:'frozen_task_scope',source_ranges:[[0,savedRequest.source.duration]],
    evidence_ids:savedRequest.packet.source_evidence.filter(e=>e.time_seconds?.length).map(e=>e.evidence_id),speech:'unavailable'};
  let savedRuns = 0;
  const savedDeps: CopyReviewDependencies = { ...deps, resolve: () => 'offline-source',
    hash: async () => savedRequest.source.hash,
    run: async () => { savedRuns++; return structuredClone(contract171.raw_review); } };
  const saved = await reviewClipMentorCopy(savedRequest, savedDeps);
  assert.equal(saved.receipt.verdict, 'insufficient_evidence');
  assert.equal(saved.receipt.units[0].verdict, 'insufficient_evidence', 'raw old L1 pass is retained, but does not answer the new source relationship check');
  assert.equal(saved.receipt.units[1].group_checks!.L2.verdict, 'insufficient_evidence');
  assert.deepEqual(saved.receipt.units.map(u => u.group_checks), contract171.raw_review.copy_units.map(u => u.group_checks),
    'preserve both cue lists and original reviewer opinions without text coercion');
  const savedLedger = JSON.parse(await readFile(join(root, savedRequest.operationId + '.json'), 'utf8'));
  assert.deepEqual(savedLedger.raw_review, contract171.raw_review);
  assert.deepEqual(await reviewClipMentorCopy(savedRequest, savedDeps), { ...saved, cached: true });
  assert.equal(savedRuns, 1, 'offline cache readback must not rerun even the fake reviewer');
  for (const cues of ['', ' ', [], [''], ['valid', 3], [['nested']], null, {}, 2, true]) {
    const raw = structuredClone(contract171.raw_review);
    (raw.copy_units[0].group_checks.L2 as Record<string, unknown>).stage_cues = cues;
    await assert.rejects(reviewClipMentorCopy({ ...savedRequest, operationId: randomUUID() },
      { ...savedDeps, run: async () => raw }), (e: unknown) => e instanceof CopyReviewError && e.diagnostic.code === 'response_receipt_invalid',
    'only a nonempty string or a nonempty list of nonblank strings is a valid cue description');
  }
  await assert.rejects(reviewClipMentorCopy({ ...first, projectId: 'different' }, deps)); assert.equal(calls, 1);
  await assert.rejects(reviewClipMentorCopy({ ...first, verdict: 'pass' }, deps));
  await assert.rejects(reviewClipMentorCopy({ ...first, mode: 'collaborative', context: { knownIssues: ['Expected answer'] } }, deps));
  await assert.rejects(reviewClipMentorCopy({ ...first, maxRequests: 2 }, deps)); assert.equal(calls, 1);
  // Known container names do not allow untyped arrays/strings to carry reviewer instructions.
  for (const malformed of [
    { phases: ['AUTHOR_ARRAY_HISTORY'] },
    { phases: [null] },
    { viewer_stage_cues: ['AUTHOR_ARRAY_SELF_EVAL'] },
    { viewer_stage_cues: { original: 'AUTHOR_OBJECT_REPLACED' } },
  ]) {
    const invalidShape = await request();
    Object.assign(invalidShape.packet.units[0].picture_plan!.execution_plan!.content, malformed);
    const beforeCalls = calls, beforeExtract = extracted;
    await assert.rejects(reviewClipMentorCopy(invalidShape, deps), /picture_plan_shape_invalid/);
    assert.equal(calls, beforeCalls, 'invalid structure must fail before the reviewer is invoked');
    assert.equal(extracted, beforeExtract, 'invalid structure must fail before frame extraction');
  }
  const objectComposition = await request();
  objectComposition.packet.units[0].picture_plan!.execution_plan!.content.composition = {
    canvas: '720x1280; 320px subtitle space', detail: 'same-frame common hand area; no cross-time hand stitching',
    check: 'AUTHOR_APPROVAL_MUST_NOT_LEAK' };
  let layoutSeen = false;
  await reviewClipMentorCopy(objectComposition, { ...deps, run: async (prompt) => {
    assert(prompt.includes('720x1280; 320px subtitle space'));
    assert(prompt.includes('same-frame common hand area; no cross-time hand stitching'));
    assert(!prompt.includes('AUTHOR_APPROVAL_MUST_NOT_LEAK'));
    layoutSeen = true; return goodRaw();
  } });
  assert(layoutSeen, 'the actual service prompt must retain object-form operational composition');
  {
    const linked = structuredClone(base), analysis = linked.clipMentorAnalysis!;
    const original = 'She brings the product near her nose during the demonstration.';
    Object.assign(analysis.evidence[0], {kind:'visible_action', text:original, call_status:'succeeded'});
    analysis.source_breakdown!.points[0].teaching_basis = {
      selling_point:'Scent as part of the usage experience', evidence_ids:['F1'], method:'Near-nose gesture',
      connection:'Makes scent part of what a buyer can consider', must_capture:'Close gesture',
      claim_limit:'Scent quality unknown', exemplar:'complete-demo', difference:'AUTHOR_COMPARISON_MUST_NOT_LEAK',
    };
    const subject = await copyReviewSubject(linked);
    const input = {...await request(),subject:{revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))},
      packet:await copyTeachingPacketFromDoc(linked)};
    for(const quote of [undefined,'unrelated shot',original]){
      const req={...input,operationId:randomUUID()};
      const raw=goodRaw();
      if(quote)Object.assign(raw.cases[0].units[0].points[0],{source_quote:{evidence_id:'F1',quote}});
      let submissions=0;
      const local={...deps,async run(prompt:string){
        submissions++;
        assert(prompt.includes('Makes scent part of what a buyer can consider'));
        assert(!prompt.includes('AUTHOR_COMPARISON_MUST_NOT_LEAK'));
        return raw;
      }};
      const result=await reviewClipMentorCopy(req,local);
      assert.equal(result.receipt.verdict,quote===original?'pass':'insufficient_evidence');
      const current=structuredClone(linked);
      current.clipMentorAnalysis!.production_copy_review=result.receipt;
      assert.equal((await checkCopyProduction(current,'clipmentor')).allowed,quote===original);
      assert.deepEqual(await reviewClipMentorCopy(req,local),{...result,cached:true});
      assert.equal(submissions,1);
    }
  }
  for (const change of ['missing', 'L1_revision', 'L2_unknown'] as const) {
    const req = await request();
    const raw: any = goodRaw();
    if (change === 'missing') delete raw.copy_units[0].group_checks;
    if (change === 'L1_revision') raw.copy_units[0].group_checks.L1.verdict = 'needs_revision';
    if (change === 'L2_unknown') raw.copy_units[0].group_checks.L2.verdict = 'insufficient_evidence';
    let attempts = 0;
    const result = await reviewClipMentorCopy(req, { ...deps, run: async () => { attempts++; return raw; } });
    assert.equal(result.receipt.verdict, change === 'L1_revision' ? 'needs_revision' : 'insufficient_evidence');
    const ledger = JSON.parse(await readFile(join(root, req.operationId + '.json'), 'utf8'));
    assert.deepEqual(ledger.raw_review, raw, 'save the independent result, including missing or unresolved group answers');
    assert.deepEqual(ledger.result.receipt, result.receipt);
    const draft = makeDraft(structuredClone(base));
    const ctx: AgentContext = { ...draft, getCreativeMode: () => 'clipmentor', getProjectId: () => 'test-project',
      getAgentRunId: () => 'host-author-run', templates: [], audio: [] };
    globalThis.fetch = (async () => Response.json(result)) as typeof fetch;
    const tool = await executeTool('request_clipmentor_copy_review', { operationId: req.operationId, maxRequests: 1, expectedRevision: 1 }, ctx) as any;
    assert(tool.ok && !tool.production_gate.allowed, 'the normal review tool must persist a failed group review without releasing production');
    const read = await executeTool('read_clipmentor_analysis', { view: 'copy_review' }, ctx) as any;
    assert.equal(read.analysis.copy_review.receipt.verdict, result.receipt.verdict);
    assert.deepEqual(read.analysis.copy_review.receipt.units[0].group_checks, result.receipt.units[0].group_checks);
    assert.equal(read.production_gate.code, 'copy_group_review_not_passed');
    assert.deepEqual(draft.getDoc().assets, base.assets);
    assert.deepEqual(draft.getDoc().timelines, base.timelines);
    assert.deepEqual(await reviewClipMentorCopy(req, deps), { ...result, cached: true });
    assert.equal(attempts, 1, 'saved negative/unknown rereads never retry the model');
  }
  // Source reconstruction can discover a gap outside selected point IDs. Keep raw
  // opinions, bind the result, and recover it through the actual Agent read entry.
  for (const [kind, expected] of [['missing', 'insufficient_evidence'], ['material_gap', 'needs_revision'],
    ['uncertain', 'insufficient_evidence'], ['optional_depth', 'pass'], ['covered_without_landing', 'insufficient_evidence'], ['covered', 'pass']] as const) {
    const req = await request(), raw = goodRaw();
    if (kind === 'missing') delete (raw.copy_units[0].group_checks as Record<string, unknown>).source_relations;
    else if (kind === 'optional_depth' || kind === 'covered_without_landing') {
      raw.copy_units[0].group_checks.source_relations.push({
        relation: 'Another source relation discussed elsewhere', evidence_ids: ['F1'], point_ids: [], line_ids: [],
        assessment: kind === 'optional_depth' ? 'optional_depth' : 'covered',
        reason: 'This relation has no teaching landing in this group',
      });
    } else raw.copy_units[0].group_checks.source_relations[0].assessment = kind;
    let attempts = 0;
    const result = await reviewClipMentorCopy(req, { ...deps, run: async () => { attempts++; return raw; } });
    assert.equal(result.receipt.verdict, expected);
    const ledger = JSON.parse(await readFile(join(root, req.operationId + '.json'), 'utf8'));
    assert.deepEqual(ledger.raw_review, raw, 'original opinion remains untouched');
    const draft = makeDraft(structuredClone(base));
    const ctx: AgentContext = { ...draft, getCreativeMode: () => 'clipmentor', getProjectId: () => 'test-project',
      getAgentRunId: () => 'host-author-run', templates: [], audio: [] };
    globalThis.fetch = (async () => Response.json(result)) as typeof fetch;
    const tool = await executeTool('request_clipmentor_copy_review', { operationId: req.operationId, maxRequests: 1, expectedRevision: 1 }, ctx) as any;
    assert(tool.ok);
    assert.equal(tool.production_gate.allowed, expected === 'pass');
    const read = await executeTool('read_clipmentor_analysis', { view: 'copy_review' }, ctx) as any;
    assert.equal(read.analysis.copy_review.receipt.verdict, expected);
    assert.deepEqual(read.analysis.copy_review.receipt.units[0].group_checks, result.receipt.units[0].group_checks);
    const frozen = await executeTool('read_clipmentor_analysis', { view: 'copy_review', reviewPart: 'packet', unitId: 'U1' }, ctx) as any;
    for (const id of frozen.analysis.copy_review.packet.units[0].source_context.evidence_ids)
      assert(frozen.analysis.copy_review.packet.source_evidence.some((e: any) => e.evidence_id === id), 'raw source context survives the Agent read path');
    assert.deepEqual(draft.getDoc().assets, base.assets); assert.deepEqual(draft.getDoc().timelines, base.timelines);
    assert.deepEqual(await reviewClipMentorCopy(req, deps), { ...result, cached: true });
    assert.equal(attempts, 1, 'readback consumes no additional reviewer request');
  }
  globalThis.fetch = nativeFetch;
  for (const [severity, expected, reason] of [
    ['suggestion', 'pass', 'Synthetic optional improvement: already clear and accurate; could sound more direct'],
    ['blocking', 'needs_revision', 'Synthetic required fix: a necessary filming condition is missing'],
    ['unknown', 'insufficient_evidence', 'Synthetic unresolved evidence affecting the current claim'],
  ] as const) {
    const classified = await reviewClipMentorCopy(await request(), { ...deps, run: async () => {
      const raw = goodRaw();
      (raw.copy_units[0].findings as unknown[]).push({ severity, quote: line.narration_ms, reason });
      return raw;
    } });
    assert.equal(classified.receipt.verdict, expected, 'keep optional improvements, required fixes and unresolved evidence distinct');
  }
  for (const severity of ['blocking', 'suggestion', 'unknown'] as const) {
    const req = await request();
    const raw = goodRaw();
    raw.copy_units[0].verdict = severity === 'blocking' ? 'needs_revision' : 'pass';
    (raw.copy_units[0].findings as unknown[]).push({ severity, quote: 'THIS QUOTE IS NOT IN THE CURRENT COPY', reason: 'Synthetic unmatched finding' });
    let attempts = 0;
    const unmatchedDeps = { ...deps, run: async () => { attempts++; return raw; } };
    const checked = await reviewClipMentorCopy(req, unmatchedDeps);
    assert.equal(checked.receipt.verdict, 'insufficient_evidence', 'an invented quote cannot establish a copy defect or a pass');
    assert.deepEqual(checked.receipt.units[0].findings, raw.copy_units[0].findings, 'preserve the raw finding, do not rewrite it');
    const saved = JSON.parse(await readFile(join(root, `${req.operationId}.json`), 'utf8'));
    assert.deepEqual(saved.raw_review, raw);
    assert.equal(saved.requests_attempted, 1);
    assert.deepEqual(await reviewClipMentorCopy(req, unmatchedDeps), { ...checked, cached: true });
    assert.equal(attempts, 1, 'invalid evidence does not authorize another model attempt');
  }
  for (const target of ['necessity', 'naturalness', 'source_support', 'unit_verdict', 'severity', 'group_verdict', 'group_cue'] as const) {
    const malformed = goodRaw();
    if (target === 'necessity') Object.assign(malformed.copy_units[0].narration_checks[0], { necessity: ['redundant'] });
    if (target === 'naturalness') Object.assign(malformed.copy_units[0].narration_checks[0], { naturalness: ['awkward'] });
    if (target === 'source_support') Object.assign(malformed.cases[0].units[0].points[0], { source_support: ['contradicted'] });
    if (target === 'unit_verdict') Object.assign(malformed.copy_units[0], { verdict: ['needs_revision'] });
    if (target === 'severity') (malformed.copy_units[0].findings as unknown[]).push({ severity: ['blocking'], quote: 'test', reason: 'test' });
    if (target === 'group_verdict') Object.assign(malformed.copy_units[0].group_checks.L1, { verdict: ['pass'] });
    if (target === 'group_cue') Object.assign(malformed.copy_units[0].group_checks.L2, { stage_cues: null });
    let attempts = 0;
    try {
      const checked = await reviewClipMentorCopy(await request(), { ...deps, run: async () => { attempts++; return malformed; } });
      assert.notEqual(checked.receipt.verdict, 'pass', `malformed ${target} must never produce a pass receipt`);
    } catch (error) {
      // Rejection is safe; do not swallow an assertion that observed a fail-open result.
      if (error instanceof assert.AssertionError) throw error;
    }
    assert.equal(attempts, 1, 'invalid structured response has no automatic retry');
  }

  // A genuine visual-only packet is reviewed and persisted, not silently dropped or
  // assigned to an unrelated spoken line. All observations/judgments here are mocks.
  const visualDoc = structuredClone(base);
  const a = visualDoc.clipMentorAnalysis!;
  a.evidence.push({ evidence_id: 'V1', kind: 'source_frame', text: 'Synthetic visible gesture; not production evidence',
    status: 'historical_unknown', supporting_evidence_ids: [], source_ids: [], time_seconds: 84.8 });
  a.source_breakdown!.segments.push({ segment_id: 'S2', source_range_seconds: [84.4, 85.3], visible_evidence_ids: ['V1'],
    claim_evidence_ids: [], interpretation_evidence_ids: [], unknowns: [] });
  a.source_breakdown!.points.push({ point_id: 'P2', segment_ids: ['S2'], role: 'auxiliary', importance: 'must_explain',
    buying_concern: 'Synthetic supporting presentation', teaching_question: 'Synthetic group handoff task', filming_conditions: ['Visible gesture in the selected picture'] });
  a.source_breakdown!.units[0].original_segment_ids.push('S2');
  // Broad playback alone would sample 59.4/middle/89.96 and miss the short visual point.
  a.source_breakdown!.units[0].original_source_ranges = [[59.4, 90]];
  a.source_breakdown!.units[0].revisits.push({ from_segment_id: 'S2', to_segment_id: 'S1', reason: 'Synthetic registered explanation revisit' });
  a.source_breakdown!.units[0].coverage.push({ point_id: 'P2', treatment: 'visual_only', reason: 'AUTHOR_VISUAL_REASON_MUST_NOT_LEAK' });
  a.blueprint[0].point_ids.push('P2');
  const visualSubject = await copyReviewSubject(visualDoc);
  const visualRequest = { ...await request(), subject: { ...visualSubject,
    units: visualSubject.units.map(({ unit_id, candidate_id }) => ({ unit_id, candidate_id })) }, packet: await copyTeachingPacketFromDoc(visualDoc) };
  const bound = visualRequest.packet.units[0].points.find(p => p.point_id === 'P2')!.visual_evidence![0];
  const visualRaw = () => {
    const raw: any = goodRaw();
    raw.cases[0].units[0].points.push({ ...structuredClone(rawPoint), point_id: 'P2', quotes: [], basis: 'within_unit', connection: 'auxiliary_transition',
      visual_check: { evidence_refs: [{ segment_id: 'S2', phase: 'original', evidence_id: 'V1', source_range_seconds: [...bound.source_range_seconds] }],
        observed_relation: 'Synthetic selected gesture', sufficiency: 'sufficient', omission_loss: 'Synthetic complete group retains its teaching without separate gesture narration' } });
    return raw;
  };
  let visualRuns = 0;
  const visualDeps = { ...deps, run: async (prompt: string, frames: Parameters<CopyReviewDependencies['run']>[1]) => {
    visualRuns++;
    assert(prompt.includes('"treatment":"visual_only"') && prompt.includes('"evidence_ids":["V1"]'));
    assert(prompt.includes('visual_check') && !prompt.includes('AUTHOR_VISUAL_REASON'));
    assert(frames.some(f => f.phase === 'original' && f.source_seconds >= 84.4 && f.source_seconds < 85.3), 'the selected visual evidence must actually be sampled');
    return visualRaw();
  } };
  const visualPass = await reviewClipMentorCopy(visualRequest, visualDeps);
  assert.equal(visualRuns, 1);
  assert.equal(visualPass.receipt.verdict, 'pass');
  assert.equal(visualPass.receipt.teaching_review!.packet.units[0].points.length, 2);
  const selected = structuredClone(base);
  const selectedPlan = (selected.clipMentorAnalysis!.blueprint[0] as any).internal_review;
  selectedPlan.copy.lines[0].source_seconds = [60, 61.5];
  const phase = selectedPlan.picture_plan_test.phases[0];
  phase.source_seconds = [60, 61.5];
  phase.context_source_ranges = [
    { segment_id: 'S1', source_range_seconds: [60, 60 + 1 / 30], purpose: 'Exactly one source frame for the comparison' },
    { segment_id: 'S1', source_range_seconds: [60.7, 61.5], purpose: 'Narrow demonstration' },
  ];
  const selectedRequest = await request();
  selectedRequest.packet = await copyTeachingPacketFromDoc(selected);
  selectedRequest.subject.digest = (await copyReviewSubject(selected)).digest;
  const selectedResult = await reviewClipMentorCopy(selectedRequest, { ...deps, async run(_prompt, frames) {
    const original = frames.filter(f => f.phase === 'original').map(f => f.source_seconds);
    const explanation = frames.filter(f => f.phase === 'explanation').map(f => f.source_seconds);
    assert(!original.includes(60), 'the broad source samples would miss the selected still');
    assert.equal(explanation.filter(seconds => seconds === 60).length, 1);
    assert(explanation.includes(61.1), 'the narrow demonstration must also reach the reviewer');
    return goodRaw();
  } });
  assert.equal(selectedResult.receipt.verdict, 'pass');
  assert(visualPass.receipt.teaching_review!.packet.units[0].points[1].treatment_reason!.includes('AUTHOR_VISUAL_REASON'));
  assert.equal(visualPass.receipt.teaching_review!.review.units[0].points[1].quotes.length, 0);
  assert.deepEqual((await reviewClipMentorCopy(visualRequest, visualDeps)).receipt, visualPass.receipt);
  assert.equal(visualRuns, 1, 'rereading a successful visual review does not invoke a model again');
  const mockApproved = structuredClone(visualDoc); mockApproved.clipMentorAnalysis!.production_copy_review = visualPass.receipt;
  assert.equal((await checkCopyProduction(mockApproved, 'clipmentor')).allowed, true);
  for (const [change, expected] of [
    ['missing', 'insufficient_evidence'], ['unknown', 'insufficient_evidence'],
    ['wrong_evidence', 'insufficient_evidence'], ['wrong_range', 'insufficient_evidence'], ['needs_explanation', 'needs_revision'],
  ] as const) {
    const req = { ...structuredClone(visualRequest), operationId: randomUUID() };
    let emitted: ReturnType<typeof visualRaw>;
    const result = await reviewClipMentorCopy(req, { ...visualDeps, run: async () => {
      const raw = visualRaw(), p = raw.cases[0].units[0].points[1]; emitted = raw;
      if (change === 'missing') delete p.visual_check;
      if (change === 'unknown') p.visual_check.sufficiency = 'uncertain';
      if (change === 'wrong_evidence') p.visual_check.evidence_refs[0].evidence_id = 'F1';
      if (change === 'wrong_range') p.visual_check.evidence_refs[0].source_range_seconds = [59.4, 62.2];
      if (change === 'needs_explanation') p.visual_check.sufficiency = 'needs_explanation';
      return raw;
    } });
    assert.equal(result.receipt.verdict, expected);
    const saved = JSON.parse(await readFile(join(root, req.operationId + '.json'), 'utf8'));
    assert.deepEqual(saved.raw_review, emitted!, 'retain the exact negative/uncertain judgment, not a rewritten pass');
    const draft = makeDraft(structuredClone(visualDoc));
    const ctx: AgentContext = { ...draft, getCreativeMode: () => 'clipmentor', getProjectId: () => 'test-project',
      getAgentRunId: () => 'host-author-run', templates: [], audio: [] };
    globalThis.fetch = (async () => Response.json(result)) as typeof fetch;
    const tool = await executeTool('request_clipmentor_copy_review', { operationId: req.operationId, maxRequests: 1, expectedRevision: 1 }, ctx) as { ok: boolean; production_gate: { allowed: boolean } };
    assert(tool.ok && !tool.production_gate.allowed, 'an insufficient/negative visual receipt is saved but never released');
    const read = await executeTool('read_clipmentor_analysis', { view: 'copy_review' }, ctx) as any;
    assert.equal(read.analysis.copy_review.receipt.verdict, expected);
    assert.deepEqual(read.analysis.copy_review.teaching_review.units[0].points[1], result.receipt.teaching_review!.review.units[0].points[1]);
    assert.deepEqual(draft.getDoc().assets, visualDoc.assets); assert.deepEqual(draft.getDoc().timelines, visualDoc.timelines);
  }
  globalThis.fetch = nativeFetch;
  const missingVisualInput = structuredClone(visualRequest);
  missingVisualInput.operationId = randomUUID();
  missingVisualInput.packet.units[0].points[1].visual_evidence = [];
  const beforeVisualRun = visualRuns;
  await assert.rejects(reviewClipMentorCopy(missingVisualInput, visualDeps));
  assert.equal(visualRuns, beforeVisualRun, 'missing visual input evidence is rejected before review');

  mode = 'fail'; assert.equal((await reviewClipMentorCopy(await request(), deps)).receipt.verdict, 'needs_revision');
  mode = 'unknown'; assert.equal((await reviewClipMentorCopy(await request(), deps)).receipt.verdict, 'insufficient_evidence');
  for (const [necessity, naturalness, expected] of [['redundant', 'natural', 'needs_revision'], ['necessary', 'awkward', 'needs_revision'], ['uncertain', 'natural', 'insufficient_evidence']] as const) {
    const checked = await reviewClipMentorCopy(await request(), { ...deps, run: async () => {
      const raw = goodRaw(); Object.assign(raw.copy_units[0].narration_checks[0], { necessity, naturalness }); return raw;
    } });
    assert.equal(checked.receipt.verdict, expected, 'a top-level pass cannot waive the per-line judgment');
  }
  const unresolvedRelation = await reviewClipMentorCopy(await request(), {...deps,run:async()=>{
    const raw=goodRaw();
    (raw.copy_units[0].group_checks.source_relations as unknown[]).push({relation:'Synthetic unselected relationship remains unverified',evidence_ids:['F1'],point_ids:[],line_ids:[],assessment:'uncertain',reason:'No current line can be quoted for the unselected relationship',claim_impact:{status:'unresolved',unknown_detail:'Meaning of an unselected relation is unknown',reason:'Cannot establish whether it is a material omission',claims:[]}});
    return raw;
  }});
  assert.equal(unresolvedRelation.receipt.verdict,'insufficient_evidence','an unresolved source relation is a valid non-passing receipt, not a service failure');
  const omitted = await reviewClipMentorCopy(await request(), { ...deps, run: async () => {
    const raw = goodRaw(); raw.copy_units[0].narration_checks = []; return raw;
  } });
  assert.equal(omitted.receipt.verdict, 'insufficient_evidence');
  const pointBaselineBefore = JSON.stringify(base.clipMentorAnalysis!.source_breakdown!.points);
  const unresolvedNecessity = await reviewClipMentorCopy(await request(), { ...deps, run: async () => {
    const raw = goodRaw();
    raw.copy_units[0].narration_checks[0].necessity = 'uncertain';
    raw.copy_units[0].narration_checks[0].omission_loss = 'Synthetic unresolved deletion comparison; not a semantic oracle';
    return raw;
  } });
  assert.equal(unresolvedNecessity.receipt.verdict, 'insufficient_evidence', 'a supported point does not waive unresolved narration necessity');
  assert.equal(JSON.stringify(base.clipMentorAnalysis!.source_breakdown!.points), pointBaselineBefore, 'returning narration for planner response never deletes or downgrades a selected point');
  const persistedUnresolved = JSON.parse(await readFile(join(root, `${unresolvedNecessity.operationId}.json`), 'utf8'));
  assert.equal(persistedUnresolved.raw_review.copy_units[0].narration_checks[0].necessity, 'uncertain', 'stored review preserves the declared uncertainty');


  mode = 'copy_block'; assert.equal((await reviewClipMentorCopy(await request(), deps)).receipt.verdict, 'needs_revision', 'an aggregate pass cannot hide a blocking copy finding');
  mode = 'throw'; const failure = await request();
  await assert.rejects(reviewClipMentorCopy(failure, deps), (error: Error) => !error.message.includes(sensitive));
  const ledger = await readFile(join(root, `${failure.operationId}.json`), 'utf8');
  assert(!ledger.includes(sensitive)); assert.equal(JSON.parse(ledger).requests_attempted, 1);
  const consumed = calls;
  await assert.rejects(reviewClipMentorCopy(failure, deps)); assert.equal(calls, consumed, 'failed attempt never auto-replays');
  await assert.rejects(reviewClipMentorCopy(failure, { ...deps, hash: async () => { throw new Error('Source vanished after failure'); } }), (e: unknown) => e instanceof CopyReviewError && e.diagnostic.code === 'model_turn_failed' && e.diagnostic.requestsAttempted === 1);
  assert.equal(calls, consumed, 'source changes do not erase the historical consumed attempt or cause replay');
  mode = 'invalid';
  const invalidOutputRequest = await request();
  await assert.rejects(reviewClipMentorCopy(invalidOutputRequest, deps), (e: unknown) => e instanceof CopyReviewError && e.diagnostic.code === 'response_scope_invalid');
  const invalidOutput = JSON.parse(await readFile(join(root, `${invalidOutputRequest.operationId}.json`), 'utf8'));
  assert.deepEqual(invalidOutput.raw_review, {}, 'typed rejection must retain the actual returned structure for offline diagnosis');
  assert.equal(invalidOutput.diagnostic.stage, 'response_validation');
  assert.equal(invalidOutput.diagnostic.requestsAttempted, 1);
  for (const [code, mutate] of [
    ['response_teaching_invalid', (raw: any) => { raw.cases[0].units = {}; }],
    ['response_copy_unit_invalid', (raw: any) => { raw.copy_units[0].findings = null; }],
    ['response_receipt_invalid', (raw: any) => { raw.copy_units[0].findings = [{ severity: ['blocking'], quote: line.narration_ms, reason: 'Synthetic malformed type' }]; }],
  ] as const) {
    const req = await request(), raw = goodRaw();
    mutate(raw);
    await assert.rejects(reviewClipMentorCopy(req, { ...deps, run: async () => raw }), (e: unknown) => e instanceof CopyReviewError && e.diagnostic.code === code);
    const stored = JSON.parse(await readFile(join(root, `${req.operationId}.json`), 'utf8'));
    assert.deepEqual(stored.raw_review, raw);
    assert.equal(stored.diagnostic.requestsAttempted, 1);
  }
  const legacyRequest = await request();
  mode = 'throw';
  await assert.rejects(reviewClipMentorCopy(legacyRequest, deps));
  const legacyPath = join(root, `${legacyRequest.operationId}.json`);
  const legacy = JSON.parse(await readFile(legacyPath, 'utf8'));
  delete legacy.diagnostic;
  await writeFile(legacyPath, JSON.stringify(legacy));
  const legacyBytes = await readFile(legacyPath, 'utf8'), beforeLegacy = calls;
  await assert.rejects(reviewClipMentorCopy(legacyRequest, deps), (e: unknown) => e instanceof CopyReviewError
    && e.diagnostic.code === 'legacy_failure_details_missing' && e.diagnostic.requestsAttempted === 1);
  assert.equal(await readFile(legacyPath, 'utf8'), legacyBytes, 'legacy failures cannot be retroactively assigned an invented cause');
  assert.equal(calls, beforeLegacy);
  const parseFailure = await request();
  const incompleteText = '{"cases":';
  await assert.rejects(reviewClipMentorCopy(parseFailure, { ...deps, run: async () => {
    throw new CopyReviewError({ code: 'response_not_json', stage: 'response_parse', requestsAttempted: 1, retryable: false,
      inspection: { expectedBatches: 1, deliveredBatches: 1, invalidBatchCalls: 0, outputChars: incompleteText.length } }, incompleteText);
  } }));
  const parseLedger = JSON.parse(await readFile(join(root, `${parseFailure.operationId}.json`), 'utf8'));
  assert.equal(parseLedger.raw_output, incompleteText);
  assert.equal(parseLedger.diagnostic.inspection.deliveredBatches, 1);
  assert(!JSON.stringify(parseLedger.diagnostic).includes(incompleteText));
  const cancelled = await request(), controller = new AbortController();
  await assert.rejects(reviewClipMentorCopy(cancelled, { ...deps, run: async () => { controller.abort(); return goodRaw(); } }, controller.signal));
  assert.equal(JSON.parse(await readFile(join(root, `${cancelled.operationId}.json`), 'utf8')).requests_attempted, 1, 'cancellation after a dispatched turn consumes its attempt and cannot approve');
  const noFrame = await request(), beforeFrames = calls;
  await assert.rejects(reviewClipMentorCopy(noFrame, { ...deps, frame: async () => { throw new Error(sensitive); } }));
  assert.equal(calls, beforeFrames); assert.equal(JSON.parse(await readFile(join(root, `${noFrame.operationId}.json`), 'utf8')).requests_attempted, 0);
  await assert.rejects(reviewClipMentorCopy(await request(), { ...deps, hash: async () => 'b'.repeat(64) })); assert.equal(calls, beforeFrames);

  mode = 'pass'; let changeDuringReview = false;
  const context = () => {
    const draft = makeDraft(structuredClone(base));
    const ctx: AgentContext = { ...draft, getCreativeMode: () => 'clipmentor', getProjectId: () => 'test-project',
      getAgentRunId: () => 'host-author-run', templates: [], audio: [] };
    return { draft, ctx };
  };
  let active = context();
  globalThis.fetch = (async (_url, init) => {
    const result = await reviewClipMentorCopy(JSON.parse(String(init?.body)), deps);
    if (changeDuringReview) active.draft.commands.applyDoc({ ...active.draft.getDoc(), clipMentorAnalysis: { ...active.draft.getDoc().clipMentorAnalysis!, revision: 2 } });
    return Response.json(result);
  }) as typeof fetch;
  const toolArgs = () => ({ operationId: randomUUID(), maxRequests: 1, expectedRevision: 1 });
  assert.equal((await checkCopyProduction(active.draft.getDoc(), 'clipmentor')).allowed, false);
  const result = await executeTool('request_clipmentor_copy_review', toolArgs(), active.ctx) as { ok: boolean; production_gate: { allowed: boolean } };
  assert(result.ok); assert(result.production_gate.allowed);
  assert.equal(active.draft.takeActions().length, 1, 'receipt uses the ordinary undoable draft');
  assert.deepEqual(active.draft.getDoc().assets, base.assets); assert.deepEqual(active.draft.getDoc().timelines, base.timelines);
  assert.equal(active.draft.getDoc().clipMentorAnalysis!.revision, 1, 'receipt does not change its own bound content revision');
  const reviewedDoc = structuredClone(active.draft.getDoc());
  active = context(); mode = 'copy_unmatched';
  const invalidEvidence = await executeTool('request_clipmentor_copy_review', toolArgs(), active.ctx) as {
    ok: boolean; verdict: string; production_gate: { code: string };
  };
  assert(invalidEvidence.ok, 'an insufficient-evidence receipt remains saveable');
  assert.equal(invalidEvidence.verdict, 'insufficient_evidence');
  assert.equal(invalidEvidence.production_gate.code, 'copy_finding_evidence_invalid');
  const invalidEvidenceDoc = structuredClone(active.draft.getDoc());
  const readBack = await executeTool('read_clipmentor_analysis', { view: 'copy_review' }, active.ctx) as {
    analysis: { copy_review: { receipt: { verdict: string; units: Array<{ findings: Array<{ quote: string }> }> } } };
    production_gate: { code: string };
  };
  assert.equal(readBack.analysis.copy_review.receipt.verdict, 'insufficient_evidence');
  assert.equal(readBack.analysis.copy_review.receipt.units[0].findings[0].quote, 'THIS QUOTE IS NOT IN THE CURRENT COPY');
  assert.equal(readBack.production_gate.code, 'copy_finding_evidence_invalid');
  assert.deepEqual(active.draft.getDoc(), invalidEvidenceDoc, 'reading the deficient receipt does not mutate it');
  assert.deepEqual(invalidEvidenceDoc.assets, base.assets); assert.deepEqual(invalidEvidenceDoc.timelines, base.timelines);
  mode = 'pass';
  const restored = structuredClone(reviewedDoc); restored.clipMentorAnalysis!.revision++;
  assert.equal((await checkCopyProduction(restored, 'clipmentor')).code, 'copy_review_stale');
  active = context(); changeDuringReview = true;
  const stale = await executeTool('request_clipmentor_copy_review', toolArgs(), active.ctx) as { error: string };
  assert(stale.error.includes('changed')); assert.equal(active.draft.getDoc().clipMentorAnalysis!.production_copy_review, undefined);
  changeDuringReview = false; active = context(); mode = 'fail';
  const rejected = await executeTool('request_clipmentor_copy_review', toolArgs(), active.ctx) as { verdict: string; production_gate: { allowed: boolean } };
  assert.equal(rejected.verdict, 'needs_revision'); assert.equal(rejected.production_gate.allowed, false);
  mode = 'pass'; active = context(); const missing = { ...active.ctx, getAgentRunId: undefined };
  const beforeMissing = calls;
  assert((await executeTool('request_clipmentor_copy_review', toolArgs(), missing) as { error: string }).error);
  assert.equal(calls, beforeMissing);
  active = context();
  const incomplete = structuredClone(base);
  const internal = (incomplete.clipMentorAnalysis!.blueprint[0] as unknown as { internal_review: Record<string, unknown> }).internal_review;
  (internal.picture_plan_test as Record<string, unknown>).script_candidate_id = 'different-copy';
  active.draft.commands.applyDoc(incomplete);
  const mismatch = await executeTool('request_clipmentor_copy_review', toolArgs(), active.ctx) as { error: string; requestsSent: number };
  assert(mismatch.error.includes('picture_plan_candidate_mismatch')); assert.equal(mismatch.requestsSent, 0); assert.equal(calls, beforeMissing);
  globalThis.fetch = nativeFetch;

  // Real local HTTP middleware, fake reviewer only. No provider/Codex process starts.
  let handler: ((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void) | undefined;
  const plugin = clipMentorCopyReviewPlugin({ ...deps,
    run: async (...args: Parameters<CopyReviewDependencies['run']>) => args[0].includes('"treatment":"visual_only"')
      ? visualDeps.run(args[0], args[1]) : deps.run(...args) });
  (plugin.configureServer as (server: ViteDevServer) => void)({ middlewares: { use: (_path: string, cb: typeof handler) => { handler = cb; } } } as unknown as ViteDevServer);
  const runRoutes = createMiniConnect((error) => { throw error; });
  const runPlugin = agentRunsPlugin({ activatePersistence: () => undefined });
  (runPlugin.configureServer as (server: ViteDevServer) => void)({ middlewares: runRoutes } as unknown as ViteDevServer);
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/api/agent-runs')) runRoutes.handle(req, res);
    else void handler!(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as { port: number };
    const origin = `http://127.0.0.1:${address.port}`, url = `${origin}/api/clipmentor/review-copy`;
    const req = await request();
    assert.equal((await nativeFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) })).status, 401);
    const response = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
    assert.equal(response.status, 200); assert.equal((await response.json()).receipt.verdict, 'pass');
    const visualResponse = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...visualRequest, operationId: randomUUID() }) });
    assert.equal(visualResponse.status, 200, 'the formerly rejected visual-only request passes the actual HTTP boundary');
    const visualBody = await visualResponse.json();
    assert.equal(visualBody.receipt.verdict, 'pass');
    assert.equal(visualBody.receipt.teaching_review.review.units[0].points[1].quotes.length, 0);
    // A runner failure is not a bad author request. Preserve safe diagnostics through
    // real HTTP -> author tool; a failed same-operation read must not run again.
    mode = 'throw';
    const failedRequest = await request();
    const beforeFailure = calls;
    const failedResponse = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(failedRequest) });
    assert.equal(failedResponse.status, 502, 'execution failures must not be flattened to HTTP400');
    const failedBody = await failedResponse.json();
    assert.equal(failedBody.diagnostic.code, 'model_turn_failed');
    assert.equal(failedBody.diagnostic.requestsAttempted, 1);
    assert.equal(failedBody.diagnostic.operationId, failedRequest.operationId);
    assert(!JSON.stringify(failedBody).includes(sensitive));
    const failedLedger = JSON.parse(await readFile(join(root, `${failedRequest.operationId}.json`), 'utf8'));
    assert.deepEqual(failedLedger.diagnostic, failedBody.diagnostic);
    const replayFailure = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(failedRequest) });
    assert.deepEqual((await replayFailure.json()).diagnostic, failedBody.diagnostic);
    assert.equal(calls, beforeFailure + 1, 'failed operation readback never retries the reviewer');
    const beforeBadRequest = calls;
    const invalidResponse = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(invalidResponse.status, 400);
    assert.equal((await invalidResponse.json()).diagnostic.code, 'request_invalid');
    assert.equal(calls, beforeBadRequest, 'invalid input is still 400 and never starts the reviewer');
    const tooLarge = await nativeFetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ huge: 'x'.repeat(2 * 1024 * 1024) }) });
    assert.equal(tooLarge.status, 413);
    assert.equal(calls, beforeBadRequest, 'oversized input remains blocked without a model call');
    active = context();
    globalThis.fetch = (async () => Response.json(failedBody, { status: 502 })) as typeof fetch;
    const failedTool = await executeTool('request_clipmentor_copy_review', { ...toolArgs(), operationId: failedRequest.operationId }, active.ctx) as any;
    assert.deepEqual(failedTool.diagnostic, failedBody.diagnostic);
    assert.equal(failedTool.production_approved, false);
    assert.equal(active.draft.getDoc().clipMentorAnalysis!.production_copy_review, undefined);
    for (const malformedDiagnostic of [
      { ...failedBody.diagnostic, operationId: randomUUID() },
      { ...failedBody.diagnostic, detail: sensitive },
      { ...failedBody.diagnostic, stage: 'request' },
    ]) {
      globalThis.fetch = (async () => Response.json({ diagnostic: malformedDiagnostic, error: sensitive }, { status: 502 })) as typeof fetch;
      const rejectedDiagnostic = await executeTool('request_clipmentor_copy_review', { ...toolArgs(), operationId: failedRequest.operationId }, active.ctx) as any;
      assert.equal(rejectedDiagnostic.diagnostic, undefined);
      assert(!JSON.stringify(rejectedDiagnostic).includes(sensitive));
      assert.equal(rejectedDiagnostic.production_approved, false);
    }
    globalThis.fetch = nativeFetch;
    // Full runtime boundary, not just executeTool: HTTP review -> browser draft
    // executor -> authenticated HTTP settlement -> server ledger -> Codex bridge.
    // Only runTurn and the reviewer are fakes; no model process is started.
    const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
    const originalSettle = codexTurnManager.settleToolResult;
    try {
      for (const runtimeMode of ['frames', 'throw', 'invalid', 'chain_invalid', 'unknown', 'fail', 'pass'] as const) {
        mode = runtimeMode;
        active = context();
        const { run, capability } = createRunWithCapability({ projectId: 'test-project', sessionGeneration: 'legacy',
          backend: 'codex', provider: 'openai', model: 'offline-no-model' });
        await setRunStatus(run, 'running');
        assert(saveStoredServerRun('test-project', { projectId: 'test-project', runId: run.id, capability, attempts: [] }));
        let browserFailure: unknown;
        let transportFailure = '';
        const locks = new class extends FakeLockManager {
          override async request<T>(name: string, options: { readonly mode: 'exclusive' }, callback: () => T | PromiseLike<T>): Promise<T> {
            try { return await super.request(name, options, callback); }
            catch (error) { browserFailure = error; throw error; }
          }
        }();
        const executor = new ServerRunToolExecutor('test-project', {
          ctx: () => active.ctx, settings: () => ({} as never),
          onToolAction: async (action) => {
            await saveServerRunDraftTool('test-project', run.id, action);
            if (action.error || isFailedToolResult(action.result)) assert.equal(action.actions.length, 0, 'review failure must not mutate the draft');
            else active.draft.commands.applyDoc(replayActions(active.draft.getDoc(), action.actions));
          }, updateMessages: () => undefined, setLiveTool: () => undefined,
          retryStream: () => assert.fail('no replay is permitted: ' + transportFailure), abandonRecovery: () => assert.fail('unexpected transport failure: ' + transportFailure),
        }, locks);
        executor.start({ capability, baseDoc: active.draft.getDoc(), activation: new ToolActivation(TOOL_SCHEMAS, []),
          runId: run.id, abort: new AbortController(), recovered: new Map() });
        globalThis.fetch = (async (input, init) => {
          const response = await nativeFetch(new URL(String(input), origin), {
            ...init, headers: { ...init?.headers, Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
          });
          if (String(input).includes('/api/agent-runs')) {
            if (!response.ok) transportFailure = `runtime transport ${String(input)}: ${response.status} ${await response.clone().text()}`;
            assert(response.ok, transportFailure);
          }
          return response;
        }) as typeof fetch;
        await saveServerRunDraftBase('test-project', run.id, {
          baseDoc: active.draft.getDoc(), text: 'offline test', content: 'offline test', askOnly: false, references: [],
        });
        const activation = { current: new ToolActivation(TOOL_SCHEMAS, []), tail: Promise.resolve(), followupText: null,
          toolFailures: new ToolFailureTracker(), acceptance: createAcceptanceLoop(false, 3) };
        const runtimeArgs = toolArgs(), callId = 'copy-review-runtime';
        let settlement: { success: boolean; result: any } | undefined;
        const { promise: settled, resolve: settleDone } = Promise.withResolvers<void>();
        codexTurnManager.settleToolResult = ((body: any) => {
          settlement = body; settleDone(); return Promise.resolve('ok');
        }) as typeof originalSettle;
        const beforeRuntime = calls;
        const outcome = await executeServerCodexTurn({ run, messages: [{ role: 'user', content: 'offline runtime regression' }],
          instructions: 'Offline verification only', schemas: TOOL_SCHEMAS, model: 'offline-no-model', askOnly: false,
          projectId: 'test-project', maxInputTokens: 1_000_000, maxOutputTokens: 1024, contextWindowTokens: 1_000_000,
          contextWindowEstimated: false, signal: AbortSignal.timeout(15_000), activation, requestIndex: 1 }, {
          runTurn: async (_request, emit) => {
            emit({ type: 'tool-start', callId, name: 'request_clipmentor_copy_review', args: runtimeArgs });
            // executeBrowserTool schedules its request on the activation queue.
            for (let tries = 0; !run.toolRequests.has(callId) && tries < 100; tries++) {
              await new Promise(resolve => setTimeout(resolve, 1));
            }
            const request = run.toolRequests.get(callId);
            assert(request, 'the real server request exists before browser execution');
            assert(await executor.handle(run.id, callId, 'request_clipmentor_copy_review', runtimeArgs, request.argsDigest, () => true), String(browserFailure));
            await settled;
            emit({ type: 'done' });
          },
        });
        assert.equal(calls, beforeRuntime + (runtimeMode==='frames'?0:1), 'at most one fake review; extraction failure never starts it');
        assert(settlement);
        const technicalFailure = runtimeMode === 'frames' || runtimeMode === 'throw' || runtimeMode === 'invalid' || runtimeMode === 'chain_invalid';
        assert.equal(settlement.success, !technicalFailure);
        const event = run.events.find(e => e.type === 'tool-result')!;
        assert(event);
        if (technicalFailure) {
          const diagnostic = (settlement.result as any).diagnostic;
          assert.equal(diagnostic?.code, runtimeMode==='frames'?'frames_unavailable':runtimeMode === 'throw' ? 'model_turn_failed' : runtimeMode === 'chain_invalid' ? 'response_receipt_invalid' : 'response_scope_invalid',
            'the author must receive structured diagnostics through the actual failed-settlement bridge');
          if(runtimeMode==='chain_invalid') assert.deepEqual(diagnostic.responseContract,{field:'group_checks.L2.viewer_chain',unitIndex:0,reason:'expected_nonempty_text_or_text_list'});
          assert.equal(diagnostic.requestsAttempted, runtimeMode==='frames'?0:1);
          if(runtimeMode==='frames'){assert.equal(diagnostic.frameFailure.reason,'extraction_failed');assert.equal(diagnostic.frameFailure.unit_id,'U1');assert(outcome.messages.some(m=>JSON.stringify(m.content).includes('frameFailure')));}
          assert.equal(diagnostic.retryable, false);
          assert.equal(diagnostic.operationId, runtimeArgs.operationId);
          assert.equal(settlement.result.production_approved, false);
          assert.deepEqual((event.data as any).result.diagnostic, diagnostic);
          assert.equal(runtimeEvent(event).outcome?.kind, 'terminal_failure');
          assert(outcome.messages.some(m => JSON.stringify(m.content).includes(diagnostic.code)));
          assert(outcome.messages.some(m => JSON.stringify(m.content).includes('requestsAttempted')));
          assert(activation.toolFailures.hasUnresolved);
          assert.equal(active.draft.getDoc().clipMentorAnalysis!.production_copy_review, undefined);
          const failed = JSON.parse(await readFile(join(root, runtimeArgs.operationId + '.json'), 'utf8'));
          assert.deepEqual(diagnostic, failed.diagnostic);
          assert.equal(readStoredServerRun('test-project')!.attempts!.length, 0, 'settled recovery state is cleaned');
          const recovered = await loadServerRunDraft('test-project', run.id);
          assert(recovered);
          assert(isFailedToolResult(recovered.tools[0].result), 'reloaded journal remains a failed result, never a successful review');
          assert.deepEqual(structuredToolFailure(recovered.tools[0].result)?.diagnostic, diagnostic,
            'durable tool recovery retains the same safe diagnostic');
        } else {
          const verdict = runtimeMode === 'pass' ? 'pass' : runtimeMode === 'fail' ? 'needs_revision' : 'insufficient_evidence';
          assert.equal(settlement.result.verdict, verdict);
          assert.equal(active.draft.getDoc().clipMentorAnalysis!.production_copy_review!.verdict, verdict);
          assert.equal((await checkCopyProduction(active.draft.getDoc(), 'clipmentor')).allowed, runtimeMode === 'pass');
          assert.equal(activation.toolFailures.hasUnresolved, false);
          if (runtimeMode === 'pass') {
            const changed = structuredClone(active.draft.getDoc());
            changed.clipMentorAnalysis!.revision++;
            changed.clipMentorAnalysis!.blueprint[0].internal_review!.copy.lines[0].zh += ' changed';
            assert.equal((await checkCopyProduction(changed, 'clipmentor')).allowed, false, 'an edited candidate cannot inherit old approval');
          }
        }
        assert(!JSON.stringify(settlement).includes(sensitive));
        assert.deepEqual(active.draft.getDoc().assets, base.assets);
        assert.deepEqual(active.draft.getDoc().timelines, base.timelines);
        await flushRunPersistence(run);
      }
    } finally {
      codexTurnManager.settleToolResult = originalSettle;
      globalThis.fetch = nativeFetch;
      if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
    mode = 'pass';
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  await verifyIsolatedCopyReviewRunner(root, goodRaw);
console.log('Copy review: saved r171 cue-list contract + real browser/durable journal/HTTP settlement/Codex bridge; pass/fail/unknown, stale race, no retry and safe diagnostics passed. Fake reviewer/RPC only; no model/TTS/render calls.');
} finally { globalThis.fetch = nativeFetch; await rm(root, { recursive: true, force: true }); }
