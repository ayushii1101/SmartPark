import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GuardScanResult } from "@/lib/guard";

const inspectMock = vi.hoisted(() => vi.fn());
const verifyMock = vi.hoisted(() => vi.fn());
const invalidateQueries = vi.hoisted(() => vi.fn());
const statsState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const activityState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: (options: { queryKey: unknown[] }) =>
      options.queryKey[0] === "guard-stats" ? statsState.current : activityState.current,
    useQueryClient: () => ({ invalidateQueries }),
  };
});

vi.mock("@/lib/guard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guard")>();
  return { ...actual, inspectBookingQr: inspectMock, verifyBookingQr: verifyMock };
});

vi.mock("@/lib/realtime", () => ({ useBookingsRealtime: () => {} }));

vi.mock("@/components/smartpark/QrScanner", () => ({
  QrScanner: ({ onDetected }: { onDetected: (token: string) => void }) => (
    <button type="button" onClick={() => onDetected("camera-token")}>
      Simulate camera scan
    </button>
  ),
}));

import { GuardDashboardContent } from "./GuardDashboard";

const userId = "11111111-1111-4111-8111-111111111111";
const token = "smartpark:booking:v1:33333333-3333-4333-8333-333333333333:abc123";

const scanRow: GuardScanResult = {
  booking_id: "33333333-3333-4333-8333-333333333333",
  booking_reference: "33333333",
  customer_name: "Asha Verma",
  vehicle_registration: "RJ14AB1234",
  listing_title: "Marine Drive Parking",
  listing_address: "Marine Drive",
  listing_city: "Mumbai",
  space_number: "A1",
  start_time: "2099-06-01T10:00:00Z",
  end_time: "2099-06-01T12:00:00Z",
  payment_status: "PAID",
  booking_status: "CONFIRMED",
  parking_status: "NOT_ENTERED",
  entry_verified_at: null,
  exit_verified_at: null,
  action: "ENTRY",
  message: "Ready to record entry.",
};

function success(data: unknown) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  inspectMock.mockReset();
  verifyMock.mockReset();
  invalidateQueries.mockResolvedValue(undefined);
  statsState.current = success({ today_entries: 3, currently_parked: 2, today_exits: 1 });
  activityState.current = success([]);
});

describe("GuardDashboardContent", () => {
  it("shows the guard statistics", () => {
    render(<GuardDashboardContent userId={userId} />);

    expect(screen.getByText("Today's entries")).toBeInTheDocument();
    expect(screen.getByText("Currently parked")).toBeInTheDocument();
    expect(screen.getByText("Today's exits")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("looks up a pasted code and records the suggested entry", async () => {
    inspectMock.mockResolvedValue(scanRow);
    verifyMock.mockResolvedValue({
      ...scanRow,
      parking_status: "PARKED",
      entry_verified_at: "2099-06-01T09:55:00Z",
      action: null,
      message: "Entry recorded successfully.",
    });

    render(<GuardDashboardContent userId={userId} />);

    fireEvent.change(screen.getByLabelText(/booking code/i), { target: { value: token } });
    fireEvent.click(screen.getByRole("button", { name: /look up booking/i }));

    expect(await screen.findByText("Asha Verma")).toBeInTheDocument();
    expect(screen.getByText("RJ14AB1234")).toBeInTheDocument();
    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
    expect(inspectMock).toHaveBeenCalledWith(token);

    fireEvent.click(screen.getByRole("button", { name: /record entry/i }));

    expect(await screen.findByRole("status")).toHaveTextContent("Entry recorded successfully.");
    expect(verifyMock).toHaveBeenCalledWith(token, "ENTRY");
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["guard-stats", userId] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["guard-activity", userId] });
  });

  it("shows a clear duplicate-entry error from the server", async () => {
    inspectMock.mockRejectedValue(new Error("Entry has already been recorded for this booking"));

    render(<GuardDashboardContent userId={userId} />);

    fireEvent.change(screen.getByLabelText(/booking code/i), { target: { value: token } });
    fireEvent.click(screen.getByRole("button", { name: /look up booking/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/already been recorded/i);
    expect(verifyMock).not.toHaveBeenCalled();
  });

  it("uses the camera scanner callback to run the same validation", async () => {
    inspectMock.mockResolvedValue(scanRow);

    render(<GuardDashboardContent userId={userId} />);

    fireEvent.click(screen.getByRole("button", { name: /simulate camera scan/i }));

    await waitFor(() => expect(inspectMock).toHaveBeenCalledWith("camera-token"));
    expect(await screen.findByText("Asha Verma")).toBeInTheDocument();
  });
});
