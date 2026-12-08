import { describe, expect, it } from "vitest";

import {
  normalizeVehicleRegistration,
  validateVehicleRegistration,
  vehicleRegistrationLabel,
  VEHICLE_REGISTRATION_PATTERN,
} from "./vehicle";

describe("normalizeVehicleRegistration", () => {
  it("uppercases and strips spaces and separators", () => {
    expect(normalizeVehicleRegistration(" rj14 ab 1234 ")).toBe("RJ14AB1234");
    expect(normalizeVehicleRegistration("rj-14-ab-1234")).toBe("RJ14AB1234");
  });

  it("handles empty values", () => {
    expect(normalizeVehicleRegistration("")).toBe("");
    expect(normalizeVehicleRegistration(null)).toBe("");
    expect(normalizeVehicleRegistration(undefined)).toBe("");
  });
});

describe("validateVehicleRegistration", () => {
  it("requires a value", () => {
    expect(validateVehicleRegistration("")).toMatch(/enter your vehicle registration/i);
    expect(validateVehicleRegistration("   ")).toMatch(/enter your vehicle registration/i);
  });

  it("rejects registrations that remain too short after normalization", () => {
    expect(validateVehicleRegistration("AB12")).toMatch(/valid vehicle registration/i);
    expect(validateVehicleRegistration("A".repeat(16))).toMatch(/valid vehicle registration/i);
  });

  it("strips separators before validating", () => {
    expect(validateVehicleRegistration("RJ14@B1234")).toBeNull();
  });

  it("accepts normalized six to fifteen character registrations", () => {
    expect(validateVehicleRegistration("RJ14AB1234")).toBeNull();
    expect(validateVehicleRegistration("rj-14-ab-1234")).toBeNull();
    expect(validateVehicleRegistration("ABC123")).toBeNull();
    expect(validateVehicleRegistration("A1B2C3D4E5F6G7H")).toBeNull();
  });

  it("uses the same pattern as the database constraint", () => {
    expect(VEHICLE_REGISTRATION_PATTERN.test("RJ14AB1234")).toBe(true);
    expect(VEHICLE_REGISTRATION_PATTERN.test("RJ14AB12")).toBe(true);
    expect(VEHICLE_REGISTRATION_PATTERN.test("RJ14A")).toBe(false);
  });
});

describe("vehicleRegistrationLabel", () => {
  it("normalizes valid values for display", () => {
    expect(vehicleRegistrationLabel(" rj14 ab 1234 ")).toBe("RJ14AB1234");
  });

  it("uses a legacy-safe label for missing values", () => {
    expect(vehicleRegistrationLabel(null)).toBe("Not recorded");
    expect(vehicleRegistrationLabel("")).toBe("Not recorded");
  });
});
