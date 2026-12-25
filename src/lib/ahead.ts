import { type ComponentType, createElement, lazy, useState } from "react";

const waiting: (() => Promise<unknown>)[] = [];

/**
 * Like `lazy`, for parts that aren't on the first screen: the code is fetched once the app is idle
 * (see `loadAhead`), and from then on the part opens in the same frame, without a loading step.
 */
export function ahead<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  let ready: ComponentType<P> | null = null;
  const fetch = () => load().then((m) => ((ready = m.default), m));
  const Later = lazy(fetch) as unknown as ComponentType<P>;
  waiting.push(fetch);
  // Chosen once per mount: switching while mounted would throw the part's state away.
  return function Ahead(props: P) {
    const [Part] = useState(() => ready ?? Later);
    return createElement(Part, props);
  };
}

/** Runs jobs one at a time in quiet moments, so none of them is felt. */
export function whenIdle(jobs: (() => unknown)[]) {
  const queue = [...jobs];
  const next = () => {
    const job = queue.shift();
    if (!job) return;
    void Promise.resolve()
      .then(job)
      .catch(() => {})
      .then(() => requestIdleCallback(next, { timeout: 2000 }));
  };
  requestIdleCallback(next, { timeout: 2000 });
}

export const loadAhead = () => whenIdle(waiting.splice(0));
