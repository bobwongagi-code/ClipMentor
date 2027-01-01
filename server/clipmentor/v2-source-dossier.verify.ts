import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, mkdir, readdir, rm, writeFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import type {ProductionTask} from './production-types';
import type {BlueprintCheckpoint} from './v2-stage-checkpoints';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const root = await mkdtemp(join(tmpdir(),'cm-source-retry-'));
const originalFetch = globalThis.fetch;
try {
  process.env.OPENCHATCUT_DATA_DIR = root;
  process.env.OPENCHATCUT_DEV_PROFILE_ID = randomUUID();
  const {seedKeystore,setKeys} = await import('../keystore');
  const {uploadDir} = await import('../media-dir');
  const {ffmpegBin} = await import('../media-binaries');
  const {sha256File} = await import('../../shared/node-content-hash');
  const {prepareV2SourceDossier,readV2ProductReference} = await import('./v2-source-dossier');
  const endpoint = 'https://fixture.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
  seedKeystore({CLIPMENTOR_FUNASR_API_KEY:'fixture',CLIPMENTOR_FUNASR_ENDPOINT:endpoint,R2_ENABLED:'0'});
  let calls = 0;
  globalThis.fetch = async url=>{
    assert.equal(url,endpoint);
    calls++;
    return Response.json({output:{sentence:{text:'Hai.',words:[{text:'Hai.',begin_time:100,end_time:500}]}}});
  };
  await mkdir(uploadDir(),{recursive:true});
  const {default:sharp} = await import('sharp');
  const picturePath = join(uploadDir(),'reference.png');
  await sharp({create:{width:1000,height:500,channels:3,background:'white'}}).png().toFile(picturePath);
  const hash = await sha256File(picturePath);
  const asset = {id:'image',kind:'image' as const,src:'/media/uploads/reference.png',name:'reference.png',
    sourceContentHash:hash,width:1000,height:500,durationInFrames:1};
  const binding = {productAssetId:asset.id,productAssetHash:hash};
  const reference = await readV2ProductReference([asset],binding);
  const meta = await sharp(reference).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height],['jpeg',768,384]);
  await assert.rejects(readV2ProductReference([asset],{...binding,productAssetId:'another'}),/blueprint_image_binding/);
  await writeFile(picturePath,'changed');
  await assert.rejects(readV2ProductReference([asset],binding),/blueprint_image_hash_changed/);
  const file = join(uploadDir(),'fixture.mp4');
  execFileSync(ffmpegBin(),['-v','error','-f','lavfi','-i','color=s=96x160:r=30','-f','lavfi','-i','sine=frequency=440',
    '-t','2','-c:v','libx264','-c:a','aac',file]);
  const source = {id:'source',kind:'video' as const,src:'/media/uploads/fixture.mp4',name:'fixture.mp4',
    width:96,height:160,durationInFrames:60,sourceContentHash:await sha256File(file)};
  const input = {source,projectId:'fixture',taskId:randomUUID(),metrics:null,signal:AbortSignal.timeout(30000)};
  const first = await prepareV2SourceDossier(input);
  await setKeys({CLIPMENTOR_FUNASR_API_KEY:'',CLIPMENTOR_FUNASR_ENDPOINT:''});
  const second = await prepareV2SourceDossier(input);
  assert.equal(first.transcription.operation_id,input.taskId);
  assert.equal(first.transcription.status,'completed');
  assert.deepEqual(second.transcription,JSON.parse(JSON.stringify(first.transcription)));
  assert.equal(calls,1);
  await assert.rejects(prepareV2SourceDossier({...input,projectId:'different'}),/blueprint_source_asr_receipt_stale/);
  await assert.rejects(prepareV2SourceDossier({...input,taskId:randomUUID()}),/credential is not configured/);
  assert.equal(calls,1);
  const {streamReply}=await import('./v2-model-stream.verify-suite');
  const {generateV2Blueprint}=await import('./v2-blueprint-generator');
  const {stageCheckpoints}=await import('./v2-stage-checkpoints');
  const {astraKeychain}=await import('../astra-credentials');
  const supported=astraKeychain.supported;
  const oldTmp=process.env.TMPDIR;
  const unhandled:unknown[]=[];
  const onUnhandled=(error:unknown)=>unhandled.push(error);
  const scratch=async()=>(await readdir(root)).filter(name=>name.startsWith('clipmentor-v2-'));
  const waitUntil=async(ready:()=>boolean)=>{
    const end=performance.now()+4000;
    while (!ready()) {
      assert.ok(performance.now()<end,'DAG dependency did not resolve');
      await pause(2);
    }
  };
  const notes={format_hook:'',closing_cta:{kind:'none',setup_anchor:'',payoff_anchor:'',technique:'',limit:''},
    teaching_turns:[{setup_anchor:'F001',turn_anchor:'F001',payoff_anchor:'F001',value_relation:'new',
      uses_scene:false,observation:'画面颜色保持不变。',buyer_delta:{before:'颜色未知',essentials:['黑色'],limit:'仅颜色',
        contribution:'attribute',loss:'detail',equivalent_to:0}}]};
  process.on('unhandledRejection',onUnhandled);
  try {
    process.env.TMPDIR=root;
    astraKeychain.supported=false;
    seedKeystore({ROOTIFY_GATEWAY_API_KEY:'fixture-only',R2_ENABLED:'0'});
    for (const mode of ['video','audio','notes-failed','cancelled','background-failed','unreserved']) {
      const controller=new AbortController();
      const release=Promise.withResolvers<void>();
      const video=Promise.withResolvers<Response>();
      let active:AbortSignal|undefined;
      let settled=false;
      const dossier=await prepareV2SourceDossier({...input,needsStoryboard:true,signal:controller.signal,
        deferBackground:true,verifyAssets:async signal=>{
          active=signal;
          await release.promise;
          settled=true;
          if (mode==='background-failed'||mode==='notes-failed') throw Error('injected_asset_failure');
        }});
      const background=dossier.background!;
      assert.equal((await scratch()).length,1);
      if (mode==='unreserved') {
        await background.close();
        assert.deepEqual(await scratch(),[]);
        continue;
      }
      dossier.productReference=reference;
      const sent:string[]=[];
      let bound=false;
      const snapshots:BlueprintCheckpoint[]=[];
      const cp=stageCheckpoints({feedbackUsed:false,repairs:0} as ProductionTask,async row=>{
        snapshots.push(structuredClone(row));
      },'op',source.sourceContentHash,()=>{
        assert.ok(settled && dossier.storyboardPlan?.length && dossier.sheets.length);
        bound=true;
        return {plan:dossier.storyboardPlan};
      });
      globalThis.fetch=async (_url,init)=>{
        const body=JSON.parse(String(init!.body));
        const parts=body.contents[0].parts;
        const payload=JSON.parse(parts[2].text);
        assert.equal(parts[1].inlineData.data,reference.toString('base64'));
        const observing=!!body.generationConfig.responseSchema.properties.format_hook;
        const route=observing?parts.at(-1).inlineData.mimeType:'draft';
        sent.push(route);
        if (observing) assert.deepEqual(payload.frames,dossier.frames.map(({id,seconds})=>({id,seconds})));
        if (route==='video/mp4') {
          assert.equal(parts.length,4);
          assert.equal(dossier.storyboardPlan,undefined);
          assert.equal(dossier.sheets.length,0);
          return video.promise;
        }
        assert.ok(settled);
        assert.equal(parts[3].inlineData.data,dossier.sheets[0].toString('base64'));
        if (route==='audio/mp3') return streamReply(notes);
        assert.ok(bound);
        assert.equal(payload.storyboard_frames[0].id,dossier.storyboardPlan![0].id);
        return new Response(null,{status:403}); // stop after inspecting draft; never send a real request
      };
      const run=generateV2Blueprint({dossier,brief:'',product:{name:'fixture',category:'fixture'},checkpoints:cp,
        policy:{allowRetry:mode==='audio'},signal:controller.signal});
      const expected=mode==='notes-failed'?/notes HTTP 403/:mode==='cancelled'?/test_cancel/:
        mode==='background-failed'?/injected_asset_failure/:/draft HTTP 403/;
      const checked=assert.rejects(run,expected);
      try {
        // Both real planning and sharp composition finish while the first notes response is held open.
        await waitUntil(()=>!!active && !!dossier.storyboardPlan?.length && !!dossier.sheets.length);
        assert.deepEqual(sent,['video/mp4']);
        assert.equal(bound,false);
        assert.equal((await scratch()).length,1);
        if (mode==='notes-failed') {
          video.resolve(new Response(null,{status:403}));
          await checked;
          const closing=background.close();
          assert.ok(active?.aborted);
          assert.equal((await scratch()).length,1);
          release.resolve();
          await closing;
        } else if (mode==='cancelled') {
          controller.abort(Error('test_cancel'));
          video.reject(controller.signal.reason);
          assert.ok(active?.aborted);
          release.resolve();
          await checked;
        } else {
          if (mode==='background-failed') {
            release.resolve();
            await waitUntil(()=>settled);
            await pause(5); // the rejection must already be observed before notes finishes
          }
          video.resolve(mode==='audio'?new Response(null,{status:415}):streamReply(notes));
          if (mode==='video') await waitUntil(()=>snapshots.length===1);
          else await pause(5);
          assert.deepEqual(sent,['video/mp4']);
          assert.equal(bound,false);
          release.resolve();
          await checked;
          assert.ok(snapshots[0].notes);
          assert.equal(snapshots[0].scope,undefined);
          if (mode==='background-failed') assert.deepEqual(sent,['video/mp4']);
          else {
            assert.ok(cp?.saved.scope);
            assert.deepEqual(sent,mode==='audio'?['video/mp4','audio/mp3','draft']:['video/mp4','draft']);
          }
        }
      } finally {
        release.resolve();
        video.resolve(new Response(null,{status:403}));
        await background.close();
      }
      assert.ok(settled);
      assert.deepEqual(await scratch(),[]);
      await pause(0);
      assert.deepEqual(unhandled,[]);
    }
    console.log('Batch 2 DAG PASS · mock notes overlaps real plan and sheets, both joins, delayed scope, failure/cancel cleanup, zero unhandled rejections');
  } finally {
    process.off('unhandledRejection',onUnhandled);
    astraKeychain.supported=supported;
    if (oldTmp===undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR=oldTmp;
  }
  // Reuse this runner's isolated media profile. The single-track fixture allows no network at all.
  globalThis.fetch=async()=>assert.fail('V3 offline fixture attempted a network request');
  const {verifyV3}=await import('./v3-blueprint.verify-suite');
  await verifyV3(root);
} finally {
  globalThis.fetch = originalFetch;
  await rm(root,{recursive:true,force:true});
}
