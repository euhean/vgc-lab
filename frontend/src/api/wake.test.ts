import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { wakeStatus, wakingFetch } from './wake';

const HEALTH = 'http://api.test/health';
const asleep = () => Promise.reject(new TypeError('Failed to fetch'));
const send = () => wakingFetch(HEALTH)(new Request('http://api.test/teams', { method: 'POST', body: '{}' }));

/** Stands in for the API: `health` and `request` give the answer to each kind of call. */
function mockApi(health: () => Promise<Response>, request: () => Promise<Response>) {
  const requests = vi.fn(request);
  vi.stubGlobal('fetch', (input: string | Request) => (input === HEALTH ? health() : requests()));
  return requests;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('waits for a sleeping API and sends the request again once it is up', async () => {
  let awake = false;
  const answer = () => (awake ? Promise.resolve(new Response('done')) : asleep());
  const requests = mockApi(answer, answer);
  const result = send();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(wakeStatus.isWaking()).toBe(true);
  awake = true;
  await vi.advanceTimersByTimeAsync(2000);
  expect(await (await result).text()).toBe('done');
  expect(requests).toHaveBeenCalledTimes(2);
  expect(wakeStatus.isWaking()).toBe(false);
});

test('does not repeat a request that failed while the API was awake', async () => {
  const requests = mockApi(() => Promise.resolve(new Response('ok')), asleep);
  await expect(send()).rejects.toThrow('Failed to fetch');
  expect(requests).toHaveBeenCalledTimes(1);
});

test('gives up after three minutes with a clear message', async () => {
  mockApi(asleep, asleep);
  const result = expect(send()).rejects.toThrow("isn't answering");
  await vi.advanceTimersByTimeAsync(185_000);
  await result;
  expect(wakeStatus.isWaking()).toBe(false);
});
