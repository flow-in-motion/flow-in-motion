import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import {
  PriorityWorkloadCard,
  StalledPapersCard,
  TaskHealthCard,
} from "@/components/dashboard/dashboard-insights";

// A full timestamp, as the API sends. A local date alone is read as UTC
// midnight, which is a day out for part of the day away from UTC.
function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  taskQuery: vi.fn(),
  projects: [
    { id: "project-1", title: "Evidence review", pipelineStage: "Discovery" },
    { id: "project-2", title: "Field study", pipelineStage: "Review" },
  ],
  stages: [
    { value: "Discovery", sortOrder: 1 },
    { value: "Review", sortOrder: 2 },
  ],
  papers: [
    {
      id: "paper-1",
      title: "Long-stalled paper",
      pipelineStage: "Concept, Ideation",
      pipelineStageChangedAt: daysAgo(30),
    },
    {
      id: "paper-2",
      title: "Recently moved paper",
      pipelineStage: "Drafting & Writing",
      pipelineStageChangedAt: daysAgo(1),
    },
  ],
}));

vi.mock("@/api/hooks", () => ({
  useCurrentWorkspace: () => ({
    data: { id: fixtures.tenantId },
    isPending: false,
  }),
  useProjects: () => ({
    data: {
      data: fixtures.projects,
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: fixtures.projects.length,
        totalPages: 1,
      },
    },
    isPending: false,
  }),
  useTasks: (...args: unknown[]) => {
    fixtures.taskQuery(...args);
    return {
      data: {
        data: [],
        meta: { totalItems: 3 },
        summary: { open: 2, overdue: 1, dueSoon: 1, critical: 1, high: 0, medium: 0, low: 1 },
      },
      isPending: false,
    };
  },
  usePipelineStages: () => ({ data: fixtures.stages, isPending: false }),
  useModules: () => ({
    data: {
      data: fixtures.papers,
      meta: {
        page: 1,
        pageSize: 20,
        totalItems: fixtures.papers.length,
        totalPages: 1,
      },
    },
    isPending: false,
  }),
}));

describe("dashboard insight cards", () => {
  it("summarizes deadline and priority risk on the task health and priority workload cards", () => {
    render(
      <MemoryRouter>
        <TaskHealthCard />
        <PriorityWorkloadCard />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("img", {
        name: /33% of tasks completed; 1 overdue; 1 due/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Open task count by priority" }),
    ).toBeInTheDocument();
    expect(fixtures.taskQuery.mock.calls).toEqual([
      ["workspace-1", undefined, 1, true, { pageSize: 1, today: expect.any(String) }],
      ["workspace-1", undefined, 1, true, { pageSize: 1, today: expect.any(String) }],
    ]);
  });

  it("ranks papers by time spent in their current stage on the stalled papers card", () => {
    render(
      <MemoryRouter>
        <StalledPapersCard />
      </MemoryRouter>,
    );

    expect(
      screen.getByText("Longest in current stage"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Stalled papers")).not.toBeInTheDocument();

    const paperLinks = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/modules/"));
    expect(paperLinks[0]).toHaveTextContent("Long-stalled paper");
    expect(paperLinks[1]).toHaveTextContent("Recently moved paper");
    expect(screen.getByText("30 days")).toBeInTheDocument();
    expect(screen.getByText("1 day")).toBeInTheDocument();
  });

});
