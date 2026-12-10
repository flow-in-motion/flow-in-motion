import { useState } from "react";
import {
  BriefcaseBusiness,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCurrentWorkspace, useMe } from "@/api/hooks";
import {
  useProfessionalRecords,
  useProfessionalRecord,
  useSaveProfessionalRecord,
  useDeleteProfessionalRecord,
  type RecordKind,
  type RecordSummary,
} from "@/api/professional-records";
import { RecordDialog } from "@/components/professional-records/record-dialog";
import { PageHeading } from "@/components/typography/heading";
import { SearchInput } from "@/components/shared/search-input";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { LoadingState } from "@/components/shared/loading-state";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useListSearch } from "@/hooks/use-list-search";
function date(value: string | null) {
  return value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("en-GB")
    : "—";
}
function Register({
  tenantId,
  userId,
  kind,
}: {
  tenantId: string;
  userId: string;
  kind: RecordKind;
}) {
  const { search, setSearch, requestSearch, page, setPage } = useListSearch(
    { userId, workspaceId: tenantId, preferenceKey: kind },
    300,
  );
  const [pageSize, setPageSize] = useState<number | "all">(20);
  const [editing, setEditing] = useState<string | null | undefined>();
  const [error, setError] = useState<string | null>(null);
  const query = useProfessionalRecords(tenantId, kind, {
    page,
    pageSize,
    search: requestSearch,
  });
  const detail = useProfessionalRecord(tenantId, kind, editing ?? undefined);
  const save = useSaveProfessionalRecord(tenantId, kind);
  const remove = useDeleteProfessionalRecord(tenantId, kind);
  const title = kind === "service" ? "Service" : "Ethics management";
  async function deleteRecord(row: RecordSummary) {
    if (
      !window.confirm(
        `Delete "${row.name}"? Linked projects and papers will not be deleted. This cannot be undone.`,
      )
    )
      return;
    setError(null);
    try {
      await remove.mutateAsync(row.id);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "This record could not be deleted.",
      );
    }
  }
  return (
    <div className="space-y-6">
      <PageHeading
        title={title}
        icon={kind === "service" ? BriefcaseBusiness : ShieldCheck}
        description={
          kind === "service"
            ? "Committee activities, panels, directorships, citizenship roles and editorial boards."
            : "Application and approval numbers, expiry dates, amendments and documents linked to your work."
        }
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="h-4 w-4" />
            Add {kind === "service" ? "service activity" : "ethics record"}
          </Button>
        }
      />
      <p className="text-sm text-muted-foreground">
        Private to your account.
        {kind === "ethics"
          ? " Linking a project or paper does not share this record."
          : ""}
      </p>
      <SearchInput
        aria-label={`Search ${title}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onClear={() => setSearch("")}
        clearLabel={`Clear ${title} search`}
        placeholder={
          kind === "service"
            ? "Search activities, organisations or categories…"
            : "Search names or approval numbers…"
        }
        maxLength={200}
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {query.isLoading ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : query.data ? (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    {kind === "service" ? "Activity" : "Ethics record"}
                  </TableHead>
                  {(kind === "service"
                    ? [
                        "Category",
                        "Organisation / role",
                        "Start date",
                        "End date",
                      ]
                    : ["Application or approval number/s", "Expiry date"]
                  ).map((c) => (
                    <TableHead key={c}>{c}</TableHead>
                  ))}
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.data.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <button
                        className="text-left font-medium text-primary hover:underline"
                        onClick={() => setEditing(row.id)}
                      >
                        {row.name}
                      </button>
                    </TableCell>
                    {kind === "service" ? (
                      <>
                        <TableCell>{row.category ?? "—"}</TableCell>
                        <TableCell>
                          {row.organisation ?? "—"}
                          {row.role ? (
                            <p className="text-sm text-muted-foreground">
                              {row.role}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>{date(row.startDate)}</TableCell>
                        <TableCell>{date(row.endDate)}</TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell>{row.approvalNumber ?? "—"}</TableCell>
                        <TableCell>{date(row.expiryDate)}</TableCell>
                      </>
                    )}
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${row.name}`}
                          onClick={() => setEditing(row.id)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${row.name}`}
                          disabled={remove.isPending}
                          onClick={() => void deleteRecord(row)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {!query.data.data.length ? (
                  <TableRow>
                    <TableCell
                      colSpan={kind === "service" ? 6 : 4}
                      className="py-10 text-center text-muted-foreground"
                    >
                      {search ? "No matching records." : "No records yet."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <PaginationControls
            page={query.data.meta.page}
            totalItems={query.data.meta.totalItems}
            totalPages={query.data.meta.totalPages}
            pageSize={query.data.meta.pageSize}
            selectedPageSize={pageSize}
            isPending={query.isFetching}
            onPageChange={setPage}
            onPageSizeChange={(value) => {
              setPageSize(value);
              setPage(1);
            }}
          />
        </>
      ) : null}
      {editing === null || (typeof editing === "string" && detail.data) ? (
        <RecordDialog
          key={editing ?? "new"}
          tenantId={tenantId}
          kind={kind}
          record={editing === null ? null : detail.data!}
          onClose={() => setEditing(undefined)}
          onSave={(input) =>
            save.mutateAsync({ id: editing ?? undefined, input })
          }
        />
      ) : null}
      {typeof editing === "string" && detail.isLoading ? (
        <p role="status" className="text-sm">
          Loading record…
        </p>
      ) : null}
      {typeof editing === "string" && detail.isError ? (
        <ErrorState
          title="Record could not be loaded"
          onRetry={() => void detail.refetch()}
        />
      ) : null}
    </div>
  );
}
export default function ProfessionalRegisterPage({
  kind,
}: {
  kind: RecordKind;
}) {
  const workspace = useCurrentWorkspace();
  const me = useMe();
  if (workspace.isLoading || me.isLoading) return <LoadingState />;
  if (workspace.isError || me.isError) return <ErrorState />;
  if (!workspace.data || !me.data) return null;
  return (
    <Register
      key={`${workspace.data.id}:${me.data.id}:${kind}`}
      tenantId={workspace.data.id}
      userId={me.data.id}
      kind={kind}
    />
  );
}
