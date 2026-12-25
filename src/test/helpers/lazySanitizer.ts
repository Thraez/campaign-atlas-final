import { createRequire } from "node:module";
import type createDOMPurify from "isomorphic-dompurify";

/**
 * The sanitizer for tests that run in Node: the same library with the same page of its own, loaded
 * the first time something is sanitized. Loading it starts a jsdom, over a second for every test file
 * that only touches a module that touches it (R-94). `vitest.config.ts` puts it in place; the build and
 * the scripts that tests start get the library itself.
 */
const load = createRequire(import.meta.url);
let real: typeof createDOMPurify | undefined;
const lazy: Pick<typeof createDOMPurify, "sanitize"> = {
  sanitize: ((...args: Parameters<typeof createDOMPurify.sanitize>) => {
    if (!real) {
      const got = load("isomorphic-dompurify") as
        typeof createDOMPurify | { default: typeof createDOMPurify };
      real = "default" in got && got.default ? got.default : (got as typeof createDOMPurify);
    }
    return real.sanitize(...args);
  }) as typeof createDOMPurify.sanitize,
};

export default lazy;
