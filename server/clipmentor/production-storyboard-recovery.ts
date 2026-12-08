import type {ProjectDoc} from '../../src/editor/types';
import {productionWorkDeadline} from './production-shared-clock';
import {storyboardRowMenu,storyboardRowWrite} from './production-storyboard-rows';
import {canRecordTechnicalRecovery,isPanelBlueprintDraft,recordTechnicalRecovery,type ProductionTask} from './production-task';
import {stopTeachingWrite} from './production-teaching-edits';

/** Recheck the rejected write against the same saved draft before retrying its author stage. */
export function resumeStoryboardRowWrite(task:ProductionTask,doc:ProjectDoc,revision:string,now:number){
 const failures=task.teachingWriteFailures;
 const rejected=failures?.second;
 if(task.status!=='blocked'||task.stage!=='blueprint'||!isPanelBlueprintDraft(task)
  ||!task.completed.analysis||task.completed.blueprint||task.input.budget.firstPassOnly
  ||task.productionChild||task.productionChildren?.length||doc.timelines.some(timeline=>timeline.items.length)
  ||doc.clipMentorAnalysis?.source.asset_id!==task.input.sourceAssetId
  ||task.attempts.model>=task.input.budget.model||!canRecordTechnicalRecovery(task)||now>=productionWorkDeadline(task,now)
  ||failures?.epoch!==task.repairs||failures.feedbackUsed!==task.feedbackUsed
  ||rejected?.stage!==task.stage||rejected.revision!==revision||task.projectRevision!==revision
  ||rejected.failure.code!=='storyboard_row_evidence_missing'||rejected.request.action!=='storyboard_row'
  ||task.error!==String(stopTeachingWrite(failures)))return;
 const menu=storyboardRowMenu(doc);
 const row=(rejected.request.storyboard_row as {row?:unknown}|undefined)?.row;
 if(typeof row!=='number'||!Number.isSafeInteger(row)||row<1)return;
 const binding=menu?.bindings[row-1];
 if(!binding)return;
 const replay=storyboardRowWrite(doc,{...rejected.request,action:'update'},binding);
 if(!('args' in replay))return;
 const next=structuredClone(task);
 recordTechnicalRecovery(next);
 next.status='queued';
 delete next.error;
 return next;
}
