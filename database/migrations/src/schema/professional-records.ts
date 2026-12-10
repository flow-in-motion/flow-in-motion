import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenants";
import { users } from "./users";
import { projects } from "./projects";
import { modules } from "./modules";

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
// Private registers. Linking work does not change either record's sharing rules.
export const professionalRecords = pgTable(
  "professional_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    category: text("category"),
    organisation: text("organisation"),
    role: text("role"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    notes: text("notes"),
    approvalNumber: text("approval_number"),
    applicationDate: date("application_date"),
    dataSharingStatus: text("data_sharing_status"),
    expiryDate: date("expiry_date"),
    documents: jsonb("documents")
      .$type<EthicsDocument[]>()
      .notNull()
      .default([]),
    amendments: jsonb("amendments")
      .$type<EthicsAmendment[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("professional_records_id_tenant_key").on(t.id, t.tenantId),
    index("professional_records_owner_tenant_kind_name_idx").on(
      t.ownerUserId,
      t.tenantId,
      t.kind,
      t.name,
      t.id,
    ),
    check(
      "professional_records_kind_check",
      sql`${t.kind} IN ('service', 'ethics')`,
    ),
    check(
      "professional_records_name_check",
      sql`length(trim(${t.name})) BETWEEN 1 AND 300`,
    ),
    check(
      "professional_records_dates_check",
      sql`${t.startDate} IS NULL OR ${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`,
    ),
    check(
      "professional_records_category_check",
      sql`${t.category} IS NULL OR ${t.category} IN ('University committee', 'Panel', 'Research centre directorship', 'Citizenship role', 'Journal editorial board', 'Other')`,
    ),
    check(
      "professional_records_data_sharing_status_check",
      sql`${t.dataSharingStatus} IS NULL OR ${t.dataSharingStatus} IN ('Publicly available', 'Under embargo', 'Not to be shared', 'Other')`,
    ),
    check(
      "professional_records_json_check",
      sql`jsonb_typeof(${t.documents}) = 'array' AND jsonb_typeof(${t.amendments}) = 'array'`,
    ),
    check(
      "professional_records_fields_check",
      sql`(${t.kind} = 'service' AND ${t.approvalNumber} IS NULL AND ${t.applicationDate} IS NULL AND ${t.dataSharingStatus} IS NULL AND ${t.expiryDate} IS NULL AND ${t.documents} = '[]'::jsonb AND ${t.amendments} = '[]'::jsonb) OR (${t.kind} = 'ethics' AND ${t.category} IS NULL AND ${t.organisation} IS NULL AND ${t.role} IS NULL AND ${t.startDate} IS NULL AND ${t.endDate} IS NULL)`,
    ),
  ],
);
export const professionalRecordProjects = pgTable(
  "professional_record_projects",
  {
    recordId: uuid("record_id").notNull(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.recordId, t.projectId] }),
    foreignKey({
      columns: [t.recordId, t.tenantId],
      foreignColumns: [professionalRecords.id, professionalRecords.tenantId],
    }).onDelete("cascade"),
    index("professional_record_projects_project_idx").on(t.projectId),
  ],
);
export const professionalRecordPapers = pgTable(
  "professional_record_papers",
  {
    recordId: uuid("record_id").notNull(),
    tenantId: uuid("tenant_id").notNull(),
    paperId: uuid("paper_id")
      .notNull()
      .references(() => modules.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.recordId, t.paperId] }),
    foreignKey({
      columns: [t.recordId, t.tenantId],
      foreignColumns: [professionalRecords.id, professionalRecords.tenantId],
    }).onDelete("cascade"),
    index("professional_record_papers_paper_idx").on(t.paperId),
  ],
);
