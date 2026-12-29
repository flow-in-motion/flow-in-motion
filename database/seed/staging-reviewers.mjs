import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

const requireFromApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { createClient } = requireFromApi("@supabase/supabase-js");

const reviewers = [
  { id: "hamza", email: "hamza-reviewer@example.invalid", displayName: "Hamza (Staging Reviewer)" },
  { id: "denise", email: "denise-reviewer@example.invalid", displayName: "Denise (Staging Reviewer)" },
];
const fixtureRoles = ["owner", "member", "outsider"];
const maximumAccounts = reviewers.length + fixtureRoles.length;
const productionProject = "xetrfbjblunoygvenubw";

export function reviewerTarget(env) {
  const ref = env.FLOW_STAGING_PROJECT_REF;
  const productionRef = env.FLOW_PRODUCTION_PROJECT_REF;
  const orgId = env.FLOW_STAGING_FREE_ORG_ID;
  const secret = env.FLOW_STAGING_SUPABASE_SECRET_KEY;
  if (![ref, productionRef, orgId].every((id) => /^[a-z]{20}$/.test(id ?? "")) ||
      ref === productionRef || ref === productionProject ||
      env.FLOW_STAGING_APPROVED_TARGET !== `${orgId}/${ref}`) {
    throw new Error("Use the approved Supabase Free staging organization and project.");
  }
  if (!/^sb_secret_[\w-]+$/.test(secret ?? "") || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error("Use the staging Supabase server-only secret key with TLS verification enabled.");
  }
  return { url: `https://${ref}.supabase.co`, secret };
}

function knownFixture(account) {
  const role = account.app_metadata?.flow_fixture_role;
  return fixtureRoles.includes(role) && account.email === `${role}@flow-in-motion-staging.example.com` &&
    account.app_metadata?.flow_fixture === "flow-in-motion-hosted-staging-v1";
}

function readPasswords(rawPasswords) {
  let passwords;
  try {
    passwords = JSON.parse(rawPasswords);
  } catch {
    throw new Error("Provide the two generated reviewer passwords as JSON through private standard input.");
  }
  const validPassword = (password) => typeof password === "string" && /^[\x21-\x7e]{24,64}$/.test(password);
  if (!validPassword(passwords?.hamza) || !validPassword(passwords?.denise) || passwords.hamza === passwords.denise) {
    throw new Error("Supply two distinct password-manager-generated passwords of 24 to 64 printable ASCII characters without spaces.");
  }
  return passwords;
}

export async function provisionReviewers(env, rawPasswords, request = globalThis.fetch) {
  const passwords = readPasswords(rawPasswords);
  const { url, secret } = reviewerTarget(env);
  const { auth: { admin } } = createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, options) => request(input, { ...options, redirect: "error", signal: AbortSignal.timeout(15_000) }) },
  });
  const { data, error } = await admin.listUsers({ page: 1, perPage: maximumAccounts + 1 });
  if (error || !Array.isArray(data?.users)) throw new Error("Could not check the staging Auth account list.");
  if (data.nextPage || data.total > maximumAccounts || data.users.length > maximumAccounts) {
    throw new Error("Staging Auth contains accounts outside this reviewer setup. No accounts were created.");
  }

  const existing = new Set();
  for (const account of data.users) {
    const reviewer = reviewers.find(({ email }) => email === account?.email);
    if (!account?.email_confirmed_at || existing.has(account.email) ||
        !(reviewer ? account.app_metadata?.flow_staging_reviewer === reviewer.id : knownFixture(account))) {
      throw new Error("Staging Auth contains an account outside this reviewer setup. No accounts were created.");
    }
    existing.add(account.email);
  }

  for (const reviewer of reviewers) {
    if (existing.has(reviewer.email)) {
      console.log(`${reviewer.email} already exists. Use its original password-manager entry.`);
      continue;
    }
    const { data: created, error: createError } = await admin.createUser({
      email: reviewer.email,
      password: passwords[reviewer.id],
      email_confirm: true,
      user_metadata: { display_name: reviewer.displayName },
      app_metadata: { flow_staging_reviewer: reviewer.id },
    });
    if (createError || created?.user?.email !== reviewer.email || !created.user.email_confirmed_at ||
        created.user.app_metadata?.flow_staging_reviewer !== reviewer.id) {
      throw new Error(`Could not confirm creation of ${reviewer.email}. Retry with the same password-manager entries.`);
    }
    console.log(`Created confirmed staging account ${reviewer.email}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [filePath, ...extra] = process.argv.slice(2);
    if (!filePath || basename(filePath) !== ".env.staging.local" || extra.length || process.stdin.isTTY) {
      throw new Error("Usage: pipe private reviewer password JSON to node staging-reviewers.mjs <path-to-.env.staging.local>");
    }
    const env = parseEnv(readFileSync(filePath, "utf8"));
    let input = "";
    for await (const chunk of process.stdin.setEncoding("utf8")) {
      input += chunk;
      if (input.length > 2048) throw new Error("Reviewer input exceeded the permitted length.");
    }
    await provisionReviewers(env, input);
  } catch (error) {
    console.error(error.code ? `Reviewer setup failed (${error.code}).` : error.message);
    process.exitCode = 1;
  }
}
