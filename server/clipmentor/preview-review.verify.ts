import assert from 'node:assert/strict';
import {
  assertExternalVideoUrlSize, buildPreviewReviewRequest, evaluatePreviewTeachingJudgment,
  reviewClipMentorPreview, validatePreviewReviewInput, previewReceiptFailure, previewReviewRepairBlock, previewReviewIdentity, previewReviewFormats,
} from './preview-review.ts';
import type { PreviewReviewInput, PreviewTeachingJudgment, ReviewReceipt } from './preview-review.ts';

const input: PreviewReviewInput = {
  duration_seconds: 10,
  points: [{ point_id: 'P1', teaching_goal_zh: '近镜同框便于观察两侧', product_relevance: '局部外观的比较' }],
  units: [{ unit_id: 'U1', point_ids: ['P1'] }],
  reference_text: [{ channel: 'narration', start_seconds: 5, end_seconds: 10, text: 'Dua tangan dalam satu paparan, senang banding.' }],
};
const original: ReviewReceipt = { start_seconds: 0, end_seconds: 4, channel: 'original', observed: '两手加入同框' };
const explanation: ReviewReceipt = { start_seconds: 5, end_seconds: 9, channel: 'narration', observed: '说明同框方便比较', quote: input.reference_text[0].text };
const finding = () => ({ status: 'supported' as const, reasoning: '具体引用说明比较的作用', evidence: [structuredClone(explanation)] });
const good = (): PreviewTeachingJudgment => ({
  coverage: [{ point_id: 'P1', depiction: [original], teaching: finding() }],
  continuity: [{ unit_id: 'U1', point_ids: ['P1'], previous: [original], current: [explanation],
    relation: 'recap', narrative: finding(), teaching: finding() }],
});

for (const value of [['narration'], [['narration']], null, {}, true, 0]) {
  const invalid = structuredClone(input); Object.assign(invalid.reference_text[0], { channel: value });
  assert.throws(() => validatePreviewReviewInput(invalid), 'reference channel must be scalar');
}
for (const [target, field] of [['receipt', 'channel'], ['finding', 'status'], ['continuity', 'relation']] as const) {
  for (const value of [null, {}, true, 0, ['supported'], ['recap'], ['narration']]) {
    const invalid = good();
    const row = target === 'receipt' ? invalid.coverage[0].teaching.evidence[0] : target === 'finding' ? invalid.coverage[0].teaching : invalid.continuity[0];
    Object.assign(row, { [field]: value });
    assert.equal(evaluatePreviewTeachingJudgment(invalid, input).status, 'review_required', `invalid ${target}.${field}`);
  }
}

assert.doesNotThrow(() => assertExternalVideoUrlSize(14_525_235));
assert.throws(() => assertExternalVideoUrlSize(42_647_784), /15MB/);
assert.doesNotThrow(() => assertExternalVideoUrlSize(15_000_000));
assert.throws(() => assertExternalVideoUrlSize(15_000_001));
assert.equal(previewReceiptFailure({result:{finish_reasons:['MAX_TOKENS'],issues:['invalid_judgment_schema']}}),'preview_review_incomplete_generation');
assert.equal(previewReceiptFailure({result:{finish_reasons:['STOP'],issues:['invalid_judgment_schema']}}),'preview_review_invalid_judgment_schema');
assert.equal(previewReceiptFailure({result:{finish_reasons:['STOP'],issues:['U1:teaching:not_supported']}}),undefined);
assert.equal(previewReceiptFailure({result:{finish_reasons:['STOP'],issues:[]}}),undefined);

const video = new Uint8Array([1, 2, 3, 4]);
const built = buildPreviewReviewRequest(video, input);
assert.equal(buildPreviewReviewRequest(video, input).request_sha256, built.request_sha256);
assert.notEqual(buildPreviewReviewRequest(new Uint8Array([1, 2, 3, 5]), input).request_sha256, built.request_sha256);
const originalRequest=buildPreviewReviewRequest(video,input,'original');
assert.equal(built.input_sha256,originalRequest.input_sha256);
assert.notEqual(built.request_sha256,originalRequest.request_sha256);
const compactRequest=buildPreviewReviewRequest(video,input,'compact');
assert.match(JSON.parse(compactRequest.body).contents[0].parts[1].text,/先完成全部 coverage、continuity/);
assert.match(JSON.parse(built.body).contents[0].parts[1].text,/先在每个判断中填 status/);
assert.notEqual(compactRequest.request_sha256,built.request_sha256);
assert.equal(compactRequest.input_sha256,built.input_sha256);
assert.doesNotMatch(JSON.parse(originalRequest.body).contents[0].parts[1].text,/先完成全部 coverage、continuity/);
const request = JSON.parse(built.body);
const priorRequest=buildPreviewReviewRequest(video,input,'decision-first');
const priorPayload=JSON.parse(priorRequest.body);
assert.deepEqual(request.contents,priorPayload.contents,'the original full video, 5 fps, references and review instructions stay identical');
assert.deepEqual(request.generationConfig,{...priorPayload.generationConfig,maxOutputTokens:12_288,thinkingConfig:{thinkingLevel:'LOW'}});
assert.equal(built.input_sha256,priorRequest.input_sha256);
assert.notEqual(previewReviewIdentity(built.video_sha256,video.length,input).logical_request_sha256,
  previewReviewIdentity(built.video_sha256,video.length,input,'decision-first').logical_request_sha256);
assert.deepEqual(Buffer.from(request.contents[0].parts[0].inlineData.data, 'base64'), Buffer.from(video));
assert.equal(request.contents[0].parts[0].fileData, undefined);
assert.equal(request.generationConfig.maxOutputTokens, 12_288);
const savedClaimRequest=buildPreviewReviewRequest(video,input,'claim-receipts');
assert.equal(JSON.parse(savedClaimRequest.body).generationConfig.maxOutputTokens,16_384);
assert.notEqual(savedClaimRequest.request_sha256,built.request_sha256);
{
  const aligned:PreviewReviewInput={...input,check_blueprint_alignment:true,units:[{...input.units[0],
    output_range_seconds:[0,10],approved_cues:[{text:'Video asal',phase:'original'}]}]};
  assert.equal(previewReviewFormats[0],'cue-channels-decimal-12288');
  assert.equal(previewReviewFormats[1],'cue-channels-12288');
  const current=buildPreviewReviewRequest(video,aligned);
  const channels=buildPreviewReviewRequest(video,aligned,'cue-channels-12288');
  const saved=buildPreviewReviewRequest(video,aligned,'claim-receipts-12288');
  const prompt=JSON.parse(current.body).contents[0].parts[1].text;
  assert.match(prompt,/严禁使用 channel:"annotation"，一律使用 channel:"visual_organization".*quote/);
  assert.match(prompt,/全部 approved_cues.*逐条填入对应组的 continuity\.teaching\.evidence.*不得只写在 coverage 或 continuity\.narrative/);
  assert.equal(current.body,buildPreviewReviewRequest(video,aligned,'cue-channels-decimal-12288').body);
  assert.match(prompt,/所有证据区间必须满足 end_seconds > start_seconds.*不足1秒.*实际小数秒.*31\.7 至 32\.5.*严禁把起止同时取整为相同整数/);
  assert.doesNotMatch(channels.body,/所有证据区间必须满足|实际小数秒/);
  assert.equal(channels.instruction_sha256,'799d66ca0e8562cae97af995c8eadb6817a6136b2a1a97326d15d34f23c0e040');
  assert.equal(channels.request_sha256,'e03b2257a46560c81f51a137e9657c6adb2415bc4bbcde24778a459ce84ee221');
  assert.notEqual(current.instruction_sha256,channels.instruction_sha256);
  assert.doesNotMatch(saved.body,/本次 reference_text 仅含 narration/);
  assert.equal(saved.instruction_sha256,'77026bb846cb9ae48f5bef49b206299fae12f875f7ba762aa2659db2d75d8258');
  assert.equal(saved.request_sha256,'abdda296222f9d3ba8aa201cf3e00e291b49a63353708c132cab5d8f0ab91b68');
  assert.notEqual(current.instruction_sha256,saved.instruction_sha256);
  assert.equal(previewReviewIdentity(current.video_sha256,video.length,aligned).instruction_sha256,current.instruction_sha256);
  const annotated:PreviewReviewInput={...aligned,reference_text:[...aligned.reference_text,
    {channel:'annotation',start_seconds:0,end_seconds:4,text:'Video asal'}]};
  assert.equal(buildPreviewReviewRequest(video,annotated).body,buildPreviewReviewRequest(video,annotated,'claim-receipts-12288').body);
}
assert.throws(() => buildPreviewReviewRequest(new Uint8Array(75_000_001), input), /size/);
assert.throws(() => buildPreviewReviewRequest(new Uint8Array(), input), /size/);
assert.throws(() => validatePreviewReviewInput({ ...input, points: [...input.points, ...input.points] }), /duplicate/);
const clean = validatePreviewReviewInput({ ...input, expected_verdict: 'must fail', author_review: 'already passed' });
assert.equal(JSON.stringify(clean).includes('must fail'), false);
assert.equal(JSON.stringify(clean).includes('already passed'), false);

assert.equal(evaluatePreviewTeachingJudgment(good(), input).status, 'pass'); // A legitimate recap is allowed.
assert.equal(evaluatePreviewTeachingJudgment(good(), input).full_film_accepted, false);
const splitReference: PreviewReviewInput = { ...input, reference_text: [
  { channel: 'narration', start_seconds: 5, end_seconds: 7, text: 'Dua tangan dalam satu paparan,' },
  { channel: 'narration', start_seconds: 7, end_seconds: 10, text: 'senang banding.' },
] };
assert.equal(evaluatePreviewTeachingJudgment(good(), splitReference).status, 'pass', 'A quote may span consecutive caption cards');
const missing = good(); missing.coverage = [];
assert.ok(evaluatePreviewTeachingJudgment(missing, input).issues.includes('P1:missing_coverage'));
const appearance = good(); appearance.coverage[0].teaching.evidence = [original];
assert.ok(evaluatePreviewTeachingJudgment(appearance, input).issues.includes('P1:appearance_not_teaching'));
const unsupported = good(); unsupported.continuity[0].teaching.evidence = [];
assert.ok(evaluatePreviewTeachingJudgment(unsupported, input).issues.includes('U1:teaching:unsupported_positive'));
const narrativeOnly = good(); narrativeOnly.continuity[0].teaching.status = 'insufficient_evidence';
assert.equal(evaluatePreviewTeachingJudgment(narrativeOnly, input).status, 'review_required');
assert.equal(narrativeOnly.continuity[0].narrative.status, 'supported');
const omittedTeachingPoint = good(); omittedTeachingPoint.coverage[0].teaching.status = 'not_supported';
const unitGate = evaluatePreviewTeachingJudgment(omittedTeachingPoint, input);
assert.equal(unitGate.unit_results[0].model_narrative, 'supported');
assert.equal(unitGate.unit_results[0].teaching_status, 'review_required');
assert.equal(omittedTeachingPoint.continuity[0].teaching.status, 'supported', 'Raw model opinions must not be rewritten by the gate');
const route=(issues:string[],extra:string[]=[])=>({result:{issues,finish_reasons:['STOP']},
 effective_review:{manifest_binding:'frozen_at_request',blockers:[...issues,'saved_review_not_passed',...extra]}});
assert.equal(previewReviewRepairBlock(route(unitGate.issues)),undefined);
assert.equal(previewReviewRepairBlock(route(unitGate.issues,['saved_evidence_invalid_or_binding_mismatch'])),'preview_review_evidence_unverified');
assert.equal(previewReviewRepairBlock(route([...unitGate.issues,'U1:missing_continuity'])),'preview_review_evidence_unverified');
omittedTeachingPoint.coverage[0].teaching.evidence[0].quote='Invented quote';
assert.equal(previewReviewRepairBlock(route(evaluatePreviewTeachingJudgment(omittedTeachingPoint,input).issues)),'preview_review_evidence_unverified');
omittedTeachingPoint.coverage[0].teaching.evidence=[];
assert.equal(previewReviewRepairBlock(route(evaluatePreviewTeachingJudgment(omittedTeachingPoint,input).issues)),'preview_review_evidence_unverified');
const falseQuote = good(); falseQuote.coverage[0].teaching.evidence[0].quote = 'Terbukti berkesan serta-merta';
assert.ok(evaluatePreviewTeachingJudgment(falseQuote, input).issues.includes('P1:unverified_quote'));
const wrongTime = good(); wrongTime.coverage[0].teaching.evidence[0].end_seconds = 11;
assert.equal(evaluatePreviewTeachingJudgment(wrongTime, input).status, 'review_required');
const noBack = good(); noBack.continuity[0].previous = [];
assert.ok(evaluatePreviewTeachingJudgment(noBack, input).issues.includes('U1:missing_front_back_evidence'));
const absentUnit = good(); absentUnit.continuity = [];
assert.ok(evaluatePreviewTeachingJudgment(absentUnit, input).issues.includes('U1:missing_continuity'));
const visual = good(); visual.coverage[0].teaching.evidence = [{ start_seconds: 5, end_seconds: 9,
  channel: 'visual_organization', observed: '两侧在同一近镜中并置，可同时观察对应位置' }];
assert.equal(evaluatePreviewTeachingJudgment(visual, input).status, 'pass'); // No mandatory spoken formula.

{
  const shortCue=good();
  const evidence=shortCue.continuity[0].teaching.evidence;
  evidence.push({channel:'visual_organization',start_seconds:6,end_seconds:6.5,observed:'两手同框短标'});
  assert.equal(evaluatePreviewTeachingJudgment(shortCue,input).status,'pass');
  evidence[1].end_seconds=6;
  const result=evaluatePreviewTeachingJudgment(shortCue,input);
  assert.equal(result.status,'review_required');
  assert(result.issues.includes('invalid_continuity_row'));
  assert(result.issues.includes('U1:missing_continuity'));
}
const emptyVisual=structuredClone(visual);emptyVisual.coverage[0].teaching.evidence[0].quote='';
assert.equal(evaluatePreviewTeachingJudgment(emptyVisual,input).status,'pass','optional visual quote does not require invented speech');
const emptySpoken=good();emptySpoken.coverage[0].teaching.evidence[0].quote='';
assert.equal(evaluatePreviewTeachingJudgment(emptySpoken,input).status,'review_required','spoken claims still need verified words');
const emptyOriginal=structuredClone(appearance);emptyOriginal.coverage[0].teaching.evidence[0].quote='';
assert.notEqual(evaluatePreviewTeachingJudgment(emptyOriginal,input).status,'pass','original appearance is not teaching approval');

let calls = 0;
const result = await reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async (body, key, signal) => {
  calls++; assert.equal(key, 'private-test-value'); assert.equal(body.includes(key), false); assert.ok(signal);
  return { status: 200, body: { modelVersion: 'test-model', usageMetadata: { totalTokenCount: 20 }, candidates: [
    { finishReason: 'STOP', content: { parts: [{ thought: true, text: 'not public' }, { text: JSON.stringify(good()) }] } },
  ] } };
} });
assert.equal(calls, 1); assert.equal(result.status, 'pass'); assert.equal(result.full_film_accepted, false);
assert.equal(result.raw_public_judgment.includes('not public'), false);
assert.equal(JSON.stringify(result).includes('private-test-value'), false);
let failures = 0;
await assert.rejects(() => reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => {
  failures++; throw new Error('Authorization: private-test-value');
} }), (error: Error) => !error.message.includes('private-test-value') && error.message.includes('no automatic retry'));
assert.equal(failures, 1);
await assert.rejects(() => reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => ({ status: 400,
  body: { error: 'private-test-value' } }) }), (error: Error) => error.message.includes('HTTP 400') && !error.message.includes('private-test-value'));
await assert.rejects(() => reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => ({ status: 200,
  body: { usageMetadata: { secret: 'private-test-value' }, candidates: [] } }) }), /credential echo/);
const malformed = await reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => ({ status: 200,
  body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not JSON' }] } }] } }) });
assert.equal(malformed.status, 'review_required');
const fenced = await reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => ({ status: 200,
  body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '```json\n' + JSON.stringify(good()) + '\n```' }] } }] } }) });
assert.equal(fenced.status, 'pass', 'A complete JSON code fence is a transport wrapper, not a semantic repair');
const partial = await reviewClipMentorPreview(video, input, { key: 'private-test-value', post: async () => ({ status: 200,
  body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: JSON.stringify(good()) }] } }] } }) });
assert.equal(partial.status, 'review_required'); assert.ok(partial.issues.includes('incomplete_generation'));
const withheld=good();withheld.coverage[0].teaching.status='not_supported';
const splitCandidate=await reviewClipMentorPreview(video,input,{key:'private-test-value',post:async()=>({status:200,body:{candidates:[
 {content:{parts:[{text:JSON.stringify(withheld)}]}},
 {finishReason:'STOP',content:{parts:[{thought:true,text:'another candidate finished'}]}},
]}})});
assert.equal(splitCandidate.judgment,null,'another candidate cannot supply a finish marker for an incomplete verdict');
assert.equal(previewReviewRepairBlock({result:splitCandidate,effective_review:{
 manifest_binding:'frozen_at_request',blockers:['P1:not_supported','saved_review_not_passed'],
}}),'preview_review_incomplete_generation');
console.log('Preview review: input-size guards, exact inline bytes, independent receipts, teaching-vs-narrative gates, quoted-text checks, safe failures and no retries passed.');

// Model observation times are display precision, never native edit boundaries.
const roundedInput={...structuredClone(input),duration_seconds:10+2/3};
const roundedGood=good();roundedGood.coverage[0].teaching.evidence[0].end_seconds=10.67;
assert.equal(evaluatePreviewTeachingJudgment(roundedGood,roundedInput).status,'pass','centisecond-rounded EOF is valid observational evidence');
const overRounded=structuredClone(roundedGood);overRounded.coverage[0].teaching.evidence[0].end_seconds=10.68;
assert.equal(evaluatePreviewTeachingJudgment(overRounded,roundedInput).status,'review_required','real EOF overrun is still refused');
assert.throws(()=>validatePreviewReviewInput({...roundedInput,reference_text:[{...input.reference_text[0],end_seconds:10.67}]}),'scheduled text ranges remain exact');
const {previewBoundaryRevalidation}=await import('./preview-review.ts');
const roundedSaved={status:'review_required',issues:['invalid_coverage_row','P1:missing_coverage'],finish_reasons:['STOP'],raw_public_judgment:JSON.stringify(roundedGood),judgment:roundedGood};
const immutable=JSON.stringify(roundedSaved);assert(previewBoundaryRevalidation(roundedSaved,roundedInput));assert.equal(JSON.stringify(roundedSaved),immutable);
assert.equal(previewBoundaryRevalidation({...roundedSaved,issues:['P1:unverified_quote']},roundedInput),null);
assert.equal(previewBoundaryRevalidation({...roundedSaved,finish_reasons:['MAX_TOKENS']},roundedInput),null);
assert.equal(previewBoundaryRevalidation({...roundedSaved,judgment:overRounded},roundedInput),null);
const negative=structuredClone(roundedGood);negative.coverage[0].teaching.status='not_supported';assert.equal(previewBoundaryRevalidation({...roundedSaved,judgment:negative},roundedInput),null);
assert.equal(previewBoundaryRevalidation({...roundedSaved,judgment:good()},roundedInput),null,'old negative status cannot be generally bypassed');
console.log('EOF rounding: observations only, exact input ranges, frozen negative/quote/finish gates and immutable local revalidation passed');

assert.equal(previewBoundaryRevalidation({...roundedSaved,raw_public_judgment:'{}'},roundedInput),null,'derived rounding metadata requires the original matching raw judgment');

// A physical film origin has no previous frame interval; never fabricate one.
const originInput={...structuredClone(input),units:[{...input.units[0],output_range_seconds:[0,10] as [number,number]}]};
const originGood=good();originGood.continuity[0].relation='new_information';
originGood.continuity[0].current=[{start_seconds:0,end_seconds:10,channel:'visual_organization',observed:'成绩片头接入清晰原片'}];
originGood.continuity[0].previous=[{start_seconds:0,end_seconds:0,channel:'visual_organization',observed:'视频起点'}];
assert.equal(evaluatePreviewTeachingJudgment(originGood,originInput).status,'pass');
const noPredecessor=structuredClone(originGood);noPredecessor.continuity[0].previous=[];
assert.equal(evaluatePreviewTeachingJudgment(noPredecessor,originInput).status,'pass','canonical empty predecessor at the physical origin');
for(const previous of [
 [{start_seconds:1,end_seconds:1,channel:'visual_organization',observed:'not origin'}],
 [{start_seconds:0,end_seconds:0,channel:'narration',observed:'not frame evidence'}],
 [{start_seconds:0,end_seconds:0,channel:'visual_organization',observed:'origin',quote:'invented'}],
 [...originGood.continuity[0].previous,...originGood.continuity[0].previous],
]){const bad=structuredClone(originGood);bad.continuity[0].previous=previous as ReviewReceipt[];assert.equal(evaluatePreviewTeachingJudgment(bad,originInput).status,'review_required');}
assert.equal(evaluatePreviewTeachingJudgment(originGood,{...originInput,units:[{...originInput.units[0],output_range_seconds:[1,10]}]}).status,'review_required','later units still need a real predecessor');
const missingOrigin=structuredClone(originGood);missingOrigin.continuity[0].current[0].start_seconds=1;
assert.equal(evaluatePreviewTeachingJudgment(missingOrigin,originInput).status,'review_required');
const fakeCoverage=structuredClone(originGood);fakeCoverage.coverage[0].depiction=originGood.continuity[0].previous;
assert.equal(evaluatePreviewTeachingJudgment(fakeCoverage,originInput).status,'review_required','boundary sentinel is never depiction evidence');
const originSaved={status:'review_required',issues:['invalid_continuity_row','U1:missing_continuity'],finish_reasons:['STOP'],raw_public_judgment:JSON.stringify(originGood),judgment:originGood};
const originBefore=JSON.stringify(originSaved);
assert.equal(previewBoundaryRevalidation(originSaved,originInput)?.method,'film-origin-continuity-v1');
const emptyOriginSaved={...originSaved,issues:['U1:missing_front_back_evidence'],judgment:noPredecessor,raw_public_judgment:JSON.stringify(noPredecessor)};
const emptyOriginBefore=JSON.stringify(emptyOriginSaved);
assert.equal(previewBoundaryRevalidation(emptyOriginSaved,originInput)?.method,'film-origin-continuity-v1','legacy empty predecessor error is recoverable only at the actual film origin');
assert.equal(JSON.stringify(emptyOriginSaved),emptyOriginBefore,'canonical origin recovery preserves raw judgment and original rejection');
assert.equal(previewBoundaryRevalidation({...emptyOriginSaved,issues:['another:missing_front_back_evidence']},originInput),null,'an origin elsewhere cannot excuse missing evidence in a different unit');
assert.equal(previewBoundaryRevalidation(emptyOriginSaved,{...originInput,units:[{...originInput.units[0],output_range_seconds:[1,10]}]}),null,'a later segment still needs predecessor evidence');

assert.equal(JSON.stringify(originSaved),originBefore,'saved raw/negative result remains immutable');
assert.equal(previewBoundaryRevalidation({...originSaved,raw_public_judgment:'{}'},originInput),null);
assert.equal(previewBoundaryRevalidation({...originSaved,finish_reasons:['MAX_TOKENS']},originInput),null);
const negativeOrigin=structuredClone(originGood);negativeOrigin.continuity[0].teaching.status='insufficient_evidence';
assert.equal(previewBoundaryRevalidation({...originSaved,judgment:negativeOrigin,raw_public_judgment:JSON.stringify(negativeOrigin)},originInput),null,'no semantic result is overridden');
console.log('Film origin: exact first-unit scope, empty/zero boundary markers, real current/teaching evidence, later-unit refusal and immutable raw-bound revalidation passed');

// One spoken sentence can ask for identity, recall, and synchronization separately.
{
  const quote='Gelas jernih.',at=31/30;
  const strip={fps:30,first_frame:30,onset_frame:31,last_frame:36,columns:4,base64:'YQ=='};
  const reviewed:PreviewReviewInput={claim_review:'source-claims-v1',duration_seconds:3,
    points:[{point_id:'P',teaching_goal_zh:'起声时看得到吗',product_relevance:'辨认可见位置'}],
    units:[{unit_id:'U',point_ids:['P'],output_range_seconds:[0,3],approved_claims:[{kind:'timing',anchor:'speech_onset',quote}]}],
    reference_text:[{channel:'narration',start_seconds:0,end_seconds:3,text:'Gelas lama. Gelas jernih.'}],
    speech_windows:[{reference_index:0,voice_sha256:'a'.repeat(64),voice_onset_seconds:at,start_seconds:.9,onset_seconds:at,
      end_seconds:2,basis:'reported_word',opening:'Gelas',word_index:2,native_strip:strip}]};
  const receipt={start_seconds:0,end_seconds:2,observed:'当下的目标位置，随后仍可看见。',channel:'visual_organization'};
  const finding={status:'supported',reasoning:'指向目标出现的时间',evidence:[receipt]};
  const claim={point_id:'P',kind:'timing',anchor:'speech_onset',quote,reference_index:0,onset_seconds:at,heard_quote:'Gelas jernih',
    start_seconds:.9,end_seconds:2,at_onset:'目标可见',later:'仍在画面'};
  const judge=(input:PreviewReviewInput,claims:unknown[],teaching=finding)=>evaluatePreviewTeachingJudgment({
    coverage:[{point_id:'P',depiction:[receipt],teaching:finding}],
    continuity:[{unit_id:'U',point_ids:['P'],previous:[],current:[receipt],narrative:finding,teaching,relation:'new_information',claims}]},input);
  assert.equal(judge(reviewed,[claim]).status,'pass');
  const discovered={...reviewed,units:[{unit_id:'U',point_ids:['P'],output_range_seconds:[0,3] as [number,number]}]};
  const heardOnly={...claim,quote:undefined,heard_quote:'Gelas jernih.'};
  const newWire=buildPreviewReviewRequest(video,discovered);
  const oldWire=buildPreviewReviewRequest(video,discovered,'bounded-thinking');
  const savedWire=buildPreviewReviewRequest(video,discovered,'story-evidence');
  assert.notEqual(newWire.instruction_sha256,oldWire.instruction_sha256);
  assert.notEqual(newWire.instruction_sha256,savedWire.instruction_sha256);
  assert.match(newWire.body,/两段引文相同时也分别填写/);
  assert.match(newWire.body,/阶段条也要记录/);
  assert.match(savedWire.body,/heard_quote 已唯一引完整现行句时，只交一次/);
  assert.match(newWire.body,/个人体感、画面演示与实测/);
  assert.doesNotMatch(oldWire.body,/个人体感、画面演示与实测/);
  assert.equal(buildPreviewReviewRequest(video,input,'bounded-thinking').request_sha256,savedClaimRequest.request_sha256,
    'historical unversioned tasks keep their original wire request');

  assert.equal(judge(discovered,[heardOnly]).status,'pass','NIUMO: a uniquely heard whole sentence can identify its own unfrozen claim');
  assert.equal(judge(discovered,[{...heardOnly,heard_quote:'Gelas'}]).status,'review_required','the first word cannot stand for the whole claim');
  assert.equal(judge(discovered,[{...heardOnly,quote:'Gelas lama.'}]).status,'review_required','a conflicting explicit quote cannot use the fallback');
  assert.equal(judge(reviewed,[heardOnly]).status,'review_required','exact approved quotes still have to be bound');
  assert.equal(judge({...discovered,speech_windows:[]},[heardOnly]).status,'review_required','words alone cannot supply a missing clock');

  const afterOnset={...receipt,start_seconds:at+.02};
  const laterTeaching={...finding,evidence:[afterOnset]};
  assert.equal(judge(discovered,[{...heardOnly,evidence:[receipt]}],laterTeaching).status,'pass',
    'Cottonday: claim-local visual evidence can cover onset while the group teaching example starts later');
  for(const invalid of [[afterOnset],[],[{...receipt,observed:''}]]){
    assert.equal(judge(discovered,[{...heardOnly,evidence:invalid}]).status,'review_required',
      'an explicit late or unusable claim observation cannot borrow a broader group example');
  }

  const midWord={...discovered,reference_text:[{...reviewed.reference_text[0],text:'Selepas cut-off, gelas jernih.'}]};
  assert.equal(judge(midWord,[{...claim,quote:'gelas jernih',heard_quote:'gelas jernih'}]).status,'pass',
    'a timed phrase after a hyphenated word keeps the word index from the recorded subtitle');
  assert.equal(judge({...midWord,speech_windows:[{...reviewed.speech_windows![0],basis:'sentence_candidate',opening:'Selepas cut-off, gelas jernih.'}]},
    [{...claim,quote:'gelas jernih',heard_quote:'gelas jernih'}]).status,'review_required','the start of the sentence cannot stand for a later word');
  assert.equal(judge({...discovered,reference_text:[{...reviewed.reference_text[0],text:'Gelas jernih. Gelas jernih.'}]},
    [heardOnly]).status,'review_required','duplicate whole sentences cannot identify one occurrence');

  assert.equal(judge(reviewed,[{...claim,kind:'existence'}]).status,'review_required');
  assert.equal(judge(reviewed,[{...claim,onset_seconds:1}]).status,'review_required');
  assert.equal(judge(reviewed,[{...claim,reference_index:1}]).status,'review_required');
  assert.equal(judge(reviewed,[{...claim,start_seconds:at+.01}]).status,'review_required');
  assert.equal(judge(reviewed,[{...claim,heard_quote:'Gelas lama'}]).status,'review_required');
  assert.equal(judge(reviewed,[{...claim,heard_quote:'Gelas'}]).status,'review_required','repeated lead word alone cannot identify the intended occurrence');
  assert.equal(judge({...reviewed,speech_windows:[{...reviewed.speech_windows![0],word_index:0}]},[claim]).status,'review_required');
  assert.equal(judge({...reviewed,speech_windows:[{...reviewed.speech_windows![0],native_strip:undefined}]},[claim]).status,'review_required');
  const shifted:PreviewReviewInput={...reviewed,units:[{...reviewed.units[0],output_range_seconds:[2,3]}]};
  assert.equal(judge(shifted,[claim]).status,'review_required');
  const entry={kind:'timing' as const,anchor:'source_entry' as const,quote,source_frame:{source_hash:'b'.repeat(64),seconds:7}};
  const shot:PreviewReviewInput={...reviewed,units:[{...reviewed.units[0],approved_claims:[entry]}],
    source_entries:[{unit_id:'U',quote,output_seconds:0,native_strip:strip}]};
  const evidence={...claim,...entry,start_seconds:0,at_entry:'能看到对象'};
  assert.equal(judge(shot,[evidence]).status,'pass');
  assert.equal(judge(shot,[{...evidence,start_seconds:.2}]).status,'review_required');
  assert.equal(judge({...shot,source_entries:[]},[evidence]).status,'review_required');
  const callback={kind:'reference' as const,quote,earlier_playback:[{source_unit:'before',source_hash:'b'.repeat(64),source_frame:12,output_seconds:null}]};
  assert.equal(judge({...reviewed,units:[{...reviewed.units[0],approved_claims:[callback]}]},[{...claim,kind:'reference'}]).status,'review_required');
}
await import('./preview-speech-windows.verify');
