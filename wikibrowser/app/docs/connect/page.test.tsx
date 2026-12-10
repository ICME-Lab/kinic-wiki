// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConnectAiDocsPage from "./page";
import { formatLlmsTxt } from "@/lib/public-hub";

vi.mock("@/components/app-link", () => ({
  AppLink: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  )
}));

afterEach(() => {
  cleanup();
});

describe("ConnectAiDocsPage (/docs/connect)", () => {
  it("renders ChatGPT & Codex, Claude Code Private MCP, Public Hub MCP, and CLI links", () => {
    render(<ConnectAiDocsPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Connect Kinic Wiki to your AI" })).toBeTruthy();
    expect(screen.getByText("https://wiki-private-mcp.kinic.xyz/mcp")).toBeTruthy();
    expect(screen.getByText("https://wiki-mcp.kinic.xyz/hub/mcp")).toBeTruthy();
    expect(screen.getByText(/claude mcp add --transport http kinic-wiki https:\/\/wiki-private-mcp\.kinic\.xyz\/mcp/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /CLI Guide/ }).getAttribute("href")).toBe("/docs/cli");
    expect(screen.getByRole("button", { name: "Copy Claude Code (Private MCP) code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy Claude Code & Codex CLI (Public Hub) code" })).toBeTruthy();
  });

  it("exposes /docs/connect in llms.txt", () => {
    const llms = formatLlmsTxt([]);
    expect(llms).toContain("https://wiki.kinic.xyz/docs/connect");
  });
});
