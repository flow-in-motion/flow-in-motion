export const migrationRole = "research_tracker_migration";
export const runtimeRole = "research_tracker_app";
export const platformRoles = ["anon", "authenticated", "service_role"];

export function connectionOptions(env, purpose) {
  const prefix = purpose === "bootstrap" ? "POSTGRES_BOOTSTRAP"
    : purpose === "migration" ? "POSTGRES_MIGRATION" : "POSTGRES_RUNTIME";
  const transport = purpose === "runtime" ? "POSTGRES" : prefix;
  const pairs = Object.entries({
    host: env[transport + "_HOST"] ?? (purpose === "migration" ? env.POSTGRES_HOST : undefined),
    port: env[transport + "_PORT"] ?? (purpose === "migration" ? env.POSTGRES_PORT : undefined),
    user: env[prefix + "_USER"],
    password: env[prefix + "_PASSWORD"],
    database: env.POSTGRES_DB,
  });
  const missing = pairs.filter(([, value]) => !value).map(([key]) => key);
  if (missing.length) {
    throw new Error(`Missing PostgreSQL ${purpose} settings: ${missing.join(", ")}`);
  }
  const options = Object.fromEntries(pairs);
  options.port = Number(options.port);
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error(`Invalid PostgreSQL ${purpose} port`);
  }

  const mode = env[transport + "_SSL_MODE"] ??
    (purpose === "migration" ? env.POSTGRES_SSL_MODE : undefined) ?? "require";
  if (!["disable", "require", "verify-full"].includes(mode)) {
    throw new Error(`Invalid PostgreSQL ${purpose} SSL mode`);
  }
  const ca = env[transport + "_SSL_CA"] ??
    (purpose === "migration" ? env.POSTGRES_SSL_CA : undefined);
  if (mode === "verify-full" && !ca) {
    throw new Error(`A CA is required for PostgreSQL ${purpose} verify-full`);
  }
  options.ssl = mode === "disable" ? false : {
    rejectUnauthorized: mode === "verify-full",
    ...(mode === "verify-full" ? { ca: ca.replace(/\\n/g, "\n") } : {}),
  };
  return { ...options, connectionTimeoutMillis: 10_000, application_name: `flow-in-motion-${purpose}` };
}
