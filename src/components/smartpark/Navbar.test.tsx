import { fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppRole } from "@/lib/types";

const authState = vi.hoisted(() => ({
  user: null as { email: string; user_metadata?: Record<string, unknown> } | null,
  profileName: null as string | null,
  roles: [] as AppRole[],
  hasRole: ((_role: AppRole) => false) as (role: AppRole) => boolean,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
  useSignOut: () => vi.fn(),
}));

vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn(), toggleTheme: vi.fn() }),
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  activeProps?: unknown;
  activeOptions?: unknown;
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    activeProps: _activeProps,
    activeOptions: _activeOptions,
    children,
    ...rest
  }: LinkProps) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
}));

import { Navbar } from "./Navbar";

function signIn(overrides: Partial<typeof authState> = {}) {
  authState.user = { email: "owner@example.com" };
  authState.profileName = "Priya Sharma";
  authState.roles = ["owner"];
  authState.hasRole = (role: AppRole) => authState.roles.includes(role);
  Object.assign(authState, overrides);
}

beforeEach(() => {
  authState.user = null;
  authState.profileName = null;
  authState.roles = [];
  authState.hasRole = (role: AppRole) => authState.roles.includes(role);
});

describe("Navbar navigation", () => {
  it("shows Home and the public links when signed out", () => {
    render(<Navbar />);

    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Find Parking" })).toHaveAttribute("href", "/search");
    expect(screen.getByRole("link", { name: "About" })).toHaveAttribute("href", "/about");
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute("href", "/contact");
  });

  it("shows the user and owner links for an owner account", () => {
    signIn();
    render(<Navbar />);

    expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "My Bookings" })).toHaveAttribute("href", "/bookings");
    expect(screen.getByRole("link", { name: "Owner" })).toHaveAttribute("href", "/owner");
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("does not show the Owner link to a normal user", () => {
    signIn({ roles: ["user"] });
    render(<Navbar />);

    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Owner" })).not.toBeInTheDocument();
  });

  it("shows the signed-in profile name and reveals it in the mobile menu", () => {
    signIn();
    render(<Navbar />);

    expect(screen.getByRole("button", { name: "Account menu" })).toHaveTextContent("Priya Sharma");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));

    expect(screen.getAllByRole("link", { name: "Home" }).length).toBe(2);
    expect(screen.getAllByText("Priya Sharma").length).toBeGreaterThan(0);
  });

  it("falls back to auth metadata and then Account when no profile name exists", () => {
    signIn({
      profileName: null,
      user: { email: "owner@example.com", user_metadata: { full_name: "Metadata Name" } },
    });
    const { unmount } = render(<Navbar />);
    expect(screen.getByRole("button", { name: "Account menu" })).toHaveTextContent("Metadata Name");
    unmount();

    signIn({ profileName: null, user: { email: "owner@example.com" } });
    render(<Navbar />);
    expect(screen.getByRole("button", { name: "Account menu" })).toHaveTextContent("Account");
  });
});
