/**
 * @jest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import { MaintenanceModeProvider } from "../MaintenanceModeProvider";

describe("MaintenanceModeProvider", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("announces maintenance when the backend status is enabled", async () => {
    jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ enabled: true })));

    render(
      <MaintenanceModeProvider>
        <button>Browse</button>
      </MaintenanceModeProvider>,
    );

    expect(
      await screen.findByText(/changes cannot be saved right now/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Browse" })).toBeInTheDocument();
  });

  it("shows a retryable notice when status cannot be fetched", async () => {
    jest.spyOn(global, "fetch").mockRejectedValue(new Error("offline"));

    render(
      <MaintenanceModeProvider>
        <button>Browse</button>
      </MaintenanceModeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/service status could not be checked/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
