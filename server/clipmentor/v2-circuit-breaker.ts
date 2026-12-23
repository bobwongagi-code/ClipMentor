import type {BlueprintRequest} from './production-types';

const failureWindowMs=10*60_000;
const cooldownMs=15*60_000;
type State={lastFailure?:number; openUntil?:number; probeInFlight:boolean};
// At most three stages per primary provider. Process-local; no credentials or task IDs.
const circuits=new Map<string,State>();

export function resetCircuitBreakerForTests() {
  circuits.clear();
  channel = freshChannel();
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

export type GeminiChannelSignal = 'clean_stream' | 'buffered_ok' | 'contaminated';
export type GeminiChannelHealth = 'green' | 'yellow' | 'red';
const channelWindowMs = 300_000;
const channelCooldownMs = 90_000;
type ChannelState = {
  lastEnd?: number; lastBuffered?: number; bufferedPairStart?: number; lastContamination?: number;
  openUntil?: number; probeInFlight: boolean;
};
const freshChannel = (): ChannelState => ({probeInFlight:false});
let channel = freshChannel();

function recent(time?:number) {
  return time !== undefined && Date.now() - time <= channelWindowMs;
}

export function getGeminiChannelHealth(): GeminiChannelHealth {
  if (channel.openUntil !== undefined) return 'red';
  return recent(channel.lastContamination) || recent(channel.bufferedPairStart) ? 'yellow' : 'green';
}

export function geminiPacingDelayMs() {
  if (getGeminiChannelHealth() === 'green' || channel.lastEnd === undefined) return 0;
  const elapsed = Math.max(0, Date.now() - channel.lastEnd);
  return elapsed >= 5000 ? 0 : Math.max(0, 3000 + Math.floor(Math.random()*2001) - elapsed);
}

// Only calls with a standby may be diverted. Notes and last-resort Gemini calls still report their result.
export function enterGeminiChannel(hasStandby:boolean) {
  const state = channel;
  const health = getGeminiChannelHealth();
  const {openUntil} = state;
  const probe = hasStandby && openUntil !== undefined;
  if (probe) {
    if (state.probeInFlight || Date.now() < openUntil) return {skip:true as const};
    state.probeInFlight = true;
  }
  let finished = false;
  return {
    skip:false as const, health,
    finish(signal?:GeminiChannelSignal | 'cancelled') {
      if (finished || state !== channel) return;
      finished = true;
      if (probe) state.probeInFlight = false;
      if (signal === 'cancelled') return;
      const now = Date.now();
      state.lastEnd = now;
      if (signal === 'clean_stream') {
        // Count concurrent completions in arrival order. Only a test reset invalidates outstanding calls.
        state.openUntil = undefined;
        state.lastContamination = undefined;
        state.lastBuffered = undefined;
        state.bufferedPairStart = undefined;
        return;
      }
      if (signal === 'buffered_ok' && recent(state.lastBuffered)) state.bufferedPairStart = state.lastBuffered;
      state.lastBuffered = signal === 'buffered_ok' ? now : undefined;
      if (signal === 'contaminated') {
        if ((probe && state.openUntil !== undefined) || recent(state.lastContamination)) state.openUntil = now + channelCooldownMs;
        state.lastContamination = now;
      }
    },
  };
}
