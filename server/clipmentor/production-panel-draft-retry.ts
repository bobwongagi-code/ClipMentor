import type {ProjectDoc} from '../../src/editor/types';
import {isProjectConnected} from '../external-agent/broker';
import {funAsrConfigurationError} from './funasr-config';
import {blueprintRecovery} from './blueprint-draft-retry';
import {registeredAssets, registeredAssetsIntact} from './material-intake';
import type {ProductionTask} from './production-types';
import {isSavedV2StageResult} from './stage-v2-blueprint';

export async function panelDraftRetry(task: ProductionTask, saved: {revision:string; doc:ProjectDoc}) {
  const prior = blueprintRecovery(task);
  if (!prior || prior.kind === 'prepare' && funAsrConfigurationError() || task.projectRevision !== saved.revision || isProjectConnected(task.projectId)) return;
  const assets = registeredAssets(saved.doc.assets);
  const scope = task.input.panelDelivery!;
  if (!assets) return;
  const [source, product, sales, poster] = assets;
  if (source.id !== task.input.sourceAssetId || source.sourceContentHash !== task.completed.analysis?.artifact.source_sha256 ||
      product.id !== scope.productAssetId || product.sourceContentHash !== scope.productAssetHash ||
      sales?.id !== scope.salesAssetId || sales?.sourceContentHash !== scope.salesAssetHash ||
      poster.id !== scope.ctaAssetId || poster.sourceContentHash !== scope.ctaAssetHash ||
      await isSavedV2StageResult(task, saved.doc, source.sourceContentHash) || !await registeredAssetsIntact(assets)) return;
  return prior;
}
