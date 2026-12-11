import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { authenticatedJson } from "./client";
import { useAuth } from "@/auth/auth-provider";
export type RecordKind = "service" | "ethics";
export const SERVICE_CATEGORIES = [
  "University committee",
  "Panel",
  "Research centre directorship",
  "Citizenship role",
  "Journal editorial board",
  "Other",
] as const;
export const DATA_SHARING_STATUSES = [
  "Publicly available",
  "Under embargo",
  "Not to be shared",
  "Other",
] as const;
export interface EthicsDocument {
  name: string;
  url: string;
}
export interface EthicsAmendment {
  name: string;
  date?: string | null;
  notes?: string | null;
  documents: EthicsDocument[];
}
export interface ProfessionalRecord {
  id: string;
  kind: RecordKind;
  name: string;
  category: string | null;
  organisation: string | null;
  role: string | null;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
  approvalNumber: string | null;
  applicationDate: string | null;
  dataSharingStatus: (typeof DATA_SHARING_STATUSES)[number] | null;
  expiryDate: string | null;
  documents: EthicsDocument[];
  amendments: EthicsAmendment[];
  createdAt: string;
  updatedAt: string;
  projects: { id: string; title: string }[];
  papers: {
    id: string;
    title: string;
    shortTitle: string | null;
    displayId?: string | null;
  }[];
}
export type RecordSummary = Omit<
  ProfessionalRecord,
  "notes" | "documents" | "amendments" | "projects" | "papers"
>;
export type RecordInput = Partial<
  Omit<
    ProfessionalRecord,
    "id" | "kind" | "createdAt" | "updatedAt" | "projects" | "papers"
  >
> & { name: string; projectIds?: string[]; paperIds?: string[] };
export interface RecordListOptions {
  page: number;
  pageSize: number | "all";
  search: string;
}
export interface RecordPage {
  data: RecordSummary[];
  meta: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}
const base = (tenant: string, kind: RecordKind) =>
  `/api/v1/tenant/${encodeURIComponent(tenant)}/professional-records/${kind}`;
const scope = (tenant: string, user: string, kind: RecordKind) =>
  ["api", "tenant", tenant, "professional-records", user, kind] as const;
export function useProfessionalRecords(
  tenant: string,
  kind: RecordKind,
  options: RecordListOptions,
) {
  const user = useAuth().user?.id ?? "";
  return useQuery({
    queryKey: [...scope(tenant, user, kind), "list", options],
    enabled: Boolean(tenant && user),
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(options.page),
        pageSize: String(options.pageSize),
      });
      if (options.search.trim()) params.set("search", options.search.trim());
      return authenticatedJson<RecordPage>(`${base(tenant, kind)}?${params}`);
    },
  });
}
export function useProfessionalRecord(
  tenant: string,
  kind: RecordKind,
  id?: string,
) {
  const user = useAuth().user?.id ?? "";
  return useQuery({
    queryKey: [...scope(tenant, user, kind), "detail", id],
    enabled: Boolean(tenant && user && id),
    queryFn: () =>
      authenticatedJson<ProfessionalRecord>(
        `${base(tenant, kind)}/${encodeURIComponent(id!)}`,
      ),
  });
}
export function useSaveProfessionalRecord(tenant: string, kind: RecordKind) {
  const user = useAuth().user?.id ?? "";
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: RecordInput }) =>
      authenticatedJson<ProfessionalRecord>(
        `${base(tenant, kind)}${id ? `/${encodeURIComponent(id)}` : ""}`,
        { method: id ? "PATCH" : "POST", body: JSON.stringify(input) },
      ),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: scope(tenant, user, kind) }),
  });
}
export function useDeleteProfessionalRecord(tenant: string, kind: RecordKind) {
  const user = useAuth().user?.id ?? "";
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      authenticatedJson(`${base(tenant, kind)}/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onSuccess: async (_data, id) => {
      client.removeQueries({
        queryKey: [...scope(tenant, user, kind), "detail", id],
      });
      await client.invalidateQueries({
        queryKey: [...scope(tenant, user, kind), "list"],
      });
    },
  });
}
