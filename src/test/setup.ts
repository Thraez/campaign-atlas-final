import "@testing-library/jest-dom";
import { configure } from "@testing-library/dom";

// Mounting the whole editor can take several seconds when every worker is busy.
// A wait ends as soon as its condition holds, so this only slows real failures.
configure({ asyncUtilTimeout: 15_000 });

// Radix UI Slider (and other components) use ResizeObserver — jsdom doesn't include it.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// The rest patches jsdom. Files marked `// @vitest-environment node` (the
// in-process build tests) have no DOM, so skip it there.
if (typeof window !== "undefined") {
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
