/** The editor's messages, on the real Toaster: none is lost while another fades out. */
import { act, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { refuse, saved, sayUnsaved, settled } from "@/editor/shell/say";

const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

beforeEach(() => void render(<Toaster />));
afterEach(async () => {
  toast.dismiss();
  // Faded out, so no timer outlives the test.
  await wait(300);
});

it("a refusal right after an edit that worked stays on screen", async () => {
  act(() => refuse("No room for one."));
  await screen.findByText("No room for one.");
  act(() => settled());
  // Shorter than the first takes to fade out.
  await wait(60);
  act(() => refuse("No room for two."));
  await waitFor(() => expect(screen.queryByText("No room for one.")).toBeNull());
  await wait(300);
  screen.getByText("No room for two.");
  act(() => settled());
  await waitFor(() => expect(screen.queryByText("No room for two.")).toBeNull());
});

it("a second refusal takes the place of the first", async () => {
  act(() => refuse("No room for one."));
  await screen.findByText("No room for one.");
  act(() => refuse("No room for two."));
  await waitFor(() => expect(screen.queryByText("No room for one.")).toBeNull());
  screen.getByText("No room for two.");
});

it("a save that fails right after one that worked still says so", async () => {
  act(() => sayUnsaved());
  await screen.findByText(/^Not saved yet/);
  act(() => saved());
  await wait(60);
  act(() => sayUnsaved());
  await wait(500);
  screen.getByText(/^Not saved yet/);
  act(() => saved());
  await waitFor(() => expect(screen.queryByText(/^Not saved yet/)).toBeNull());
});
