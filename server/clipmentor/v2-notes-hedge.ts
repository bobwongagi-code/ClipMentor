// Only the R2 and inline video requests share this race. The caller owns the round deadline.
export type NotesLane = {
  signal: AbortSignal;
  started(): void;
  headers(): void;
  accepted(): void;
};

export class V2JournalError extends Error {}

type Send = (lane: NotesLane) => Promise<unknown>;

export async function hedgeNotes(primary: Send, backup: Send, signal: AbortSignal) {
  const controllers = [new AbortController(), new AbortController()];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let selected: number | undefined;
  let second: Promise<PromiseSettledResult<unknown>> | undefined;
  const clear = () => clearTimeout(timer);
  const lane = (index: number): NotesLane => ({
    signal: controllers[index].signal,
    started() {
      if (index !== 0) return;
      timer = setTimeout(() => {
        if (signal.aborted || selected !== undefined) return;
        second = start(backup,1);
      }, 40_000);
    },
    headers() { if (index === 0) clear(); },
    accepted() {
      if (selected !== undefined) return;
      selected = index;
      clear();
      controllers[1 - index].abort();
    },
  });
  async function start(send:Send,index:number):Promise<PromiseSettledResult<unknown>> {
    try {
      return {status:'fulfilled',value:await send(lane(index))};
    } catch (reason) {
      // A journal failure invalidates the entire operation, even if the peer succeeded.
      if (reason instanceof V2JournalError) controllers[1-index].abort();
      return {status:'rejected',reason};
    }
  }
  try {
    const first = await start(primary,0);
    clear();
    // Both terminal request records must settle before publishing a checkpoint or rotating media.
    const results = second ? [first,await second] : [first];
    for (const result of results) {
      if (result.status === 'rejected' && result.reason instanceof V2JournalError) throw result.reason;
    }
    const winner = results[selected ?? (second ? 1 : 0)];
    if (winner.status === 'rejected') throw winner.reason;
    return winner.value;
  } finally {
    clear();
  }
}
