// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvSecretsEditor, type EditableEnvEntry } from "./env-editor";
import { MAX_ENV_BYTES, parseEnvText, serializeEnvEntries } from "./env-secrets";
import { VaultReadOnly } from "./read-only";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function EnvEditorHarness({
  initial,
  onRegisterCleanup,
  onEntriesChange,
}: {
  initial: EditableEnvEntry[];
  onRegisterCleanup?: (wipe: () => void) => void;
  onEntriesChange?: (next: EditableEnvEntry[]) => void;
}) {
  const [entries, setEntries] = useState<EditableEnvEntry[]>(initial);
  let seq = 100;
  return (
    <EnvSecretsEditor
      entries={entries}
      readOnly={false}
      disabled={false}
      sensitiveCleanup={(wipe) => {
        onRegisterCleanup?.(wipe);
        return () => {};
      }}
      onChange={(next) => {
        setEntries(next);
        onEntriesChange?.(next);
      }}
      nextId={() => ++seq}
    />
  );
}

describe("EnvSecretsEditor", () => {
  it("masks values by default, toggles reveal, and wipes reveal/paste state on lock cleanup", () => {
    let cleanupCallback: (() => void) | undefined;
    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "OPENAI_API_KEY", value: "sk-secret-123" }]}
        onRegisterCleanup={(wipe) => {
          cleanupCallback = wipe;
        }}
      />,
    );

    const valueInput = screen.getByLabelText("Variable value 1") as HTMLInputElement;
    expect(valueInput.type).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Show OPENAI_API_KEY" }));
    expect(valueInput.type).toBe("text");

    fireEvent.click(screen.getByRole("button", { name: "Paste .env" }));
    const pasteBox = screen.getByLabelText(/Paste \.env lines/i) as HTMLTextAreaElement;
    fireEvent.change(pasteBox, { target: { value: "TEMP_SECRET=abc" } });
    expect(pasteBox.value).toBe("TEMP_SECRET=abc");

    act(() => {
      cleanupCallback?.();
    });

    expect((screen.getByLabelText("Variable value 1") as HTMLInputElement).type).toBe("password");
    expect(screen.queryByLabelText(/Paste \.env lines/i)).toBeNull();
  });

  it("imports and merges pasted .env lines with stats and copies serialized .env", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "OPENAI_API_KEY", value: "old-value" }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Paste .env" }));
    fireEvent.change(screen.getByLabelText(/Paste \.env lines/i), {
      target: {
        value: "# comment\nOPENAI_API_KEY=sk-new # updated\nexport DATABASE_URL=\"postgres://u:p@h/db\"\n",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import variables" }));

    expect(screen.getByText("Imported 2 variables (1 updated, 1 added).")).toBeTruthy();
    expect(screen.getByText("2 variables")).toBeTruthy();
    expect((screen.getByLabelText("Variable key 1") as HTMLInputElement).value).toBe("OPENAI_API_KEY");
    expect((screen.getByLabelText("Variable value 1") as HTMLInputElement).value).toBe("sk-new");
    expect((screen.getByLabelText("Variable key 2") as HTMLInputElement).value).toBe("DATABASE_URL");
    expect((screen.getByLabelText("Variable value 2") as HTMLInputElement).value).toBe("postgres://u:p@h/db");

    fireEvent.click(screen.getByRole("button", { name: "Copy as .env" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "OPENAI_API_KEY=sk-new\nDATABASE_URL=postgres://u:p@h/db",
      );
    });
  });

  it("focuses the new key input on Add variable and imports from a local .env file", async () => {
    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "EXISTING", value: "1" }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add variable" }));
    const key2 = screen.getByLabelText("Variable key 2") as HTMLInputElement;
    expect(document.activeElement).toBe(key2);

    const fileInput = screen.getByLabelText("Load .env file") as HTMLInputElement;
    const validFile = {
      size: 32,
      text: async () => "EXISTING=2\nNEW_VAR=hello",
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(screen.getByText("Imported 2 variables (1 updated, 1 added).")).toBeTruthy();
    });
    expect((screen.getByLabelText("Variable value 1") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Variable key 2") as HTMLInputElement).value).toBe("NEW_VAR");

    const oversizedFile = {
      size: MAX_ENV_BYTES + 1,
      text: async () => "TOO_BIG=1",
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });

    await waitFor(() => {
      expect(screen.getByText("Selected .env file exceeds the 256 KiB limit.")).toBeTruthy();
    });
  });

  it("ignores stale async file reads after unmount or lock and merges onto latest manual edits", async () => {
    const onChange = vi.fn();
    let resolveUnmount!: (value: string) => void;
    const { unmount } = render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "DOC_A", value: "1" }]}
        onEntriesChange={onChange}
      />,
    );
    const fileInput1 = screen.getByLabelText("Load .env file") as HTMLInputElement;
    fireEvent.change(fileInput1, {
      target: {
        files: [{ size: 16, text: () => new Promise<string>((r) => { resolveUnmount = r; }) }],
      },
    });
    unmount();
    await act(async () => {
      resolveUnmount("LEAKED=secret");
    });
    expect(onChange).not.toHaveBeenCalled();

    let lockCleanup: (() => void) | undefined;
    let resolveLock!: (value: string) => void;
    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "DOC_B", value: "1" }]}
        onRegisterCleanup={(wipe) => {
          lockCleanup = wipe;
        }}
        onEntriesChange={onChange}
      />,
    );
    const fileInput2 = screen.getByLabelText("Load .env file") as HTMLInputElement;
    fireEvent.change(fileInput2, {
      target: {
        files: [{ size: 16, text: () => new Promise<string>((r) => { resolveLock = r; }) }],
      },
    });
    act(() => {
      lockCleanup?.();
    });
    await act(async () => {
      resolveLock("AFTER_LOCK=secret");
    });
    expect(onChange).not.toHaveBeenCalled();

    let resolveMerge!: (value: string) => void;
    fireEvent.change(fileInput2, {
      target: {
        files: [{ size: 16, text: () => new Promise<string>((r) => { resolveMerge = r; }) }],
      },
    });
    fireEvent.change(screen.getByLabelText("Variable value 1"), {
      target: { value: "edited-while-loading" },
    });
    await act(async () => {
      resolveMerge("FROM_FILE=ok");
    });
    expect((screen.getByLabelText("Variable value 1") as HTMLInputElement).value).toBe(
      "edited-while-loading",
    );
    expect((screen.getByLabelText("Variable key 2") as HTMLInputElement).value).toBe("FROM_FILE");
  });

  it("preserves multiline values during import, reveal, edit, and round-trip serialization", () => {
    let latest: EditableEnvEntry[] = [];
    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "", value: "" }]}
        onEntriesChange={(next) => {
          latest = next;
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Paste .env" }));
    fireEvent.change(screen.getByLabelText(/Paste \.env lines/i), {
      target: { value: 'SSH_KEY="line1\nline2"' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import variables" }));

    const maskedInput = screen.getByLabelText("Variable value 1") as HTMLInputElement;
    expect(maskedInput.tagName).toBe("INPUT");
    expect(maskedInput.readOnly).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Show SSH_KEY" }));
    const textarea = screen.getByLabelText("Variable value 1") as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea.value).toBe("line1\nline2");

    fireEvent.change(textarea, { target: { value: "line1\nline2\nline3" } });
    const serialized = serializeEnvEntries(latest);
    expect(parseEnvText(serialized)).toEqual([{ key: "SSH_KEY", value: "line1\nline2\nline3" }]);
  });

  it("rejects unterminated quotes and oversized merged imports without modifying existing entries", () => {
    render(
      <EnvEditorHarness
        initial={[{ id: 1, key: "KEEP", value: "x".repeat(MAX_ENV_BYTES - 100) }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Paste .env" }));
    fireEvent.change(screen.getByLabelText(/Paste \.env lines/i), {
      target: { value: 'BROKEN="no closing quote' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import variables" }));
    expect(screen.getByText(/Unterminated double-quoted/i)).toBeTruthy();
    expect((screen.getByLabelText("Variable key 1") as HTMLInputElement).value).toBe("KEEP");

    fireEvent.change(screen.getByLabelText(/Paste \.env lines/i), {
      target: { value: `EXTRA=${"y".repeat(200)}` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import variables" }));
    expect(screen.getByText(/exceed the 256 KiB limit/i)).toBeTruthy();
    expect(screen.queryByLabelText("Variable key 2")).toBeNull();
  });
});

describe("VaultReadOnly env mode", () => {
  it("hides values by default, reveals on demand, and copies values", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <VaultReadOnly
        content={{
          kind: "env",
          entries: [
            { key: "API_TOKEN", value: "tok-123" },
            { key: "APP_URL", value: "https://example.com" },
          ],
        }}
      />,
    );

    expect(screen.queryByText("tok-123")).toBeNull();
    const showButtons = screen.getAllByRole("button", { name: "Show value" });
    fireEvent.click(showButtons[0]!);
    expect(screen.getByText("tok-123")).toBeTruthy();

    const copyButtons = screen.getAllByRole("button", { name: "Copy" });
    fireEvent.click(copyButtons[0]!);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("tok-123");
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy as .env" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("API_TOKEN=tok-123\nAPP_URL=https://example.com");
    });
  });

  it("renders an empty state when no variables are stored and a safe alert on parse errors", () => {
    render(<VaultReadOnly content={{ kind: "env", entries: [] }} />);
    expect(screen.getByText("No environment variables stored.")).toBeTruthy();

    cleanup();
    render(
      <VaultReadOnly
        content={{ kind: "env", entries: [], error: "Unterminated double-quoted value for SECRET." }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/could not be parsed safely/i);
    expect(screen.queryByText("No environment variables stored.")).toBeNull();
  });
});
