import {
  useMe,
  useTaskMembers,
  useRemoveTaskMember,
  type Membership,
} from "@/api/hooks";
import { CollaboratorRoster } from "@/components/sharing/collaborator-roster";
import { LoadingState } from "@/components/shared/loading-state";
import { ErrorState } from "@/components/shared/error-state";
import { TASK_NOTE_SHARING_ENABLED } from "@/lib/feature-flags";

interface TaskMembersManagerProps {
  tenantId: string;
  taskId: string;
  taskTitle: string;
  /** The task's creator — shown as the Owner row and the only one who can manage collaborators. */
  ownerUserId?: string;
  /** Workspace members, used to look up the owner's display details. */
  members?: Membership[];
  canAdd?: boolean;
}

export function TaskMembersManager({
  tenantId,
  taskId,
  taskTitle,
  ownerUserId,
  members = [],
  canAdd = true,
}: TaskMembersManagerProps) {
  const taskMembersQuery = useTaskMembers(tenantId, taskId);
  const removeMember = useRemoveTaskMember(tenantId, taskId);
  const me = useMe();

  if (taskMembersQuery.isPending) {
    return <LoadingState title="Loading members" className="min-h-32" />;
  }

  if (taskMembersQuery.isError) {
    return <ErrorState title="Could not load task collaborators" onRetry={() => void taskMembersQuery.refetch()} className="min-h-32" />;
  }

  const collaborators = (taskMembersQuery.data ?? []).map((member) => ({
    id: member.id,
    userId: member.userId,
    displayName: member.displayName,
    email: member.email,
    affiliation: member.affiliation,
  }));

  return (
    <>
    <p className="mb-3 text-sm text-muted-foreground">Removing direct access does not remove access inherited from a linked project or paper.</p>
    {removeMember.isError ? <p role="alert" className="mb-3 text-sm text-destructive">Could not remove this collaborator. Please try again.</p> : null}
    <CollaboratorRoster
      target="task"
      tenantId={tenantId}
      entityId={taskId}
      entityTitle={taskTitle}
      ownerUserId={ownerUserId}
      members={members}
      collaborators={collaborators}
      onRemoveCollaborator={(userId) => removeMember.mutate(userId)}
      isRemoving={removeMember.isPending}
      canManage={Boolean(ownerUserId) && me.data?.id === ownerUserId}
      canAdd={TASK_NOTE_SHARING_ENABLED && canAdd}
      noCollaboratorsMessage="No one else has access to this task yet."
    />
    </>
  );
}
