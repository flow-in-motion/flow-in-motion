import {
  useMe,
  useModuleCollaboratorContacts,
  useModuleCollaborators,
  useRemoveModuleCollaborator,
  type Membership,
} from "@/api/hooks";
import { CollaboratorRoster } from "@/components/sharing/collaborator-roster";
import { LoadingState } from "@/components/shared/loading-state";

interface ModuleCollaboratorsManagerProps {
  tenantId: string;
  moduleId: string;
  moduleTitle: string;
  members: Membership[];
  projectOwnerUserId?: string | null;
  embedded?: boolean;
}

interface ModuleCollaboratorsSummaryProps {
  tenantId: string;
  moduleId: string;
}

export function ModuleCollaboratorsSummary({
  tenantId,
  moduleId,
}: ModuleCollaboratorsSummaryProps) {
  const collaboratorsQuery = useModuleCollaboratorContacts(tenantId, moduleId);
  const me = useMe();

  if (collaboratorsQuery.isPending) {
    return <span className="text-muted-foreground">Loading…</span>;
  }

  const collaborators = (collaboratorsQuery.data ?? []).filter(
    (collaborator) => collaborator.userId !== me.data?.id,
  );

  if (collaborators.length === 0) {
    return <span className="text-muted-foreground">None added</span>;
  }

  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      {collaborators.map((collaborator) => (
        <span key={collaborator.id}>
          {collaborator.displayName}
          {collaborator.affiliation ? ` · ${collaborator.affiliation}` : ""}
        </span>
      ))}
    </span>
  );
}

export function ModuleCollaboratorsManager({
  tenantId,
  moduleId,
  moduleTitle,
  members,
  projectOwnerUserId,
  embedded = false,
}: ModuleCollaboratorsManagerProps) {
  const collaboratorsQuery = useModuleCollaborators(tenantId, moduleId);
  const removeCollaborator = useRemoveModuleCollaborator(tenantId, moduleId);
  const me = useMe();

  if (collaboratorsQuery.isPending) {
    return <LoadingState title="Loading collaborators" className="min-h-32" />;
  }

  const collaboratorRows = collaboratorsQuery.data ?? [];
  const owner = collaboratorRows.find(
    (collaborator) => collaborator.role === "Owner",
  );
  const currentUserId = me.data?.id;

  const canManage =
    Boolean(currentUserId) &&
    (collaboratorRows.some(
      (collaborator) =>
        collaborator.role === "Owner" && collaborator.userId === currentUserId,
    ) ||
      projectOwnerUserId === currentUserId);

  // List everyone, the current user included, as the project list does.
  const collaborators = collaboratorRows.map((collaborator) => ({
    id: collaborator.id,
    userId: collaborator.userId,
    displayName: collaborator.displayName,
    email: collaborator.email,
    affiliation: collaborator.affiliation,
    role: collaborator.role,
  }));

  return (
    <CollaboratorRoster
      target="module"
      embedded={embedded}
      tenantId={tenantId}
      entityId={moduleId}
      entityTitle={moduleTitle}
      ownerUserId={owner?.userId}
      members={members}
      collaborators={collaborators}
      onRemoveCollaborator={(userId) => removeCollaborator.mutate(userId)}
      isRemoving={removeCollaborator.isPending}
      canManage={canManage}
      canRemoveSelf={false}
    />
  );
}
