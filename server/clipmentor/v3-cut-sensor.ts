import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {ffmpegBin, ffprobeBin} from '../media-binaries';
import protocol from './protocol-v3.6r.json' with {type:'json'};

const rule = protocol.sensor;
const size = 576 * 1024 * 3;
type Feature = {brightness:number; layout:number[]; sides:number[]; ring:number; l1:number};
export type Cut = {original_s:number; source_channel:'scene'|'center'|'both'; score:number;
  status:'edge'|'flash_candidate'|'overlay_candidate'|'suppressed'|'limit'|'kept'};
export type Detection = {candidates:Cut[]; kept:Cut[]; degraded?:string};

function median(values:number[]) {
  values.sort((a,b)=>a-b);
  return (values[(values.length-1)>>1]+values[values.length>>1])/2;
}

// The centre and the four disjoint sides are measured on decoded RGB, before temporal sampling.
function feature(image:Buffer, previous?:Buffer):Feature {
  const layout=Array<number>(16).fill(0), sums=[0,0,0,0,0];
  for(let y=0, i=0;y<1024;y++) {
    const row=(y>>8)*4;
    for(let x=0;x<576;x++,i+=3) {
      layout[row+Math.floor(x/144)]+=image[i]+image[i+1]+image[i+2];
      if(!previous)continue;
      const region=y<154?0:y>=768?1:x<86?2:x>=490?3:4;
      sums[region]+=Math.abs(image[i]-previous[i])+Math.abs(image[i+1]-previous[i+1])+Math.abs(image[i+2]-previous[i+2]);
    }
  }
  const centre=404*614*3;
  const areas=[576*154,576*256,86*614,86*614];
  return {brightness:layout.reduce((a,b)=>a+b)/size,layout:layout.map(s=>Number((s/(256*144*3)).toFixed(4))),
    sides:areas.map((area,i)=>sums[i]/(3*area)),ring:sums.slice(0,4).reduce((a,b)=>a+b)/(size-centre),l1:sums[4]/centre};
}

async function features(path:string, filter:string, signal:AbortSignal) {
  const child=spawn(ffmpegBin(),['-nostdin','-v','error','-i',path,'-an','-vf',filter+',format=rgb24',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{stdio:['ignore','pipe','ignore']});
  let failed=false;
  child.on('error',()=>{failed=true;});
  const closed=new Promise<boolean>(resolve=>child.once('close',code=>resolve(!failed&&code===0)));
  const kill=()=>child.kill('SIGKILL');
  signal.addEventListener('abort',kill,{once:true});
  try {
    signal.throwIfAborted();
    const result:Feature[]=[];
    const buffers=[Buffer.allocUnsafe(size),Buffer.allocUnsafe(size)];
    let offset=0;
    for await(const chunk of child.stdout) {
      for(let from=0;from<chunk.length;) {
        const idx=result.length%2;
        const n=chunk.copy(buffers[idx],offset,from,from+Math.min(size-offset,chunk.length-from));
        offset+=n;
        from+=n;
        if(offset===size) {
          result.push(feature(buffers[idx],result.length?buffers[1-idx]:undefined));
          offset=0;
        }
      }
    }
    if(!await closed || offset)throw Error('rgb_decode');
    return result;
  } finally {
    signal.removeEventListener('abort',kill);
    if(child.exitCode===null)kill();
    await closed;
  }
}

type Score={t:number; scene:number};
function flashes(pts:Score[], frames:Feature[]) {
  const marked=new Set<number>();
  const distance=(a:number,b:number)=>frames[a].layout.reduce((sum,x,k)=>sum+Math.abs(x-frames[b].layout[k]),0);
  for(let i=1;i<pts.length-1;i++) {
    const peak=frames[i].brightness;
    if(peak<Math.max(frames[i-1].brightness,frames[i+1].brightness))continue;
    const flank=(step:number)=>{
      for(let j=i+step;pts[j]&&Math.abs(pts[j].t-pts[i].t)<=rule.merge_s;j+=step) {
        if(peak-frames[j].brightness>=rule.flash_prominence)return j;
      }
    };
    const a=flank(-1),b=flank(1);
    if(a!==undefined&&b!==undefined&&distance(a,b)<Math.min(distance(a,i),distance(b,i))) {
      for(let j=a+1;j<=b;j++)marked.add(j);
    }
  }
  return marked;
}

export function classifyCuts(pts:Score[], frames:Feature[], start:number, end:number):Detection {
  if(!pts.length||frames.length!==pts.length||pts.some(({t},i)=>t<start-.0001||t>=end+.0001||i>0&&t<=pts[i-1].t))throw Error('pts');
  const bright=flashes(pts,frames),candidates:Cut[]=[],kept:Cut[]=[];
  for(let j=1;j<pts.length;j++) {
    const {t,scene}=pts[j],f=frames[j],k=rule.neighbors_each_side;
    const others=frames.slice(Math.max(1,j-k),j).concat(frames.slice(j+1,j+k+1));
    const g=scene>rule.scene_gt;
    const r=f.l1>=rule.l1_min && others.length>0 && f.l1>rule.multiplier_gt*median(others.map(z=>z.l1));
    if(!g&&!r)continue;
    const quiet=f.sides.some((v,index)=>v<rule.ring_min&&v<=(others.length?median(others.map(z=>z.sides[index])):0));
    const edge=Number((t-rule.offset_s).toFixed(6))<Math.max(start,pts[0].t)||Number((t+rule.offset_s).toFixed(6))>=end;
    candidates.push({original_s:t,source_channel:g&&r?'both':g?'scene':'center',
      score:Math.max(g?scene/rule.scene_gt:0,r?f.l1/rule.l1_min:0),
      status:edge?'edge':bright.has(j)?'flash_candidate':f.ring<rule.ring_min||quiet?'overlay_candidate':'kept'});
  }
  const cap=Math.min(8,Math.max(4,Math.ceil((end-start)/2)));
  for(const candidate of [...candidates].sort((a,b)=>b.score-a.score||a.original_s-b.original_s)) {
    if(candidate.status!=='kept')continue;
    if(kept.some(other=>Math.abs(other.original_s-candidate.original_s)<=rule.merge_s+1e-7))candidate.status='suppressed';
    else if(kept.length>=cap)candidate.status='limit';
    else kept.push(candidate);
  }
  return {candidates,kept:kept.sort((a,b)=>a.original_s-b.original_s)};
}

export async function detectCuts(path:string,[start,end]:readonly number[],parent:AbortSignal,timeoutMs=60000):Promise<Detection> {
  const signal=AbortSignal.any([parent,AbortSignal.timeout(timeoutMs)]);
  // Wait for the native process to exit even when Node reports abort before close.
  const run=async(bin:string,args:string[])=>{
    signal.throwIfAborted();
    const job=promisify(execFile)(bin,args,{encoding:'utf8',maxBuffer:8*1024*1024});
    const kill=()=>job.child.kill('SIGKILL');
    signal.addEventListener('abort',kill,{once:true});
    try {return await job;} finally {signal.removeEventListener('abort',kill);}
  };
  let phase='probe';
  try {
    const info=await run(ffprobeBin(),['-v','error','-select_streams','v:0','-show_streams','-of','json',path]);
    const video=JSON.parse(info.stdout).streams[0];
    const rotated=Math.abs(video.side_data_list?.find((item:{rotation?:number})=>item.rotation!==undefined)?.rotation??video.tags?.rotate??0)%180===90;
    const [w,h]=rotated?[video.height,video.width]:[video.width,video.height];
    if(!(w/h>=.4&&w/h<=.8))return {candidates:[],kept:[],degraded:'unsupported_aspect'};
    const scale=w===576&&h===1024?'':',scale=576:1024:force_original_aspect_ratio=decrease,pad=576:1024:(ow-iw)/2:(oh-ih)/2';
    const filter=`trim=start=${start}:end=${end}${scale}`;
    phase='scene';
    const {stdout}=await run(ffmpegBin(),['-nostdin','-v','error','-i',path,'-an','-vf',
      filter+",select='gte(scene,0)',metadata=mode=print:key=lavfi.scene_score:file=-",'-fps_mode','passthrough','-f','null','-']);
    const pts=Array.from(stdout.matchAll(/pts_time:([\d.e+-]+)\s+lavfi.scene_score=([\d.e+-]+)/gu),
      m=>({t:Number(m[1]),scene:Number(m[2])}));
    phase='rgb';
    const data=await features(path,filter,signal);
    signal.throwIfAborted();
    phase='alignment';
    return classifyCuts(pts,data,start,end);
  } catch {
    parent.throwIfAborted();
    return {candidates:[],kept:[],degraded:signal.aborted?'timeout':phase};
  }
}
