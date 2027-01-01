import { WorkRunningTimers } from "@/components/time-tracking/work-running-timers";
import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";

import { useCurrentWorkspace, useTrackEvent } from "@/api/hooks";
import { CollapsibleSidebar } from "@/components/layout/collapsible-sidebar";
import { SiteHeader } from "@/components/layout/site-header";
import { TopNav } from "@/components/layout/top-nav";
import { AppErrorBoundary } from "@/components/shared/error-boundary";
import { FeedbackLauncher } from "@/components/feedback/feedback-launcher";
import { BreakReminder } from "@/components/time-tracking/break-reminder";
import { RunningTimerBar } from "@/components/time-tracking/running-timer-bar";
import { registerErrorReporter } from "@/lib/client-error-reporter";
import { useDesignTheme } from "@/theme/design-theme";

export function AppLayout() {
  const { layout } = useDesignTheme();
  const location = useLocation();
  const workspace = useCurrentWorkspace();
  const tenantId = workspace.data?.id ?? "";
  const trackEvent = useTrackEvent(tenantId);

  useEffect(() => {
    if (!tenantId) return;
    trackEvent({ name: "page_view", path: location.pathname });
    // Re-fire when the workspace becomes available and whenever the user
    // visits a different route. Query-string-only changes are not page visits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, tenantId]);

  useEffect(() => {
    registerErrorReporter(trackEvent);
    return () => registerErrorReporter(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  if (layout === "topnav") {
    return (
      <div className="app-canvas flex min-h-screen flex-col">
        <SkipToContent />
        <TopNav />
        <div className="sticky top-[4.5rem] z-30">
          <RunningTimerBar className="static" />
          <WorkRunningTimers />
        </div>
        <BreakReminder />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 xl:px-10">
          <div key={location.pathname} className="route-stage w-full min-w-0">
            <AppErrorBoundary label="This page">
              <Outlet />
            </AppErrorBoundary>
          </div>
        </main>
        <FeedbackLauncher tenantId={workspace.data?.id ?? ""} />
      </div>
    );
  }

  return (
    <div className="app-canvas flex min-h-screen">
      <SkipToContent />
      <CollapsibleSidebar compact={layout === "sidebar-compact"} />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <SiteHeader />
        <div className="sticky top-16 z-30 lg:top-0">
          <RunningTimerBar className="static" />
          <WorkRunningTimers />
        </div>
        <BreakReminder />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 xl:px-10">
          <div key={location.pathname} className="route-stage w-full min-w-0">
            <AppErrorBoundary label="This page">
              <Outlet />
            </AppErrorBoundary>
          </div>
        </main>
      </div>
      <FeedbackLauncher tenantId={workspace.data?.id ?? ""} />
    </div>
  );
}

function SkipToContent() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:shadow-lg focus:outline focus:outline-2 focus:outline-ring"
    >
      Skip to main content
    </a>
  );
}
