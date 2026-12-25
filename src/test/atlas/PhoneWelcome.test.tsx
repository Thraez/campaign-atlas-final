/** The phone's welcome starts a new player off, and once closed stays closed. */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PhoneWelcome } from "@/atlas/PhoneWelcome";

afterEach(() => localStorage.clear());

it("takes a new player somewhere, and stays closed once closed", () => {
  const onStart = vi.fn();
  const { unmount } = render(<PhoneWelcome name="The Vale" onStart={onStart} />);
  expect(screen.getByRole("heading", { name: "The Vale" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Take me somewhere" }));
  expect(onStart).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Look around" }));
  expect(screen.queryByRole("region", { name: "Welcome" })).toBeNull();
  unmount();
  render(<PhoneWelcome name="The Vale" onStart={onStart} />);
  expect(screen.queryByRole("region", { name: "Welcome" })).toBeNull();
});
