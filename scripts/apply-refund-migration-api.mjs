#!/usr/bin/env node
/**
 * Apply drizzle/migrations/0011_refund_lifecycle.sql through the Supabase
 * Management API using SUPABASE_ACCESS_TOKEN (sbp_...) and SUPABASE_PROJECT_ID.
 *
 * Usage: node scripts/apply-refund-migration-api.mjs [--force]
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

function loadEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = raw.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) out[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = { ...loadEnv(resolve(root, ".env")), ...process.env };
const token = env.SUPABASE_ACCESS_TOKEN;
const projectRef = env.SUPABASE_PROJECT_ID;
const force = process.argv.includes("--force");

if (!token) {
  console.error("SUPABASE_ACCESS_TOKEN is not set in .env or the environment.");
  process.exit(2);
}
if (!projectRef) {
  console.error("SUPABASE_PROJECT_ID is not set in .env or the environment.");
  process.exit(2);
}

const migrationPath = resolve(root, "drizzle/migrations/0011_refund_lifecycle.sql");
const migrationSql = readFileSync(migrationPath, "utf8");

async function runQuery(query) {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    },
  );
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const error = new Error(
      typeof body === "object" && body?.message ? body.message : String(body ?? response.statusText),
    );
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

try {
  const probe = await runQuery("select current_database() as database, current_user as username;");
  console.log("Connected through the Management API:", probe);

  const [{ exists }] = await runQuery(
    "select to_regclass('public.booking_refunds') is not null as exists;",
  );

  if (exists && !force) {
    console.error("public.booking_refunds already exists. Refusing to re-apply without --force.");
    process.exit(3);
  }

  console.log("Applying 0011_refund_lifecycle.sql in one transaction…");
  await runQuery(
    ["begin;", migrationSql, "notify pgrst, 'reload schema';", "commit;"].join("\n"),
  );
  console.log("Migration committed.");

  const objects = await runQuery(`
    select
      to_regclass('public.refund_operation_tokens') is not null as refund_operation_tokens,
      to_regclass('public.booking_refunds') is not null as booking_refunds,
      to_regclass('public.booking_refund_events') is not null as booking_refund_events;
  `);
  const enumValues = await runQuery(`
    select e.enumlabel
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'refund_status'
    order by e.enumsortorder;
  `);
  const rls = await runQuery(`
    select relname, relrowsecurity
    from pg_class
    where relname in ('booking_refunds', 'booking_refund_events')
    order by relname;
  `);
  const policies = await runQuery(`
    select tablename, policyname
    from pg_policies
    where tablename in ('booking_refunds', 'booking_refund_events')
    order by tablename, policyname;
  `);
  const triggers = await runQuery(`
    select event_object_table as table_name, trigger_name
    from information_schema.triggers
    where event_object_table in ('booking_refunds', 'booking_refund_events')
    order by event_object_table, trigger_name;
  `);
  const functions = await runQuery(`
    select proname
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in (
        'booking_refund_quote',
        'cancel_booking_without_refund',
        'cancel_booking_and_create_refund',
        'create_booking_refund_retry',
        'record_booking_refund_razorpay',
        'apply_booking_refund_status',
        'mark_booking_refund_failed_safe',
        'mark_booking_refund_reconciliation_required',
        'admin_list_booking_refunds',
        'admin_booking_refund_events',
        'refund_operation_token',
        'refund_assert_service_role'
      )
    order by proname;
  `);

  console.log("\nVerification:");
  console.log("  tables:", objects[0]);
  console.log(
    "  refund_status enum:",
    enumValues.map((row) => row.enumlabel).join(", ") || "MISSING",
  );
  console.log("  RLS:", rls);
  console.log("  policies:", policies);
  console.log("  triggers:", triggers);
  console.log("  functions:", functions.map((row) => row.proname).join(", ") || "MISSING");

  const missing = Object.entries(objects[0]).filter(([, present]) => !present);
  if (missing.length > 0) {
    console.error("\nMissing objects:", missing.map(([name]) => name).join(", "));
    process.exit(1);
  }
  console.log("\nRefund migration applied successfully.");
} catch (error) {
  console.error("\nApply failed.");
  console.error(`  status: ${error.status ?? "?"}`);
  console.error(`  message: ${error.message}`);
  if (error.body?.hint) console.error(`  hint: ${error.body.hint}`);
  if (error.body?.detail) console.error(`  detail: ${error.body.detail}`);
  process.exit(1);
}
