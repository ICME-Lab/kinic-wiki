// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExploreClient } from "./explore-client";

const mocks = vi.hoisted(() => ({
  listPublic: vi.fn(),
  listMarket: vi.fn(),
  queryContext: vi.fn()
}));

vi.mock("@/lib/vfs-client", () => ({
  listDatabasesPublic: mocks.listPublic,
  marketListListings: mocks.listMarket,
  queryContext: mocks.queryContext
}));

vi.mock("@/components/app-link", () => ({
  AppLink: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a>
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ExploreClient", () => {
  it("merges free public and paid marketplace datasets, filters by pricing/domain, and runs browser sandbox queries", async () => {
    mocks.listPublic.mockResolvedValue([
      {
        databaseId: "db_privacy",
        name: "Global Privacy & Data Law Pack",
        metadata: {
          name: "Global Privacy & Data Law Pack",
          description: "JP APPI and EU GDPR compliance rules.",
          llmSummary: "When to use: GDPR and APPI questions.",
          tagsJson: JSON.stringify([
            "hub:dataset",
            "domain:privacy",
            "source:github:cool-japan/legalis",
            "synced:2026-12-01",
            "GDPR"
          ])
        },
        role: "reader",
        status: "Active",
        logicalSizeBytes: "1024",
        cyclesBalance: "0",
        cyclesSuspendedAtMs: null,
        deletedAtMs: null
      }
    ]);

    mocks.listMarket.mockResolvedValue({
      listings: [
        {
          listing: {
            listingId: "listing_pro_sec",
            sellerPrincipal: "seller-1",
            payoutPrincipal: "seller-1",
            databaseId: "db_sec_paid",
            priceE8s: "150000000",
            status: "Active",
            revision: "1",
            purchaseCount: "4",
            reportCount: "0",
            createdAtMs: "1",
            updatedAtMs: "1"
          },
          databaseMetadata: {
            name: "Enterprise Security Audit Pack",
            description: "Paid OWASP & smart contract audit playbooks.",
            llmSummary: null,
            tagsJson: JSON.stringify(["hub:dataset", "domain:security", "synced:2026-12-01"])
          }
        }
      ],
      nextCursor: null
    });

    mocks.queryContext.mockResolvedValue({
      task: "EU GDPR breach notification deadline",
      namespace: "/Knowledge",
      truncated: false,
      nodes: [
        {
          node: {
            path: "/Knowledge/eu/gdpr-breach/rules.md",
            kind: "file",
            content: "Article 33 requires notification within 72 hours.",
            createdAt: "0",
            updatedAt: "0",
            etag: "etag-1",
            metadataJson: "{}"
          },
          incomingLinks: [],
          outgoingLinks: []
        }
      ],
      graphLinks: [],
      evidence: [
        {
          nodePath: "/Knowledge/eu/gdpr-breach/rules.md",
          refs: [
            {
              sourcePath: "/Sources/eur-lex-gdpr.md",
              linkText: "EUR-Lex GDPR",
              rawHref: "/Sources/eur-lex-gdpr.md",
              viaPath: "/Knowledge/eu/gdpr-breach/rules.md",
              sourceContentHash: null,
              sourceUpdatedAt: null,
              sourceEtag: null
            }
          ]
        }
      ],
      searchHits: []
    });

    render(<ExploreClient canisterId="aaaaa-aa" />);

    await screen.findByRole("heading", { name: "Global Privacy & Data Law Pack" });
    expect(screen.getByRole("heading", { name: "Enterprise Security Audit Pack" })).toBeTruthy();

    // Filter to Paid only
    fireEvent.click(screen.getByRole("button", { name: "Paid (Marketplace)" }));
    expect(screen.queryByRole("heading", { name: "Global Privacy & Data Law Pack" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Enterprise Security Audit Pack" })).toBeTruthy();

    // Back to Free only and test the live browser sandbox
    fireEvent.click(screen.getByRole("button", { name: "Free (Public)" }));
    await screen.findByRole("heading", { name: "Global Privacy & Data Law Pack" });
    fireEvent.click(screen.getByRole("button", { name: "Try in browser" }));
    fireEvent.click(screen.getByRole("button", { name: "Test Query" }));

    await waitFor(() => {
      expect(mocks.queryContext).toHaveBeenCalledWith(
        "aaaaa-aa",
        "db_privacy",
        "EU GDPR breach notification deadline",
        3000,
        undefined,
        "/Knowledge",
        true
      );
    });
    await screen.findByText(/Article 33 requires notification within 72 hours\./);
    expect(screen.getByText("EUR-Lex GDPR")).toBeTruthy();
  });
});
