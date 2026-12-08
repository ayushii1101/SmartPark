import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migrationPath = path.resolve(
  process.cwd(),
  "drizzle/migrations/0007_payment_commission_and_amounts.sql",
);

describe("0007 payment commission migration safety", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("wraps historical amount backfill in trusted payment context and clears it", () => {
    expect(sql).toContain("do $$");
    expect(sql).toContain(
      "perform pg_catalog.set_config(\n    'smartpark.payment_operation_token',\n    public.payment_operation_token(),\n    true\n  );",
    );
    expect(sql).toContain("perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);");
    // Backfill update should be inside the DO block after setting token.
    const setIdx = sql.indexOf("public.payment_operation_token(),");
    const updateIdx = sql.indexOf("update public.bookings");
    const clearIdx = sql.indexOf("perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);");
    expect(setIdx).toBeGreaterThan(-1);
    expect(updateIdx).toBeGreaterThan(setIdx);
    expect(clearIdx).toBeGreaterThan(updateIdx);
  });

  it("backfills only missing amount columns and does not change booking/payment status", () => {
    const backfillMatch = sql.match(/update public\.bookings[\s\S]*?where rent_amount_paise is null[\s\S]*?or total_payable_paise is null;/);
    expect(backfillMatch).not.toBeNull();
    const backfill = backfillMatch![0];
    expect(backfill).toContain("rent_amount_paise = round(total_price * 100)::bigint");
    expect(backfill).toContain("platform_fee_paise = round(total_price * 10)::bigint");
    expect(backfill).toContain("total_payable_paise = round(total_price * 110)::bigint");
    expect(backfill).not.toMatch(/\bstatus\s*=/i);
    expect(backfill).not.toMatch(/\bpayment_status\s*=/i);
    expect(backfill).not.toMatch(/\buser_id\s*=/i);
  });

  it("does not disable/remove triggers or weaken validation as a shortcut", () => {
    expect(sql.toLowerCase()).not.toContain("disable trigger");
    expect(sql.toLowerCase()).not.toContain("enable trigger");
    expect(sql.toLowerCase()).not.toContain("drop trigger");
    expect(sql.toLowerCase()).not.toContain("session_replication_role");
    expect(sql).toContain("create or replace function public.validate_booking()");
  });

  it("preserves trusted-context guard and normal booking validation in validate_booking", () => {
    expect(sql).toContain("if public.is_trusted_payment_context() then");
    expect(sql).toContain("raise exception 'This booking can no longer be cancelled';");
    expect(sql).toContain("raise exception 'Payment details cannot be edited directly';");
    expect(sql).toContain("raise exception 'Payment details cannot be edited';");
  });
});
