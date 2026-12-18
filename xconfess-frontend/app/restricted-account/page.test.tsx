/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosHeaders } from "axios";
import apiClient from "@/app/lib/api/client";
import { useAuthStore } from "@/app/lib/store/authStore";
import { UserRole } from "@/app/lib/types/auth";
import RestrictedAccountPage from "./page";

jest.mock("@/app/lib/api/client", () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));

describe("RestrictedAccountPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      user: {
        id: "synthetic-user",
        email: "synthetic@example.test",
        username: "synthetic",
        role: UserRole.USER,
        is_active: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      isAuthenticated: true,
    });
  });

  it("submits a self-scoped appeal and warns against sensitive disclosures", async () => {
    jest.mocked(apiClient.post).mockResolvedValue({
      data: { id: "appeal-1" },
      status: 201,
      statusText: "Created",
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
    render(<RestrictedAccountPage />);

    expect(screen.getByText(/do not display internal detection signals/i)).toBeInTheDocument();
    expect(screen.getByText(/do not include passwords, private keys/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/what would you like the review team/i), {
      target: { value: "Please review the restriction on my account." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit appeal" }));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith("/api/appeals", {
        targetType: "account",
        targetId: "synthetic-user",
        reason: "Please review the restriction on my account.",
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/appeal was submitted/i);
  });
});
