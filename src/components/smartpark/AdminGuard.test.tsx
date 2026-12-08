import { render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppRole } from "@/lib/types";

const authState = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  loading: false,
  hasRole: ((_role: AppRole) => false) as (role: AppRole) => boolean,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}));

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
}));

import { AdminGuard } from "./AdminGuard";

function signIn(role: AppRole | null) {
  authState.user = role ? { id: "admin-1", email: "admin@example.com" } : null;
  authState.hasRole = (candidate: AppRole) => candidate === role;
}

beforeEach(() => {
  authState.loading = false;
  signIn(null);
});

describe("AdminGuard", () => {
  it("shows a loading state while the session is checked", () => {
    authState.loading = true;
    render(<AdminGuard>{() => <div>admin content</div>}</AdminGuard>);
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
  });

  it("asks signed-out visitors to log in", () => {
    render(<AdminGuard>{() => <div>admin content</div>}</AdminGuard>);
    expect(screen.getByText("Log in to manage feedback")).toBeInTheDocument();
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("blocks a normal user from the admin UI", () => {
    signIn("user");
    render(<AdminGuard>{() => <div>admin content</div>}</AdminGuard>);
    expect(screen.getByText("Admin access required")).toBeInTheDocument();
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("blocks an owner who is not an admin", () => {
    signIn("owner");
    render(<AdminGuard>{() => <div>admin content</div>}</AdminGuard>);
    expect(screen.getByText("Admin access required")).toBeInTheDocument();
  });

  it("renders children for an admin", () => {
    signIn("admin");
    render(<AdminGuard>{(userId) => <div>admin content for {userId}</div>}</AdminGuard>);
    expect(screen.getByText("admin content for admin-1")).toBeInTheDocument();
  });
});
