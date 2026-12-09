export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  const { reconcilePendingOrders } = await import('./lib/payment-orders');
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    void reconcilePendingOrders().catch(() => {}).finally(() => { running = false; });
  };
  run();
  setInterval(run, 60_000).unref();
}
