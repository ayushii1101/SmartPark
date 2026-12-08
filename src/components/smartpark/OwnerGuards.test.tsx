import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnerGuard } from "@/lib/ownerActivity";

const inviteGuardFnMock = vi.hoisted(() => vi.fn());
const revokeMock = vi.hoisted(() => vi.fn());
const invalidateQueries = vi.hoisted(() => vi.fn());
const guardsState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQuery: () => guardsState.current,
    useQueryClient: () => ({ invalidateQueries }),
  };
});

vi.mock("@/lib/guardInvite", () => ({ inviteGuardFn: inviteGuardFnMock }));

vi.mock("@/lib/ownerActivity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ownerActivity")>();
  return { ...actual, revokeGuard: revokeMock };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: LinkProps) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { OwnerGuardsContent } from "./OwnerGuards";

const ownerId = "11111111-1111-4111-8111-111111111111";

function guardRow(overrides: Partial<OwnerGuard> = {}): OwnerGuard {
  return {
    invitation_id: "22222222-2222-4222-8222-222222222222",
    email: "guard@example.com",
    status: "ACCEPTED",
    invited_at: "2026-01-01T00:00:00Z",
    accepted_at: "2026-01-02T00:00:00Z",
    expires_at: "2026-01-08T00:00:00Z",
    guard_user_id: "33333333-3333-4333-8333-333333333333",
    guard_name: "Ravi Guard",
    ...overrides,
  };
}

function success(data: unknown) {
  return {
    data,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  inviteGuardFnMock.mockReset();
  revokeMock.mockReset();
  invalidateQueries.mockResolvedValue(undefined);
  guardsState.current = success([]);
});

describe("OwnerGuardsContent", () => {
  it("validates the email before inviting", () => {
    render(<OwnerGuardsContent userId={ownerId} />);

    fireEvent.click(screen.getByRole("button", { name: /send invitation/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/enter the guard's email/i);
    expect(inviteGuardFnMock).not.toHaveBeenCalled();
  });

  it("invites a guard and shows the manual activation link", async () => {
    inviteGuardFnMock.mockResolvedValue({
      email: "guard@example.com",
      emailSent: false,
      activationUrl: "https://app.example.com/guard/activate?token=abc",
      message: "Invitation created. Share the activation link below.",
    });

    render(<OwnerGuardsContent userId={ownerId} />);

    fireEvent.change(screen.getByLabelText(/guard email address/i), {
      target: { value: " Guard@Example.com " },
    });
    fireEvent.click(screen.getByRole("button", { name: /send invitation/i }));

    expect(await screen.findByText(/share the activation link below/i)).toBeInTheDocument();
    expect(inviteGuardFnMock).toHaveBeenCalledWith({
      data: { email: "guard@example.com" },
    });
    expect(
      screen.getByText("https://app.example.com/guard/activate?token=abc"),
    ).toBeInTheDocument();
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["owner-guards", ownerId] });
  });

  it("lists active and pending guards", () => {
    guardsState.current = success([
      guardRow(),
      guardRow({
        invitation_id: "44444444-4444-4444-8444-444444444444",
        email: "pending@example.com",
        status: "PENDING",
        accepted_at: null,
        guard_user_id: null,
        guard_name: null,
      }),
    ]);

    render(<OwnerGuardsContent userId={ownerId} />);

    expect(screen.getByText("Ravi Guard")).toBeInTheDocument();
    expect(screen.getByText("guard@example.com")).toBeInTheDocument();
    expect(screen.getByText("pending@example.com")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Invitation pending")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /revoke invite/i })).toBeInTheDocument();
  });

  it("revokes an active guard invitation", async () => {
    guardsState.current = success([guardRow()]);
    revokeMock.mockResolvedValue(undefined);

    render(<OwnerGuardsContent userId={ownerId} />);

    fireEvent.click(screen.getByRole("button", { name: "Revoke invitation" }));

    expect(await screen.findByRole("button", { name: "Revoke invitation" })).toBeInTheDocument();
    expect(revokeMock).toHaveBeenCalledTimes(1);
    expect(revokeMock).toHaveBeenCalledWith("22222222-2222-4222-8222-222222222222");
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["owner-guards", ownerId] });
  });

  it("shows an empty state", () => {
    render(<OwnerGuardsContent userId={ownerId} />);
    expect(screen.getByText("No guards invited yet")).toBeInTheDocument();
  });
});
