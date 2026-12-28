import { pathToFileURL } from "node:url";
import pg from "pg";
import { connectionOptions, migrationRole, platformRoles, runtimeRole } from "./database-connection.mjs";

export async function bootstrapRoles(client, passwords, { local = false } = {}) {
  if (!passwords.migration || !passwords.runtime || passwords.migration === passwords.runtime) {
    throw new Error("Supply distinct, non-empty migration and runtime role passwords");
  }

  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SELECT pg_advisory_xact_lock(176964311, 1)");
    const { rows } = await client.query(
      "SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])",
      [[migrationRole, runtimeRole, ...platformRoles]],
    );
    const existing = new Set(rows.map(({ rolname }) => rolname));
    for (const role of platformRoles) {
      if (existing.has(role)) continue;
      if (!local) throw new Error(`Database provider role ${role} is missing`);
      // These constants model the names referenced by Supabase migrations.
      await client.query(`CREATE ROLE ${role} NOLOGIN`);
    }

    for (const [role, password] of [[migrationRole, passwords.migration], [runtimeRole, passwords.runtime]]) {
      const action = existing.has(role) ? "ALTER" : "CREATE";
      const { rows: [row] } = await client.query(
        `SELECT format(
           '${action} ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
           $1::text, $2::text
         ) AS ddl`,
        [role, password],
      );
      await client.query(row.ddl);
    }

    const { rows: [grants] } = await client.query(`
      SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO research_tracker_migration', current_database()) AS migration,
             format('GRANT CONNECT ON DATABASE %I TO research_tracker_app', current_database()) AS runtime
    `);
    await client.query(grants.migration);
    await client.query(grants.runtime);
    await client.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    await client.query("GRANT USAGE, CREATE ON SCHEMA public TO research_tracker_migration");
    await client.query("GRANT USAGE ON SCHEMA public TO research_tracker_app");

    // Migration 0082 creates and owns this schema on a fresh target.
    const { rows: [internal] } = await client.query("SELECT to_regnamespace('internal') IS NOT NULL AS present");
    if (internal.present) {
      await client.query("REVOKE ALL ON SCHEMA internal FROM PUBLIC");
      await client.query("GRANT CREATE ON SCHEMA internal TO research_tracker_migration");
      await client.query("GRANT USAGE ON SCHEMA internal TO research_tracker_migration WITH GRANT OPTION");
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const local = process.argv[2] === "--local";
    const options = connectionOptions(process.env, "bootstrap");
    if (local && !["127.0.0.1", "localhost", "::1"].includes(options.host)) {
      throw new Error("Local bootstrap requires a loopback database");
    }

    const client = new pg.Client(options);
    try {
      await client.connect();
      await bootstrapRoles(client, {
        migration: process.env.POSTGRES_MIGRATION_PASSWORD,
        runtime: process.env.POSTGRES_RUNTIME_PASSWORD,
      }, { local });
      console.log("Migration and runtime roles are ready.");
    } finally {
      await client.end();
    }
  } catch (error) {
    console.error(error.code ? `Database role bootstrap failed (SQLSTATE ${error.code}).` : error.message);
    process.exitCode = 1;
  }
}
