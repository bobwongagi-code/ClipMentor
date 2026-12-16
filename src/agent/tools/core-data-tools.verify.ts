import assert from 'node:assert/strict';
import { resolveTrackId } from '../../editor/timelineTypes';
import { makeDraft } from '../../editor/store';
import { docFromTimeline } from '../../persist/projectStore';
import type { AgentContext } from '../context';
import { execCoreDataTool } from './core-data-tools';

const doc = docFromTimeline({
  fps: 30, width: 1920, height: 1080, selectedId: null,
  trackOrder: ['A1'], tracks: { A1: { kind: 'audio' } },
  items: [{ id: 'audio', track: 'A1', startFrame: 0, durationInFrames: 60, srcInFrame: 7, playbackRate: 2, name: 'audio', kind: 'audio', src: '/media/a.mp3', sourceAssetId: 'asset-a', volume: 0.7, fadeInFrames: 2, fadeOutFrames: 5, keyframes: { volume: [{ frame: 0, value: 1, easing: 'easeOut' }] } }],
});
doc.assets.push({ id: 'asset-a', name: 'audio', kind: 'audio', src: '/media/a.mp3', durationInFrames: 200 });
const draft = makeDraft(doc);
const ctx = { commands: draft.commands, getState: draft.getState, getDoc: draft.getDoc, getCreativeMode: () => null, templates: [], audio: [] } as AgentContext;
const result = execCoreDataTool('read_timeline', {}, ctx) as { items: Array<Record<string, unknown>> };
assert.deepEqual(
  {
    src: result.items[0]?.src,
    sourceAssetId: result.items[0]?.sourceAssetId,
    resolvedSourceAssetId: result.items[0]?.resolvedSourceAssetId,
    linkStatus: result.items[0]?.linkStatus,
    keyframes: result.items[0]?.keyframes,
    transform: result.items[0]?.transform,
    filters: result.items[0]?.filters,
    volume: result.items[0]?.volume,
    fadeInFrames: result.items[0]?.fadeInFrames,
    fadeOutFrames: result.items[0]?.fadeOutFrames,
    sourceStartFrame: result.items[0]?.sourceStartFrame,
    sourceDurationInFrames: result.items[0]?.sourceDurationInFrames,
    sourceEndFrameExclusive: result.items[0]?.sourceEndFrameExclusive,
  },
  {
    src: '/media/a.mp3', sourceAssetId: 'asset-a', resolvedSourceAssetId: 'asset-a', linkStatus: 'linked',
    keyframes: { volume: [{ frame: 0, value: 1, easing: 'easeOut' }] }, transform: null, filters: null, volume: 0.7, fadeInFrames: 2, fadeOutFrames: 5,
    sourceStartFrame: 7, sourceDurationInFrames: 120, sourceEndFrameExclusive: 127,
  },
  'read_timeline shares the full media/state projection',
);
const text = makeDraft(docFromTimeline({fps:30,width:720,height:1280,selectedId:null,
  trackOrder:['C1','V1','V2'],tracks:{C1:{kind:'caption'},V1:{kind:'video'},V2:{kind:'video'}},
  items:[{id:'label',name:'label',kind:'text',track:'V1',startFrame:0,durationInFrames:30}],
}));
const initialTrack=text.getState().items[0].track;
const targetTrack=resolveTrackId(text.getState(),'V2','video');
const move = (track:string)=>execCoreDataTool('move_item',{itemId:'label',track,startFrame:0},
  {...ctx,commands:text.commands,getDoc:text.getDoc,getState:text.getState});
assert.deepEqual(move('C1'),{error:'no compatible track C1'});
assert.equal(text.getState().items[0].track,initialTrack);
assert.deepEqual(move('V2'),{ok:true,itemId:'label'});
assert.equal(text.getState().items[0].track,targetTrack);
console.log('core-data-tools.verify: shared timeline projection passed');
