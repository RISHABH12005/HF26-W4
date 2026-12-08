// A single request at a time, with bounded retry backoff and no hidden-tab polling.
export const GRAPH_SYNC_INTERVAL = 60_000;
export function createGraphSync({
  load, visible, now = Date.now,
}: {
  load: () => Promise<number>;
  visible: () => boolean;
  now?: () => number;
}) {
  let running = false, stopped = false, failures = 0, next = 0;
  async function refresh(manual = false) {
    if (stopped || running || (!manual && (!visible() || now() < next))) return;
    running = true;
    let status = 0;
    try { status = await load(); } catch { /* network unavailable */ }
    finally {
      running = false;
      if (status >= 200 && status < 300) failures = 0;
      else failures++;
      next = status === 401 ? Infinity : now() + GRAPH_SYNC_INTERVAL * (failures ? Math.min(8, 2 ** failures) : 1);
    }
  }
  return { refresh, stop() { stopped = true; } };
}
