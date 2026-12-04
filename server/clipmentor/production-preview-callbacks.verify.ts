import assert from 'node:assert/strict';
import {scheduledPreviewCallback} from './production-preview-callbacks';
import type {Scene,PictureLayer} from '../../src/clipmentor/transition-check';

const ref={source_unit:'opening',source_hash:'a'.repeat(64),source_frame:30};
const clip:PictureLayer={kind:'video',origin:'original_video',parent_source_hash:ref.source_hash,parent_fps:30,
 source_start_seconds:0,item_id:'clip',track:'base',item_start_frame:0,item_end_frame:120,layout_digest:'',render_digest:'',render_state:{}};
const units=[{unit_id:'opening',output_range_seconds:[0,2] as const},{unit_id:'current',output_range_seconds:[2,6] as const}];
const voice={channel:'narration',text:'The item shown earlier.',start_seconds:3,end_seconds:5};
const scenes:Scene[]=[{kind:'composition',start_frame:0,end_frame:120,layers:[clip]}];
const check=(layers=scenes,groups:Parameters<typeof scheduledPreviewCallback>[5]=units,slots=[voice],citation=ref)=>
 scheduledPreviewCallback(citation,{unit_id:'current',narration:voice.text},layers,24,30,groups,slots);
assert.deepEqual(check(),{status:'scheduled',output_frame:24,output_seconds:1,slot_index:0});
const replace=(v:Partial<PictureLayer>,start=0,end=120):Scene[]=>[{kind:'composition',start_frame:start,end_frame:end,layers:[{...clip,...v}]}];
assert.equal(check(replace({playback_rate:2}),units,[voice],{...ref,source_frame:1}).status,'unresolved');
assert.equal(check(replace({parent_source_hash:'b'.repeat(64)})).status,'unresolved');
assert.equal(check(replace({parent_fps:24})).status,'unresolved');
assert.equal(check(replace({},0,24)).status,'unresolved','the exclusive last frame cannot play');
assert.equal(check(replace({origin:'source_frame',kind:'image',source_start_seconds:1},72,96)).status,'unresolved');
assert.equal(check(scenes,[...units,{unit_id:'overlap',output_range_seconds:[.9,1.1]}]).status,'unresolved');
assert.equal(check(scenes,units,[voice,voice]).status,'unresolved');
assert.equal(check([],units,[voice]).status,'unresolved');
assert.equal(check(replace({origin:'source_frame',kind:'image',source_start_seconds:1},12,13)).status,'scheduled');
assert.equal(check(scenes,units,[{...voice,text:'Changed line.'}]).status,'unresolved');
console.log('Composition callback timing, native source frame, voice slot and ambiguity checks passed.');
