// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvSecretsEditor, type EditableEnvEntry } from "./env-editor";
import { VaultReadOnly } from "./read-only";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function EnvEditorHarness({
  initial,
  onRegisterCleanup,
}: {
  initial: EditableEnvEntry[];
  onRegisterCleanup?: (wipe: () => void) => void;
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
      onChange={setEntries}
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

  it("imports and merges pasted .env lines and copies serialized .env", async () => {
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
        value: "# comment\nOPENAI_API_KEY=sk-new\nexport DATABASE_URL=\"postgres://u:p@h/db\"\n",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import variables" }));

    expect(screen.getByText("Imported 2 variables.")).toBeTruthy();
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
});
