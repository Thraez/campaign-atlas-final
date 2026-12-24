/**
 * The remembered style rules (helpers/styleMemo.ts) never give an old answer:
 * after each change every element has the style it has in a new document with
 * the same HTML, where nothing is remembered yet.
 */
import { createRequire } from "node:module";
import { afterEach, expect, it } from "vitest";

// Without types: jsdom has none of its own.
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string) => { window: Window };
};
const shown = (doc: Document) =>
  [...doc.querySelectorAll("body, body *")].map((el) => {
    const { display, visibility } = doc.defaultView!.getComputedStyle(el);
    return `${el.tagName}#${el.id} ${display} ${visibility}`;
  });
const isRight = () =>
  expect(shown(document)).toEqual(
    shown(new JSDOM(document.documentElement.outerHTML).window.document),
  );
const $ = (id: string) => document.getElementById(id)!;
afterEach(() => {
  document.head.innerHTML = document.body.innerHTML = "";
});

it("sees each kind of change", () => {
  document.body.innerHTML =
    '<div id="a"><p id="b"><span id="c">x</span></p></div><ul id="d"><li id="e">y</li></ul>';
  const css = document.createElement("style");
  const see = (id: string) => window.getComputedStyle($(id));
  isRight();
  $("a").style.visibility = "hidden";
  expect(see("c").visibility).toBe("hidden");
  isRight();
  $("d").append($("b"));
  expect(see("c").visibility).toBe("visible");
  isRight();
  $("d").setAttribute("hidden", "");
  expect(see("d").display).toBe("none");
  isRight();
  $("d").removeAttribute("hidden");
  $("e").className = "gone";
  isRight();
  css.textContent = ".gone { display: none } .faint { visibility: hidden }";
  document.head.append(css);
  expect(see("e").display).toBe("none");
  isRight();
  css.textContent = ".faint { visibility: hidden }";
  expect(see("e").display).not.toBe("none");
  isRight();
  $("d").className = "faint";
  expect(see("c").visibility).toBe("hidden");
  isRight();
  css.remove();
  expect(see("c").visibility).toBe("visible");
  isRight();
});

it("sees a rule added to a stylesheet from a script, and what has the focus", () => {
  document.body.innerHTML = '<button id="a">x</button><button id="b">y</button>';
  const css = document.createElement("style");
  css.textContent = "#a:focus { visibility: hidden }";
  document.head.append(css);
  const see = (id: string) => window.getComputedStyle($(id));
  expect(see("a").visibility).toBe("visible");
  $("a").focus();
  expect(see("a").visibility).toBe("hidden");
  $("b").focus();
  expect(see("a").visibility).toBe("visible");
  expect(see("b").visibility).toBe("visible");
  css.sheet!.insertRule("#b { visibility: hidden }", 0);
  expect(see("b").visibility).toBe("hidden");
});

it("sees changes in a piece that is not in the document", () => {
  const loose = document.createElement("div");
  loose.innerHTML = "<p><b>x</b></p>";
  const b = loose.querySelector("b")!;
  expect(window.getComputedStyle(b).visibility).toBe("visible");
  b.hidden = true;
  expect(window.getComputedStyle(b).display).toBe("none");
  loose.style.visibility = "hidden";
  expect(window.getComputedStyle(b).visibility).toBe("hidden");
});
