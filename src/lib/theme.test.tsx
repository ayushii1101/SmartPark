import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { ThemeToggle } from "@/components/smartpark/ThemeToggle";
import { THEME_STORAGE_KEY, ThemeProvider, getPreferredTheme, getStoredTheme } from "./theme";

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
});

describe("theme helpers", () => {
  it("reads only valid stored values", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(getStoredTheme()).toBe("dark");
    expect(getPreferredTheme()).toBe("dark");

    window.localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    expect(getStoredTheme()).toBeNull();
    expect(getPreferredTheme()).toBe("light");
  });

  it("applies a stored theme on mount without a flash", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    render(
      <ThemeProvider>
        <ThemeToggle withLabel />
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light theme" })).toHaveTextContent(
      "Light mode",
    );
  });

  it("persists the selected theme for the next visit", async () => {
    render(
      <ThemeProvider>
        <ThemeToggle withLabel />
      </ThemeProvider>,
    );

    const toggle = await screen.findByRole("button", { name: "Switch to dark theme" });
    fireEvent.click(toggle);

    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));

    await waitFor(() => expect(document.documentElement).not.toHaveClass("dark"));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });
});
