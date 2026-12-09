import {intakeSlots, type IntakeReceipt} from '../../../shared/clipmentor-intake'

export function fixtureIntakeReceipt(projectId: string): IntakeReceipt {
  const names = {source:'source.webm', product:'product.png', sales:'sales.png', cta:'cta.png'}
  return {
    projectId,
    assets: intakeSlots.map((slot, index) => ({
      slot, id:String(index), name:names[slot], sourceContentHash:String(index).repeat(64),
    })),
  }
}
