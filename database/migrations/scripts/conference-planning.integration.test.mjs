import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";

// Only an EMPTY disposable database. Never use a production connection.
export async function verifyConferencePlanningDatabase(db, repositoryFor) {
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) from information_schema.tables where table_schema = 'public'",
        )
      ).rows[0].count,
    ),
    0,
  );
  await db.exec(`
    create table conferences (
      id uuid primary key, tenant_id uuid not null, owner_user_id uuid not null,
      acronym text, name text not null, location text, website_url text, notes text,
      submission_due date, start_date date, end_date date,
      event_type text not null default 'Conference', submission_type text,
      intents text[] not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      constraint conferences_event_type_check check (event_type in ('Conference','Workshop','Research seminar','Journal special issue','Other'))
    );
    create table conference_projects (conference_id uuid, tenant_id uuid, project_id uuid);
    create table project_collaborators (project_id uuid, tenant_id uuid, user_id uuid);
    create table conference_modules (id uuid, conference_id uuid, tenant_id uuid, submission_due date, status text);
    create function public.is_conference_module_collaborator(uuid,uuid) returns boolean language sql as 'select false';
  `);
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const tenant = uuid(1),
    owner = uuid(2),
    other = uuid(3),
    otherTenant = uuid(4);
  const before = (
    await db.query(
      "insert into conferences (id,tenant_id,owner_user_id,name,notes) values ($1,$2,$3,'Existing event','Unchanged notes') returning *",
      [uuid(10), tenant, owner],
    )
  ).rows[0];
  await db.exec(
    await readFile(
      new URL(
        "../sql/0109_conference_preparation_event_types.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const after = (
    await db.query("select * from conferences where id=$1", [uuid(10)])
  ).rows[0];
  assert.equal(after.preparation_date, null);
  delete after.preparation_date;
  assert.deepEqual(after, before);
  let nextId = 100;
  async function add(name, fields = {}, who = owner, workspace = tenant) {
    const id = uuid(nextId++);
    await db.query(
      `insert into conferences(id,tenant_id,owner_user_id,name,start_date,end_date,submission_due,preparation_date,event_type,intents)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        workspace,
        who,
        name,
        fields.start ?? null,
        fields.end ?? null,
        fields.due ?? null,
        fields.prep ?? null,
        fields.type ?? "Conference",
        ["Considering"],
      ],
    );
    return id;
  }
  // Past deadlines must not fill page one ahead of valid events.
  for (let i = 0; i < 25; i++)
    await add(`Past event ${i}`, {
      start: "2025-01-01",
      end: "2025-01-03",
      due: "2024-10-01",
    });
  await add("Submissions closed, still attending", {
    start: "2027-03-01",
    end: "2027-03-03",
    due: "2026-10-01",
    prep: "2027-02-15",
    type: "Symposium",
  });
  await add("Ongoing event", {
    start: "2026-11-29",
    end: "2026-11-30",
    due: "2026-01-01",
    type: "PDW",
  });
  await add("End date only", { end: "2027-02-01" });
  await add("Window boundary", { start: "2027-11-30" });
  await add("Future preparation only", { prep: "2027-01-10" });
  await add("Future deadline only", { due: "2027-01-11" });
  const child = await add("Future PDW deadline", { due: "2026-01-01" });
  await db.query(
    "insert into conference_modules values($1,$2,$3,$4,'Planning')",
    [uuid(900), child, tenant, "2027-02-01"],
  );
  await add("Ended event", {
    start: "2026-11-25",
    end: "2026-11-29",
    due: "2027-01-01",
  });
  await add("Beyond window", { start: "2027-12-01", due: "2027-01-01" });
  await add("Expired undated event", { due: "2026-01-01", prep: "2026-02-01" });
  await add("No dates at all");
  await add("Another user's private event", { start: "2027-01-01" }, other);
  await add("Another workspace", { start: "2027-01-01" }, owner, otherTenant);
  const shared = await add(
    "Shared project event",
    { start: "2027-01-01" },
    other,
  );
  await db.query("insert into conference_projects values($1,$2,$3)", [
    shared,
    tenant,
    uuid(950),
  ]);
  await db.query("insert into project_collaborators values($1,$2,$3)", [
    uuid(950),
    tenant,
    owner,
  ]);
  if (repositoryFor) {
    const repo = repositoryFor(db);
    const calendar = await repo.findCalendarByUser(tenant, owner);
    assert.ok(calendar.length > 20);
    assert.ok(calendar.some((row) => row.name === "Future preparation only"));
    assert.ok(calendar.some((row) => row.name === "Beyond window"));
    assert.ok(calendar.some((row) => row.name === "Shared project event"));
    assert.ok(
      !calendar.some((row) => row.name === "Another user's private event"),
    );
    assert.ok(!calendar.some((row) => row.name === "Another workspace"));
    assert.ok(!calendar.some((row) => row.name === "No dates at all"));
    assert.ok(
      calendar.every((row) => !("notes" in row) && !("ownerUserId" in row)),
    );
    const result = await repo.findVisiblePageByUser(
      tenant,
      owner,
      0,
      20,
      undefined,
      "2026-11-30",
    );
    assert.deepEqual(
      result.data.map((row) => row.name).sort(),
      [
        "Submissions closed, still attending",
        "Ongoing event",
        "End date only",
        "Window boundary",
        "Future preparation only",
        "Future deadline only",
        "Future PDW deadline",
        "Shared project event",
      ].sort(),
    );
    assert.equal(result.totalItems, 8);
    // The ordinary Conferences list is not subject to the dashboard window.
    const ordinary = await repo.findVisiblePageByUser(tenant, owner, 0, 100);
    assert.ok(ordinary.data.some((row) => row.name === "Beyond window"));
    assert.ok(ordinary.data.some((row) => row.name === "No dates at all"));
    const target = result.data.find(
      (row) => row.name === "Submissions closed, still attending",
    );
    await repo.update(tenant, target.id, { preparationDate: "2027-02-16" });
    assert.equal(
      (
        await db.query(
          "select preparation_date::text as date from conferences where id=$1",
          [target.id],
        )
      ).rows[0].date,
      "2027-02-16",
    );
    await repo.update(tenant, target.id, { preparationDate: null });
    assert.equal(
      (
        await db.query("select preparation_date from conferences where id=$1", [
          target.id,
        ])
      ).rows[0].preparation_date,
      null,
    );
  }
  await assert.rejects(
    () => add("Invalid event", { type: "Webinar" }),
    /conferences_event_type_check/,
  );
}

const databaseUrl = process.env.CONFERENCE_PLANNING_TEST_DATABASE_URL;
test(
  "conference preparation migration preserves records",
  { skip: !databaseUrl },
  async () => {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      await client.query("BEGIN");
      await verifyConferencePlanningDatabase({
        query: (...args) => client.query(...args),
        exec: (sql) => client.query(sql),
      });
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  },
);
