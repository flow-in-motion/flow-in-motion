import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

export const ledger = "drizzle.__drizzle_migrations";
const migrationsDir = new URL("../sql/", import.meta.url);
const sha256 = (sql) => createHash("sha256").update(sql).digest("hex");
const breakpoint = "--> statement-breakpoint";

export async function readMigrationHistory() {
  const journal = JSON.parse(await readFile(new URL("meta/_journal.json", migrationsDir), "utf8"));
  if (journal.dialect !== "postgresql" || !Array.isArray(journal.entries) || !journal.entries.length) {
    throw new Error("Invalid or empty PostgreSQL migration journal");
  }
  const files = new Set((await readdir(migrationsDir)).filter((file) => file.endsWith(".sql")));
  const history = [];
  for (const { idx, tag, when } of journal.entries) {
    const previous = history.at(-1);
    if (!Number.isSafeInteger(idx) || idx < 0 || idx > 9999 ||
        !/^\d{4}_[a-z0-9_]+$/.test(tag) || !tag.startsWith(String(idx).padStart(4, "0") + "_") ||
        !Number.isSafeInteger(when) || when <= 0 ||
        (previous && (idx <= previous.idx || when <= previous.when))) {
      throw new Error(`Invalid or out-of-order migration journal entry: ${tag}`);
    }
    if (!files.delete(tag + ".sql")) {
      throw new Error(`Missing or repeated SQL file for ${tag}`);
    }
    const sql = (await readFile(new URL(tag + ".sql", migrationsDir), "utf8")).replace(/\r\n/g, "\n");
    if (!sql.trim() || sql.includes("\r")) {
      throw new Error(`Empty SQL or invalid line endings for ${tag}`);
    }
    history.push({
      idx, tag, when,
      hash: sha256(sql),
      windowsHash: sha256(sql.replace(/\n/g, "\r\n")),
      statements: sql.split(breakpoint).filter((statement) => statement.trim()),
    });
  }
  if (files.size) {
    throw new Error(`Unregistered migration files: ${[...files].join(", ")}`);
  }
  return history;
}

export async function readAppliedMigrations(client, history) {
  const { rows: [table] } = await client.query("SELECT to_regclass($1) IS NOT NULL AS exists", [ledger]);
  const rows = table.exists
    ? (await client.query(`SELECT created_at::text, hash FROM ${ledger} ORDER BY created_at, id`)).rows
    : [];
  for (const [index, row] of rows.entries()) {
    const expected = history[index];
    if (!expected || row.created_at !== String(expected.when) ||
        (row.hash !== expected.hash && row.hash !== expected.windowsHash)) {
      throw new Error(
        `Migration ledger diverges at row ${index + 1} (expected ${expected?.tag ?? "end of journal"}). ` +
        "Reconcile database parity before applying migrations.",
      );
    }
  }
  return rows.length;
}
