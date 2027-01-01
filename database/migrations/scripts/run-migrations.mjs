import { pathToFileURL } from "node:url";
import pg from "pg";
import { connectionOptions, migrationRole } from "./database-connection.mjs";
import { ledger, readAppliedMigrations, readMigrationHistory } from "./migration-history.mjs";

function checkTransactionControl(statement) {
  // Hide SQL literals and routine bodies before checking top-level commands.
  const sql = statement.replace(
    /--[^\n]*|\/\*[\s\S]*?\*\/|\$([a-zA-Z_][\w]*)?\$[\s\S]*?\$\1\$|[eE]'(?:\\[\s\S]|''|[^'])*'|'(?:''|[^'])*'|"(?:""|[^"])*"/g,
    " ",
  );
  if (/(?:^|;)\s*(?:BEGIN\b|START\s+TRANSACTION\b|COMMIT\b|END\b|ROLLBACK\b|ABORT\b|PREPARE\s+TRANSACTION\b)/i.test(sql)) {
    throw new Error("Transaction control is reserved for the migration runner");
  }
}

export async function runMigrations(client, history, mode, log = console.log) {
  await client.query(mode === "plan" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SET LOCAL statement_timeout = '5min'");
    await client.query("SET LOCAL search_path = public, pg_temp");
    const { rows: [identity] } = await client.query("SELECT current_user AS role");
    if (identity.role !== migrationRole) {
      throw new Error(`Migrations require the ${migrationRole} login`);
    }
    if (mode !== "plan") {
      await client.query("SELECT pg_advisory_xact_lock(176964311, 1)");
    }

    const count = await readAppliedMigrations(client, history);
    if (!count) {
      const { rows: [schema] } = await client.query(`
        SELECT EXISTS (
          SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
            AND NOT EXISTS (
              SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                AND d.objid = c.oid AND d.deptype = 'e'
            )
        ) AS populated
      `);
      if (schema.populated) {
        throw new Error("Found existing public objects without a migration ledger. Reconcile database parity first.");
      }
    }

    const pending = history.slice(count);
    if (mode === "plan" || !pending.length) {
      log(`Migration ledger matches ${count}/${history.length}; ${pending.length} pending.`);
      for (const migration of pending) log(`Pending ${migration.tag}`);
      await client.query("ROLLBACK");
      return pending.length;
    }

    await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
    await client.query(`CREATE TABLE IF NOT EXISTS ${ledger} (
      id serial PRIMARY KEY, hash text NOT NULL, created_at bigint NOT NULL
    )`);
    for (const migration of pending) {
      try {
        for (const statement of migration.statements) {
          checkTransactionControl(statement);
          await client.query(statement);
        }
        await client.query(
          `INSERT INTO ${ledger} (hash, created_at) VALUES ($1, $2)`,
          [migration.hash, migration.when],
        );
      } catch (error) {
        throw new Error(`Migration ${migration.tag} failed${error.code ? ` (${error.code})` : ""}: ${error.message}`, { cause: error });
      }
    }
    await client.query(mode === "apply" ? "COMMIT" : "ROLLBACK");
    log(`${mode === "apply" ? "Committed" : "Rehearsed and rolled back"} ${pending.length} migration(s), through ${pending.at(-1).tag}.`);
    return pending.length;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const mode = process.argv[2];
    if (!["plan", "apply", "rehearse"].includes(mode)) throw new Error("Expected plan, apply or rehearse");
    const options = connectionOptions(process.env, "migration");
    if (mode === "rehearse" && !["127.0.0.1", "localhost", "::1"].includes(options.host)) {
      throw new Error("Migration rehearsal requires a loopback disposable database");
    }
    const history = await readMigrationHistory();
    const client = new pg.Client(options);
    try {
      await client.connect();
      await runMigrations(client, history, mode);
    } finally {
      await client.end();
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
