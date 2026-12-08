import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogOut, Menu, MessageSquarePlus, ParkingSquare, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth, useSignOut } from "@/lib/auth";
import { ThemeToggle } from "@/components/smartpark/ThemeToggle";

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 font-display text-lg font-extrabold text-navy">
      <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
        <ParkingSquare className="size-5" aria-hidden />
      </span>
      SmartPark
    </Link>
  );
}

const linkCls =
  "rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-soft hover:text-navy";
const activeCls = { className: "rounded-lg px-3 py-2 text-sm font-semibold text-navy bg-soft" };

export function Navbar() {
  const { user, profileName, hasRole } = useAuth();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);

  type NavTo =
    | "/"
    | "/search"
    | "/dashboard"
    | "/bookings"
    | "/feedback"
    | "/guard"
    | "/owner"
    | "/owner/activity"
    | "/owner/guards"
    | "/admin"
    | "/admin/refunds"
    | "/about"
    | "/contact";
  const links: { to: NavTo; label: string; exact?: boolean }[] = [
    { to: "/", label: "Home", exact: true },
    { to: "/search", label: "Find Parking" },
  ];
  if (user) {
    links.push(
      { to: "/dashboard", label: "Dashboard" },
      { to: "/bookings", label: "My Bookings" },
      { to: "/feedback", label: "Feedback" },
    );
    if (hasRole("guard")) links.push({ to: "/guard", label: "Guard" });
    if (hasRole("owner")) {
      links.push(
        { to: "/owner", label: "Owner" },
        { to: "/owner/activity", label: "Activity" },
        { to: "/owner/guards", label: "Guards" },
      );
    }
    if (hasRole("admin")) {
      links.push(
        { to: "/admin", label: "Admin" },
        { to: "/admin/refunds", label: "Refunds" },
      );
    }
  } else {
    links.push({ to: "/about", label: "About" }, { to: "/contact", label: "Contact" });
  }

  const metadataName =
    typeof user?.user_metadata?.["full_name"] === "string"
      ? user.user_metadata["full_name"].trim()
      : "";
  const accountName = profileName?.trim() || metadataName || "Account";

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <nav className="container-page flex h-16 items-center justify-between" aria-label="Main">
        <Logo />
        <div className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className={linkCls}
              activeProps={activeCls}
              {...(l.exact ? { activeOptions: { exact: true } } : {})}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle />
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" aria-label="Account menu">
                  <User aria-hidden />
                  <span className="max-w-[10rem] truncate">{accountName}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-xl">
                <DropdownMenuLabel className="truncate">
                  <span className="block truncate text-sm font-semibold text-navy">
                    {accountName}
                  </span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {user.email}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/feedback">
                    <MessageSquarePlus className="size-4" /> Feedback
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/profile">Profile</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={signOut}>
                  <LogOut className="size-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/login">Log in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/register">Get started</Link>
              </Button>
            </>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </nav>
      {open && (
        <div className="border-t md:hidden">
          <div className="container-page flex flex-col gap-1 py-3" onClick={() => setOpen(false)}>
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className={linkCls}
                activeProps={activeCls}
                {...(l.exact ? { activeOptions: { exact: true } } : {})}
              >
                {l.label}
              </Link>
            ))}
            {user ? (
              <>
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold text-navy">{accountName}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
                <Link to="/profile" className={linkCls}>
                  Profile
                </Link>
                <button onClick={signOut} className={`${linkCls} text-left`}>
                  Sign out
                </button>
              </>
            ) : (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button asChild variant="outline">
                  <Link to="/login">Log in</Link>
                </Button>
                <Button asChild>
                  <Link to="/register">Get started</Link>
                </Button>
              </div>
            )}
            <ThemeToggle withLabel className="mt-1" />
          </div>
        </div>
      )}
    </header>
  );
}
