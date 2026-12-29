import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseEnv } from 'node:util';

const supabaseId = /^[a-z0-9]{20}$/;
// Also recorded in infrastructure/opentofu/environments/staging/variables.tf.
const productionProjectRef = 'xetrfbjblunoygvenubw';

export function loadStagingEnv(file) {
  if (!file || basename(file) !== '.env.staging.local') {
    throw new Error('Pass an explicit .env.staging.local file');
  }
  try {
    return parseEnv(readFileSync(file, 'utf8'));
  } catch {
    throw new Error('Could not read the staging environment file');
  }
}

export function requiredSetting(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || !value || value !== value.trim()) {
    throw new Error(`Missing or invalid ${name}`);
  }
  return value;
}

export function approvedStagingTarget(env) {
  const ref = requiredSetting(env, 'FLOW_STAGING_PROJECT_REF');
  const productionRef = requiredSetting(env, 'FLOW_PRODUCTION_PROJECT_REF');
  const orgId = requiredSetting(env, 'FLOW_STAGING_FREE_ORG_ID');
  if (![ref, productionRef, orgId].every((id) => supabaseId.test(id)) ||
      ref === productionRef || ref === productionProjectRef) {
    throw new Error('Staging requires a distinct Supabase project and valid project and organization IDs');
  }
  if (env.FLOW_STAGING_APPROVED_TARGET !== `${orgId}/${ref}`) {
    throw new Error('Verify the dedicated Free organization and project before setting FLOW_STAGING_APPROVED_TARGET');
  }
  return { ref, orgId, authOrigin: `https://${ref}.supabase.co` };
}

export const fixtureRoles = ['owner', 'member', 'outsider'];
export const fixtureTag = 'flow-in-motion-hosted-staging-v1';

export function fixtureEmail(role) {
  if (!fixtureRoles.includes(role)) throw new Error('Unknown staging fixture role');
  return `${role}@flow-in-motion-staging.example.com`;
}

export function fixturePassword(env, role) {
  if (!fixtureRoles.includes(role)) throw new Error('Unknown staging fixture role');
  const name = `FLOW_STAGING_${role.toUpperCase()}_PASSWORD`;
  const password = requiredSetting(env, name);
  if (password.length < 20) throw new Error(`${name} must have at least 20 characters`);
  return password;
}
