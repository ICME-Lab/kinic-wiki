// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectToAiPanel } from "@/components/connect-to-ai-panel";
import { TryHubSandbox } from "@/components/try-hub-sandbox";
import type { DatabaseSummary, MarketListingView, QueryContext } from "@/lib/types";
import { ExploreClient, mergeExploreDatasets } from "./explore-client";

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function makeDatabase(databaseId: string, name: string): DatabaseSummary {
  return {
    databaseId, name, metadata: { name, description: "", tagsJson: "[]", llmSummary: null },
    role: "reader", status: "active", logicalSizeBytes: "0", cyclesBalance: "0",
    cyclesSuspendedAtMs: null, deletedAtMs: null
  };
}

function makeListing(databaseId: string, listingId: string, priceE8s: string, name: string): MarketListingView {
  return {
    listing: {
      databaseId, listingId, priceE8s, sellerPrincipal: "seller", payoutPrincipal: "seller",
      status: "Active", revision: "1", purchaseCount: "0", reportCount: "0", createdAtMs: "1", updatedAtMs: "1"
    },
    databaseMetadata: makeDatabase(databaseId, name).metadata
  };
}

it("merges each dataset once, preserves visibility when adding data and is invariant to row order", () => {
  let seed = 90210;
  const rng = (size: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % size;
  const shuffled = <T,>(values: T[]) => {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
      const j = rng(i + 1);
      [result[i], result[j]] = [result[j]!, result[i]!];
    }
    return result;
  };
  for (let run = 0; run < 100; run++) {
    const ids = ["a", "b", "c", "d", "e", "__proto__", "constructor"];
    const publicRows = Array.from({ length: 5 }, (_, i) => makeDatabase(ids[rng(ids.length)]!, i % 2 ? "Same" : "Alternate"));
    const market = Array.from({ length: 8 }, (_, i) =>
      makeListing(ids[rng(ids.length)]!, `listing-${i}`, ["9", "10", "9", "18446744073709551615", "bad"][rng(5)]!, "Same")
    );
    const merged = mergeExploreDatasets(publicRows, market);
    const expected = new Set([...publicRows.map((row) => row.databaseId), ...market.map((entry) => entry.listing.databaseId)]);
    expect(merged).toHaveLength(expected.size);
    expect(new Set(merged.map((entry) => entry.databaseId))).toEqual(expected);
    expect(mergeExploreDatasets(shuffled(publicRows), shuffled(market))).toEqual(merged);
    const extended = mergeExploreDatasets([...publicRows, makeDatabase("new", "Same")], [...market, makeListing("new-paid", "new-offer", "1", "Same")]);
    for (const item of merged) {
      expect(extended.find((entry) => entry.databaseId === item.databaseId)).toEqual(item);
    }
    for (const row of publicRows) expect(merged.find((item) => item.databaseId === row.databaseId)?.isPublicFree).toBe(true);
  }
});

it("follows Marketplace pagination and discards public and market data from an older canister request", async () => {
  const oldPublic = deferred<DatabaseSummary[]>();
  const oldMarket = deferred<{ listings: MarketListingView[]; nextCursor: string | null }>();
  mocks.listPublic.mockImplementation((id) => id === "old" ? oldPublic.promise : Promise.resolve([makeDatabase("current", "Current Wiki")]));
  mocks.listMarket.mockImplementation((id, cursor) => {
    if (id === "old") return oldMarket.promise;
    return Promise.resolve(cursor === null
      ? { listings: [], nextCursor: "cursor-1" }
      : { listings: [makeListing("paid", "listing", "1", "Second Page")], nextCursor: null });
  });
  const { rerender } = render(<ExploreClient canisterId="old" />);
  rerender(<ExploreClient canisterId="new" />);
  await screen.findByRole("heading", { name: "Second Page" });
  expect(screen.getByRole("heading", { name: "Current Wiki" })).toBeTruthy();
  await act(async () => {
    oldPublic.resolve([makeDatabase("stale", "Stale Wiki")]);
    oldMarket.resolve({ listings: [], nextCursor: "stale-cursor" });
  });
  expect(mocks.listMarket).not.toHaveBeenCalledWith("old", "stale-cursor", expect.any(Number));
  expect(screen.queryByRole("heading", { name: "Stale Wiki" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Current Wiki" })).toBeTruthy();
});

function resultFor(path: string): QueryContext {
  return {
    task: path, namespace: "/Knowledge", truncated: false, graphLinks: [], evidence: [], searchHits: [],
    nodes: [{
      node: { path, kind: "file", content: path, createdAt: "0", updatedAt: "0", etag: "etag", metadataJson: "{}" },
      incomingLinks: [], outgoingLinks: []
    }]
  };
}

it.each([[false, false], [true, false], [false, true], [true, true]])(
  "keeps latest sandbox state (earlier request fails=%s, completes first=%s)",
  async (oldFails, oldFirst) => {
    const older = deferred<QueryContext>();
    const newer = deferred<QueryContext>();
    mocks.queryContext.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    render(<TryHubSandbox canisterId="aaaaa-aa" databaseId="privacy" datasetName="Privacy" domain="privacy" />);
    fireEvent.click(screen.getByRole("button", { name: "EU GDPR breach notification deadline" }));
    fireEvent.click(screen.getByRole("button", { name: "Consent requirements comparison" }));
    expect(mocks.queryContext).toHaveBeenCalledTimes(2);
    const finishOlder = () => act(async () => {
      if (oldFails) older.reject(new Error("Stale failure"));
      else older.resolve(resultFor("/Knowledge/old.md"));
    });
    if (oldFirst) {
      await finishOlder();
      expect(screen.getByRole("button", { name: "Searching..." })).toBeTruthy();
    }
    await act(async () => { newer.resolve(resultFor("/Knowledge/new.md")); });
    if (!oldFirst) await finishOlder();
    expect(screen.queryByText("Stale failure")).toBeNull();
    expect(screen.queryByRole("link", { name: "/Knowledge/old.md" })).toBeNull();
    expect(screen.getByRole("link", { name: "/Knowledge/new.md" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test Query" })).toBeTruthy();
  }
);

it("shows clipboard feedback only for the latest client setup", async () => {
  const first = deferred<void>();
  const second = deferred<void>();
  const writeText = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    render(<ConnectToAiPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Copy setup" }));
    fireEvent.click(screen.getByRole("tab", { name: "Codex CLI" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy setup" }));
    await act(async () => { second.resolve(); });
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    await act(async () => { first.reject(new Error("earlier copy")); });
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(screen.queryByText(/Copy failed/)).toBeNull();
  } finally {
    if (previous) Object.defineProperty(navigator, "clipboard", previous);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
