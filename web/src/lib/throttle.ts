/** Leading + trailing throttle: the first call goes out at once, the last one is never lost. */
export function throttle<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;
  const run = (args: A) => {
    last = Date.now();
    pending = null;
    fn(...args);
  };
  const call = (...args: A) => {
    const wait = ms - (Date.now() - last);
    if (wait <= 0 && !timer) {
      run(args);
      return;
    }
    pending = args;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        if (pending) run(pending);
      }, Math.max(0, wait));
    }
  };
  call.flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending) run(pending);
  };
  return call;
}
