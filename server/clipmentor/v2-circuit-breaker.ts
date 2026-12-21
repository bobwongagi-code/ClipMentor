import type {BlueprintRequest} from './production-types';

const failureWindowMs=10*60_000;
const cooldownMs=15*60_000;
type State={lastFailure?:number; openUntil?:number; probeInFlight:boolean};
// At most three stages per primary provider. Process-local; no credentials or task IDs.
const circuits=new Map<string,State>();

export function resetCircuitBreakerForTests() {
  circuits.clear();
}

export function enterStageCircuit(stage:BlueprintRequest['phase'],provider:'gemini'|'astra',hasStandby:boolean) {
  if (stage==='notes' || !hasStandby) return;
  const key=stage+':'+provider;
  const state:State=circuits.get(key) ?? {probeInFlight:false};
  circuits.set(key,state);
  const {openUntil}=state;
  if (openUntil!==undefined) {
    if (Date.now()<openUntil || state.probeInFlight) return {skip:true as const};
    state.probeInFlight=true;
  }
  return {
    skip:false as const,
    finish(reason?:string) {
      // Late completions from before a trip (or a test reset) cannot close a newer circuit.
      if (circuits.get(key)!==state) return;
      state.probeInFlight=false;
      if (reason==='cancelled') return;
      const transient=reason==='timeout' || reason==='http_5xx' || reason==='http_429';
      // Only transient failures trip a closed circuit. A failed half-open probe renews the cooldown.
      if (!transient && (openUntil===undefined || !reason)) {
        state.lastFailure=undefined;
        state.openUntil=undefined;
        return;
      }
      const now=Date.now();
      if (openUntil!==undefined || state.lastFailure!==undefined && now-state.lastFailure<=failureWindowMs) {
        circuits.set(key,{openUntil:now+cooldownMs,probeInFlight:false});
      } else state.lastFailure=now;
    },
  };
}
