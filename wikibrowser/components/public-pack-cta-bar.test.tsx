// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicPackCtaBar } from "./public-pack-cta-bar";
import { clearPendingHubClip, readPendingHubClip } from "@/lib/public-hub";

const pushMock = vi.fn();

vi.mock("@/lib/app-router", () => ({
  useAppNavigate: () => ({
    push: pushMock,
    replace: vi.fn(),
    back: vi.fn()
  })
}));

afterEach(() => {
  cleanup();
  clearPendingHubClip();
  pushMock.mockReset();
});

describe("PublicPackCtaBar", () => {
  it("clips the current Knowledge file and navigates to /dashboard on Save to My Memory", () => {
    render(
      <PublicPackCtaBar
        canisterId="canister_1"
        databaseId="db_2twvhhibmnzj"
        databaseName="EU Law"
        nodeKind="file"
        nodePath="/Knowledge/eu-cra.md"
        nodeContent="# EU CRA\n24-hour vulnerability reporting starts Sep 2026."
      />
    );

    expect(screen.getByText("EU Digital Regulation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save to My Memory" }));

    const pending = readPendingHubClip();
    expect(pending?.databaseId).toBe("db_2twvhhibmnzj");
    expect(pending?.nodePath).toBe("/Knowledge/eu-cra.md");
    expect(pending?.excerpt).toContain("24-hour vulnerability reporting");
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
  });

  it("shows Start My Memory without saving a clip when viewing a folder", () => {
    render(
      <PublicPackCtaBar
        canisterId="canister_1"
        databaseId="db_2twvhhibmnzj"
        databaseName="EU Law"
        nodeKind="folder"
        nodePath="/Knowledge"
        nodeContent={null}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Create Free Memory" }));
    expect(readPendingHubClip()).toBeNull();
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
  });
});
