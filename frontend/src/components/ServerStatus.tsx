import { useSyncExternalStore } from 'react';
import { wakeStatus } from '../api/wake';

/** Explains the wait while the API wakes up. */
export default function ServerStatus() {
  const waking = useSyncExternalStore(wakeStatus.subscribe, wakeStatus.isWaking);
  if (!waking) return null;
  return <p className="muted small center" role="status">Waking up the server. On the free hosting tier this can take up to a minute.</p>;
}
