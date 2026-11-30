// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Item, VaultClient } from "@kinic/vault-client";
import type { Metadata } from "@kinic/vault-crypto/documents";
import { VaultDocuments } from "./documents";

vi.mock("@kinic/ui/editor", () => ({ MarkdownEditor: () => <div /> }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeClient(overrides: Partial<VaultClient> = {}) {
  let ticket = 0;
  const cleanups = new Set<() => void>();
  const download = vi.fn();
  const save = vi.fn(async (metadata: Metadata, _plain: Uint8Array) => ({
    object: new Uint8Array(16).fill(9),
    revision: 1n,
    deleted: false,
    manifest: new Uint8Array(),
    chunk_count: 1,
    total_size: 10n,
    created_at: 1n,
    metadata,
  }));
  const read = vi.fn();
  const client = {
    session: {
      capture: () => ticket,
      check: (g: number) => {
        if (g !== ticket) throw Error("Locked");
      },
      addLockCleanup: (fn: () => void) => {
        cleanups.add(fn);
        return () => cleanups.delete(fn);
      },
      download,
    },
    save,
    read,
    searchNotes: vi.fn(),
    hasPendingSave: false,
    ...overrides,
  } as unknown as VaultClient;
  return {
    client,
    save,
    read,
    download,
    lock: () => {
      ticket++;
      for (const fn of cleanups) fn();
    },
  };
}

describe("VaultDocuments password manager features", () => {
  it("filters by category and instant metadata fields (domain, username) without body reads", () => {
    const items: Item[] = [
      {
        metadata: {
          kind: "credential",
          title: "GitHub",
          username: "alice@dev.example",
          domains: ["github.com"],
          favorite: true,
        },
        revision: { object: new Uint8Array(16).fill(1), revision: 1n, deleted: false } as Item["revision"],
      },
      {
        metadata: {
          kind: "note",
          title: "Runbook",
        },
        revision: { object: new Uint8Array(16).fill(2), revision: 1n, deleted: false } as Item["revision"],
      },
    ];
    const { client } = makeClient();
    render(
      <VaultDocuments
        onCommitted={vi.fn()}
        client={client}
        items={items}
        disabled={false}
        writesDisabled={false}
        refresh={vi.fn(async () => {})}
        run={(f) => {
          void f();
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Search and filter documents" }));
    // Filter by Favorites
    fireEvent.click(screen.getByRole("button", { name: "Favorites" }));
    expect(screen.getByRole("button", { name: "GitHub" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Runbook" })).toBeNull();

    // Filter by Notes
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.queryByRole("button", { name: "GitHub" })).toBeNull();
    expect(screen.getByRole("button", { name: "Runbook" })).toBeTruthy();

    // Search by domain & username with All selected
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.change(screen.getByLabelText("Search this Vault locally"), {
      target: { value: "github.com" },
    });
    expect(screen.getByRole("button", { name: "GitHub" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Runbook" })).toBeNull();
    expect(client.searchNotes).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Search this Vault locally"), {
      target: { value: "alice@dev" },
    });
    expect(screen.getByRole("button", { name: "GitHub" })).toBeTruthy();
  });

  it("saves extended credential metadata and generates passwords", async () => {
    const { client, save } = makeClient();
    const refresh = vi.fn(async () => {});
    render(
      <VaultDocuments
        onCommitted={vi.fn()}
        client={client}
        items={[]}
        disabled={false}
        writesDisabled={false}
        refresh={refresh}
        run={(f) => {
          void f();
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Document type"), {
      target: { value: "credential" },
    });
    fireEvent.change(screen.getByLabelText("Document title"), {
      target: { value: "GitHub" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "alice@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Favorite" }));

    // Use password generator
    fireEvent.click(screen.getByRole("button", { name: "Generate password" }));
    fireEvent.click(screen.getByRole("button", { name: "Use password" }));
    const pwInput = screen.getByLabelText("Password") as HTMLInputElement;
    expect(pwInput.value.length).toBeGreaterThanOrEqual(12);

    fireEvent.change(screen.getByLabelText("URL (stored as text)"), {
      target: { value: "https://github.com/login" },
    });
    fireEvent.change(screen.getByLabelText("Additional URLs (one per line)"), {
      target: { value: "https://gist.github.com" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save document" }));

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    const [savedMetadata] = save.mock.calls[0];
    expect(savedMetadata).toEqual({
      kind: "credential",
      title: "GitHub",
      username: "alice@example.com",
      domains: ["github.com", "gist.github.com"],
      favorite: true,
    });
  });
});
