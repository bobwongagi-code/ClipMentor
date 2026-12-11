import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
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
} finally {
  globalThis.fetch = originalFetch;
  await rm(root,{recursive:true,force:true});
}
