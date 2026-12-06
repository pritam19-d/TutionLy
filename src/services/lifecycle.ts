/**
 * Tracks intentional trips to other Android activities (system auth prompt, file picker, share sheet,
 * permission dialogs, settings). Those pause our activity; they must not count as "the user left the app",
 * otherwise the app lock would re-lock immediately after every authentication or file pick.
 * Security cap: if the user stays away longer than EXTERNAL_MAX_MS the normal lock applies anyway.
 */
export const EXTERNAL_MAX_MS = 5 * 60 * 1000;
let externalDepth = 0;
let graceUntil = 0;
let awaitingReturn = false;

export function isExternalActive(): boolean {
  return externalDepth > 0 || awaitingReturn || Date.now() < graceUntil;
}
/** Called by the app-state handler when the app becomes active again. */
export function clearAwaitingReturn() {
  awaitingReturn = false;
}

/**
 * @param holdUntilReturn for fire-and-forget intents (share sheet, settings) whose promise resolves
 * before the user comes back: stay "external" until the next foreground transition.
 */
export async function runExternal<T>(fn: () => Promise<T>, graceMs = 1500, holdUntilReturn = false): Promise<T> {
  externalDepth++;
  if (holdUntilReturn) awaitingReturn = true;
  try {
    return await fn();
  } finally {
    externalDepth--;
    graceUntil = Date.now() + graceMs;
  }
}

type Fn = () => void;
const listeners = new Set<Fn>();
/** Simple data-changed bus so screens reload after writes. */
export const dataBus = {
  emit: () => listeners.forEach(l => l()),
  on: (l: Fn) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};
