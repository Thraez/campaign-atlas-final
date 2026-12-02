/**
 * Q-05: the calm mode and ruler switches answer with a short label that goes
 * by itself, one at a time, and nothing shows on first load.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOGGLE_NOTICE_MS, ViewToggleNotice } from "@/atlas/ViewToggleNotice";
import { _resetCalmModeForTests, setCalmMode } from "@/hooks/use-reduce-motion";

beforeEach(() => {
  _resetCalmModeForTests();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  _resetCalmModeForTests();
  document.documentElement.removeAttribute("data-calm");
});

const label = () => screen.queryByTestId("view-toggle-notice");

describe("ViewToggleNotice (Q-05)", () => {
  it("shows nothing on first load, ruler on or off", () => {
    render(<ViewToggleNotice rulerActive={false} />);
    expect(label()).toBeNull();
    cleanup();
    render(<ViewToggleNotice rulerActive />);
    expect(label()).toBeNull();
  });

  it("answers the ruler switch, then goes by itself", () => {
    const r = render(<ViewToggleNotice rulerActive={false} />);
    r.rerender(<ViewToggleNotice rulerActive />);
    expect(label()).toHaveTextContent("Ruler on");
    expect(label()).toHaveAttribute("role", "status");
    act(() => {
      vi.advanceTimersByTime(TOGGLE_NOTICE_MS);
    });
    expect(label()).toBeNull();
    r.rerender(<ViewToggleNotice rulerActive={false} />);
    expect(label()).toHaveTextContent("Ruler off");
  });

  it("answers calm mode on and off", () => {
    render(<ViewToggleNotice rulerActive={false} />);
    act(() => setCalmMode(true));
    expect(label()).toHaveTextContent("Calm mode on");
    act(() => setCalmMode(false));
    expect(label()).toHaveTextContent("Calm mode off");
  });

  it("one label at a time: a new switch replaces it and restarts its clock", () => {
    const r = render(<ViewToggleNotice rulerActive={false} />);
    act(() => setCalmMode(true));
    act(() => {
      vi.advanceTimersByTime(TOGGLE_NOTICE_MS - 200);
    });
    r.rerender(<ViewToggleNotice rulerActive />);
    expect(screen.getAllByTestId("view-toggle-notice")).toHaveLength(1);
    expect(label()).toHaveTextContent("Ruler on");
    act(() => {
      vi.advanceTimersByTime(TOGGLE_NOTICE_MS - 200);
    });
    expect(label()).toHaveTextContent("Ruler on");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(label()).toBeNull();
  });
});
