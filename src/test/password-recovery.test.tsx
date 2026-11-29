import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ForgotPasswordPage, ResetPasswordPage } from "../app/auth/RecoveryPages";

const mocks = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(), signInWithOtp: vi.fn(), verifyOtp: vi.fn(),
  updateUser: vi.fn(), getSession: vi.fn(), navigate: vi.fn(), toast: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabase: { auth: {
  ...mocks,
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
} } }));
vi.mock("@/lib/router-compat", () => ({
  useNavigate: () => mocks.navigate,
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@/app/ToastHost", () => ({ ToastHost: () => null }));
vi.mock("@/lib/toast-store", () => ({ pushToast: mocks.toast }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
  mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
  mocks.signInWithOtp.mockResolvedValue({ error: null });
  mocks.verifyOtp.mockResolvedValue({ error: null });
  mocks.updateUser.mockResolvedValue({ error: null });
});
afterEach(cleanup);

function requestReset(identifier = "recovery@example.com") {
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number or email" }), { target: { value: identifier } });
  fireEvent.click(screen.getByRole("button", { name: "Send code or link" }));
}

describe("password recovery request reliability", () => {
  it.each([429, 503])("allows retry after HTTP %s rather than advancing", async (status) => {
    mocks.resetPasswordForEmail.mockResolvedValueOnce({ error: { status, name: "AuthApiError" } });
    render(<ForgotPasswordPage />);
    requestReset();
    const send = screen.getByRole("button", { name: "Send code or link" });
    await waitFor(() => expect(send).not.toBeDisabled());
    fireEvent.click(send);
    await waitFor(() => expect(mocks.resetPasswordForEmail).toHaveBeenCalledTimes(2));
  });

  it("releases the pending request after a thrown connection error", async () => {
    mocks.resetPasswordForEmail.mockRejectedValueOnce(new TypeError("Network unavailable"));
    render(<ForgotPasswordPage />);
    requestReset();
    const send = screen.getByRole("button", { name: "Send code or link" });
    await waitFor(() => expect(send).not.toBeDisabled());
    fireEvent.click(send);
    await waitFor(() => expect(mocks.resetPasswordForEmail).toHaveBeenCalledTimes(2));
  });

  it("uses the same next step for nonexistent and existing accounts", async () => {
    mocks.resetPasswordForEmail.mockResolvedValueOnce({ error: { status: 400, code: "user_not_found", name: "AuthApiError" } });
    render(<ForgotPasswordPage />);
    requestReset();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send code or link" })).toBeNull());
    cleanup();
    render(<ForgotPasswordPage />);
    requestReset();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send code or link" })).toBeNull());
    expect(mocks.resetPasswordForEmail).toHaveBeenLastCalledWith("recovery@example.com", { redirectTo: `${window.location.origin}/reset-password` });
  });

  it("keeps phone verification retryable after a connection failure", async () => {
    mocks.verifyOtp.mockRejectedValueOnce(new TypeError("Network unavailable"));
    render(<ForgotPasswordPage />);
    requestReset("+2348012345678");
    const code = await screen.findByRole("textbox", { name: "Code" });
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).not.toBeDisabled());
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/reset-password", { replace: true }));
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({ phone: "+2348012345678", options: { shouldCreateUser: false } });
  });
});

describe("password update reliability", () => {
  it("does not report success on a failed update and allows retry", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "recovery-user" } } }, error: null });
    mocks.updateUser.mockRejectedValueOnce(new TypeError("Network unavailable"));
    render(<ResetPasswordPage />);
    const update = screen.getByRole("button", { name: "Update password" });
    await waitFor(() => expect(update).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "NewPassword123" } });
    fireEvent.click(update);
    await waitFor(() => expect(update).not.toBeDisabled());
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(update);
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/", { replace: true }));
    expect(mocks.updateUser).toHaveBeenCalledTimes(2);
    expect(mocks.updateUser).toHaveBeenLastCalledWith({ password: "NewPassword123" });
  });

  it("never updates a password without a session", async () => {
    render(<ResetPasswordPage />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Update password" })).toBeNull());
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("finishes checking instead of staying pending when session lookup throws", async () => {
    mocks.getSession.mockRejectedValue(new TypeError("Network unavailable"));
    render(<ResetPasswordPage />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Update password" })).toBeNull());
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});