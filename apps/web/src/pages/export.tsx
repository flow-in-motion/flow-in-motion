import { Download } from "lucide-react";

import { useCurrentWorkspace, useMe } from "@/api/hooks";
import { ProgressReportCard } from "@/components/settings/progress-report-card";
import { DataExportCard } from "@/components/settings/data-export-card";
import { PageHeading } from "@/components/typography/heading";

export default function ExportPage() {
  const me = useMe();
  const workspace = useCurrentWorkspace();

  return (
    <div className="min-h-full pb-12">
      <div className="w-full">
        <PageHeading
          tone="cyan"
          icon={Download}
          title="Export"
          description="Keep a copy of your research data across workspaces."
        />

        <div className="mt-7 space-y-6">
          {workspace.data && me.data ? <ProgressReportCard key={`${me.data.id}:${workspace.data.id}`} tenantId={workspace.data.id} workspaceName={workspace.data.name} /> : null}
          <DataExportCard key={me.data?.id} />
        </div>
      </div>
    </div>
  );
}
