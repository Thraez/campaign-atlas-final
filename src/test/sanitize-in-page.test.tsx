/**
 * Component tests get the sanitizer browsers get (vitest.config.ts). Without a
 * page it can work in, it hands HTML back as it came and says nothing, so this
 * checks that it does work there. What it takes out: atlas-sanitize-html.test.ts.
 */
import DOMPurify from "isomorphic-dompurify";
import { expect, it } from "vitest";
import { sanitizeAtlasHtml } from "@/atlas/sanitizeHtml";

it("cleans in the test's own page", () => {
  expect(DOMPurify.isSupported).toBe(true);
  const clean = sanitizeAtlasHtml(
    '<p onclick="x()">Hi<script>x()</script><img src="a.png" onerror="x()"></p><a href="javascript:x()">y</a>',
  );
  expect(clean).toContain("Hi");
  expect(clean).toContain("a.png");
  expect(clean).not.toMatch(/script|onclick|onerror/);
});
