import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ffmpegBin} from '../media-binaries';
import {ASR_AUDIO,FUNASR_MODEL,stitchAsrChunks,type AsrChunk,type SourceTranscription} from '../../shared/clipmentor-asr';
import {assertCreatorDocumentPdf,creatorDocumentHtml,renderCreatorDocument} from './creator-storyboard-pdf';
import {verifyV2StoryboardRows,v2StoryboardSpeechText} from './creator-storyboard-document';
import {planV2Storyboard} from './v2-storyboard-plan';
import {verifiedStoryboardSpeech} from './v2-source-sentences';
import {extractStoryboardSamples,readBoundStoryboardSamples,storyboardSampleFile,storyboardSampleHash} from './storyboard-frame-samples';

export async function verifyV2StoryboardBoundaries(){
  const chunk=(id:string,offset:number,end:number,text:string,start:number,finish:number):AsrChunk=>{
    const words=[{text,start_seconds:start,end_seconds:finish}];
    return {chunk_id:id,offset_seconds:offset,end_seconds:end,words,display_sentences:words,
      audio_bytes:1,audio_sha256:'a'.repeat(64),detected_language:'ms',status:'completed'};
  };
  const chunks=[chunk('chunk-1',0,240,'Dia tunjuk kotak.',236,239.2),chunk('chunk-2',238,260,'Tunjuk beg itu.',238,240.2)];
  const transcript:SourceTranscription={schema_version:1,provider:'fun-asr',model:FUNASR_MODEL,
    operation_id:'11111111-1111-4111-8111-111111111111',requested_language:'auto',
    detected_language:'ms',duration_seconds:260,fps:30,source_hash:'a'.repeat(64),audio:ASR_AUDIO,
    status:'completed',requests_attempted:2,chunks,issues:[],...stitchAsrChunks(chunks)};
  const speech=verifiedStoryboardSpeech(transcript);
  assert.deepEqual(speech.sentences,[],'conflicting overlap never comes back through the PDF transcript');
  assert(speech.unavailable.length>=1);
  assert.match(v2StoryboardSpeechText([],true),/tidak dapat disahkan/u);

  const duration=99.866667;
  const tail=chunk('tail',0,duration,'Dia tunjuk kotak.',0.64,99.87);
  const asr={...transcript,duration_seconds:duration,chunks:[tail],...stitchAsrChunks([tail])};
  const frames=[{id:'F001',seconds:0,frame:0,sample:{seconds:0,pts:0,sha256:'a'.repeat(64)}}];
  const [row]=planV2Storyboard({transcription:asr,frames});
  assert.deepEqual(row.sentences.map(s=>s.window),[[0.64,duration]]);
  assert.deepEqual(verifiedStoryboardSpeech(asr).sentences,row.sentences);
  assert.equal(tail.display_sentences![0].end_seconds,99.87,'raw ASR stays unchanged');
  const sentence=row.sentences[0],claim='V2-storyboard-'+sentence.id;
  const frame='V2-storyboard-frame-0-'+frames[0].sample.sha256;
  const analysis={source:{asset_id:'v',sourceContentHash:asr.source_hash,fps:asr.fps,duration_seconds:duration},
    source_transcription:asr,evidence:[
      {evidence_id:claim,text:sentence.text,status:'source_asr_not_listening_verified',source_ids:['v'],source_range_seconds:sentence.window},
      {evidence_id:frame,text:'Kotak.',source_frame:0,time_seconds:0,source_range_seconds:[0,0],source_ids:['v'],
        status:'structured_blueprint_observation',observation_method:'source_frame_contact_sheet',call_status:'succeeded'},
    ]} as Parameters<typeof verifyV2StoryboardRows>[0];
  const document={title:'Produk',source_sha256:asr.source_hash,rows:[{source_range_seconds:row.range,
    source_frames:[0],source_samples:[frames[0].sample],visible_evidence_ids:[frame],claim_evidence_ids:[claim],
    information_ms:v2StoryboardSpeechText([sentence.text],false),shot_ms:'Kotak.'}]};
  verifyV2StoryboardRows(analysis,document);
  document.rows[0].claim_evidence_ids=[];
  assert.throws(()=>verifyV2StoryboardRows(analysis,document),/sentence_binding_changed/);
  document.rows[0].claim_evidence_ids=[claim];
  analysis.evidence[0].source_range_seconds=[0.64,99.87];
  assert.throws(()=>verifyV2StoryboardRows(analysis,document),/original_excerpt_changed/);
  tail.display_sentences![0].end_seconds=duration+0.02;
  assert.throws(()=>verifiedStoryboardSpeech(asr),/sentence_binding_changed/);
  assert.throws(()=>planV2Storyboard({transcription:asr,frames}),/sentence_binding_changed/);

  const work=await mkdtemp(join(tmpdir(),'cm-v2-storyboard-boundary-'));
  try{
    const file=join(work,'vfr.mp4'), samples=join(work,'initial'), replay=join(work,'replay'), tamper=join(work,'tamper');
    await Promise.all([samples,replay,tamper].map(path=>mkdir(path)));
    execFileSync(ffmpegBin(),['-v','error','-f','lavfi','-i','testsrc2=s=96x160:r=10:d=2',
      '-vf',"settb=1/1000,setpts='if(lt(N,5),N*40,200+(N-5)*220)'",
      '-fps_mode','vfr','-enc_time_base','1/1000','-video_track_timescale','1000','-c:v','libx264','-threads','1',file]);
    const signal=AbortSignal.timeout(40000);
    const original=await extractStoryboardSamples(file,samples,'1',signal);
    const firstBytes=await readFile(storyboardSampleFile(samples,0));
    const secondBytes=await readFile(storyboardSampleFile(samples,1));
    const a={...original[0],sha256:storyboardSampleHash(firstBytes)};
    const b={...original[1],sha256:storyboardSampleHash(secondBytes)};
    assert.equal(Math.round(a.seconds*2),Math.round(b.seconds*2),'nominal slots can collide on VFR');
    assert.notEqual(a.pts,b.pts);
    const bound=await readBoundStoryboardSamples(file,replay,[a,b],signal);
    assert.deepEqual(bound.get(b.pts),secondBytes);
    await assert.rejects(readBoundStoryboardSamples(file,tamper,[{...b,sha256:a.sha256}],signal),/frame_sample_changed/);
    const shot='Aksi yang dirakam dekat dengan kamera.';
    const quote=v2StoryboardSpeechText([('Ini cara saya tunjuk barang kepada kawan saya di rumah dan saya ambil satu untuk cuba sendiri ').repeat(8).trim()+'.']);
    assert(quote.length>700);
    const picture='data:image/jpeg;base64,'+firstBytes.toString('base64');
    const row={source_range_seconds:[0,57] as [number,number],source_frames:[0],source_samples:[a],
      shot_ms:shot,information_ms:quote,visible_evidence_ids:['frame'],claim_evidence_ids:['sentence']};
    const html=creatorDocumentHtml('Produk Pilihan',{source_sha256:'a'.repeat(64),title:'Produk Pilihan',
      rows:[{...row,information_ms:'Teks pendek.'},row,{...row,information_ms:'Teks akhir.'}]},
      [[picture],[picture],[picture]],picture);
    const pdf=await renderCreatorDocument(html,signal);
    assert.equal(pdf.pages,3);
    await assertCreatorDocumentPdf(pdf.bytes,[quote,'Teks pendek.','Teks akhir.'],3);
  }finally{await rm(work,{recursive:true,force:true});}
}
