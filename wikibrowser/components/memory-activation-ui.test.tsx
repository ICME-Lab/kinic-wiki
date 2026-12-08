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
  mkdirNodeAuthenticated: vi.fn(),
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
  mkdirNodeAuthenticated: mocks.mkdirNodeAuthenticated,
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
  mocks.mkdirNodeAuthenticated.mockReset().mockResolvedValue({ created: true, path: "" });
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
    await waitFor(() => expect(screen.queryByText("Loading existing profile...")).toBeNull());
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
    expect(mocks.mkdirNodeAuthenticated).toHaveBeenCalledWith("aaaaa-aa", FAKE_IDENTITY, {
      databaseId: "db_1",
      path: "/Knowledge/digests"
    });
    expect(mocks.mkdirNodeAuthenticated).toHaveBeenCalledWith("aaaaa-aa", FAKE_IDENTITY, {
      databaseId: "db_1",
      path: "/Knowledge/archive"
    });
    expect(mocks.moveNodeAuthenticated.mock.calls[0]?.[2]).toMatchObject({
      fromPath: "/Memory/old-note.md",
      toPath: "/Knowledge/archive/memory-old-note.md"
    });
  });

  it("avoids silent overwrite on Inbox collision and creates parent folders for workflows", async () => {
    mocks.readNode.mockImplementation(async (_canisterId: string, _dbId: string, path: string) => {
      if (path === "/Skills/weekly-checklist/SKILL.md") {
        return { path, etag: "existing-etag", content: "old" };
      }
      return null;
    });

    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    const textarea = screen.getByLabelText(/Drop a URL, preference, note, or workflow/);
    fireEvent.change(textarea, { target: { value: "Weekly checklist\nStep 1: Review notes" } });
    fireEvent.click(screen.getByRole("button", { name: /Save to Reusable Workflow/ }));

    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.mkdirNodeAuthenticated).toHaveBeenCalledWith("aaaaa-aa", FAKE_IDENTITY, {
      databaseId: "db_1",
      path: "/Skills/weekly-checklist-2"
    });
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]).toMatchObject({
      path: "/Skills/weekly-checklist-2/SKILL.md",
      expectedEtag: null
    });
  });

  it("prefills existing starter profile when switching to Profile tab", async () => {
    mocks.readNode.mockResolvedValue({
      path: "/Memory/profile.md",
      etag: "etag-profile",
      content: "## Role & Background\n\nDesigner\n\n## Current Focus\n\nMobile UX\n\n## Preferred Style & Rules\n\nShort answers\n"
    });

    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    await waitFor(() => expect((screen.getByLabelText(/Your role/) as HTMLInputElement).value).toBe("Designer"));
    expect((screen.getByLabelText(/What you are working on/) as HTMLInputElement).value).toBe("Mobile UX");
    expect((screen.getByLabelText(/Preferred tone/) as HTMLInputElement).value).toBe("Short answers");
  });

  it("preserves unmanaged profile sections, metadataJson, and loaded etag on save", async () => {
    mocks.readNode.mockResolvedValue({
      path: "/Memory/profile.md",
      etag: "etag-original",
      metadataJson: JSON.stringify({ custom: true }),
      content: "## Role & Background\n\nDesigner\n\n## Custom Notes\n\nDo not delete me.\n"
    });
    mocks.writeNodeAuthenticated.mockResolvedValue({ created: false, node: { path: "/Memory/profile.md", etag: "etag-next" } });

    render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    await waitFor(() => expect((screen.getByLabelText(/Your role/) as HTMLInputElement).value).toBe("Designer"));
    fireEvent.change(screen.getByLabelText(/Your role/), { target: { value: "Lead Designer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save 3-line profile" }));

    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]).toMatchObject({
      path: "/Memory/profile.md",
      expectedEtag: "etag-original",
      metadataJson: JSON.stringify({ custom: true })
    });
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]?.content).toContain("Do not delete me.");
  });

  it("resets profile and curator state when switching principals", async () => {
    mocks.readNode.mockResolvedValueOnce({
      path: "/Memory/profile.md",
      etag: "etag-a",
      metadataJson: "{}",
      content: "## Role & Background\n\nUser A\n"
    });

    const rendered = render(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={FAKE_IDENTITY}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    await waitFor(() => expect((screen.getByLabelText(/Your role/) as HTMLInputElement).value).toBe("User A"));

    const secondIdentity = {
      getPrincipal: () => ({ toText: () => "principal-user-b" })
    } as unknown as Identity;
    mocks.readNode.mockResolvedValueOnce(null);

    rendered.rerender(
      <SourceCapturePanel
        canisterId="aaaaa-aa"
        databaseCyclesError={null}
        databaseId="db_1"
        readIdentity={secondIdentity}
      />
    );

    await waitFor(() => expect((screen.getByLabelText(/Your role/) as HTMLInputElement).value).toBe(""));
  });

  it("aborts digest generation on list failure and scans nested /Sources/web source nodes", async () => {
    mocks.listChildren.mockRejectedValueOnce(new Error("network down"));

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
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("network down"));
    expect(mocks.writeNodeAuthenticated).not.toHaveBeenCalled();

    const nowNs = String(BigInt(Date.now()) * 1_000_000n);
    mocks.listChildren.mockImplementation(async (_canisterId: string, _dbId: string, path: string) => {
      if (path === "/Sources") {
        return [{ path: "/Sources/web", name: "web", kind: "folder", updatedAt: nowNs, etag: "ef", sizeBytes: "0", isVirtual: false, hasChildren: true, isPublished: false }];
      }
      if (path === "/Sources/web") {
        return [{ path: "/Sources/web/clipped.md", name: "clipped.md", kind: "source", updatedAt: nowNs, etag: "es", sizeBytes: "50", isVirtual: false, hasChildren: false, isPublished: false }];
      }
      return [];
    });

    fireEvent.click(screen.getByRole("button", { name: "Generate Weekly Digest" }));
    await waitFor(() => expect(mocks.writeNodeAuthenticated).toHaveBeenCalledTimes(1));
    expect(mocks.writeNodeAuthenticated.mock.calls[0]?.[2]?.content).toContain("[[/Sources/web/clipped.md]]");
  });
});
