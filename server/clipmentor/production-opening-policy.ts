import {createHash} from 'node:crypto';
import {openingComparisonCriterion,sourcePerformanceCriterion,type HandoffPolicy} from '../../shared/clipmentor-handoff';
import type {ProjectDoc} from '../../src/editor/types';
import {boundPanelSalesEvidence,declaredPanelOpening,panelSalesEvidence} from './production-panel-delivery';
import type {ProductionTask} from './production-types';

export function productionOpeningComparison(task:ProductionTask|null|undefined,policy:HandoffPolicy|null|undefined,doc:ProjectDoc|undefined){
 const criteria=policy?.brief.doneCriteria??[],scope=task?.input.panelDelivery;
 const opening=task?.input.openingComparison,operator=openingComparisonCriterion(criteria);
 const performance=sourcePerformanceCriterion(task?.input.doneCriteria??[]);
 if(performance){
  if(!doc)throw Error('source_performance_binding_changed');
  const approved=declaredPanelOpening(doc,performance,task?.input.sourceAssetId??performance.source.assetId,
   scope?.salesAssetId??performance.evidence.assetId);
  if(scope){
   const expected=panelSalesEvidence(performance.source.assetId,performance.evidence.assetId,approved.results);
   const generic=panelSalesEvidence(performance.source.assetId,performance.evidence.assetId);
   // An earlier generic intake froze the image attribution. Its sealed receipt
   // remains intact when an editor explicitly declares results for the same bytes.
   const receipt=[expected,generic].find(candidate=>
    scope.salesEvidenceSha256===createHash('sha256').update(candidate.text).digest('hex'));
   const registered=doc.clipMentorAnalysis&&boundPanelSalesEvidence(doc,scope);
   if(scope.salesAssetHash!==performance.evidence.sha256||scope.salesEvidenceId!==expected.evidence_id
    ||!receipt||opening?.results&&panelSalesEvidence(performance.source.assetId,performance.evidence.assetId,opening.results).text!==expected.text
    ||doc.clipMentorAnalysis&&(!registered||registered.text!==receipt.text))
    throw Error('source_performance_evidence_changed');
  }
  return approved;
 }
 if(scope&&(opening?.results||operator?.results))throw Error('source_performance_declaration_required');
 return operator??opening;
}

export function productionAuthorCriteria(task:ProductionTask,policy:HandoffPolicy|null,doc:ProjectDoc){
 const criteria=policy?.brief.doneCriteria??[];
 const opening=productionOpeningComparison(task,policy,doc);
 const registered=openingComparisonCriterion(criteria);
 return opening&&opening!==registered?[...criteria.filter(entry=>entry!==registered),opening]:criteria;
}
