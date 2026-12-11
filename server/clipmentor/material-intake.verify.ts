import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'clipmentor-素材检查-'));
process.env.OPENCHATCUT_DATA_DIR = root;
process.env.OPENCHATCUT_DEV_PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const { createMaterialIntakeHandler } = await import('./material-intake');
const { setStoredEntry } = await import('../plugins/project-store');
const { loadOfflineStoredProject } = await import('../external-agent/offline-project-store');
const { ffmpegBin } = await import('../media-binaries');
const { uploadDir } = await import('../media-dir');
const { sha256File: hashIntakeFile } = await import('../../shared/node-content-hash');
let afterHash: (() => Promise<void>) | undefined;
const intakeHashPaths: string[] = [];
const id = 'intake-regression';
const server = createServer(createMaterialIntakeHandler({ hashFile: async (file) => {
  intakeHashPaths.push(file);
  const hash = await hashIntakeFile(file), action = afterHash; afterHash = undefined;
  await action?.(); return hash;
} }));
try {
  await setStoredEntry('projects', [{ id, name: 'Intake regression', updatedAt: 1 }]);
  await setStoredEntry(`project:${id}`, {
    version: 3, assets: [], mediaFolders: [], activeTimelineId: 'timeline',
    timelines: [{ id: 'timeline', name: 'Sequence', order: 0, fps: 30, width: 1920, height: 1080,
      items: [], selectedId: null, trackOrder: ['track_v1'], tracks: { track_v1: { kind: 'video' } } },
      { id: 'other', name: 'Untouched', order: 1, fps: 30, width: 1920, height: 1080, items: [], selectedId: null }],
  });
  const videoPath = join(root, 'fixture.mp4'), imagePath = join(root, 'fixture.png'), landscape = join(root,'coded.mp4');
  execFileSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=48x32',
    '-f', 'lavfi', '-i', 'sine=frequency=500', '-t', '0.3', '-c:v', 'libx264', '-c:a', 'aac', landscape]);
  const hasDisplayRotation = execFileSync(ffmpegBin(), ['-hide_banner', '-h', 'full'], { encoding: 'utf8' })
    .includes('-display_rotation');
  execFileSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error',
    ...(hasDisplayRotation ? ['-display_rotation:v:0', '90'] : []), '-i', landscape, '-c', 'copy',
    ...(!hasDisplayRotation ? ['-metadata:s:v:0', 'rotate=90'] : []), videoPath]);
  execFileSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=32x48',
    '-frames:v', '1', '-threads', '1', imagePath]);
  const video = new Blob([new Uint8Array(await readFile(videoPath))], { type: 'video/mp4' });
  const image = new Blob([new Uint8Array(await readFile(imagePath))], { type: 'image/png' });
  const ctaPath = join(root, 'cta.png');
  execFileSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=32x48',
    '-frames:v', '1', '-threads', '1', ctaPath]);
  const cta = new Blob([new Uint8Array(await readFile(ctaPath))], { type: 'image/png' });
  function body(source = video, salesName = '销量图.png', ctaFile = cta, ctaName = 'CTA.png') {
    const form = new FormData();
    form.append('source', source, '爆款视频.mp4');
    form.append('product', image, '产品图.png');
    form.append('sales', image, salesName);
    form.append('cta', ctaFile, ctaName);
    return form;
  }
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const endpoint = `${origin}/?projectId=${id}`;
  const headers = { origin, 'sec-fetch-site': 'same-origin' };
  const submit = (form: FormData) => fetch(endpoint, { method: 'POST', headers, body: form });
  const read = () => fetch(endpoint, { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal((await fetch(endpoint)).status, 403);
  assert.deepEqual(await (await read()).json(), { receipt: null });
  assert.equal((await fetch(endpoint, { method: 'POST', body: body() })).status, 403);
  assert.equal((await submit(new FormData())).status, 409);
  const corrupt=await submit(body(new Blob(['corrupt'])));
  assert.equal(corrupt.status,409);
  assert.deepEqual(await corrupt.json(),{reason:'source',error:'原片无法播放或没有声音，请检查后再上传。'});
  const missingCta = body();
  missingCta.delete('cta');
  assert.equal((await submit(missingCta)).status, 409);
  assert.equal((await submit(body(video, '销量图.png', cta, 'CTA.jpg'))).status, 409);
  assert.equal((await submit(body(video, '销量图.png', image))).status, 409);
  assert.equal((await loadOfflineStoredProject(id))?.doc.assets.length, 0);
  assert.deepEqual((await loadOfflineStoredProject(id))?.doc.timelines.map(t=>[t.width,t.height]),[[1920,1080],[1920,1080]],
    'failed uploads leave both media and canvas unchanged');
  const directory=uploadDir();
  await mkdir(directory,{recursive:true});
  await rmdir(directory);
  await writeFile(directory,'prevent mkdir');
  try{
    const unexpected=await submit(body());
    assert.equal(unexpected.status,409);
    assert.deepEqual(await unexpected.json(),{reason:'unavailable',error:'暂时无法保存素材，请稍后再试。'});
  }finally{await rm(directory);}
  const good = await submit(body());
  const receipt = await good.json();
  assert.equal(good.status, 200, JSON.stringify(receipt));
  assert.deepEqual(await (await read()).json(), { receipt });
  let saved = await loadOfflineStoredProject(id);
  assert.equal(saved?.revision, receipt.revision);
  assert.deepEqual(saved?.doc.assets.map(a => [a.id, a.name, a.sourceContentHash]),
    receipt.assets.map((a: { id: string; name: string; sourceContentHash: string }) => [a.id, a.name, a.sourceContentHash]));
  assert.equal(saved?.doc.timelines[0]?.items.length, 0);
  assert.deepEqual([saved?.doc.timelines[0]?.width,saved?.doc.timelines[0]?.height],[720,1280],'fresh upload must replace the generic landscape canvas before planning');
  assert.deepEqual([saved?.doc.assets[0]?.width,saved?.doc.assets[0]?.height],[32,48],'coded landscape with a rotation tag must be saved using displayed dimensions');
  assert.deepEqual([saved?.doc.timelines[1]?.width,saved?.doc.timelines[1]?.height],[1920,1080],'unrelated empty timelines are not reformatted');
  const { claimBrowserProjectOwnership, releaseProjectEditOwnership } = await import('../external-agent/project-edit-ownership');
  const browser = await claimBrowserProjectOwnership(id, 'fixture-editor', receipt.revision);
  assert.equal(browser.status, 'claimed');
  const repeat = await submit(body());
  if (browser.status === 'claimed') await releaseProjectEditOwnership(browser.claim);
  assert.equal(repeat.status, 200);
  assert.deepEqual(await repeat.json(), receipt);
  const conflicting=await submit(body(video, '不同销量.png'));
  assert.equal(conflicting.status,409);
  assert.equal((await conflicting.json()).commitUncertain,undefined);
  assert.equal((await loadOfflineStoredProject(id))?.revision, receipt.revision);
  assert.equal((await readdir(uploadDir())).length, 4);
  assert(saved);
  // A saved asset pointer is not proof the bytes are still present or correct.
  const originalIds = saved.doc.assets.map(a => a.id);
  const productPath = join(uploadDir(), saved.doc.assets[1].src.split('/').at(-1)!);
  await writeFile(productPath, await readFile(ctaPath));
  assert.deepEqual(await (await read()).json(), { receipt: null }, 'Changed bytes cannot be reported as a complete saved intake');
  const broken = (await loadOfflineStoredProject(id))!;
  assert.equal((await submit(body(video, 'different-sales.png'))).status, 409);
  assert.equal((await loadOfflineStoredProject(id))?.revision, broken.revision, 'Different input cannot be used to repair a missing or corrupt slot');
  const repaired = await submit(body());
  assert.equal(repaired.status, 200, await repaired.clone().text());
  const repairedReceipt = await repaired.json();
  saved = await loadOfflineStoredProject(id); assert(saved);
  assert.deepEqual(saved.doc.assets.map(a => a.id), originalIds, 'Exact-content repair keeps asset IDs');
  assert.notEqual(saved.doc.assets[1].src, broken.doc.assets[1].src, 'Repair publishes a private verified copy instead of overwriting old bytes');
  for (const i of [0, 2, 3]) assert.deepEqual(saved.doc.assets[i], broken.doc.assets[i], 'Valid existing slots stay unchanged');
  assert.deepEqual(await (await read()).json(), { receipt: repairedReceipt });
  assert.deepEqual(await readFile(productPath), await readFile(ctaPath), 'An old corrupt object may be referenced elsewhere; repair does not delete or overwrite it');
  await rm(productPath); // Fixture-only cleanup of the synthetic obsolete object.
  const missingPath = join(uploadDir(), saved.doc.assets[2].src.split('/').at(-1)!);
  const beforeMissing = saved;
  await rm(missingPath);
  const incomplete = await (await read()).json();
  assert.deepEqual(incomplete, { receipt: null, repair: { ...repairedReceipt, missingSlots: ['sales'] } });
  const restore = (file: Blob) => {
    const form = new FormData(); form.append('sales', file, 'local-copy.png'); return submit(form);
  };
  assert.equal((await restore(cta)).status, 409, 'A different image cannot fill an existing bound slot');
  const missingRepair = await restore(image); assert.equal(missingRepair.status, 200, await missingRepair.clone().text());
  saved = await loadOfflineStoredProject(id); assert(saved);
  assert.deepEqual(saved.doc.assets.map(a => a.id), originalIds);
  assert.equal(saved.revision,beforeMissing.revision);
  assert.equal(saved.doc.assets[2].src,beforeMissing.doc.assets[2].src);
  assert.deepEqual(await readFile(missingPath),Buffer.from(await image.arrayBuffer()));
  assert.deepEqual(await (await read()).json(), { receipt: await missingRepair.json() });
  assert.equal((await readdir(uploadDir())).length, 4, 'Unused staged retry files are reclaimed');
  await rm(missingPath);
  const fullRetry = await submit(body());
  assert.equal(fullRetry.status, 200, await fullRetry.clone().text());
  assert.equal((await loadOfflineStoredProject(id))?.revision, beforeMissing.revision, 'Full retries also preserve the bound paths when files are absent');
  const startedId = 'started-intake-project';
  const startedDoc = structuredClone(saved.doc);
  const source = startedDoc.assets[0];
  startedDoc.timelines[0].items.push({
    id: 'existing-source-clip', kind: 'video', track: 'track_v1', startFrame: 0, durationInFrames: 5,
    src: source.src, sourceAssetId: source.id, name: source.name,
  });
  await setStoredEntry(`project:${startedId}`, startedDoc);
  const started = (await loadOfflineStoredProject(startedId))!;
  const boundCta = join(uploadDir(), saved.doc.assets[3].src.split('/').at(-1)!);
  await rm(boundCta);
  const startedEndpoint = `${origin}/?projectId=${startedId}`;
  const missingStarted = await (await fetch(startedEndpoint, { headers: { 'sec-fetch-site': 'same-origin' } })).json();
  assert.deepEqual(missingStarted.repair?.missingSlots, ['cta']);
  const restoreCta = new FormData(); restoreCta.append('cta', cta, 'original.png');
  const restoredStarted = await fetch(startedEndpoint, { method: 'POST', headers, body: restoreCta });
  assert.equal(restoredStarted.status, 200, await restoredStarted.clone().text());
  assert.equal((await loadOfflineStoredProject(startedId))?.revision, started.revision);
  assert.deepEqual(await readFile(boundCta), Buffer.from(await cta.arrayBuffer()));
  const beforeDrift = saved;
  afterHash = async () => {
    const changed = structuredClone(beforeDrift.doc); changed.timelines[1].name = 'Concurrent edit';
    await setStoredEntry(`project:${id}`, changed);
  };
  const staleRead = await read(); assert.equal(staleRead.status, 503, 'A receipt cannot certify the old project while its bytes are being checked');
  assert(!('receipt' in await staleRead.json()));
  saved = await loadOfflineStoredProject(id); assert(saved); assert.notEqual(saved.revision, beforeDrift.revision);
  const freshRead = await (await read()).json(); assert.equal(freshRead.receipt.revision, saved.revision);
  assert.equal((await loadOfflineStoredProject(id))?.revision, saved.revision, 'Readback does not mutate the project');
  const beforeUnsafe = saved;
  const oldSalesFile = join(uploadDir(), beforeUnsafe.doc.assets[2].src.split('/').at(-1)!);
  const unsafe = structuredClone(beforeUnsafe.doc); unsafe.assets[2].src = '/media/uploads/../fixture.png';
  await setStoredEntry(`project:${id}`, unsafe); intakeHashPaths.length = 0;
  assert.deepEqual(await (await read()).json(), { receipt: null });
  assert(!intakeHashPaths.includes(imagePath), 'An invalid old src must not be hashed outside the upload directory');
  const safeRepair = await submit(body()); assert.equal(safeRepair.status, 200);
  saved = await loadOfflineStoredProject(id); assert(saved);
  assert.deepEqual(saved.doc.assets.map(a => a.id), originalIds);
  assert(!saved.doc.assets[2].src.includes('..'));
  assert.deepEqual(await readFile(imagePath), Buffer.from(await image.arrayBuffer()), 'Repair never changes the outside file');
  await rm(oldSalesFile); // Fixture-only cleanup; the handler must not reclaim old references.

  const raceOldFile = join(uploadDir(), saved.doc.assets[1].src.split('/').at(-1)!);
  await writeFile(raceOldFile, await readFile(ctaPath));
  const otherId = 'untouched-intake-project';
  await setStoredEntry(`project:${otherId}`, structuredClone(saved.doc));
  const otherBefore = (await loadOfflineStoredProject(otherId))!;
  const gate = Promise.withResolvers<void>(); let waiting = 0;
  const settledIntakes = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const competitors = [0, 1].map(index => {
    let held = false;
    const handler = createMaterialIntakeHandler({ hashFile: async (file) => {
      const hash = await hashIntakeFile(file);
      if (!held) { held = true; waiting++; if (waiting === 2) gate.resolve(); await gate.promise; }
      return hash;
    } });
    return createServer((req, res) => { void handler(req, res).then(settledIntakes[index].resolve, settledIntakes[index].reject); });
  });
  try {
    const endpoints = await Promise.all(competitors.map(async s => {
      s.listen(0, '127.0.0.1'); await once(s, 'listening');
      const a = s.address(); assert(a && typeof a !== 'string'); return `http://127.0.0.1:${a.port}`;
    }));
    const replies = await Promise.all(endpoints.map(base => fetch(`${base}/?projectId=${id}`, {
      method: 'POST', headers: { origin: base, 'sec-fetch-site': 'same-origin' }, body: body(), signal: AbortSignal.timeout(10_000),
    })));
    await Promise.all(settledIntakes.map(done => done.promise));
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409], 'Independent handlers still have exactly one winning project commit');
    saved = await loadOfflineStoredProject(id); assert(saved);
    for (const asset of saved.doc.assets) assert.equal(await hashIntakeFile(join(uploadDir(), asset.src.split('/').at(-1)!)), asset.sourceContentHash, 'Loser cleanup cannot remove winner files');
    assert.deepEqual(saved.doc.assets.map(a => a.id), originalIds);
    assert.equal((await loadOfflineStoredProject(otherId))?.revision, otherBefore.revision, 'Another project is untouched');
    assert.deepEqual(await readFile(raceOldFile), await readFile(ctaPath), 'Even a referenced old corrupt object is untouched');
  } finally {
    gate.resolve();
    await Promise.all(competitors.map(async s => { s.closeAllConnections(); if (s.listening) await new Promise<void>(r => s.close(() => r())); }));
  }
  await rm(raceOldFile); // Fixture-owned obsolete object only.
  assert.equal((await readdir(uploadDir())).length, 4);
  const prior = saved.doc.assets.slice(0, 3);
  await rm(join(uploadDir(), saved.doc.assets[3]!.src.split('/').at(-1)!));
  await setStoredEntry(`project:${id}`, { ...saved.doc, assets: prior });
  assert.deepEqual(await (await read()).json(), { receipt: null });
  const { createServer: createViteServer } = await import('vite');
  const { registerUploadRoutes } = await import('../plugins/upload-routes');
  const cleanupServer = await createViteServer({
    root, configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    plugins: [{ name: 'intake-cleanup-regression', configureServer(vite) {
      registerUploadRoutes(vite, {
        syncLegacy: async () => undefined,
        resolveUpload: async () => { throw new Error('Unexpected media hydration in cleanup regression'); },
      });
    } }],
  });
  const cleanupHttp = createServer(cleanupServer.middlewares);
  let backfill: Response;
  try {
    cleanupHttp.listen(0, '127.0.0.1');
    await once(cleanupHttp, 'listening');
    const cleanupAddress = cleanupHttp.address();
    assert(cleanupAddress && typeof cleanupAddress !== 'string');
    const cleanupOrigin = `http://127.0.0.1:${cleanupAddress.port}`;
    const visibleUploads = async () => {
      const response = await fetch(`${cleanupOrigin}/upload/list`);
      assert.equal(response.status, 200);
      const { files } = await response.json() as { files: { name: string }[] };
      return files.map(file => file.name).sort();
    };
    const remove = (name: string) => fetch(`${cleanupOrigin}/upload?cleanup=1&name=${encodeURIComponent(name)}`, {
      method: 'DELETE', headers: { origin: cleanupOrigin, 'sec-fetch-site': 'same-origin' },
    });
    const visibleBefore = await visibleUploads();
    const staged = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    afterHash = async () => { staged.resolve(); await resume.promise; };
    const pending = fetch(endpoint, { method: 'POST', headers, body: body(), signal: AbortSignal.timeout(10_000) });
    let finalName: string;
    try {
      await Promise.race([staged.promise, pending.then(() => { throw new Error('Intake finished before the staging checkpoint'); })]);
      const expectedCta = Buffer.from(await cta.arrayBuffer());
      const files = await readdir(uploadDir());
      const stagedFiles = await Promise.all(files.map(async name => ({ name, bytes: await readFile(join(uploadDir(), name)) })));
      const stagedCta = stagedFiles.find(entry => entry.bytes.equals(expectedCta));
      assert(stagedCta?.name.startsWith('.staged-'), 'the raw CTA bytes are on disk in a hidden stage before the project commit');
      finalName = stagedCta.name.slice('.staged-'.length);
      const deleting = await remove(finalName);
      assert.equal(deleting.status, 200);
      assert.equal((await deleting.json()).removed, 0, 'ordinary cleanup cannot remove an unpublished CTA');
      assert.deepEqual(await visibleUploads(), visibleBefore, 'the real cleanup list hides all in-flight intake files');
    } finally {
      resume.resolve();
      await pending.catch(() => undefined);
    }
    backfill = await pending;
    const persisted = await loadOfflineStoredProject(id);
    const publishedName = persisted?.doc.assets[3]?.src.split('/').at(-1);
    assert.equal(publishedName, finalName, 'the pre-commit delete targeted the exact name that is eventually published');
    assert(publishedName && (await visibleUploads()).includes(publishedName));
    assert.equal((await remove(publishedName)).status, 409, 'published CTA is protected by its newly committed reference');
    assert.deepEqual(await readFile(join(uploadDir(), publishedName)), Buffer.from(await cta.arrayBuffer()));
  } finally {
    cleanupHttp.closeAllConnections();
    if (cleanupHttp.listening) await new Promise<void>(resolve => cleanupHttp.close(() => resolve()));
    await cleanupServer.close();
  }
  const backfillReceipt = await backfill.json();
  assert.equal(backfill.status, 200, JSON.stringify(backfillReceipt));
  assert.deepEqual(backfillReceipt.assets.slice(0, 3), receipt.assets.slice(0, 3));
  assert.equal(backfillReceipt.assets[3].name, 'CTA.png');
  assert.deepEqual(await (await read()).json(), { receipt: backfillReceipt });
  assert.equal((await readdir(uploadDir())).length, 4);
  const { openHeadlessEditor } = await import('./headless-editor');
  let frameRequests=0;
  const editor=await openHeadlessEditor({
    projectId:id,runId:'image-regression',origin,review:{provider:'openai',model:'fixture',origin,apiMode:'responses'},
    effect:async()=>{throw Error('Provider effects forbidden');},
    fetch:async(input,init)=>{
      assert.equal(new URL(String(input)).pathname,'/api/extract-frames');
      const args=JSON.parse(String(init?.body));
      assert.equal(args.src,saved.doc.assets[1]?.src);assert.deepEqual(args.sourceTimesMs,[0]);
      frameRequests++;return Response.json({frames:[{sourceTimeMs:0,base64:'ZmFrZQ=='}]});
    },
  });
  try{
    const preview=await editor.execute('view_asset_frames',{assetId:saved.doc.assets[1]?.id,count:1},'image') as {__images:unknown[]};
    assert.equal(preview.__images.length,1);
    const missing=await editor.execute('view_asset_frames',{assetId:'unknown'},'missing') as {error:string;candidates:Array<{assetId:string}>};
    assert.equal(missing.error,'reference_not_registered');
    assert(missing.candidates.some(candidate=>candidate.assetId===saved.doc.assets[1]?.id));
    assert.equal(frameRequests,1);
    assert.equal((await loadOfflineStoredProject(id))?.revision,backfillReceipt.revision);
  }finally{await editor.close();}
  // Exercise the real stage entry on a persisted legacy landscape project:
  // refuse before analysis initialization, author/model work or paid effects.
  const wrong=structuredClone((await loadOfflineStoredProject(id))!.doc);
  wrong.timelines[0].width=1920;wrong.timelines[0].height=1080;
  await setStoredEntry(`project:${id}`,wrong);
  const wrongSaved=(await loadOfflineStoredProject(id))!;
  const {productionStageWorker}=await import('./production-worker');
  let effects=0;
  for(const stage of ['blueprint','audio','edit','export','self_check'] as const){
    const task={projectId:id,taskId:'format-regression',projectRevision:wrongSaved.revision,stage,
      input:{sourceAssetId:wrong.assets[0].id,author:{origin},reviewer:{provider:'openai',model:'fixture',origin},panelDelivery:{}}};
    await assert.rejects(productionStageWorker(task as never,{signal:new AbortController().signal,
      effect:async()=>{effects++;throw Error('Provider effects forbidden');}} as never),/clipmentor_output_canvas_mismatch/);
  }
  assert.equal(effects,0);
  assert.equal((await loadOfflineStoredProject(id))?.revision,wrongSaved.revision,'format refusal does not silently migrate saved work');
  // Legacy review-ready/completed tasks never revisit the worker. Exercise the
  // existing acceptance and panel media entry points with actual local files.
  const {createProductionTask,acceptProductionTask}=await import('./production-task');
  const {productionTaskStore,latestPanelProductionTask}=await import('./production-task-store');
  const {createProductionPanel}=await import('./production-panel');
  for(const [name,size] of [['legacy-wrong','32x18'],['legacy-portrait','18x32']])
    execFileSync(ffmpegBin(),['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=s=${size}:d=0.1`,
      '-c:v','libx264','-pix_fmt','yuv420p',join(uploadDir(),name+'.mp4')]);
  const legacy=await createProductionTask({projectId:id,sourceAssetId:wrong.assets[0].id,product:{name:'Fixture'},brief:'fixture',
    author:{provider:'openai',model:'fixture',origin,apiMode:'responses'},reviewer:{provider:'openai',model:'fixture',origin,apiMode:'responses'},
    budget:{model:1,review:1,observation:1,tts:0,render:1,preview_review:1,maxElapsedMs:100000,maxRepairs:1},humanBlueprintReview:true,
    panelDelivery:{productAssetId:'p',productAssetHash:'a'.repeat(64),salesAssetId:'s',ctaAssetId:'c',ctaAssetHash:'b'.repeat(64)}});
  legacy.stage='self_check';legacy.status='awaiting_review';legacy.completed.export={at:1,artifact:{renderId:'legacy-render'}};
  legacy.completed.self_check={at:1,artifact:{preview:'/media/uploads/legacy-wrong.mp4'}};
  const panel=createProductionPanel(()=>{throw Error('Must not launch');},()=>false);
  let manifestPreview:import('./production-task').ProductionTask|undefined;
  const panelServer=createServer((req,res)=>{const q=new URL(req.url!,'http://localhost').searchParams;
    void panel(id,origin,q,req,res,async()=>({}),manifestPreview).catch(error=>{res.statusCode=409;res.end(JSON.stringify({error:String(error)}));});});
  panelServer.listen(0,'127.0.0.1');await once(panelServer,'listening');
  const pa=panelServer.address();assert(pa&&typeof pa!=='string');const panelOrigin=`http://127.0.0.1:${pa.port}`;
  try{
    const leaks:string[]=[];let acceptedWrites=0;
    const watchedLegacyPreview={watched:true,renderId:'legacy-render'};
    const accepting=structuredClone(legacy),beforeAccept=JSON.stringify(accepting);
    try{await acceptProductionTask(accepting,true,{save:async()=>{acceptedWrites++;}} as never,watchedLegacyPreview);leaks.push('legacy acceptance');}
    catch(error){assert.match(String(error),/clipmentor_output_canvas_mismatch/);}
    assert.equal(JSON.stringify(accepting),beforeAccept,'failed acceptance must not mutate state or confirmations');
    for(const status of ['awaiting_review','completed'] as const){
      legacy.status=status;await productionTaskStore.save(legacy);
      const beforeRead=JSON.stringify(await productionTaskStore.load(id,legacy.taskId));
      for(const view of ['panel','panel_video',...(status==='completed'?['panel_download']:[])]){
        const response=await fetch(`${panelOrigin}/?view=${view}&renderId=legacy-render`);
        if(view==='panel'&&response.status===200){
          const state=(await response.json()).task;
          if(state?.status!=='blocked'||state.renderId!==undefined)leaks.push(`${status}:${view}`);
        }else{
          if(response.status!==409)leaks.push(`${status}:${view}`);
          await response.arrayBuffer();
        }
      }
      assert.equal(JSON.stringify(await productionTaskStore.load(id,legacy.taskId)),beforeRead,'refusing legacy delivery does not rewrite historical results or budgets');
    }
    assert.deepEqual(leaks,[],'legacy outputs cannot bypass the worker-only guard');assert.equal(acceptedWrites,0);
    legacy.status='awaiting_review';legacy.completed.self_check.artifact.preview='/media/uploads/legacy-portrait.mp4';
    await productionTaskStore.save(legacy);
    const requestStart=performance.now();
    const panelStatus=await fetch(`${panelOrigin}/?view=panel`);assert.equal(panelStatus.status,200);await panelStatus.arrayBuffer();
    const readable=await fetch(`${panelOrigin}/?view=panel_video&renderId=legacy-render`);
    assert.equal(readable.status,200);assert((await readable.arrayBuffer()).byteLength>0);
    const range=await fetch(`${panelOrigin}/?view=panel_video&renderId=legacy-render`,{headers:{Range:'bytes=0-31'}});
    assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,32);
    console.log(`legacy preview guard: valid status/video/Range in ${(performance.now()-requestStart).toFixed(1)}ms total; zero model/render effects`);
    await assert.rejects(acceptProductionTask(legacy,true,{save:async()=>{acceptedWrites++;}} as never,watchedLegacyPreview),
      /final_output_evidence_missing_or_stale/,'valid portrait pixels alone cannot replace a bound continuous-review receipt');
    const {sha256File}=await import('../../shared/node-content-hash');
    const preview='/media/uploads/legacy-portrait.mp4';
    legacy.projectRevision=wrongSaved.revision;
    legacy.completed.export!.artifact={renderId:'legacy-render',revision:wrongSaved.revision,path:preview};
    legacy.completed.self_check!.artifact.receipt={projectId:id,videoSha256:await sha256File(join(uploadDir(),'legacy-portrait.mp4')),
      status:'completed',scope:'rendered_preview_continuous_review',full_film_accepted:false,
      effective_review:{status:'pass',can_use_as_pass:true,blockers:[],manifest_binding:'frozen_at_request'},
      timeline_check:{status:'no_detected_conflict'}};
    await acceptProductionTask(legacy,true,{save:async()=>{acceptedWrites++;}} as never,watchedLegacyPreview);
    assert.equal(legacy.finalAcceptance?.renderId,watchedLegacyPreview.renderId);
    assert.equal(legacy.status,'completed');assert.equal(acceptedWrites,1);await productionTaskStore.save(legacy);
    const downloadable=await fetch(`${panelOrigin}/?view=panel_download&renderId=legacy-render`);
    assert.equal(downloadable.status,200);assert((await downloadable.arrayBuffer()).byteLength>0);
    const soundFile=join(uploadDir(),'pending-portrait.mp4');
    const previewDuration=457/30;
    execFileSync(ffmpegBin(),['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=s=18x32:r=30:d=${previewDuration}`,
      '-f','lavfi','-i',`sine=duration=${previewDuration}`,'-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac','-shortest',soundFile]);
    const proof=structuredClone(legacy);
    proof.status='blocked';delete proof.completed.self_check;delete proof.finalAcceptance;
    proof.completed.export={at:1,artifact:{renderId:'pending-render',revision:wrongSaved.revision,path:'/media/uploads/pending-portrait.mp4',
      facts_digest:'c'.repeat(64),sizeBytes:(await stat(soundFile)).size,durationSeconds:previewDuration,width:18,height:32,fps:30,
      videoSha256:await sha256File(soundFile)}};
    await productionTaskStore.save(proof);
    const pendingPanel=await fetch(`${panelOrigin}/?view=panel`);
    assert.equal((await pendingPanel.json()).task.previewPending,true);
    const watching=await fetch(`${panelOrigin}/?view=panel_video&renderId=pending-render`,{headers:{Range:'bytes=0-31'}});
    assert.equal(watching.status,206);assert.equal((await watching.arrayBuffer()).byteLength,32);
    assert.equal((await fetch(`${panelOrigin}/?view=panel_download&renderId=pending-render`)).status,409);
    await assert.rejects(acceptProductionTask(proof,true,{save:async()=>{acceptedWrites++;}} as never,{watched:true,renderId:'pending-render'}));
    assert.equal(acceptedWrites,1);
    proof.completed.export.artifact.fps=25;await productionTaskStore.save(proof);
    assert.equal((await fetch(`${panelOrigin}/?view=panel_video&renderId=pending-render`)).status,409,
      'a valid file with a different frame rate does not match the export record');
    proof.completed.export.artifact.fps=30;
    const originalLoad=productionTaskStore.load.bind(productionTaskStore);
    let reads=0;
    try{
      // The route loaded the playback record before decoding. Re-read must
      // reject a control change even if the project timeline is unmodified.
      productionTaskStore.load=async(projectId,taskId)=>{
        const current=await originalLoad(projectId,taskId);
        if(projectId===id&&taskId===proof.taskId){reads++;return {...current,status:'cancelled'};}
        return current;
      };
      await productionTaskStore.save(proof);
      manifestPreview=structuredClone(proof);
      assert.equal((await fetch(`${panelOrigin}/?view=panel_video&renderId=pending-render`)).status,409);
      assert(reads>0,'re-reading the manifest task invalidates the still-intact file');
    }finally{productionTaskStore.load=originalLoad;manifestPreview=undefined;}
    proof.completed.export.artifact.videoSha256='a'.repeat(64);
    await productionTaskStore.save(proof);
    assert.equal((await (await fetch(`${panelOrigin}/?view=panel`)).json()).task.renderId,undefined);
    assert.equal((await fetch(`${panelOrigin}/?view=panel_video&renderId=pending-render`)).status,409);
  }finally{await new Promise<void>(resolve=>panelServer.close(()=>resolve()));}
  // Failed post-commit verification must preserve all newly referenced files.
  const uncertainId = 'intake-post-commit-readback';
  await setStoredEntry('projects', [{ id, name: 'Intake regression', updatedAt: 1 }, { id: uncertainId, name: 'Uncertain commit', updatedAt: 1 }]);
  await setStoredEntry(`project:${uncertainId}`, { ...saved.doc, assets: [] });
  const uncertainEndpoint = `${origin}/?projectId=${uncertainId}`;
  afterHash = async () => { throw new Error('injected post-commit verification unavailable'); };
  const uncertain = await fetch(uncertainEndpoint, { method: 'POST', headers, body: body() });
  assert.equal(uncertain.status, 409);
  assert.equal((await uncertain.json()).commitUncertain,true);
  const committed = (await loadOfflineStoredProject(uncertainId))!;
  assert.equal(committed.doc.assets.length, 4, 'The actual commit survives a readback failure');
  for (const asset of committed.doc.assets) assert.equal(await hashIntakeFile(join(uploadDir(), asset.src.split('/').at(-1)!)), asset.sourceContentHash);
  const recovered = await fetch(uncertainEndpoint, { headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal((await recovered.json()).receipt.revision, committed.revision, 'A later read recovers the saved receipt without another upload');
  assert.equal((await loadOfflineStoredProject(uncertainId))?.revision, committed.revision);
  const webmId = 'intake-native-webm';
  await setStoredEntry(`project:${webmId}`, { ...saved.doc, assets: [] });
  const genuine = join(root,'native.webm'), renamed = join(root,'matroska.webm');
  execFileSync(ffmpegBin(),['-v','error','-f','lavfi','-i','testsrc2=size=96x128:rate=30',
    '-f','lavfi','-i','sine=sample_rate=48000','-t','0.3','-c:v','libvpx-vp9','-c:a','libopus',genuine]);
  execFileSync(ffmpegBin(),['-v','error','-i',genuine,'-c','copy','-f','matroska',renamed]);
  const submitWebm = async (file:string) => {
    const form = body();
    form.set('source',new Blob([new Uint8Array(await readFile(file))], { type:'video/webm' }),'原片.webm');
    return fetch(`${origin}/?projectId=${webmId}`, { method:'POST',headers,body:form });
  };
  assert.equal((await submitWebm(renamed)).status,409,'Matroska must not be admitted as native WebM even with WebM-compatible codecs');
  assert.equal((await loadOfflineStoredProject(webmId))?.doc.assets.length,0);
  const nativeWebm = await submitWebm(genuine);
  assert.equal(nativeWebm.status,200,await nativeWebm.clone().text());
  assert.equal((await nativeWebm.json()).assets[0].sourceContentHash,await hashIntakeFile(genuine));
  const {readOpeningMetrics}=await import('./production-opening-metrics');
  const {default:sharp}=await import('sharp');
  const screenshot=await sharp({create:{width:1050,height:255,channels:3,background:'#ffffff'}}).png().toBuffer();
  const word=(left:number,top:number,width:number,height:number,value:string)=>
    [5,1,1,1,1,1,left,top,width,height,95,value].join('\t');
  const labels=[word(75,89,75,21,'Views'),word(445,89,55,21,'Item'),word(507,89,49,21,'Sold'),word(812,89,108,21,'Revenue')];
  const totals=[word(39,139,170,36,'339.32k'),word(408,139,76,36,'135'),word(778,139,154,36,'RM5.31k')];
  const daily=[word(40,201,48,18,'5.3k'),word(90,201,33,18,'Per'),word(130,201,42,18,'Day')];
  const expected={views:'339.32k',units:'135',revenue:'RM5.31k'};
  let lines=0;
  const accepted=await readOpeningMetrics(screenshot,async(bytes,layout)=>{
    if(layout==='sparse')return [...labels,...totals,...daily].join('\n');
    assert.equal((await sharp(bytes).metadata()).height,50,'normal-height totals keep their original OCR crop');
    return Object.values(expected)[lines++];
  });
  assert(accepted.status==='ready');
  assert.deepEqual(accepted.results,expected);
  assert(Object.values(accepted.images).every(image=>image.startsWith('data:image/png;base64,')));
  assert.equal(lines,3);
  for(const tokens of [[...labels,...daily],[...labels,...totals.slice(0,2),...daily],[...labels,labels[0],...totals],
    [...labels,...totals.slice(0,2),word(778,139,154,36,'RMD.31k')]]){
    assert.deepEqual(await readOpeningMetrics(screenshot,async(_bytes,layout)=>{
      assert.equal(layout,'sparse','unbound totals must not reach crop recognition');
      return tokens.join('\n');
    }),{status:'unreadable'});
  }
  assert.deepEqual(await readOpeningMetrics(screenshot,async(_bytes,layout)=>layout==='sparse'
    ?[...labels,...totals].join('\n'):'339.320k'),{status:'unreadable'},'a disagreeing digit must never be accepted');
  assert.deepEqual(await readOpeningMetrics(screenshot,async()=>{throw Error('engine unavailable');}),{status:'unavailable'});
  const smallScreenshot=await sharp({create:{width:464,height:120,channels:3,background:'#eee'}}).png().toBuffer();
  const smallLabels=[
    word(39,42,34,9,'Views'),word(203,42,24,9,'Item'),word(233,42,24,9,'Sold'),word(370,42,49,9,'Revenue'),
  ];
  const smallTotals=[word(21,63,42,16,'2.6m'),word(185,63,50,16,'4.87k'),word(352,63,74,16,'RM71.18k')];
  const smallExpected={views:'2.6m',units:'4.87k',revenue:'RM71.18k'};
  let smallLines=0;
  const smallAccepted=await readOpeningMetrics(smallScreenshot,async(bytes,layout)=>{
    if(layout==='sparse') {
      assert.deepEqual(await sharp(bytes).metadata().then(({width,height})=>[width,height]),[464,120]);
      return [...smallLabels,...smallTotals].join('\n');
    }
    const line=smallLines++;
    const {data,info}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const center=((Math.floor(info.height/2)*info.width)+Math.floor(info.width/2))*info.channels;
    const hasWhiteBorder=data[0]===255&&data[center]===238;
    return line===1&&!hasWhiteBorder?'4.87':Object.values(smallExpected)[line];
  });
  assert(smallAccepted.status==='ready','the small totals read must retain the unit suffix');
  assert.deepEqual(smallAccepted.results,smallExpected);
  assert.equal(smallLines,3);
  const orderLabels=[labels[0],word(445,89,92,21,'Orders'),labels[3]];
  const explicitPeriod=['Within','7','days','of','posting'].map((text,index)=>word(35+index*65,20,53,20,text));
  let periodReads=0;
  const orderTotals=await readOpeningMetrics(screenshot,async(_bytes,layout)=>layout==='sparse'
    ?[...orderLabels,...totals,...explicitPeriod].join('\n')
    :['339.32k','135','RM5.31k','Within 7 days of posting'][periodReads++]);
  assert(orderTotals.status==='ready');
  assert.deepEqual(orderTotals.results,{views:'339.32k',orders:'135',revenue:'RM5.31k',elapsed:{days:7,relation:'within'}});
  assert.match(orderTotals.images.elapsed??'',/^data:image\/png;base64,/u,'the confirmed period is shown with its screenshot evidence');
  let optionalRead=0;
  const periodUnavailable=await readOpeningMetrics(screenshot,async(_bytes,layout)=>{
    if(layout==='sparse')return [...orderLabels,...totals,...explicitPeriod].join('\n');
    if(optionalRead===3)throw Error('Optional period OCR timed out');
    return ['339.32k','135','RM5.31k'][optionalRead++];
  });
  assert(periodUnavailable.status==='ready');
  assert.equal(periodUnavailable.results.elapsed,undefined);
  assert.equal(periodUnavailable.images.elapsed,undefined);
  const recent=['Last','7','days'].map((text,index)=>word(35+index*65,20,53,20,text));
  const combinedRange=await readOpeningMetrics(screenshot,async(_bytes,layout)=>layout==='sparse'
    ? [labels[3],totals[2],...explicitPeriod,...['Last','7','days'].map((value,index)=>word(35+index*65,60,53,20,value))].join('\n') : 'RM5.31k');
  assert(combinedRange.status==='ready');
  assert.deepEqual(combinedRange.results,{revenue:'RM5.31k'},'conflicting range headings cannot time-qualify the total');
  const partial=await readOpeningMetrics(screenshot,async(_bytes,layout)=>layout==='sparse'
    ?[labels[3],totals[2],...recent].join('\n'):'RM5.31k');
  assert(partial.status==='ready');
  assert.deepEqual(partial.results,{revenue:'RM5.31k'},'rolling date ranges do not imply time since posting');
  for(const foreign of [['Shop','Total'],['Product','Performance'],['Product','Cumulative','Sales'],['Commission'],['Ad','Budget']]){
    const words=foreign.map((text,index)=>word(35+index*100,20,98,20,text));
    assert.deepEqual(await readOpeningMetrics(screenshot,async(_bytes,layout)=>{
      assert.equal(layout,'sparse');
      return [...orderLabels,...totals,...words].join('\n');
    }),{status:'unreadable'});
  }
  const {seedKeystore}=await import('../keystore');
  seedKeystore({CLIPMENTOR_FUNASR_API_KEY:'fixture-only',CLIPMENTOR_FUNASR_ENDPOINT:'https://test-workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',ROOTIFY_GATEWAY_API_KEY:'fixture-only',MINIMAX_API_KEY:'fixture-only',LLM_OPENAI_API_KEY:'fixture-only',LLM_OPENAI_MODEL:'fixture'});
  const starts:import('./production-task').ProductionTask[]=[];
  let recognitions=0;
  const openingPanel=createProductionPanel(task=>starts.push(task),()=>false,undefined,undefined,undefined,undefined,async bytes=>{
    recognitions++;
    return bytes.equals(smallScreenshot) ? {status:'unreadable'} : accepted;
  });
  const openingServer=createServer((req,res)=>{
    const query=new URL(req.url!,'http://localhost').searchParams;
    void openingPanel(query.get('projectId')!,origin,query,req,res,async()=>{
      const chunks:Buffer[]=[];
      for await(const chunk of req)chunks.push(chunk);
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }).catch(()=>{res.statusCode=409;res.end();});
  });
  openingServer.listen(0,'127.0.0.1');await once(openingServer,'listening');
  const openingOrigin='http://127.0.0.1:'+(openingServer.address() as {port:number}).port;
  try{
    const panelUrl=(projectId:string)=>openingOrigin+'/?view=panel&projectId='+projectId;
    const start=(identity?:string,projectId=uncertainId,expectedCreatorReference?:string|null)=>fetch(panelUrl(projectId),{method:'POST',
      headers:{Origin:openingOrigin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
      body:JSON.stringify({action:'start',confirmOpeningMetrics:identity,expectedCreatorReference,openingPerformance:{...expected,units:'1350'}})});
    const state=async(projectId:string)=>(await fetch(panelUrl(projectId))).json();
    const read=async(projectId:string)=>(await state(projectId)).openingMetrics;
    assert.deepEqual((await state(uncertainId)).confirmedBlueprint,{status:'none'});
    const shown=await read(uncertainId);
    assert.deepEqual(shown.results,expected);
    const other=await read(webmId);
    assert.notEqual(other.identity,shown.identity,'confirmation binds to the project and original, even when reusing recognition on identical screenshot bytes');
    assert.equal(recognitions,1);
    assert.equal((await start()).status,409);
    assert.equal((await start(other.identity)).status,409);
    assert.equal(starts.length,0);
    assert.equal((await start(shown.identity,uncertainId,null)).status,200);
    const [task]=starts;
    const [source,,salesScreenshot]=committed.doc.assets;
    assert.deepEqual(task.input.openingComparison?.results,expected,'ignore values typed into forged browser fields');
    const {sourcePerformanceCriterion}=await import('../../shared/clipmentor-handoff');
    const criterion=sourcePerformanceCriterion(task.input.doneCriteria??[]);
    assert.deepEqual(criterion?.source,{assetId:source.id,sha256:source.sourceContentHash});
    assert.deepEqual(criterion?.evidence,{assetId:salesScreenshot.id,sha256:salesScreenshot.sourceContentHash});
    assert.equal((await read(uncertainId)),undefined,'a task never repeats intake recognition');
    assert.equal(recognitions,1);
    assert.equal(starts.length,1);

    const {registerPanelSourceCriteria}=await import('./production-panel-source-requirements');
    const [original,,sale]=(await loadOfflineStoredProject(webmId))!.doc.assets;
    const sourceBinding={assetId:original.id,sha256:original.sourceContentHash!};
    const decision={category:'teaching_decision',text:'先让观众看清落点，再回看对照。',confirmedDecisionId:'confirmed-group',
      source:{who:'fixture editor',reference:'v3-57b78e4e'},rationale:'让落点可辨',reconsiderWhen:'原片变化'};
    const reference={revision:'v3-57b78e4e',originalSha256:sourceBinding.sha256,salesSha256:sale.sourceContentHash!,
      groups:[{id:decision.confirmedDecisionId,originalSeconds:1,sentences:1,longestSentence:12}]};
    const criteria=[{kind:'source_teaching',source:sourceBinding,quote:'沿用原片确认决定',
      closing:{status:'none',note:'尾部没有促单演示',evidenceRange:[0,0.05]},guidance:[decision]},
      {kind:'source_performance',source:sourceBinding,evidence:{assetId:sale.id,sha256:reference.salesSha256},
        quote:'先看同款成绩',results:expected}];
    const register=()=>registerPanelSourceCriteria(webmId,criteria,original,sale,{reuseSameMaterials:true,creatorReference:reference});
    const file=join(root,'clipmentor-source-requirements','same-materials',reference.originalSha256+'-'+reference.salesSha256+'.json');
    await register();
    const preflight=await state(webmId);
    assert.deepEqual(preflight.confirmedBlueprint,{status:'confirmed',revision:reference.revision,fields:['教学决定与顺序'],pictureReferencesIncomplete:true});
    assert.equal(preflight.openingMetrics,undefined);
    assert.equal((await start(undefined,webmId,null)).status,409,'a stale no-reference preflight must be refreshed');
    assert.equal((await start(undefined,webmId,'v3-old')).status,409,'a different displayed reference cannot silently change at launch');
    await rm(file);
    assert.deepEqual((await state(webmId)).confirmedBlueprint,{status:'unavailable'});
    assert.equal((await start(undefined,webmId)).status,409,'an expected original with missing registration must be held even without a browser token');
    assert.equal(await latestPanelProductionTask(webmId),undefined);
    assert.equal(starts.length,1,'missing registration does not dispatch');
    assert.equal(recognitions,1,'blocked registration needs no new recognition');
    await register();
    assert.equal((await start(undefined,webmId,reference.revision)).status,200);
    assert.deepEqual(starts[1]?.input.panelDelivery?.creatorReference,reference);
    assert.deepEqual(starts[1]?.input.doneCriteria?.[0],criteria[0]);
    const noSalesId='intake-no-sales';
    const empty=structuredClone(committed.doc);
    empty.assets=[];
    empty.clipMentorAnalysis=undefined;
    await setStoredEntry('project:'+noSalesId,empty);
    const withoutSales=body();
    withoutSales.delete('sales');
    const missingRequired=body();
    missingRequired.delete('cta');
    const upload=(form:FormData)=>fetch(origin+'/?projectId='+noSalesId,{method:'POST',headers,body:form});
    assert.equal((await upload(missingRequired)).status,409);
    const uploaded=await upload(withoutSales);
    assert.equal(uploaded.status,200,await uploaded.clone().text());
    const receipt=await uploaded.json();
    assert.deepEqual(receipt.assets.map((asset:{slot:string})=>asset.slot),['source','product','cta']);
    const readback=await fetch(origin+'/?projectId='+noSalesId,{headers});
    assert.deepEqual((await readback.json()).receipt,receipt);
    const beforeStart=recognitions;
    assert.equal((await state(noSalesId)).openingMetrics,undefined);
    assert.equal((await start(undefined,noSalesId,null)).status,200);
    assert.equal(recognitions,beforeStart,'no sales upload bypasses OCR');
    const noSales=starts.find(task=>task.projectId===noSalesId);
    assert(noSales);
    assert.equal(noSales.input.openingComparison?.results,undefined);
    assert.equal(noSales.input.panelDelivery?.salesAssetId,undefined);
    assert.equal(noSales.input.panelDelivery?.salesAssetHash,undefined);
    assert.equal(noSales.input.panelDelivery?.salesEvidenceId,undefined);

    const unreadableId = 'intake-unreadable-sales';
    await setStoredEntry('project:'+unreadableId,empty);
    const form = body();
    form.set('sales',new Blob([new Uint8Array(smallScreenshot)],{type:'image/png'}),'sales.png');
    const intake = await fetch(origin+'/?projectId='+unreadableId,{method:'POST',headers,body:form});
    assert.equal(intake.status,200);
    assert.deepEqual(await read(unreadableId),{status:'unreadable'});
    const submitStart = (choice: {confirmOpeningMetrics?:string; omitOpeningMetrics?:true}) =>
      fetch(panelUrl(unreadableId),{method:'POST',headers:{
        Origin:openingOrigin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json',
      },body:JSON.stringify({action:'start',...choice})});
    for (const choice of [{},{confirmOpeningMetrics:shown.identity},{omitOpeningMetrics:true,confirmOpeningMetrics:shown.identity}] as const) {
      assert.equal((await submitStart(choice)).status,409);
      assert.equal(await latestPanelProductionTask(unreadableId),undefined);
    }
    assert.equal((await submitStart({omitOpeningMetrics:true})).status,200);
    const skipped = starts.find(task=>task.projectId===unreadableId);
    assert(skipped);
    assert.equal(skipped.input.openingComparison?.results,undefined);
    assert.equal(sourcePerformanceCriterion(skipped.input.doneCriteria??[]),undefined);
  }finally{await new Promise<void>(resolve=>openingServer.close(()=>resolve()));}
  console.log('material intake verified: real-byte receipts, exact-content missing/corrupt repair, stale-read refusal, post-commit preservation, origin, idempotence and cleanup');
} finally {
  if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true, maxRetries:3 });
}
