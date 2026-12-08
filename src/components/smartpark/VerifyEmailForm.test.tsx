import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  resend: vi.fn(),
  getSession: vi.fn(),
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: authMock } }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { VerifyEmailForm } from "./VerifyEmailForm";

const email = "driver@example.com";

function fillCode(code: string) {
  fireEvent.change(screen.getByLabelText(/verification code/i), { target: { value: code } });
}

describe("VerifyEmailForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.getSession.mockResolvedValue({ data: { session: null } });
  });

  it("verifies the signup code and calls onVerified", async () => {
    authMock.verifyOtp.mockResolvedValue({
      data: { session: { access_token: "token" }, user: { id: "user-1" } },
      error: null,
    });
    const onVerified = vi.fn();
    render(<VerifyEmailForm email={email} onVerified={onVerified} />);

    fillCode("123456");
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(authMock.verifyOtp).toHaveBeenCalledWith({ email, token: "123456", type: "signup" });
  });

  it("shows a clear error for an expired code", async () => {
    authMock.verifyOtp.mockResolvedValue({
      data: { session: null, user: null },
      error: { message: "Token has expired or is invalid" },
    });
    const onVerified = vi.fn();
    render(<VerifyEmailForm email={email} onVerified={onVerified} />);

    fillCode("000000");
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/expired/i);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("falls back to getSession when verifyOtp returns no session", async () => {
    authMock.verifyOtp.mockResolvedValue({
      data: { session: null, user: { id: "user-1" } },
      error: null,
    });
    authMock.getSession.mockResolvedValue({ data: { session: { access_token: "token" } } });
    const onVerified = vi.fn();
    render(<VerifyEmailForm email={email} onVerified={onVerified} />);

    fillCode("654321");
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(authMock.getSession).toHaveBeenCalled();
  });

  it("does not continue when no session can be established", async () => {
    authMock.verifyOtp.mockResolvedValue({ data: { session: null, user: null }, error: null });
    const onVerified = vi.fn();
    render(<VerifyEmailForm email={email} onVerified={onVerified} />);

    fillCode("111111");
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not start your session/i);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("resends the signup code and starts a cooldown", async () => {
    authMock.resend.mockResolvedValue({ data: {}, error: null });
    render(<VerifyEmailForm email={email} onVerified={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));

    await waitFor(() => expect(authMock.resend).toHaveBeenCalledWith({ type: "signup", email }));
    expect(await screen.findByText(/resend in 60s/i)).toBeInTheDocument();
    expect(toastMock.success).toHaveBeenCalled();
  });

  it("shows the resend error instead of starting the cooldown", async () => {
    authMock.resend.mockResolvedValue({
      data: {},
      error: { message: "over_email_send_rate_limit" },
    });
    render(<VerifyEmailForm email={email} onVerified={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/too many attempts/i);
    expect(screen.getByRole("button", { name: /resend code/i })).toBeEnabled();
  });
});
