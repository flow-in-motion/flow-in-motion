import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CollaboratorRoster } from "@/components/sharing/collaborator-roster";
import type { ApiInvitation, ApiUserSearchResult } from "@/api/hooks";

const invitations = vi.hoisted(() => ({ current: [] as ApiInvitation[] }));
const userSearchResults = vi.hoisted(() => ({
  current: [] as ApiUserSearchResult[],
}));
const sendInvitationMutate = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const revokeInvitationMutate = vi.hoisted(() => vi.fn());
const createDraftMutate = vi.hoisted(() => vi.fn().mockResolvedValue({}));

vi.mock("@/api/hooks", async () => {
  const actual =
    await vi.importActual<typeof import("@/api/hooks")>("@/api/hooks");
  return {
    ...actual,
    useCollaboratorInvitations: () => ({
      data: invitations.current,
      isPending: false,
      isError: false,
    }),
    useCreateDraftInvitation: () => ({
      mutateAsync: createDraftMutate,
      isPending: false,
      isError: false,
    }),
    useSendInvitation: () => ({
      mutateAsync: sendInvitationMutate,
      isPending: false,
      isError: false,
    }),
    useRevokeCollaboratorInvitation: () => ({
      mutate: revokeInvitationMutate,
      isPending: false,
      isError: false,
    }),
    useMe: () => ({
      data: { id: "user-owner" },
      isPending: false,
    }),
    useUserSearch: () => ({
      data: userSearchResults.current,
      isPending: false,
    }),
  };
});

const timestamps = {
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("CollaboratorRoster", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    invitations.current = [];
    userSearchResults.current = [];
    vi.clearAllMocks();
  });
  it("shows an unsent collaborator without a status badge or Invite button", () => {
    invitations.current = [
      {
        id: "invite-1",
        taskId: "task-1",
        email: "jamie@example.com",
        name: "Jamie Collaborator",
        affiliation: "Example University",
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      },
    ];

    render(
      <CollaboratorRoster
        target="task"
        tenantId="tenant-1"
        entityId="task-1"
        entityTitle="Draft literature review"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    expect(screen.getByText("Jamie Collaborator")).toBeInTheDocument();
    expect(screen.getByText("jamie@example.com")).toBeInTheDocument();
    expect(screen.getByText("Example University")).toBeInTheDocument();
    expect(screen.queryByText("Awaiting invitation")).not.toBeInTheDocument();

    expect(screen.queryByText("Draft")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Invite" }),
    ).not.toBeInTheDocument();
    expect(sendInvitationMutate).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove draft for jamie@example.com",
      }),
    );

    expect(revokeInvitationMutate).toHaveBeenCalledWith("invite-1");
  });

  it("shows a pending invitation with a revoke button", () => {
    invitations.current = [
      {
        id: "invite-2",
        taskId: "task-1",
        email: "pending@example.com",
        name: null,
        affiliation: null,
        invitedBy: "user-owner",
        status: "pending",
        expiresAt: "2026-12-01T00:00:00.000Z",
        ...timestamps,
      },
    ];

    render(
      <CollaboratorRoster
        target="task"
        tenantId="tenant-1"
        entityId="task-1"
        entityTitle="Draft literature review"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    expect(screen.getByText("pending@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Awaiting acceptance/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Revoke invitation for pending@example.com",
      }),
    );

    expect(revokeInvitationMutate).toHaveBeenCalledWith("invite-2");
  });

  it("finds a reusable contact by name", () => {
    userSearchResults.current = [
      {
        id: "contact:sam@example.com",
        displayName: "Sam Invited",
        email: "sam@example.com",
        affiliation: "Example Institute",
      },
    ];

    render(
      <CollaboratorRoster
        target="module"
        tenantId="tenant-1"
        entityId="module-1"
        entityTitle="Literature review"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const nameInput = screen.getByLabelText("Collaborator name");

    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, {
      target: { value: "Sam" },
    });

    expect(
      screen.getByRole("listbox", {
        name: "Available collaborator names",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("option", {
        name: /Sam Invited/,
      }),
    );

    expect(nameInput).toHaveValue("Sam Invited");
    expect(screen.getByLabelText("Collaborator email")).toHaveValue(
      "sam@example.com",
    );
    expect(screen.getByLabelText("Collaborator affiliation")).toHaveValue(
      "Example Institute",
    );
  });

  it("does not suggest people who are already on the item", () => {
    userSearchResults.current = [
      { id: "user-sam", displayName: "Sam Lee", email: "sam.other@example.com" },
      { id: "contact:jamie", displayName: "Jamie Draft", email: "JAMIE@example.com" },
      { id: "contact:riley", displayName: "Riley Name-Only", email: "riley@example.com" },
      { id: "contact:new", displayName: "Sasha New", email: "sasha@example.com" },
    ];
    invitations.current = [
      {
        id: "invite-1",
        projectId: "project-1",
        email: "jamie@example.com",
        name: "Jamie Draft",
        affiliation: null,
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      } as ApiInvitation,
      {
        id: "invite-2",
        projectId: "project-1",
        email: null,
        name: "Riley Name-Only",
        affiliation: null,
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      } as ApiInvitation,
    ];

    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[
          {
            id: "collab-1",
            userId: "user-sam",
            displayName: "Sam Lee",
            email: "sam@example.com",
            role: "Collaborator",
          },
        ]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const nameInput = screen.getByLabelText("Collaborator name");
    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, { target: { value: "a" } });

    const options = screen
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([expect.stringContaining("Sasha New")]);
  });

  it("suggests contacts saved with only a name or a name and affiliation", () => {
    userSearchResults.current = [
      {
        id: "contact:name:riley",
        displayName: "Riley Name-Only",
        email: null,
        affiliation: null,
      },
      {
        id: "contact:name:rita",
        displayName: "Rita Affiliated",
        email: null,
        affiliation: "Macquarie University",
      },
      {
        id: "contact:name:jamie",
        displayName: "Jamie Existing",
        email: null,
        affiliation: null,
      },
    ];
    invitations.current = [
      {
        id: "invite-1",
        projectId: "project-1",
        email: null,
        name: "Jamie Existing",
        affiliation: null,
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      } as ApiInvitation,
    ];

    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const nameInput = screen.getByLabelText("Collaborator name");
    fireEvent.focus(nameInput);
    fireEvent.change(nameInput, { target: { value: "R" } });

    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Riley Name-Only",
      "Rita AffiliatedMacquarie University",
    ]);

    fireEvent.click(options[1]);

    expect(nameInput).toHaveValue("Rita Affiliated");
    expect(screen.getByLabelText("Collaborator email")).toHaveValue("");
    expect(screen.getByLabelText("Collaborator affiliation")).toHaveValue(
      "Macquarie University",
    );
  });

  it("reuses a contact from a previous invitation", async () => {
    userSearchResults.current = [
      {
        id: "contact:sam@example.com",
        displayName: "Sam Invited",
        email: "sam@example.com",
        affiliation: "Example Institute",
      },
    ];

    render(
      <CollaboratorRoster
        target="note"
        tenantId="tenant-1"
        entityId="note-1"
        entityTitle="Research observations"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const emailInput = screen.getByLabelText("Collaborator email");

    fireEvent.focus(emailInput);
    fireEvent.change(emailInput, {
      target: { value: "sam" },
    });

    fireEvent.click(
      screen.getByRole("option", {
        name: /Sam Invited/,
      }),
    );

    expect(screen.getByLabelText("Collaborator name")).toHaveValue(
      "Sam Invited",
    );
    expect(emailInput).toHaveValue("sam@example.com");
    expect(screen.getByLabelText("Collaborator affiliation")).toHaveValue(
      "Example Institute",
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Add collaborator",
      }),
    );

    await waitFor(() =>
      expect(createDraftMutate).toHaveBeenCalledWith({
        email: "sam@example.com",
        name: "Sam Invited",
        affiliation: "Example Institute",
      }),
    );
  });

  it("adds a collaborator with only a name", async () => {
    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const addButton = screen.getByRole("button", { name: "Add collaborator" });
    expect(addButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Collaborator name"), {
      target: { value: "  Dr. Riley Name-Only  " },
    });
    expect(addButton).toBeEnabled();

    fireEvent.click(addButton);

    await waitFor(() =>
      expect(createDraftMutate).toHaveBeenCalledWith({
        email: undefined,
        name: "Dr. Riley Name-Only",
        affiliation: undefined,
      }),
    );
  });

  it.each([
    ["an existing collaborator", "Sam@Example.com"],
    ["an unsent collaborator", "JAMIE@example.com"],
  ])("does not add %s again", async (_label, typedEmail) => {
    invitations.current = [
      {
        id: "invite-1",
        projectId: "project-1",
        email: "jamie@example.com",
        name: "Jamie Collaborator",
        affiliation: null,
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      } as ApiInvitation,
    ];

    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[
          {
            id: "collab-1",
            userId: "user-sam",
            displayName: "Sam Lee",
            email: "sam@example.com",
            role: "Collaborator",
          },
        ]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    fireEvent.change(screen.getByLabelText("Collaborator email"), {
      target: { value: ` ${typedEmail} ` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add collaborator" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This person has already been added as a collaborator.",
    );
    expect(createDraftMutate).not.toHaveBeenCalled();
  });

  it("does not add the owner as a collaborator", async () => {
    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        ownerUserId="user-owner"
        members={[
          {
            userId: "user-owner",
            displayName: "Avi Owner",
            email: "owner@example.com",
          } as never,
        ]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    fireEvent.change(screen.getByLabelText("Collaborator email"), {
      target: { value: "Owner@Example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add collaborator" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That's the owner, who is already included.",
    );
    expect(createDraftMutate).not.toHaveBeenCalled();
  });

  it("shows a name-only collaborator and lets it be removed", () => {
    invitations.current = [
      {
        id: "invite-name-only",
        projectId: "project-1",
        email: null,
        name: "Riley Name-Only",
        affiliation: null,
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      },
    ];

    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    expect(screen.getByText("Riley Name-Only")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove draft for Riley Name-Only" }),
    );
    expect(revokeInvitationMutate).toHaveBeenCalledWith("invite-name-only");
  });

  it("clears the roster search while keeping the add-collaborator fields", () => {
    render(
      <CollaboratorRoster
        target="project"
        tenantId="tenant-1"
        entityId="project-1"
        entityTitle="Coral reef survey"
        members={[]}
        collaborators={[
          { id: "member-1", userId: "user-2", displayName: "Alice Anders" },
          { id: "member-2", userId: "user-3", displayName: "Blake Rivers" },
        ]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const name = screen.getByLabelText("Collaborator name");
    const email = screen.getByLabelText("Collaborator email");
    fireEvent.change(name, { target: { value: "New contact" } });
    fireEvent.change(email, { target: { value: "new@example.com" } });

    const search = screen.getByRole("textbox", { name: "Search collaborators by name, email, or affiliation" });
    expect(screen.getByText("Blake Rivers")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear collaborator search" })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "Alice" } });
    expect(screen.getByText("Alice Anders")).toBeVisible();
    expect(screen.queryByText("Blake Rivers")).not.toBeInTheDocument();
    const clearSearch = screen.getByRole("button", { name: "Clear collaborator search" });
    clearSearch.focus();
    expect(clearSearch).toHaveFocus();
    fireEvent.click(clearSearch);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear collaborator search" })).not.toBeInTheDocument();
    expect(screen.getByText("Alice Anders")).toBeVisible();
    expect(screen.getByText("Blake Rivers")).toBeVisible();
    expect(name).toHaveValue("New contact");
    expect(email).toHaveValue("new@example.com");
  });

  it("shows the collaborator search when only invitations are listed", () => {
    invitations.current = [
      {
        id: "invite-1",
        taskId: "task-1",
        email: "jamie@example.com",
        name: "Jamie Collaborator",
        affiliation: "Example University",
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      },
    ];

    render(
      <CollaboratorRoster
        target="module"
        tenantId="tenant-1"
        entityId="module-1"
        entityTitle="Paper"
        members={[]}
        collaborators={[]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    expect(
      screen.getByRole("textbox", {
        name: "Search collaborators by name, email, or affiliation",
      }),
    ).toBeInTheDocument();
  });

  it("searches invited people by name, email and affiliation", () => {
    invitations.current = [
      {
        id: "invite-1",
        taskId: "task-1",
        email: "jamie@example.com",
        name: "Jamie Collaborator",
        affiliation: "Example University",
        invitedBy: "user-owner",
        status: "draft",
        expiresAt: null,
        ...timestamps,
      },
      {
        id: "invite-2",
        taskId: "task-1",
        email: "pending@other.org",
        name: null,
        affiliation: "Other Institute",
        invitedBy: "user-owner",
        status: "pending",
        expiresAt: "2026-12-31T00:00:00.000Z",
        ...timestamps,
      },
    ];

    render(
      <CollaboratorRoster
        target="module"
        tenantId="tenant-1"
        entityId="module-1"
        entityTitle="Paper"
        members={[]}
        collaborators={[
          {
            id: "collab-1",
            userId: "user-sam",
            displayName: "Sam Coauthor",
            email: "sam@example.com",
            affiliation: null,
            role: "Collaborator",
          },
        ]}
        onRemoveCollaborator={vi.fn()}
        canManage
      />,
    );

    const search = screen.getByRole("textbox", {
      name: "Search collaborators by name, email, or affiliation",
    });

    fireEvent.change(search, { target: { value: "jamie" } });
    expect(screen.getByText("Jamie Collaborator")).toBeInTheDocument();
    expect(screen.queryByText("pending@other.org")).not.toBeInTheDocument();
    expect(screen.queryByText("Sam Coauthor")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "other institute" } });
    expect(screen.getByText("pending@other.org")).toBeInTheDocument();
    expect(screen.queryByText("Jamie Collaborator")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "example.com" } });
    expect(screen.getByText("Jamie Collaborator")).toBeInTheDocument();
    expect(screen.getByText("Sam Coauthor")).toBeInTheDocument();
    expect(screen.queryByText("pending@other.org")).not.toBeInTheDocument();
  });

  it("can hide Remove on the viewer's own row", () => {
    const collaborators = [
      {
        id: "collab-me",
        userId: "user-owner",
        displayName: "Me Myself",
        email: "me@example.com",
        affiliation: null,
        role: "Collaborator",
      },
      {
        id: "collab-sam",
        userId: "user-sam",
        displayName: "Sam Coauthor",
        email: "sam@example.com",
        affiliation: null,
        role: "Collaborator",
      },
    ];
    const props = {
      target: "module" as const,
      tenantId: "tenant-1",
      entityId: "module-1",
      entityTitle: "Paper",
      ownerUserId: "user-paper-owner",
      members: [],
      collaborators,
      onRemoveCollaborator: vi.fn(),
      canManage: true,
    };

    const { unmount } = render(<CollaboratorRoster {...props} />);
    expect(screen.getByRole("button", { name: "Remove Me Myself" })).toBeInTheDocument();
    unmount();

    render(<CollaboratorRoster {...props} canRemoveSelf={false} />);
    expect(
      screen.queryByRole("button", { name: "Remove Me Myself" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove Sam Coauthor" }),
    ).toBeInTheDocument();
  });

  it("hides the add-collaborator form and management actions when the viewer can't manage", () => {
    invitations.current = [];

    render(
      <CollaboratorRoster
        target="task"
        tenantId="tenant-1"
        entityId="task-1"
        entityTitle="Draft literature review"
        members={[]}
        collaborators={[
          {
            id: "member-1",
            userId: "user-2",
            displayName: "Alice Anders",
            email: "alice@example.com",
          },
        ]}
        onRemoveCollaborator={vi.fn()}
        canManage={false}
      />,
    );

    expect(screen.getByText("Alice Anders")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add collaborator" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Remove/ }),
    ).not.toBeInTheDocument();
  });
  it.each(["button", "enter"])("adds collaborators inside a paper editor without submitting the paper: %s", async action => {
    const savePaper=vi.fn(event=>event.preventDefault());
    const view=render(<form onSubmit={savePaper}><CollaboratorRoster embedded target="module" tenantId="tenant-1" entityId="paper-1" entityTitle="Paper" members={[]} collaborators={[]} onRemoveCollaborator={vi.fn()} canManage /></form>);
    expect(view.container.querySelectorAll("form")).toHaveLength(1);
    const name=screen.getByLabelText("Collaborator name");
    fireEvent.change(name,{target:{value:"Sample collaborator"}});
    if(action==="button") fireEvent.click(screen.getByRole("button",{name:"Add collaborator"}));
    else fireEvent.keyDown(name,{key:"Enter"});
    await waitFor(()=>expect(createDraftMutate).toHaveBeenCalled());
    expect(savePaper).not.toHaveBeenCalled();
    expect(sendInvitationMutate).not.toHaveBeenCalled();
  });

});
