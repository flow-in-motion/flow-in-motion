import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import PipelinePage from "@/pages/pipeline";
import { sessionListStateKey } from "@/hooks/use-session-list-state";

type StageFixture = {
  id: string;
  tenantId: string | null;
  category: string;
  value: string;
  sortOrder: number;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
};

type ModuleFixture = {
  id: string;
  displayId: string | null;
  tenantId: string;
  projectId: string | null;
  shortTitle: string | null;
  title: string | null;
  description: string | null;
  status: string | null;
  pipelineStage: string | null;
  submittedToJournal?: string | null;
  currentlyWithType?: string | null;
  assignedToUserId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type ProjectFixture = {
  id: string;
  title: string;
};

// Mirrors react-query's cache-subscription behaviour so hand-written mocks
// still trigger a re-render when the underlying fixture data changes.
const modules = vi.hoisted(() => {
  let items: ModuleFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    get: () => items,
    set: (next: ModuleFixture[]) => {
      items = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

const stages = vi.hoisted(() => {
  let items: StageFixture[] = [];
  const listeners = new Set<() => void>();
  return {
    get: () => items,
    set: (next: StageFixture[]) => {
      items = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

const fixtures = vi.hoisted(() => ({
  tenantId: "workspace-1",
  projects: [] as ProjectFixture[],
  projectQueryArgs: [] as unknown[],
  moduleQueryArgs: [] as unknown[],
  createPaperSubmission: vi.fn(),
}));

vi.mock("@/api/hooks", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePaperVenueSuggestions: () => ({
      data: { journals: [], conferences: [] },
      isPending: false,
    }),
    useCurrentWorkspace: () => ({
      data: { id: fixtures.tenantId },
      isPending: false,
    }),
    useMe: () => ({
      data: {
        id: "user-owner",
        email: "owner@example.com",
        displayName: "Avi Researcher",
      },
    }),
    useProjects: (...args: unknown[]) => {
      fixtures.projectQueryArgs = args;
      return {
        data: {
          generalProject: {
            id: "project-general",
            displayId: "PRJ-0001",
            tenantId: fixtures.tenantId,
            userId: "user-owner",
            title: "General",
            description: null,
            researchArea: null,
            status: null,
            importance: null,
            scheduledFor: null,
            dueDate: null,
            totalBudget: null,
            targetJournals: null,
            archivedAt: null,
            role: "Owner",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          data: fixtures.projects,
          meta: {
            page: 1,
            pageSize: 20,
            totalItems: fixtures.projects.length,
            totalPages: 1,
          },
        },
        isPending: false,
        isError: false,
      };
    },
    useTasks: () => ({
      data: {
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      },
    }),
    useNotes: () => ({
      data: {
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      },
    }),
    useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useMembers: () => ({
      data: {
        data: [],
        meta: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 },
      },
    }),
    useModules: (...args: unknown[]) => {
      fixtures.moduleQueryArgs = args;
      const moduleRows = useSyncExternalStore(modules.subscribe, modules.get);
      return {
        data: {
          data: moduleRows,
          meta: {
            page: 1,
            pageSize: 20,
            totalItems: moduleRows.length,
            totalPages: Math.max(1, Math.ceil(moduleRows.length / 20)),
          },
        },
        isPending: false,
        isError: false,
        error: undefined,
        refetch: vi.fn(),
      };
    },
    useModulePipelineStagePool: () => ({
      data: useSyncExternalStore(stages.subscribe, stages.get),
      isPending: false,
      isError: false,
    }),
    useUpdateModule: () => ({
      mutateAsync: vi.fn(
        async ({
          moduleId,
          input,
        }: {
          moduleId: string;
          input: Record<string, unknown>;
        }) => {
          modules.set(
            modules
              .get()
              .map((item) =>
                item.id === moduleId ? { ...item, ...input } : item,
              ),
          );
        },
      ),
    }),
    useCreatePaperSubmission: () => ({
      mutateAsync: fixtures.createPaperSubmission,
      isPending: false,
    }),
    useCreateModule: () => ({
      mutateAsync: vi.fn(async (input: Record<string, unknown>) => {
        const current = modules.get();
        const module: ModuleFixture = {
          id: `module-${current.length + 1}`,
          displayId: `MOD-${String(current.length + 1).padStart(3, "0")}`,
          tenantId: fixtures.tenantId,
          projectId: (input.projectId as string | undefined) ?? null,
          shortTitle: (input.shortTitle as string | undefined) ?? null,
          title: (input.title as string | undefined) ?? null,
          description: (input.description as string | undefined) ?? null,
          status: (input.status as string | undefined) ?? "Active",
          pipelineStage: (input.pipelineStage as string | undefined) ?? null,
          assignedToUserId:
            (input.assignedToUserId as string | undefined) ?? null,
          currentlyWithType:
            (input.currentlyWithType as string | undefined) ?? null,
          archivedAt: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        modules.set([...current, module]);
        return module;
      }),
    }),
    useTrackEvent: () => vi.fn(),
    useEnumValues: () => ({ data: [], isPending: false }),
    useUserSearch: () => ({ data: [], isPending: false, isError: false }),
    createDraftInvitation: vi.fn(),
  };
});

function baseStages(): StageFixture[] {
  return [
    {
      id: "stage-1",
      tenantId: "workspace-1",
      category: "module_pipeline_stage",
      value: "Concept, Ideation",
      sortOrder: 1,
      hidden: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "stage-2",
      tenantId: "workspace-1",
      category: "module_pipeline_stage",
      value: "Data Collection",
      sortOrder: 2,
      hidden: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "stage-3",
      tenantId: "workspace-1",
      category: "module_pipeline_stage",
      value: "Submitted, Under Review",
      sortOrder: 3,
      hidden: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "stage-4",
      tenantId: "workspace-1",
      category: "module_pipeline_stage",
      value: "Complete",
      sortOrder: 4,
      hidden: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
}

function baseModules(): ModuleFixture[] {
  return [
    {
      id: "MOD-201",
      displayId: "MOD-201",
      tenantId: "workspace-1",
      projectId: null,
      shortTitle: "Sample Preparation Protocol",
      title: "Sample Preparation Protocol",
      description: null,
      status: "Active",
      pipelineStage: "Concept, Ideation",
      assignedToUserId: null,
      archivedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
}

function renderPipeline() {
  return render(
    <MemoryRouter>
      <PipelinePage />
    </MemoryRouter>,
  );
}

function choosePipelineOptions(filter: string, ...options: string[]) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Filter by ${filter}` }), { key: "Enter" });
  for (const name of options) {
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  }
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

describe("PipelinePage", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    stages.set(baseStages());
    modules.set(baseModules());
    fixtures.projects = [];
    fixtures.projectQueryArgs = [];
    fixtures.moduleQueryArgs = [];
    fixtures.createPaperSubmission.mockReset();
    fixtures.createPaperSubmission.mockResolvedValue({ id: "submission-1" });
  });

  function dragInto(title: string, stageName: string) {
    const card = screen.getByText(title).closest('[draggable="true"]');
    const target = screen.getByRole("group", {
      name: `${stageName} stage drop zone`,
    });
    const data = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    expect(card).not.toBeNull();
    fireEvent.dragStart(card!, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
    return target;
  }

  it("requests all accessible papers and projects for the pipeline", () => {
    renderPipeline();

    expect(fixtures.moduleQueryArgs).toEqual([
      "workspace-1",
      undefined,
      1,
      true,
      { pageSize: "all" },
    ]);
    expect(fixtures.projectQueryArgs).toEqual([
      fixtures.tenantId, 1, true, { pageSize: "all" },
    ]);
  });

  it("uses the selected stage order for percentages in both pipeline views", () => {
    stages.set(
      Array.from({ length: 15 }, (_, index) => ({
        ...baseStages()[0]!,
        id: `stage-${index + 1}`,
        value: `Stage ${index + 1}`,
        sortOrder: index,
        hidden: index < 5,
      })).reverse(),
    );
    modules.set([{ ...baseModules()[0]!, pipelineStage: "Stage 8" }]);
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );
    expect(screen.getByText("30%")).toBeVisible();
    expect(screen.getByText("0 outstanding")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    expect(screen.getByText("30%")).toBeVisible();
    expect(screen.getByText("0 outstanding")).toBeVisible();
  });

  it("provides a paper edit action in both flow and column views", () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    const editLinkName = "Edit Sample Preparation Protocol";

    expect(screen.getByRole("link", { name: editLinkName })).toHaveAttribute(
      "href",
      "/modules/MOD-201?edit=true&from=pipeline",
    );

    fireEvent.click(screen.getByRole("button", { name: "Columns" }));

    expect(screen.getByRole("link", { name: editLinkName })).toHaveAttribute(
      "href",
      "/modules/MOD-201?edit=true&from=pipeline",
    );
  });

  it.each(["Submitted, Under Review", "Revisions"])(
    "names the active journal in %s in both pipeline views",
    (stage) => {
      modules.set([
        {
          ...baseModules()[0]!,
          id: "MOD-301",
          displayId: "MOD-301",
          shortTitle: "Field Trial Results",
          title: "Field Trial Results",
          pipelineStage: stage,
          submittedToJournal: "Nature Communications",
        },
        {
          ...baseModules()[0]!,
          id: "MOD-302",
          displayId: "MOD-302",
          shortTitle: "Survey Methods",
          title: "Survey Methods",
          pipelineStage: stage,
          submittedToJournal: null,
        },
        {
          ...baseModules()[0]!,
          submittedToJournal: "Should not show",
        },
        {
          ...baseModules()[0]!,
          id: "MOD-303",
          shortTitle: "Rejected paper",
          pipelineStage: "Revisions",
          submittedToJournal: null,
        },
      ]);
      render(
        <MemoryRouter>
          <PipelinePage />
        </MemoryRouter>,
      );

      for (const view of ["List", "Columns"]) {
        if (view === "Columns") {
          fireEvent.click(screen.getByRole("button", { name: "Columns" }));
        }
        expect(screen.getByText("Nature Communications")).toBeVisible();
        expect(screen.getAllByText(/^Submitted to/)).toHaveLength(1);
        if (stage === "Submitted, Under Review") {
          expect(screen.getByText("No active submission logged")).toBeVisible();
        } else {
          expect(screen.queryByText("No active submission logged")).not.toBeInTheDocument();
        }
        expect(screen.queryByText("Should not show")).not.toBeInTheDocument();
      }
    },
  );

  it("creates a new paper from the New Paper button", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "New pipeline paper" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(screen.getByText("New pipeline paper")).toBeInTheDocument(),
    );
  });

  it("groups papers by their pipeline stage", () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("group", { name: "Concept, Ideation stage drop zone" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Sample Preparation Protocol")).toBeInTheDocument();
  });

  it("scrolls to the submitted stage from the dashboard link in both views", () => {
    const originalScroll = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "scrollIntoView",
    );
    const scrollIntoView = vi.fn();

    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      render(
        <MemoryRouter initialEntries={["/pipeline#submitted-under-review"]}>
          <PipelinePage />
        </MemoryRouter>,
      );

      expect(
        screen.getByRole("group", {
          name: "Submitted, Under Review stage drop zone",
        }),
      ).toHaveAttribute("id", "submitted-under-review");
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
        inline: "nearest",
      });

      scrollIntoView.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Columns" }));

      expect(
        screen.getByRole("group", {
          name: "Submitted, Under Review stage drop zone",
        }),
      ).toHaveAttribute("id", "submitted-under-review");
      expect(scrollIntoView).toHaveBeenCalled();
    } finally {
      if (originalScroll) {
        Object.defineProperty(
          Element.prototype,
          "scrollIntoView",
          originalScroll,
        );
      } else {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      }
    }
  });

  it("shows papers without a matching stage in the Unassigned column", () => {
    modules.set([{ ...baseModules()[0]!, pipelineStage: null }]);
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/without a/)).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();
  });

  it("links Manage stages to the settings page", () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Manage stages" })).toHaveAttribute(
      "href",
      "/settings#paper-pipeline-stages",
    );
  });

  it("moves a paper to another stage with drag and drop", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    const title = "Sample Preparation Protocol";
    const card = screen.getByText(title).closest('[draggable="true"]');
    const targetStage = screen.getByRole("group", {
      name: "Data Collection stage drop zone",
    });
    const data = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "none",
      dropEffect: "none",
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };

    expect(card).not.toBeNull();
    fireEvent.dragStart(card!, { dataTransfer });
    fireEvent.dragOver(targetStage, { dataTransfer });
    fireEvent.drop(targetStage, { dataTransfer });

    await waitFor(() =>
      expect(within(targetStage).getByText(title)).toBeInTheDocument(),
    );
    expect(within(targetStage).getByText("50%")).toBeVisible();
  });

  it("also allows a paper's stage to be changed without dragging", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    const title = "Sample Preparation Protocol";
    fireEvent.change(
      screen.getByRole("combobox", { name: `Move ${title} to stage` }),
      { target: { value: "3" } },
    );

    const targetStage = screen.getByRole("group", {
      name: "Complete stage drop zone",
    });
    await waitFor(() =>
      expect(within(targetStage).getByText(title)).toBeInTheDocument(),
    );
    expect(within(targetStage).getByText("100%")).toBeVisible();
  });

  it("filters papers by project", () => {
    fixtures.projects = [{ id: "project-1", title: "Genome Project" }];
    modules.set([
      ...baseModules(),
      {
        id: "MOD-202",
        displayId: "MOD-202",
        tenantId: "workspace-1",
        projectId: "project-1",
        shortTitle: "Reagent Calibration",
        title: "Reagent Calibration",
        description: null,
        status: "Active",
        pipelineStage: "Concept, Ideation",
        assignedToUserId: null,
        archivedAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);

    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Sample Preparation Protocol")).toBeInTheDocument();
    expect(screen.getByText("Reagent Calibration")).toBeInTheDocument();

    choosePipelineOptions("projects", "Genome Project");

    const filter = screen.getByRole("button", { name: /^Filter by projects/ });
    expect(filter).toHaveTextContent("Project: Genome Project");
    expect(filter).not.toHaveTextContent("project-1");
    expect(screen.getByText("Reagent Calibration")).toBeInTheDocument();
    expect(
      screen.queryByText("Sample Preparation Protocol"),
    ).not.toBeInTheDocument();
  });

  it("combines Pipeline choices, restores them after remounting, and clears them", () => {
    fixtures.projects = [
      { id: "project-1", title: "Genome Project" },
      { id: "project-2", title: "Ocean Project" },
    ];
    const base = baseModules()[0]!;
    modules.set([
      base,
      { ...base, id: "complete", shortTitle: "Complete paper", projectId: "project-1", status: "Complete", currentlyWithType: "journal" },
      { ...base, id: "ocean", shortTitle: "Ocean paper", projectId: "project-2", currentlyWithType: "journal" },
      { ...base, id: "stalled", shortTitle: "Stalled paper", projectId: "project-1", status: "Stalled", currentlyWithType: "journal" },
      { ...base, id: "reviewer", shortTitle: "Reviewer paper", projectId: "project-1", currentlyWithType: "friendly_reviewer" },
    ]);
    const view = renderPipeline();

    choosePipelineOptions("projects", "Genome Project", "No project");
    expect(screen.queryByText("Ocean paper")).not.toBeInTheDocument();
    expect(screen.getByText("Stalled paper")).toBeInTheDocument();
    choosePipelineOptions("statuses", "Active", "Complete");
    expect(screen.queryByText("Stalled paper")).not.toBeInTheDocument();
    expect(screen.getByText("Reviewer paper")).toBeInTheDocument();
    choosePipelineOptions("current holders", "Journal", "Not set");
    expect(screen.getByText("Complete paper")).toBeInTheDocument();
    expect(screen.getByText("Sample Preparation Protocol")).toBeInTheDocument();
    expect(screen.queryByText("Reviewer paper")).not.toBeInTheDocument();
    view.unmount();

    renderPipeline();
    expect(screen.getByRole("button", { name: /^Filter by projects/ })).toHaveTextContent("Project: No project, Genome Project");
    expect(screen.getByRole("button", { name: /^Filter by statuses/ })).toHaveTextContent("Status: Active, Complete");
    expect(screen.getByRole("button", { name: /^Filter by current holders/ })).toHaveTextContent("Currently with: Not set, Journal");
    expect(screen.queryByText("Ocean paper")).not.toBeInTheDocument();
    expect(screen.queryByText("Stalled paper")).not.toBeInTheDocument();
    expect(screen.queryByText("Reviewer paper")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Ocean paper")).toBeInTheDocument();
    expect(screen.getByText("Stalled paper")).toBeInTheDocument();
    expect(screen.getByText("Reviewer paper")).toBeInTheDocument();
  });

  it("drops a saved project that is no longer available", () => {
    const key = sessionListStateKey("user-owner", fixtures.tenantId, "pipeline:projects");
    window.sessionStorage.setItem(key, JSON.stringify({ kind: "set", value: ["deleted-project"] }));
    renderPipeline();

    expect(screen.getByText("All projects")).toBeInTheDocument();
    expect(screen.getByText("Sample Preparation Protocol")).toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem(key)!)).toEqual({ kind: "set", value: [] });
  });

  it("asks for the submission when a paper is dragged into Submitted, Under Review", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    const title = "Sample Preparation Protocol";
    const targetStage = dragInto(title, "Submitted, Under Review");

    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    expect(within(targetStage).queryByText(title)).not.toBeInTheDocument();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: /Journal \/ venue/ }),
      { target: { value: "Nature Communications" } },
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save and move paper" }),
    );

    await waitFor(() =>
      expect(within(targetStage).getByText(title)).toBeInTheDocument(),
    );
    expect(fixtures.createPaperSubmission).toHaveBeenCalledWith({
      moduleId: "MOD-201",
      input: expect.objectContaining({
        journalName: "Nature Communications",
        status: "Submitted",
      }),
    });
    expect(modules.get()[0]!.currentlyWithType).toBe("journal");

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Paper submitted — congratulations!",
    );
    expect(screen.getByRole("status")).toHaveTextContent(title);
    expect(screen.getByTestId("celebration-video")).toBeInTheDocument();
  });

  it("leaves a dragged paper where it was when the submission form is cancelled", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    dragInto("Sample Preparation Protocol", "Submitted, Under Review");
    const dialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(modules.get()[0]!.pipelineStage).toBe("Concept, Ideation");
    expect(fixtures.createPaperSubmission).not.toHaveBeenCalled();
    expect(screen.queryByTestId("celebration-video")).not.toBeInTheDocument();
  });

  it("asks for the submission when a new paper starts in Submitted, Under Review", async () => {
    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "New Paper" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Short title/ }), {
      target: { value: "Straight to review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("combobox", { name: /Pipeline stage/ }));
    fireEvent.click(
      screen.getByRole("option", { name: "Submitted, Under Review" }),
    );

    const submissionDialog = await screen.findByRole("dialog", {
      name: "Where was this paper submitted?",
    });
    fireEvent.change(
      within(submissionDialog).getByRole("textbox", {
        name: /Journal \/ venue/,
      }),
      { target: { value: "Science" } },
    );
    fireEvent.click(
      within(submissionDialog).getByRole("button", { name: "Continue" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Where was this paper submitted?",
        }),
      ).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Create Paper" }));

    await waitFor(() =>
      expect(fixtures.createPaperSubmission).toHaveBeenCalledWith({
        moduleId: "module-2",
        input: expect.objectContaining({ journalName: "Science" }),
      }),
    );
    const created = modules.get().find((item) => item.id === "module-2");
    expect(created?.pipelineStage).toBe("Submitted, Under Review");
    expect(created?.currentlyWithType).toBe("journal");
  });

  it("hides stages the workspace has marked hidden", () => {
    stages.set([
      ...baseStages().map((stage) =>
        stage.value === "Complete" ? { ...stage, hidden: true } : stage,
      ),
    ]);

    render(
      <MemoryRouter>
        <PipelinePage />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("group", { name: "Complete stage drop zone" }),
    ).not.toBeInTheDocument();
  });
});
