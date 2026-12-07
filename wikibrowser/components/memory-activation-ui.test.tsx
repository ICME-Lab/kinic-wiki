// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Identity } from "@icp-sdk/core/agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectAiCard } from "@/components/connect-ai-card";
import { MemoryOnboardingCard } from "@/components/memory-onboarding-card";
import { SourceCapturePanel } from "@/components/source-capture-panel";

const mocks = vi.hoisted(() => ({
  createSourceCaptureRequest: vi.fn(),
  listChildren: vi.fn(),
  moveNodeAuthenticated: vi.fn(),
  readNode: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  writeNodeAuthenticated: vi.fn()
}));

vi.mock("@/components/ui/toast", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess
  }
}));

vi.mock("@/lib/source-capture", () => ({
  createSourceCaptureRequest: mocks.createSourceCaptureRequest
}));

vi.mock("@/lib/vfs-client", () => ({
  listChildren: mocks.listChildren,
  moveNodeAuthenticated: mocks.moveNodeAuthenticated,
  readNode: mocks.readNode,
  writeNodeAuthenticated: mocks.writeNodeAuthenticated
}));

const FAKE_IDENTITY = {
  getPrincipal: () => ({ toText: () => "principal-test" })
} as unknown as Identity;

beforeEach(() => {
  mocks.createSourceCaptureRequest.mockReset();
  mocks.listChildren.mockReset().mockResolvedValue([]);
  mocks.moveNodeAuthenticated.mockReset().mockResolvedValue({});
  mocks.readNode.mockReset().mockResolvedValue(null);
  mocks.toastError.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.writeNodeAuthenticated.mockReset().mockResolvedValue({ created: true, node: { path: "/Memory/profile.md" } });
});

afterEach(() => {
  cleanup();
});

describe("ConnectAiCard", () => {
  it("switches AI client instructions and shows the private MCP URL", () => {
    render(<ConnectAiCard />);
    expect(screen.getByText("https://wiki-private-mcp.kinic.xyz/mcp")).toBeTruthy();
    expect(screen.getByText(/Claude Settings/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "ChatGPT" }));
    expect(screen.getByText(/ChatGPT Settings/)).toBeTruthy();
  });
});

describe("MemoryOnboardingCard", () => {
  it("offers one-click free memory creation when free grant is available", () => {
    const onQuick = vi.fn();
    const onCustom = vi.fn();
    render(
      <MemoryOnboardingCard
        creating={false}
        disabled={false}
        freeGrantAvailable
        onOpenCustomCreate={onCustom}
        onQuickCreateFreeMemory={onQuick}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Create My Memory \(Free\)/ }));
    expect(onQuick).toHaveBeenCalledTimes(1);
  });
});

describe("SourceCapturePanel memory activation flows", () => {
  it("auto-classifies a preference note and saves it to /Memory", async () => {
    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    const textarea = screen.getByLabelText(/Drop a URL, preference, note, or workflow/);
    fireEvent.change(textarea, { target: { value: "I prefer concise bullet points in Japanese." } });
    expect(screen.getByText(/Auto-sort: Preference & Context/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Save to Preference & Context/ }));
    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]?.path).toMatch(/^\/Memory\/.+\.md$/);
    expect(mocks.toastSuccess).toHaveBeenCalled();
  });

  it("saves a 3-line starter profile to /Memory/profile.md", async () => {
    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    fireEvent.change(screen.getByLabelText(/Your role/), { target: { value: "Founder" } });
    fireEvent.change(screen.getByLabelText(/Preferred tone/), { target: { value: "Direct and clear" } });
    fireEvent.click(screen.getByRole("button", { name: "Save 3-line profile" }));

    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]?.path).toBe("/Memory/profile.md");
  });

  it("generates a weekly digest and runs Curator cleanup", async () => {
    const oldNs = String(BigInt(Date.now() - 45 * 24 * 60 * 60 * 1000) * 1_000_000n);
    mocks.listChildren.mockImplementation(async (_canisterId: string, _dbId: string, path: string) => {
      if (path === "/Memory") {
        return [
          {
            path: "/Memory/old-note.md",
            name: "old-note.md",
            kind: "file",
            updatedAt: oldNs,
            etag: "e1",
            sizeBytes: "100",
            isVirtual: false,
            hasChildren: false
          }
        ];
      }
      return [];
    });

    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate Weekly Digest" }));
    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]?.path).toMatch(/^\/Knowledge\/digests\/weekly-\d{4}-\d{2}-\d{2}\.md$/);

    fireEvent.click(screen.getByRole("button", { name: "Scan memory health" }));
    await waitFor(() => expect(screen.getByText(/Stale notes \(1\)/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mocks.moveNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.moveNodeAuthenticated.mock.calls[0]?.[2]).toMatchObject({
      fromPath: "/Memory/old-note.md",
      toPath: "/Knowledge/archive/old-note.md"
    });
  });
});
