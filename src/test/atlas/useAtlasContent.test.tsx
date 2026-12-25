/** A reader page that failed to load tries again, by hand and when the connection is back. */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/atlas/content/loader", () => ({ loadAtlasContent: vi.fn() }));
import { loadAtlasContent } from "@/atlas/content/loader";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";

const load = vi.mocked(loadAtlasContent);
const atlas = { maps: [] } as never;
beforeEach(() => load.mockReset().mockRejectedValueOnce(new Error("no")).mockResolvedValue(atlas));

it.each([
  ["by hand", (r: { retry: () => void }) => r.retry()],
  ["when the connection is back", () => window.dispatchEvent(new Event("online"))],
])("tries again %s", async (_how, again) => {
  const { result } = renderHook(() => useAtlasContent());
  await waitFor(() => expect(result.current.error).toBe("no"));
  act(() => void again(result.current));
  await waitFor(() => expect(result.current.project).toBe(atlas));
  expect(result.current.error).toBeNull();
  // A page that works isn't loaded again.
  act(() => void window.dispatchEvent(new Event("online")));
  expect(load).toHaveBeenCalledTimes(2);
});
