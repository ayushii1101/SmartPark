import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppRole } from "@/lib/types";

const activateMock = vi.hoisted(() => vi.fn());
const updateUserMock = vi.hoisted(() => vi.fn());
const refreshRolesMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());

const authState = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  loading: false,
  roles: [] as AppRole[],
  hasRole: ((_role: AppRole) => false) as (role: AppRole) => boolean,
  refreshRoles: refreshRolesMock,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/guard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guard")>();
  return { ...actual, activateGuardInvite: activateMock };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { updateUser: updateUserMock } },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  search?: unknown;
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search: _search, children, ...rest }: LinkProps) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
}));

import { GuardActivatePage } from "./GuardActivatePage";

const token = "raw-invitation-token";

beforeEach(() => {
  vi.clearAllMocks();
  activateMock.mockReset();
  updateUserMock.mockReset();
  refreshRolesMock.mockReset();
  authState.user = null;
  authState.loading = false;
  authState.roles = [];
  authState.hasRole = (role: AppRole) => authState.roles.includes(role);
});

describe("GuardActivatePage", () => {
  it("explains a missing token", () => {
    render(<GuardActivatePage token="" />);
    expect(screen.getByRole("alert")).toHaveTextContent(/missing its invitation token/i);
  });

  it("asks a signed-out visitor to log in first", () => {
    render(<GuardActivatePage token={token} />);

    expect(screen.getByText("Sign in to continue")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /log in/i })).toHaveAttribute("href", "/login");
  });

  it("rejects mismatched passwords without calling the activation RPC", () => {
    authState.user = { id: "user-1", email: "guard@example.com" };
    render(<GuardActivatePage token={token} />);

    fireEvent.change(screen.getByLabelText(/set a password/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "different123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /activate guard access/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/passwords do not match/i);
    expect(activateMock).not.toHaveBeenCalled();
  });

  it("sets the password, activates the invite and shows success", async () => {
    authState.user = { id: "user-1", email: "guard@example.com" };
    updateUserMock.mockResolvedValue({ error: null });
    activateMock.mockResolvedValue({
      invitation_id: "invitation-1",
      email: "guard@example.com",
      accepted_at: "2026-01-01T00:00:00Z",
    });

    render(<GuardActivatePage token={token} />);

    fireEvent.change(screen.getByLabelText(/set a password/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /activate guard access/i }));

    expect(await screen.findByText("Guard access is active")).toBeInTheDocument();
    expect(updateUserMock).toHaveBeenCalledWith({ password: "password123" });
    expect(activateMock).toHaveBeenCalledWith(token);
    expect(refreshRolesMock).toHaveBeenCalled();
  });
});
