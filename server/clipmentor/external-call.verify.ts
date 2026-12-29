import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,writeFile,mkdir,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {externalCall,externalDeadline,externalFailure,externalRecovery,ExternalHttpError,readExternalCapability,recordExternalCapability,summarizeExternalCalls,readSavedExternalResponse} from './external-call.ts';
import {PREVIEW_REVIEW_PURPOSE,PREVIEW_REVIEW_PROVIDER_MS,PREVIEW_REVIEW_TIMEOUT_MS,PREVIEW_REVIEW_PROCESS_TIMEOUT_MS,
 PREVIEW_REVIEW_PREPARATION_MS,PREVIEW_REVIEW_TRANSPORT_SECONDS} from '../../shared/clipmentor-preview-deadline';
import {externalFetch} from './external-fetch.ts';
const directory=await mkdtemp(join(tmpdir(),'clipmentor-calls-'));
let calls=0,tests=0;
const pass=(s:string)=>{tests++;console.log(`PASS ${s}`);};
const base={directory,kind:'text' as const,purpose:'offline-v1',identity:{project:'p',model:'m',question:'q',input:'sha'},execute:async()=>{calls++;return {answer:'raw'};}};
try{
 assert.deepEqual(await externalCall(base),{answer:'raw'});assert.deepEqual(await externalCall(base),{answer:'raw'});assert.equal(calls,1);pass('same semantic request resumes with zero additional provider calls');
 assert.equal(externalDeadline('video','source-observation'),600_000);
 assert.equal(externalDeadline('review',PREVIEW_REVIEW_PURPOSE),600_000);
 assert.equal(externalDeadline('video',PREVIEW_REVIEW_PURPOSE),PREVIEW_REVIEW_PROVIDER_MS);
 assert.equal(PREVIEW_REVIEW_PREPARATION_MS,180_000);
 assert(PREVIEW_REVIEW_TRANSPORT_SECONDS*1000<PREVIEW_REVIEW_PROVIDER_MS);
 assert(PREVIEW_REVIEW_PROVIDER_MS<PREVIEW_REVIEW_TIMEOUT_MS);
 assert(PREVIEW_REVIEW_TIMEOUT_MS+PREVIEW_REVIEW_PREPARATION_MS<PREVIEW_REVIEW_PROCESS_TIMEOUT_MS);
 const previewClock=Date.now;
 const previewStart=previewClock();
 Date.now=()=>previewStart;
 try {
  const preview={...base,kind:'video' as const,purpose:PREVIEW_REVIEW_PURPOSE};
  assert.equal(await externalCall({...preview,execute:async()=>{Date.now=()=>previewStart+610_000;return 'valid delayed response';}}),'valid delayed response');
  assert.equal(await externalCall({...preview,execute:async()=>assert.fail('delayed response must be reused')}),'valid delayed response');
 } finally {Date.now=previewClock;}
 pass('continuous preview reaches a reply after the old deadline and reuses the same archived operation');
 await externalCall({...base,identity:{...base.identity,question:'different'}});await externalCall({...base,identity:{...base.identity,model:'different'}});assert.equal(calls,3);pass('different question/model never reuses a judgment');
 const bad={...base,purpose:'parse-recovery',consume:()=>{throw Error('parse failed');}};
 await assert.rejects(externalCall(bad),/parse failed/);const before=calls;
 assert.deepEqual(await externalCall({...bad,consume:(v)=>v}),{answer:'raw'});assert.equal(calls,before);pass('parse failure preserves raw result for local repair');
 // Force expiry after the durable reservation, before execute starts. This
 // must have the same deadline identity as an asynchronously interrupted call.
 const expiry={...base,purpose:'deadline-before-execute',timeoutMs:100};
 const expiryHash=createHash('sha256').update(JSON.stringify({version:1,kind:expiry.kind,purpose:expiry.purpose,identity:expiry.identity})).digest('hex');
 const expiryFile=join(directory,'external-calls',expiryHash+'.json'),realNow=Date.now,start=realNow(),expiryCalls=calls;
 Date.now=()=>existsSync(expiryFile)?start+1000:start;
 try{await assert.rejects(externalCall(expiry),e=>(e as {code:string;classification:string}).code==='external_deadline'&&(e as {classification:string}).classification==='deadline_unknown');}
 finally{Date.now=realNow;}
 assert.equal(calls,expiryCalls);pass('expiry during reservation keeps deadline identity and sends no provider request');
 let release!:(v:{answer:string})=>void;
 // Keep reservation IO out of this separate late-response case; the case above
 // already tests expiry during reservation, where execute must not run.
 const hangingNow=Date.now,hangingStart=hangingNow();Date.now=()=>hangingStart;
 const hanging={...base,purpose:'unknown',timeoutMs:12,execute:async(signal:AbortSignal)=>{Date.now=hangingNow;calls++;return await new Promise<{answer:string}>(r=>{release=r;signal.addEventListener('abort',()=>{});});}};
 try{await assert.rejects(externalCall(hanging),/external_deadline/);}finally{Date.now=hangingNow;}const count=calls;
 await assert.rejects(externalCall(hanging),/pending_or_unknown/);assert.equal(calls,count);pass('deadline bounds non-cooperative transport; unknown is never submitted again');
 release({answer:'late'});await new Promise(r=>setTimeout(r,30));
 assert.deepEqual(await externalCall(hanging),{answer:'late'});assert.equal(calls,count);pass('late reply is archived and can be explicitly read without a new request');
 const controller=new AbortController();const aborted=externalCall({...base,purpose:'abort-during-reservation',signal:controller.signal});queueMicrotask(()=>controller.abort());
 await assert.rejects(aborted);assert.equal(calls,count);pass('abort during reservation sends no request');
 const [record]= (await readdir(join(directory,'external-calls'))).filter(n=>n.endsWith('.json'));
 const file=join(directory,'external-calls',record);const row=JSON.parse(await readFile(file,'utf8'));delete row.response_sha256;row.status='pending';await writeFile(file,JSON.stringify(row));
 // Identify its request from the immutable envelope rather than assuming file ordering.
 const raw=JSON.parse(await readFile(file.replace('.json','.response'),'utf8'));
 assert.equal(raw.input_sha256,row.input_sha256);
 // Fresh deterministic case for orphan-link crash.
 const orphan={...base,purpose:'orphan'};await externalCall(orphan);const rows=await readdir(join(directory,'external-calls'));
 const target=(await Promise.all(rows.filter(n=>n.endsWith('.json')).map(async n=>({n,r:JSON.parse(await readFile(join(directory,'external-calls',n),'utf8'))})))).find(v=>v.r.purpose==='orphan')!;
 delete target.r.response_sha256;target.r.status='pending';await writeFile(join(directory,'external-calls',target.n),JSON.stringify(target.r));
 const orphanCount=calls;await externalCall(orphan);assert.equal(calls,orphanCount);pass('crash between response commit and ledger link recovers locally');
 await writeFile(join(directory,'external-calls',target.n.replace('.json','.response')),'{"value":"wrong"}');
 await assert.rejects(externalCall(orphan),/saved_result_invalid/);assert.equal(calls,orphanCount);pass('corrupt or wrong-identity archive never triggers regeneration');
 let unblock!:()=>void;const pending={...base,purpose:'concurrent',execute:async()=>{calls++;await new Promise<void>(r=>unblock=r);return 'one';}};
 const first=externalCall(pending);while(!unblock)await new Promise(r=>setTimeout(r,1));
 await assert.rejects(externalCall(pending),/pending_or_unknown/);unblock();await first;pass('concurrent same input reserves only one external submission');
 assert.equal(externalFailure(new ExternalHttpError(404)),'configuration');assert.equal(externalFailure(new ExternalHttpError(503)),'remote');assert.equal(externalRecovery('remote'),'lookup_result');assert.equal(externalRecovery('local_validation'),'repair_local');pass('remote retryable class does not grant duplicate model submission');
 const capability={endpoint:'offline',model:'m',account:'sha'};await recordExternalCapability(directory,capability,404);assert.equal((await readExternalCapability(directory,capability))?.transport_status,'unsupported');
 assert.equal(await readExternalCapability(directory,{...capability,model:'other'}),undefined);assert.equal(await readExternalCapability(directory,capability,Date.now()+700_000),undefined);
 await recordExternalCapability(directory,capability,503);assert.equal((await readExternalCapability(directory,capability))?.http_status,404);pass('capability scoped and expires; 5xx does not become unsupported');
 let fetches=0;const f={directory,kind:'asr' as const,purpose:'fetch-offline',scope:{model:'m'},endpoint:'https://offline.test',init:{method:'POST',body:'known',headers:{Authorization:'Bearer secret','Content-Type':'application/json'}},fetch:(async()=>{fetches++;return new Response('{"incomplete":true}',{status:200});}) as typeof fetch};
 assert.deepEqual(await (await externalFetch(f)).json(),{incomplete:true});await externalFetch(f);assert.equal(fetches,1);pass('fetch body archived before downstream JSON/schema interpretation');
 const unsupported={...f,endpoint:'https://offline.invalid',fetch:(async()=>{fetches++;return new Response('unsupported',{status:404});}) as typeof fetch};
 await assert.rejects(externalFetch(unsupported),/external_http_404/);const priorFetches=fetches;
 await assert.rejects(externalFetch({...unsupported,init:{...unsupported.init,body:'other'}}),/capability_unsupported/);assert.equal(fetches,priorFetches);pass('unsupported capability preflight is zero-call and does not reserve a false submission');
 const aliasCase={...base,purpose:'request-alias',requestId:'first-id'};await externalCall(aliasCase);const aliasCount=calls;
 await externalCall({...aliasCase,requestId:'second-id'});assert.equal(calls,aliasCount);assert.deepEqual(await readSavedExternalResponse(directory,'second-id'),{answer:'raw'});pass('new operation ID alias finds the reused raw response for later local repair');
 const delayed={...base,purpose:'expired-preflight',requestId:'expired-preflight',timeoutMs:10,preflight:async()=>{await new Promise(r=>setTimeout(r,40));}};
 const preflightCalls=calls;await assert.rejects(externalCall(delayed),/deadline_before_submission/);assert.equal(calls,preflightCalls);
 await externalCall({...delayed,timeoutMs:100,preflight:async()=>{}});assert.equal(calls,preflightCalls+1);pass('expired local preflight creates no unknown submission reservation');
 const conflictCount=calls;await assert.rejects(externalCall({...aliasCase,identity:{new:'input'}}),/request_id_conflict/);
 await externalCall({...aliasCase,requestId:'third-id',identity:{new:'input'}});assert.equal(calls,conflictCount+1);pass('conflicting request ID cannot poison a new semantic request reservation');
 const aliasDir=join(directory,'external-calls',`request-${createHash('sha256').update('broken-alias').digest('hex')}.json`);await mkdir(aliasDir);
 await assert.rejects(externalCall({...base,purpose:'alias-storage',requestId:'broken-alias'}));await rm(aliasDir,{recursive:true});
 const repairCount=calls;await externalCall({...base,purpose:'alias-storage',requestId:'broken-alias'});assert.equal(calls,repairCount+1);pass('alias storage repair can proceed because no provider reservation was created');
 const corrupt=join(directory,'external-calls',`${'0'.repeat(64)}.json`);await writeFile(corrupt,'{broken');
 assert.deepEqual(await readSavedExternalResponse(directory,'second-id'),{answer:'raw'});pass('unrelated corrupt ledger cannot block requested raw recovery');
 const eventRow=(await Promise.all((await readdir(join(directory,'external-calls'))).filter(n=>n.endsWith('.json')&&!n.startsWith('request-')&&!n.startsWith('000')).map(async n=>({n,r:JSON.parse(await readFile(join(directory,'external-calls',n),'utf8'))})))).find(v=>v.r.purpose==='request-alias')!;
 const eventPath=join(directory,'external-calls',eventRow.n.replace('.json','.events'));await rm(eventPath,{force:true});await mkdir(eventPath);
 await externalCall({...aliasCase,readOnly:true});pass('unwritable optional telemetry cannot discard a paid result');
 const storage={...base,purpose:'archive-storage-failure'};const storageHash=createHash('sha256').update(JSON.stringify({version:1,kind:storage.kind,purpose:storage.purpose,identity:storage.identity})).digest('hex');
 await mkdir(join(directory,'external-calls',`${storageHash}.response`));
 await assert.rejects(externalCall(storage),e=>(e as {classification:string}).classification==='local_storage');pass('archive storage error is local repair, never remote transport');
 const headerF={...f,endpoint:'https://header.offline',init:{...f.init,headers:{...f.init.headers,'X-Model':'first'}}};await externalFetch(headerF);const headerCount=fetches;
 await externalFetch({...headerF,init:{...headerF.init,headers:{...headerF.init.headers,'X-Model':'second'}}});assert.equal(fetches,headerCount+1);pass('semantic header changes do not reuse the wrong response');
 await assert.rejects(externalFetch({...f,init:{...f.init,body:new Uint8Array([1])}}),/frozen_string/);pass('unsupported non-string body cannot collide with empty input');
 const echoed={...f,endpoint:'https://echo.offline',fetch:(async()=>new Response('echo secret',{status:500})) as typeof fetch};
 await assert.rejects(externalFetch(echoed),/credential_echo_rejected/);
 for(const file of (await readdir(join(directory,'external-calls'))).filter(n=>n.endsWith('.response'))){try{assert.equal((await readFile(join(directory,'external-calls',file),'utf8')).includes('echo secret'),false);}catch(e){if((e as NodeJS.ErrnoException).code!=='EISDIR')throw e;}}pass('credential echo is never persisted or used');
 const capabilityFault=join(directory,'capability-fault');await mkdir(capabilityFault);await writeFile(join(capabilityFault,'external-capabilities'),'blocked');
 const capabilityFetch={...f,directory:capabilityFault,endpoint:'https://capability-fault.offline'};
 const capCount=fetches;await externalFetch(capabilityFetch);await externalFetch(capabilityFetch);assert.equal(fetches,capCount+1);pass('optional capability cache failure cannot discard a received result');
 const noRecordCount=(await readdir(join(directory,'external-calls'))).length;
 await assert.rejects(externalCall({...base,purpose:'never-paid',readOnly:true}),/saved_result_missing/);assert.equal((await readdir(join(directory,'external-calls'))).length,noRecordCount);pass('read-only lookup never reserves a new request');
 const report=await summarizeExternalCalls(directory);assert.ok(report.records>0);assert.ok(report.late_responses>0);assert.ok(report.attempts>=report.records);assert.ok(report.unreadable_records>=2);assert.ok(report.raw_reuses>0);assert.ok(report.duplicate_submissions_prevented>0);pass('nonempty measured wait/failure summary');
 const consuming=new AbortController(),entered=Promise.withResolvers<void>(),releaseConsume=Promise.withResolvers<void>();
 const consumingCase={...base,purpose:'abort-while-consuming',requestId:'abort-while-consuming'};
 const processing=externalCall({...consumingCase,signal:consuming.signal,consume:async value=>{
   entered.resolve();await releaseConsume.promise;return value;
 }});
 await entered.promise;consuming.abort(Error('consumption cancelled'));releaseConsume.resolve();
 await assert.rejects(processing,/consumption cancelled/);
 assert.deepEqual(await readSavedExternalResponse(directory,'abort-while-consuming'),{answer:'raw'});
 const clock=Date.now,capabilityTime=clock();
 try{
  const old={...f,endpoint:'https://expiry.offline.invalid',fetch:async()=>new Response('unsupported',{status:404})};
  await assert.rejects(externalFetch(old),/external_http_404/);
  Date.now=()=>capabilityTime+601_000;
  await assert.rejects(externalFetch({...old,readOnly:true}),/external_http_404/);
  const fresh=await externalFetch({...old,init:{...old.init,body:'new'},fetch:async()=>new Response('supported')});
  assert.equal(await fresh.text(),'supported');
 }finally{Date.now=clock;}
 const used={...base,purpose:'used-read-replay'};
 await externalCall(used);
 const usedHash=createHash('sha256').update(JSON.stringify({version:1,kind:used.kind,purpose:used.purpose,identity:used.identity})).digest('hex');
 const usedPath=join(directory,'external-calls',usedHash+'.json'),usedBefore=await readFile(usedPath,'utf8');
 await externalCall({...used,readOnly:true,consume:async value=>{assert.equal(await readFile(usedPath,'utf8'),usedBefore);return value;}});
 assert.equal(await readFile(usedPath,'utf8'),usedBefore);
 pass('cancelled consumers preserve raw and replay cannot reset capabilities or used state');
 console.log(`${tests} external-call regression groups passed; external network/model calls 0`);
}finally{await rm(directory,{recursive:true,force:true});}
