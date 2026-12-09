export const intakeSlots = ['source', 'product', 'sales', 'cta'] as const;
export type IntakeSlot = typeof intakeSlots[number];
export const requiredIntakeSlots = ['source', 'product', 'cta'] as const;

export type IntakeAsset = {slot: IntakeSlot; id: string; name: string; sourceContentHash: string};
export type IntakeReceipt = {projectId: string; assets: IntakeAsset[]};

export function validIntakeSlots(slots: readonly unknown[]) {
  return slots.every(slot => intakeSlots.some(known => known === slot))
    && new Set(slots).size === slots.length && requiredIntakeSlots.every(slot => slots.includes(slot));
}

export function isIntakeReceipt(value: unknown): value is IntakeReceipt {
  if (!value || typeof value !== 'object' || !('projectId' in value) || typeof value.projectId !== 'string'
    || !('assets' in value) || !Array.isArray(value.assets)) return false;
  return value.assets.every(asset => asset && typeof asset.id === 'string' && typeof asset.name === 'string'
    && typeof asset.sourceContentHash === 'string' && /^[a-f0-9]{64}$/.test(asset.sourceContentHash))
    && validIntakeSlots(value.assets.map(asset => asset.slot));
}
