import type { ServerRun } from './store-types';

export const runs = new Map<string, ServerRun>();

export function getRun(id: string): ServerRun | undefined {
  return runs.get(id);
}
