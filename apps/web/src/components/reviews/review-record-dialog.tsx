import { confirmDiscard, useUnsavedDialogClose } from "@/hooks/use-unsaved-changes-warning";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { useReview, type ReviewKind } from "@/api/reviews";
import { ErrorState } from "@/components/shared/error-state";
import { LoadingState } from "@/components/shared/loading-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fieldsFor, labelFor, recordTitle, reviewDate } from "./review-fields";
import { ReviewForm } from "./review-form";
import { ReviewStatusSelect } from "./review-status-select";
import { ReviewNotesPanel } from "./review-notes-panel";
import { WorkTimerControls } from "@/components/time-tracking/work-timer-controls";
import { CLEAN_TIME_ENTRY_DRAFT } from "@/components/time-tracking/use-time-entry-editor";
import { WorkTimeCard } from "@/components/time-tracking/work-time-card";

const CLEAN_EDIT = { dirty: false, saving: false };

export function ReviewRecordDialog({
  tenantId,
  kind,
  id,
  edit = false,
  onClose,
}: {
  tenantId: string;
  kind: ReviewKind;
  id?: string;
  edit?: boolean;
  onClose: () => void;
}) {
  const [recordId, setRecordId] = useState(id);
  const [editing, setEditing] = useState(!id || edit);
  const [editState, setEditState] = useState(CLEAN_EDIT);
  const [timeDraft, setTimeDraft] = useState(CLEAN_TIME_ENTRY_DRAFT);
  const query = useReview(tenantId, kind, recordId);
  const record = query.data;
  const handleOpenChange = useUnsavedDialogClose(
    editing ? editState.dirty : timeDraft.dirty,
    editing ? editState.saving : timeDraft.saving,
    (open) => {
      if (!open) onClose();
    },
  );
  const handleEditCancel = useUnsavedDialogClose(
    editState.dirty,
    editState.saving,
    (open) => {
      if (open) return;
      setEditState(CLEAN_EDIT);
      if (recordId) setEditing(false);
      else onClose();
    },
  );

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? `${recordId ? "Edit" : "Add"} ${kind === "examination" ? "HDR examination" : "review"}`
              : record
                ? recordTitle(record)
                : labelFor(kind)}
          </DialogTitle>
          <DialogDescription>
            Private to your account.{" "}
            {kind === "examination"
              ? "Only the student name is required."
              : "Only the manuscript title is required."}
          </DialogDescription>
        </DialogHeader>
        {recordId && query.isPending ? (
          <LoadingState title="Loading record" layout="list" />
        ) : recordId && query.isError ? (
          <ErrorState
            title="Record could not be loaded"
            description={query.error.message}
            onRetry={() => void query.refetch()}
          />
        ) : editing ? (
          <ReviewForm
            key={recordId ?? "new"}
            tenantId={tenantId}
            kind={kind}
            record={record}
            onSaved={(saved) => {
              setEditState(CLEAN_EDIT);
              setRecordId(saved.id);
              setEditing(false);
            }}
            onCancel={() => handleEditCancel(false)}
            onDraftStateChange={setEditState}
          />
        ) : record ? (
          <div className="space-y-6">
            <div className="flex justify-end">
              <WorkTimerControls
                kind={kind === "journal" ? "review" : "examination"}
                targetId={record.id}
                title={recordTitle(record)}
                variant="button"
              />
              <Button
                variant="outline"
                disabled={timeDraft.saving}
                onClick={() => {
                  if (!confirmDiscard(timeDraft.dirty)) return;
                  setTimeDraft(CLEAN_TIME_ENTRY_DRAFT);
                  setEditing(true);
                }}
              >
                <Pencil className="h-4 w-4" />
                {kind === "examination" ? "Edit examination" : "Edit review"}
              </Button>
            </div>
            <div className="space-y-1.5 sm:max-w-xs">
              <p className="text-sm text-muted-foreground">Status</p>
              <ReviewStatusSelect
                tenantId={tenantId}
                kind={kind}
                id={record.id}
                title={recordTitle(record)}
                status={record.status}
              />
            </div>
            {record.completedAt ? (
              <p className="text-sm text-muted-foreground">
                Completed:{" "}
                <time dateTime={record.completedAt}>
                  {new Date(record.completedAt).toLocaleDateString()}
                </time>
              </p>
            ) : null}
            <dl className="grid gap-4 sm:grid-cols-2">
              {fieldsFor(kind)
                .filter(({ key }) => key !== "abstract")
                .map((field) => (
                  <div key={field.key}>
                    <dt className="text-sm text-muted-foreground">
                      {field.label}
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">
                      {field.type === "date"
                        ? reviewDate(record[field.key])
                        : record[field.key] || "—"}
                    </dd>
                  </div>
                ))}
            </dl>
            {record.abstract ? (
              <section className="space-y-2">
                <h3 className="font-semibold">Abstract</h3>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {record.abstract}
                </p>
              </section>
            ) : null}
            <ReviewNotesPanel
              tenantId={tenantId}
              kind={kind}
              recordId={record.id}
              notes={record.notes}
            />
            <WorkTimeCard
              kind={kind === "journal" ? "review" : "examination"}
              targetId={record.id}
              onDraftStateChange={setTimeDraft}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
