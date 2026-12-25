// Radix UI Slider (and other components) use ResizeObserver — jsdom doesn't include it.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// The rest is for tests with a DOM: a `.test.ts` has none unless it asks
// (vitest.config.ts), and loading the helpers there would only cost time.
if (typeof window !== "undefined") {
  await import("@testing-library/jest-dom/vitest");

  // A timer a component leaves behind (a toast that closes itself) would go off after this
  // file's page is gone: "window is not defined", and the whole run fails though every test
  // passed. It stopped a publish on 2026-12-25. So what still waits at the end is stopped.
  const { afterAll, afterEach } = await import("vitest");
  // The editor opens where this tab was left: each test starts afresh.
  afterEach(() => sessionStorage.clear());
  const realTimeout = globalThis.setTimeout;
  // Kept too: a test that ends with fake timers would stop nothing with theirs.
  const realClear = globalThis.clearTimeout;
  const waiting = new Set<ReturnType<typeof setTimeout>>();
  const tracked = (run: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = realTimeout(() => {
      waiting.delete(id);
      run(...args);
    }, ms);
    waiting.add(id);
    return id;
  };
  globalThis.setTimeout = Object.assign(tracked, realTimeout) as typeof setTimeout;
  afterAll(() => {
    globalThis.setTimeout = realTimeout;
    for (const id of waiting) realClear(id);
    waiting.clear();
  });

  const { configure } = await import("@testing-library/dom");
  const { rememberStyles } = await import("./helpers/styleMemo");
  rememberStyles();
  // Mounting the whole editor can take several seconds when every worker is busy.
  // A wait ends as soon as its condition holds, so this only slows real failures.
  configure({ asyncUtilTimeout: 15_000 });

  // jsdom doesn't implement scrollIntoView; components that keep an active list
  // item in view (e.g. the search palette) call it in an effect.
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }

  // jsdom does not define isSecureContext at all; default it to true (matching a
  // normal https/localhost deployment) so tests reflect real-world behavior.
  // Tests that specifically exercise the insecure-context path override this locally.
  Object.defineProperty(window, "isSecureContext", {
    writable: true,
    configurable: true,
    value: true,
  });

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {},
    }),
  });
}
