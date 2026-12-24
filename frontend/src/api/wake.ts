// The API's free hosting stops it when idle. Until it is up again, requests get an answer that isn't
// the API's, which browsers report as a network error. These helpers wait for it to wake up.

const POLL_MS = 2000;
const GIVE_UP_MS = 180_000;

let waiting: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** For useSyncExternalStore: whether requests are waiting for the API to wake up. */
export const wakeStatus = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  isWaking: () => waiting !== null,
};

function setWaiting(value: Promise<void> | null): void {
  waiting = value;
  listeners.forEach((listener) => listener());
}

const isAwake = (healthUrl: string): Promise<boolean> => fetch(healthUrl).then((r) => r.ok, () => false);

async function pollUntilAwake(healthUrl: string): Promise<void> {
  const deadline = Date.now() + GIVE_UP_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    if (await isAwake(healthUrl)) return;
  }
  throw new Error("The server isn't answering. Try again in a few minutes.");
}

/** Waits for the API to wake up. Concurrent callers share the wait. */
function untilAwake(healthUrl: string): Promise<void> {
  if (!waiting) setWaiting(pollUntilAwake(healthUrl).finally(() => setWaiting(null)));
  return waiting!;
}

/**
 * A fetch that, if the API is asleep, waits for it to wake up and sends the request again.
 *
 * If the API is awake the failure was something else, and the request may have been processed:
 * sending it again could repeat it, so the error is passed on.
 */
export function wakingFetch(healthUrl: string): (request: Request) => Promise<Response> {
  return async (request) => {
    const again = request.clone();
    try {
      return await fetch(request);
    } catch (error) {
      if (!waiting && (await isAwake(healthUrl))) throw error;
      await untilAwake(healthUrl);
      return fetch(again);
    }
  };
}
