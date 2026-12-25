/** A phone has no hover, so what Calm mode does is written on it (R-90). */
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PhoneBarTools } from "@/atlas/PhoneBarTools";

it("says what Calm mode does", () => {
  render(<PhoneBarTools rulerActive={false} close={() => {}} />);
  expect(screen.getByRole("button", { name: /Calm mode/ }).textContent).toContain(
    "No map flights, waves or sound",
  );
});
