/** Outcomes carried across repair attempts, including attempts made before a restart. */
export interface ProductionRepairHistory {
  creator_quality_seen?: Record<string, string[]>;
  preview_alignment_findings?: string[];
  picture_repair_coverage?: string[];
  last_picture_repair_issue?: string | null;
  teaching_main_arbitration?: {
    oldPointId: string;
    proposedPointId: string;
    revision?: string;
    sourceHash?: string;
    priorOperation?: string;
    reviewOperation?: string;
    reason?: string;
    evidenceId?: string;
    quote?: string;
  };
  teaching_playback_replan?: string[];
}

type FlatHistoryKey = keyof ProductionRepairHistory;
export type ProductionRepairContext = Record<string, unknown>
  & Partial<Record<FlatHistoryKey, never>>
  & {history?: ProductionRepairHistory};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

const historyFields = {
  creator_quality_seen: (value: unknown) => isRecord(value) && Object.values(value).every(isStringList),
  preview_alignment_findings: isStringList,
  picture_repair_coverage: isStringList,
  last_picture_repair_issue: (value: unknown) => value === null || typeof value === 'string',
  teaching_main_arbitration: (value: unknown) => isRecord(value)
    && typeof value.oldPointId === 'string' && typeof value.proposedPointId === 'string',
  teaching_playback_replan: isStringList,
} satisfies Record<FlatHistoryKey, (value: unknown) => boolean>;

/** Checkpoint v1 and stage artifacts both carry flat repair records. */
export function readProductionRepairContext(fields: Record<string, unknown>): ProductionRepairContext {
  const context: Array<[string, unknown]> = [];
  const history: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(historyFields, key)) {
      context.push([key, value]);
      continue;
    }
    if (value !== undefined && !historyFields[key as FlatHistoryKey](value)) {
      throw Error('production_repair_history_invalid: ' + key);
    }
    history.push([key, value]);
  }
  return {
    ...Object.fromEntries(context),
    ...(history.length ? {history: Object.fromEntries(history) as ProductionRepairHistory} : {}),
  };
}

export function productionRepairRecord({history, ...context}: ProductionRepairContext): Record<string, unknown> {
  return {...context, ...history};
}
