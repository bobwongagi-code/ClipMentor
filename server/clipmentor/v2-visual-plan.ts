import {readFile} from 'node:fs/promises';
import {sha256File} from '../../shared/node-content-hash';
import {isFixedRecruitmentPoster, type DeliverySection} from '../../src/clipmentor/delivery-bindings';
import type {CopyProductionReview} from '../../src/clipmentor/production-gate';
import {digestValue} from '../agent-runs/store-values';
import {resolveUploadFile} from '../media-dir';
import {extractOneFrame} from '../plugins/extract-frames';
import {deliveryLayoutStages, renderDeliveryLayoutFrames} from './delivery-layout-frames';
import {assertVisualCriteriaPlan, visualCriteriaPlanApproved, visualReferenceFrames, type BoundVisualCriteria} from './visual-done-criteria';
import type {V2Generation, V2VisualReview} from './v2-blueprint-generator';

export type V2VisualPlanBinding = {
  criteria: BoundVisualCriteria;
  review?: V2Generation['visualReview'];
  poster?: {assetId: string; sha256: string};
  previous?: {criteria: BoundVisualCriteria; sections: DeliverySection[]; receipt: CopyProductionReview};
};

const layoutIO = {resolve: resolveUploadFile, hash: sha256File};

// Only an explicit whole-image obligation can be proved by identity and layout.
const posterName = '(?:(?:用户)?(?:上传|提供)的|原版的?|原)?(?:招商卡|招募海报|海报|CTA海报)';
const wholePoster = new RegExp(
  '^(?:(?:完整(?:地)?|原样|整张|不裁切地)(?:保留|展示|显示|呈现)' + posterName
    + '|' + posterName + '(?:是否)?(?:完整(?:地)?|原样|整张|不裁切地)(?:保留|展示|显示|呈现))$',
  'iu',
);
function isWholePosterRequirement(value: string, question: boolean) {
  const text = value.trim().replace(/[？?。.!！]+$/u, '');
  const obligation = question ? text.replace(/^(?:实际)?(?:画面|成片)?(?:是否|有没有|能否)?/u, '') : text;
  return wholePoster.test(obligation) || !question && /^(?:整张|完整)(?:原|上传的)?(?:海报|招商卡|招募海报)$/u.test(obligation);
}

function plannedPictures(sections: readonly DeliverySection[], criteria: BoundVisualCriteria) {
  assertVisualCriteriaPlan(criteria, sections);
  for (const {criterion} of criteria.entries) {
    if (criterion.layout === 'recruitment_card'
      && (!isWholePosterRequirement(criterion.quote, false) || !isWholePosterRequirement(criterion.question, true))) {
      throw Error('blueprint_visual_poster_content_review_forbidden:' + criterion.id);
    }
  }
  return criteria.entries.map(entry => ({
    entry, section: sections.find(section => section.section_id === entry.criterion.sectionId)!,
  }));
}

function pictureDigest(pictures: ReturnType<typeof plannedPictures>) {
  return digestValue(pictures.map(({entry, section}) => ({entry, picture: section.picture})));
}

export async function prepareV2VisualPlanReview(
  sections: DeliverySection[], criteria: BoundVisualCriteria, signal: AbortSignal, posterHash?: string,
): Promise<Omit<V2VisualReview, 'accepts'> | undefined> {
  const pictures = plannedPictures(sections, criteria);
  const comparisons = pictures.filter(({entry}) => entry.criterion.layout !== 'recruitment_card');
  if (!comparisons.length) return;
  if (posterHash && comparisons.some(({entry, section}) => entry.sha === posterHash || section.picture.sha256 === posterHash)) {
    throw Error('blueprint_visual_poster_content_review_forbidden');
  }
  const references = await visualReferenceFrames({...criteria, entries: comparisons.map(({entry}) => entry)}, {
    ...layoutIO,
    async frame(file, seconds, output) {
      await extractOneFrame(file, Math.round(seconds * 1000), output, true, undefined, signal);
      return (await readFile(output)).toString('base64');
    },
  });
  const images: Buffer[] = [];
  for (const [index, {entry, section}] of comparisons.entries()) {
    const frames = await renderDeliveryLayoutFrames(section.picture, {...layoutIO, signal});
    const image = frames[deliveryLayoutStages(section.picture).indexOf(entry.criterion.pictureStage)];
    if (!image) throw Error('blueprint_visual_plan_frame_missing:' + entry.criterion.id);
    images.push(Buffer.from(references[index].base64, 'base64'), image);
  }
  return {images, planDigest: pictureDigest(pictures),
    stages: comparisons.map(({entry: {criterion: {id, pictureStage, question}}}) => ({id, pictureStage, question}))};
}

export function matchesV2VisualPlan(
  sections: DeliverySection[], criteria: BoundVisualCriteria, digest: string,
) {
  return pictureDigest(plannedPictures(sections, criteria)) === digest;
}

export async function bindV2VisualPlan(sections: DeliverySection[], input?: V2VisualPlanBinding) {
  if (!input) return {};
  const {criteria, review, previous, poster} = input;
  const pictures = plannedPictures(sections, criteria);
  const priorApproved = previous && visualCriteriaPlanApproved(previous.criteria, previous.receipt);
  const observed = review?.planDigest === pictureDigest(pictures) ? review?.checks : undefined;
  const checks: NonNullable<CopyProductionReview['visual_criteria_checks']> = [];
  for (const {entry, section} of pictures) {
    const {id, pictureStage, layout} = entry.criterion;
    const matches = (check: {id: string; picture_stage: string}) => check.id === id && check.picture_stage === pictureStage;
    const reference = resolveUploadFile(entry.src.slice('/media/uploads/'.length));
    if (!reference || await sha256File(reference) !== entry.sha) throw Error('blueprint_visual_reference_changed:' + id);
    if (layout === 'recruitment_card') {
      if (!poster || !isFixedRecruitmentPoster(section) || section.picture.crop || section.picture.display
        || section.picture.asset_id !== poster.assetId || section.picture.sha256 !== poster.sha256) {
        throw Error('blueprint_visual_poster_not_bound:' + id);
      }
      const upload = resolveUploadFile(section.picture.src.slice('/media/uploads/'.length));
      if (!upload || await sha256File(upload) !== poster.sha256) throw Error('blueprint_visual_poster_not_bound:' + id);
      checks.push({id, answer: 'yes', picture_stage: pictureStage, observation: '已核对上传海报哈希与无裁切整图展示。'});
      continue;
    }
    const samePriorPlan = priorApproved
      && previous.criteria.entries.some(prior => digestValue(prior) === digestValue(entry))
      && previous.sections.some(prior => prior.section_id === section.section_id
        && digestValue(prior.picture) === digestValue(section.picture));
    const found = observed ? observed.filter(matches) : samePriorPlan ? previous.receipt.visual_criteria_checks!.filter(matches) : [];
    const check = found.length === 1 ? found[0] : undefined;
    if (check?.answer !== 'yes') throw Error('blueprint_visual_plan_not_approved:' + id);
    checks.push(check);
  }
  return {visual_criteria_digest: criteria.digest, visual_criteria_checks: checks};
}
