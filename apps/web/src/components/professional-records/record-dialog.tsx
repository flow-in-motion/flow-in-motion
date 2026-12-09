import { useUnsavedDialogClose } from "@/hooks/use-unsaved-changes-warning";
import { LabeledDateField } from "@/components/shared/labeled-date-field";
import { useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import {
  SERVICE_CATEGORIES,
  DATA_SHARING_STATUSES,
  type EthicsDocument,
  type EthicsAmendment,
  type ProfessionalRecord,
  type RecordInput,
  type RecordKind,
} from "@/api/professional-records";
import {
  HdrWorkPicker,
  type HdrWorkOption,
} from "@/components/hdr/hdr-work-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { paperDisplayTitle } from "@/lib/paper-title";
const selectClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

export function DocumentLinks({
  value,
  onChange,
  prefix,
}: {
  value: EthicsDocument[];
  onChange: (value: EthicsDocument[]) => void;
  prefix: string;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Document links</p>
      {value.map((doc, index) => (
        <div
          key={index}
          className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]"
        >
          <label className="space-y-1 text-sm">
            Document name
            <Input
              aria-label={`${prefix} document ${index + 1} name`}
              maxLength={300}
              value={doc.name}
              onChange={(e) =>
                onChange(
                  value.map((d, i) =>
                    i === index ? { ...d, name: e.target.value } : d,
                  ),
                )
              }
            />
          </label>
          <label className="space-y-1 text-sm">
            URL
            <Input
              aria-label={`${prefix} document ${index + 1} URL`}
              type="url"
              pattern="https?://.*"
              maxLength={2000}
              value={doc.url}
              onChange={(e) =>
                onChange(
                  value.map((d, i) =>
                    i === index ? { ...d, url: e.target.value } : d,
                  ),
                )
              }
            />
          </label>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${prefix} document ${index + 1}`}
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          {/^https?:\/\//i.test(doc.url) ? (
            <a
              className="text-sm text-primary underline sm:col-span-3"
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open {doc.name || `document ${index + 1}`}
            </a>
          ) : null}
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={value.length >= 50}
        onClick={() => onChange([...value, { name: "", url: "" }])}
      >
        <Plus className="h-4 w-4" />
        Add document link
      </Button>
      <p className="text-xs text-muted-foreground">
        Use a university, OneDrive or SharePoint link. File access stays
        controlled by the service hosting it.
      </p>
    </div>
  );
}
export function RecordDialog({
  tenantId,
  kind,
  record,
  onClose,
  onSave,
}: {
  tenantId: string;
  kind: RecordKind;
  record: ProfessionalRecord | null;
  onClose: () => void;
  onSave: (input: RecordInput) => Promise<unknown>;
}) {
  const [name, setName] = useState(record?.name ?? "");
  const [category, setCategory] = useState(record?.category ?? "");
  const [organisation, setOrganisation] = useState(record?.organisation ?? "");
  const [role, setRole] = useState(record?.role ?? "");
  const [startDate, setStartDate] = useState(record?.startDate ?? "");
  const [endDate, setEndDate] = useState(record?.endDate ?? "");
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [approvalNumber, setApproval] = useState(record?.approvalNumber ?? "");
  const [applicationDate, setApplicationDate] = useState(
    record?.applicationDate ?? "",
  );
  const [dataSharingStatus, setDataSharingStatus] = useState<
    NonNullable<RecordInput["dataSharingStatus"]> | ""
  >(record?.dataSharingStatus ?? "");
  const [expiryDate, setExpiry] = useState(record?.expiryDate ?? "");
  const [documents, setDocuments] = useState<EthicsDocument[]>(
    record?.documents ?? [],
  );
  const [amendments, setAmendments] = useState<EthicsAmendment[]>(
    record?.amendments ?? [],
  );
  const [projects, setProjects] = useState<HdrWorkOption[]>(
    record?.projects.map((p) => ({ id: p.id, label: p.title })) ?? [],
  );
  const [papers, setPapers] = useState<HdrWorkOption[]>(
    record?.papers.map((p) => ({ id: p.id, label: paperDisplayTitle(p) })) ??
      [],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = {
    name, category, organisation, role, startDate, endDate, notes,
    approvalNumber, expiryDate, documents, amendments,
    projectIds: projects.map(({ id }) => id).sort(),
    paperIds: papers.map(({ id }) => id).sort(),
  };
  const initialDraft = useRef(draft);
  const handleOpenChange = useUnsavedDialogClose(
    JSON.stringify(draft) !== JSON.stringify(initialDraft.current),
    saving,
    (open) => {
      if (!open) onClose();
    },
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving || !name.trim()) return;
    if (kind === "service" && startDate && endDate && endDate < startDate) {
      setError("End date cannot be before start date.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        name: name.trim(),
        notes: notes.trim() || null,
        ...(kind === "service"
          ? {
              category: category || null,
              organisation: organisation.trim() || null,
              role: role.trim() || null,
              startDate: startDate || null,
              endDate: endDate || null,
            }
          : {
              approvalNumber: approvalNumber.trim() || null,
              applicationDate: applicationDate || null,
              dataSharingStatus: dataSharingStatus || null,
              expiryDate: expiryDate || null,
              documents,
              amendments,
              projectIds: projects.map((p) => p.id),
              paperIds: papers.map((p) => p.id),
            }),
      });
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "This record could not be saved.",
      );
      setSaving(false);
    }
  }
  function amendment(index: number, patch: Partial<EthicsAmendment>) {
    setAmendments((values) =>
      values.map((value, i) => (i === index ? { ...value, ...patch } : value)),
    );
  }
  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {record ? "Edit" : "Add"}{" "}
            {kind === "service" ? "service activity" : "ethics record"}
          </DialogTitle>
          <DialogDescription>
            Private to your account. Only{" "}
            {kind === "service" ? "an activity name" : "a record name"} is
            required.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-5" onSubmit={(e) => void submit(e)}>
          <DialogFooter className="border-b pb-4">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={saving}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? "Saving…" : record ? "Save changes" : "Add record"}
            </Button>
          </DialogFooter>
          <fieldset disabled={saving} className="space-y-5">
            <label className="block space-y-1.5 text-sm font-medium">
              {kind === "service" ? "Activity name" : "Record name"} *
              <Input
                required
                maxLength={300}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {kind === "service" ? (
              <>
                <label className="block space-y-1.5 text-sm font-medium">
                  Category
                  <select
                    className={selectClass}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="">Not specified</option>
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium">
                    Organisation
                    <Input
                      maxLength={300}
                      value={organisation}
                      onChange={(e) => setOrganisation(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1.5 text-sm font-medium">
                    Role
                    <Input
                      maxLength={300}
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                    />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <LabeledDateField
                    id="register-startDate"
                    label="Start date"
                    value={startDate}
                    onChange={setStartDate}
                  />
                  <LabeledDateField
                    id="register-endDate"
                    label="End date"
                    value={endDate}
                    onChange={setEndDate}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium">
                    Application or approval number/s
                    <Input
                      maxLength={200}
                      value={approvalNumber}
                      onChange={(e) => setApproval(e.target.value)}
                    />
                  </label>
                  <LabeledDateField
                    id="register-applicationDate"
                    label="Application date"
                    value={applicationDate}
                    onChange={setApplicationDate}
                  />
                  <LabeledDateField
                    id="register-expiryDate"
                    label="Expiry date"
                    value={expiryDate}
                    onChange={setExpiry}
                  />
                </div>
                <label className="block space-y-1.5 text-sm font-medium">
                  Data sharing status
                  <select
                    className={selectClass}
                    value={dataSharingStatus}
                    onChange={(e) =>
                      setDataSharingStatus(
                        e.target.value as typeof dataSharingStatus,
                      )
                    }
                  >
                    <option value="">Not specified</option>
                    {DATA_SHARING_STATUSES.map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </label>
                <DocumentLinks
                  prefix="Approval"
                  value={documents}
                  onChange={setDocuments}
                />
                <section className="space-y-4 border-t pt-4">
                  <h3 className="text-sm font-semibold">Amendments</h3>
                  {amendments.map((a, index) => (
                    <fieldset
                      key={index}
                      className="space-y-3 rounded-md border p-4"
                    >
                      <legend className="px-1 text-sm">
                        Amendment {index + 1}
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1.5 text-sm">
                          Amendment name
                          <Input
                            required
                            maxLength={300}
                            value={a.name}
                            onChange={(e) =>
                              amendment(index, { name: e.target.value })
                            }
                          />
                        </label>
                        <LabeledDateField
                          id={`amendment-date-${index}`}
                          label="Amendment date"
                          value={a.date ?? ""}
                          onChange={(value) =>
                            amendment(index, { date: value || null })
                          }
                        />
                      </div>
                      <label className="block space-y-1.5 text-sm">
                        Amendment notes
                        <Textarea
                          aria-label="Amendment notes"
                          rows={3}
                          maxLength={20000}
                          value={a.notes ?? ""}
                          onChange={(e) =>
                            amendment(index, { notes: e.target.value })
                          }
                        />
                      </label>
                      <DocumentLinks
                        prefix={`Amendment ${index + 1}`}
                        value={a.documents}
                        onChange={(v) => amendment(index, { documents: v })}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setAmendments((values) =>
                            values.filter((_, i) => i !== index),
                          )
                        }
                      >
                        Remove amendment {index + 1}
                      </Button>
                    </fieldset>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={amendments.length >= 100}
                    onClick={() =>
                      setAmendments((v) => [
                        ...v,
                        { name: "", date: null, notes: null, documents: [] },
                      ])
                    }
                  >
                    <Plus className="h-4 w-4" />
                    Add amendment
                  </Button>
                </section>
                <HdrWorkPicker
                  tenantId={tenantId}
                  kind="projects"
                  selected={projects}
                  onChange={setProjects}
                />
                <HdrWorkPicker
                  tenantId={tenantId}
                  kind="papers"
                  selected={papers}
                  onChange={setPapers}
                />
                {record?.projects.length || record?.papers.length ? (
                  <p className="flex flex-wrap gap-3 text-sm">
                    {record.projects.map((p) => (
                      <Link
                        className="text-primary underline"
                        key={p.id}
                        to={`/projects/${p.id}`}
                      >
                        {p.title}
                      </Link>
                    ))}
                    {record.papers.map((p) => (
                      <Link
                        className="text-primary underline"
                        key={p.id}
                        to={`/modules/${p.id}`}
                      >
                        {paperDisplayTitle(p)}
                      </Link>
                    ))}
                  </p>
                ) : null}
              </>
            )}
            <label className="block space-y-1.5 text-sm font-medium">
              Notes
              <Textarea
                aria-label="Notes"
                rows={6}
                maxLength={20000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </fieldset>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
