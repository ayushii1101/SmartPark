#!/usr/bin/env node
/**
 * Apply drizzle/migrations/0011_refund_lifecycle.sql to a Supabase/Postgres
 * database in a single transaction, then verify the refund objects exist.
 *
 * Usage (from the project root):
 *   node scripts/apply-refund-migration.mjs
 *   node scripts/apply-refund-migration.mjs --url="postgresql://..."
 *   node scripts/apply-refund-migration.mjs --force   # re-apply over existing tables
 *
 * The URL is read from (in order): --url, LOVABLE_DB_MIGRATION_URL,
 * SUPABASE_DB_URL, DATABASE_URL, DIRECT_URL. It is never printed.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const migrationPath = resolve(root, "drizzle/migrations/0011_refund_lifecycle.sql");

function loadEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = raw.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) out[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const args = process.argv.slice(2);
const urlArg = args.find((arg) => arg.startsWith("--url="))?.slice("--url=".length);
const env = { ...loadEnv(resolve(root, ".env")), ...process.env };
const url =
  urlArg ||
  env.LOVABLE_DB_MIGRATION_URL ||
  env.SUPABASE_DB_URL ||
  env.DATABASE_URL ||
  env.DIRECT_URL;

if (!url) {
  console.error(
    "No database URL found. Add LOVABLE_DB_MIGRATION_URL=postgresql://... to .env (or pass --url=...).",
  );
  process.exit(2);
}

if (!existsSync(migrationPath)) {
  console.error(`Migration not found: ${migrationPath}`);
  process.exit(2);
}

const migrationSql = readFileSync(migrationPath, "utf8");

/**
 * Parse the connection string manually instead of via `new URL`: passwords may
 * contain characters like `@` or `%` that a URL parser would misread.
 */
function parseDbUrl(raw) {
  const match = raw.match(
    /^postgres(?:ql)?:\/\/([^:/?#]+):(.*)@([^/?#]+)(?:\/([^?#]*))?(?:\?.*)?$/,
  );
  if (!match) {
    throw new Error(
      "Unrecognized Postgres connection string; expected postgresql://user:password@host:port/database.",
    );
  }
  const [, rawUser, rawPassword, hostPort, database] = match;
  const portIndex = hostPort.lastIndexOf(":");
  const host = portIndex === -1 ? hostPort : hostPort.slice(0, portIndex);
  const port = portIndex === -1 ? 5432 : Number(hostPort.slice(portIndex + 1)) || 5432;
  return {
    username: decodeURIComponent(rawUser),
    password: rawPassword,
    host,
    port,
    database: database || "postgres",
  };
}

const connection = parseDbUrl(url);
const passwordCandidates = [connection.password];
try {
  const decoded = decodeURIComponent(connection.password);
  if (decoded !== connection.password) passwordCandidates.push(decoded);
} catch {
  // Raw password is not percent-encoded.
}

let sql;
let lastConnectionError;
for (const password of passwordCandidates) {
  const candidate = postgres({ ...connection, password, ssl: "require", max: 1, onnotice: () => {} });
  try {
    await candidate`select 1`;
    sql = candidate;
    break;
  } catch (error) {
    lastConnectionError = error;
    await candidate.end({ timeout: 5 }).catch(() => {});
    if (error.code !== "28P01" && error.code !== "28000") break;
  }
}

let exitCode = 0;
try {
  if (!sql) throw lastConnectionError ?? new Error("Could not connect to the database.");
  const [info] = await sql`
    select current_database() as database, current_user as username
  `;
  console.log(`Connected to "${info.database}" as "${info.username}".`);

  const [{ exists }] = await sql`
    select to_regclass('public.booking_refunds') is not null as exists
  `;
  if (exists && !args.includes("--force")) {
    console.error(
      "public.booking_refunds already exists. Refusing to re-apply without --force.",
    );
    process.exitCode = 3;
  } else {
    console.log("Applying 0011_refund_lifecycle.sql in one transaction…");
    await sql.begin(async (tx) => {
      await tx.unsafe(migrationSql).simple();
    });
    console.log("Migration committed.");

    // Ask PostgREST to pick up the new tables/functions immediately.
    await sql`notify pgrst, 'reload schema'`;

    const objects = await sql`
      select
        to_regclass('public.refund_operation_tokens') is not null as refund_operation_tokens,
        to_regclass('public.booking_refunds') is not null as booking_refunds,
        to_regclass('public.booking_refund_events') is not null as booking_refund_events
    `;
    const enumValues = await sql`
      select e.enumlabel
      from pg_enum e
      join pg_type t on t.oid = e.enumtypid
      where t.typname = 'refund_status'
      order by e.enumsortorder
    `;
    const rls = await sql`
      select relname, relrowsecurity
      from pg_class
      where relname in ('booking_refunds', 'booking_refund_events')
      order by relname
    `;
    const policies = await sql`
      select tablename, policyname
      from pg_policies
      where tablename in ('booking_refunds', 'booking_refund_events')
      order by tablename, policyname
    `;
    const triggers = await sql`
      select event_object_table as table_name, trigger_name
      from information_schema.triggers
      where event_object_table in ('booking_refunds', 'booking_refund_events')
      order by event_object_table, trigger_name
    `;
    const functions = await sql`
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
      order by proname
    `;

    console.log("\nVerification:");
    console.log("  tables:", objects[0]);
    console.log(
      "  refund_status enum:",
      enumValues.map((row) => row.enumlabel).join(", ") || "MISSING",
    );
    console.log("  RLS:", rls);
    console.log("  policies:", policies);
    console.log("  triggers:", triggers);
    console.log(
      "  functions:",
      functions.map((row) => row.proname).join(", ") || "MISSING",
    );

    const missing = Object.entries(objects[0]).filter(([, present]) => !present);
    if (missing.length > 0) {
      console.error("\nMissing objects:", missing.map(([name]) => name).join(", "));
      exitCode = 1;
    } else {
      console.log("\nRefund migration applied successfully.");
    }
  }
} catch (error) {
  console.error("\nApply failed; any SQL transaction was rolled back.");
  console.error(`  code: ${error.code ?? "?"}`);
  console.error(`  message: ${error.message}`);
  if (error.detail) console.error(`  detail: ${error.detail}`);
  exitCode = 1;
} finally {
  if (sql) await sql.end({ timeout: 5 });
}

process.exit(exitCode);
