// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Item, VaultClient } from "@kinic/vault-client";
import type { Metadata } from "@kinic/vault-crypto/documents";
import { VaultDocuments } from "./documents";
import { PASSPHRASE_MIME, serializePassphrase } from "./passphrase";

afterEach(cleanup);

function makeClient() {
  const cleanups = new Set<() => void>();
  const read = vi.fn();
  const save = vi.fn();
  const client = {
    hasPendingSave: false,
    session: {
      capture: () => 1,
      check: () => {},
      addLockCleanup: (fn: () => void) => {
        cleanups.add(fn);
        return () => { cleanups.delete(fn); };
      },
      download: vi.fn(),
    },
    read,
    save,
    history: vi.fn(async () => ({ entries: [], next: [] })),
    delete: vi.fn(),
    purge: vi.fn(),
  } as unknown as VaultClient;
  return { client, read, save };
}

const TWELVE_WORDS = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";
const TWENTY_FOUR_WORDS = `${TWELVE_WORDS} mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray`;

describe("VaultDocuments passphrase support", () => {
  it("saves a 12-word passphrase, renders masked numbered grid, reveals words, and updates to 24 words", async () => {
    const { client, read, save } = makeClient();
    const saved: Array<{ metadata: Metadata; body: string }> = [];
    save.mockImplementation(async (metadata: Metadata, plain: Uint8Array) => {
      saved.push({ metadata, body: new TextDecoder().decode(plain) });
      return {
        object: new Uint8Array(16).fill(7),
        revision: BigInt(saved.length),
        deleted: false,
        manifest: new Uint8Array(),
        chunk_count: 1,
        total_size: BigInt(plain.length),
        created_at: 1n,
        metadata,
      };
    });
    read.mockImplementation(async () => ({
      metadata: saved[saved.length - 1].metadata,
      plaintext: new TextEncoder().encode(saved[saved.length - 1].body),
    }));

    const { rerender } = render(
      <VaultDocuments
        onCommitted={vi.fn()}
        client={client}
        items={[]}
        disabled={false}
        writesDisabled={false}
        refresh={async () => {}}
        run={(f) => { void f(); }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Document type"), { target: { value: "passphrase" } });
    fireEvent.change(screen.getByLabelText("Document title"), { target: { value: "Hardware Wallet" } });
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: TWELVE_WORDS } });
    expect(screen.getByText("12 words")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save document" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].metadata).toEqual({
      kind: "note",
      title: "Hardware Wallet",
      mime: PASSPHRASE_MIME,
    });

    // After save, returns to view mode with masked numbered grid
    const list = screen.getByRole("list", { name: "Passphrase words" });
    expect(list.querySelectorAll("li")).toHaveLength(12);
    expect(screen.queryByText("alpha")).toBeNull();

    // Reveal shows words
    fireEvent.click(screen.getByRole("button", { name: "Show passphrase" }));
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByText("lima")).toBeTruthy();

    // Edit via unified pencil -> check button to 24 words
    fireEvent.click(screen.getByRole("button", { name: "Edit passphrase" }));
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: TWENTY_FOUR_WORDS } });
    expect(screen.getByText("24 words")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save document" }));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(screen.getByRole("list", { name: "Passphrase words" }).querySelectorAll("li")).toHaveLength(24);
    expect(screen.queryByText("xray")).toBeNull();
    expect(screen.getByRole("button", { name: "Show passphrase" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy passphrase" })).toBeTruthy();

    // Filter by Passphrases category
    const item = {
      metadata: saved[1].metadata,
      revision: { object: new Uint8Array(16).fill(7), revision: 2n, deleted: false },
    } as Item;
    const noteItem = {
      metadata: { kind: "note", title: "Plain Note" } as Metadata,
      revision: { object: new Uint8Array(16).fill(8), revision: 1n, deleted: false },
    } as Item;
    read.mockResolvedValue({
      metadata: item.metadata,
      plaintext: new TextEncoder().encode(serializePassphrase({ phrase: TWENTY_FOUR_WORDS, notes: "" })),
    });
    rerender(
      <VaultDocuments
        onCommitted={vi.fn()}
        client={client}
        items={[item, noteItem]}
        disabled={false}
        writesDisabled={false}
        refresh={async () => {}}
        run={(f) => { void f(); }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search and filter documents" }));
    fireEvent.click(screen.getByRole("button", { name: "Passphrases" }));
    expect(screen.getByRole("button", { name: "Hardware Wallet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Plain Note" })).toBeNull();
  });
});
