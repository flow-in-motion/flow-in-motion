import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AppLayout } from "@/components/layout/app-layout";

const settings = vi.hoisted(() => ({ layout: "sidebar" }));
vi.mock("@/api/hooks", () => ({
  useCurrentWorkspace: () => ({ data: undefined }),
  useTrackEvent: () => vi.fn(),
}));
vi.mock("@/theme/design-theme", () => ({ useDesignTheme: () => settings }));
vi.mock("@/components/layout/collapsible-sidebar", () => ({ CollapsibleSidebar: () => null }));
vi.mock("@/components/layout/site-header", () => ({ SiteHeader: () => null }));
vi.mock("@/components/layout/top-nav", () => ({ TopNav: () => null }));
vi.mock("@/components/time-tracking/work-running-timers", () => ({ WorkRunningTimers: () => null }));
vi.mock("@/components/time-tracking/running-timer-bar", () => ({ RunningTimerBar: () => null }));
vi.mock("@/components/time-tracking/break-reminder", () => ({ BreakReminder: () => null }));
vi.mock("@/components/feedback/feedback-launcher", () => ({ FeedbackLauncher: () => null }));
vi.mock("@/lib/client-error-reporter", () => ({ registerErrorReporter: vi.fn() }));

describe("AppLayout accessibility", () => {
  it.each(["sidebar", "topnav"])("provides a skip target in the %s layout", (layout) => {
    settings.layout = layout;
    render(
      <MemoryRouter initialEntries={["/projects"]}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/projects" element={<h1>Projects</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const skip = screen.getByRole("link", { name: "Skip to main content" });
    const main = screen.getByRole("main");
    expect(skip).toHaveAttribute("href", `#${main.id}`);
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(main).toContainElement(screen.getByRole("heading", { name: "Projects" }));
  });
});
