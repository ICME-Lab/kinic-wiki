import type { Identity } from "@icp-sdk/core/agent";
import { describe, expect, it, vi } from "vitest";
import { KinicMutationError, listMarketListings, unwrapMutation } from "../src/vfs.js";

const mocks = vi.hoisted(() => ({ createActor: vi.fn() }));
vi.mock("@icp-sdk/core/agent", async (original) => ({
  ...(await original<typeof import("@icp-sdk/core/agent")>()),
  Actor: { createActor: mocks.createActor },
  HttpAgent: { createSync: () => ({}) }
}));

describe("structured node mutation errors", () => {
  it("decodes the Candid error without inspecting its message", () => {
    let thrown: unknown;
    try {
      unwrapMutation({
        Err: {
          code: { NotFound: null },
          message: "node does not exist: /Memory/expected_etag.md",
          failed_index: [2],
          conflict_path: []
        }
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(KinicMutationError);
    expect(thrown).toMatchObject({
      code: "not_found",
      failedIndex: 2,
      conflictPath: null,
      message: "node does not exist: /Memory/expected_etag.md"
    });
  });

  it("keeps the canister-provided conflict path", () => {
    expect(() =>
      unwrapMutation({
        Err: {
          code: { EtagConflict: null },
          message: "folder index changed",
          failed_index: [0],
          conflict_path: ["/Memory/topic/index.md"]
        }
      })
    ).toThrowError(expect.objectContaining({
      code: "etag_conflict",
      failedIndex: 0,
      conflictPath: "/Memory/topic/index.md"
    }));
  });
});

describe("Marketplace catalog pagination", () => {
  const env = { KINIC_WIKI_CANISTER_ID: "aaaaa-aa", KINIC_WIKI_IDENTITY: {} as Identity };
  const row = (id: string) => ({
    listing: { listing_id: id, database_id: `db-${id}`, price_e8s: 18_446_744_073_709_551_615n },
    database_metadata: { name: id, description: "", llm_summary: [], tags_json: "[]" }
  });

  it("loads each page with the maximum server-supported page size and preserves Nat64 prices", async () => {
    const market = vi.fn()
      .mockResolvedValueOnce({ Ok: { listings: [row("a")], next_cursor: ["a"] } })
      .mockResolvedValueOnce({ Ok: { listings: [row("b")], next_cursor: [] } });
    mocks.createActor.mockReturnValue({ market_list_listings: market });
    expect(await listMarketListings(env)).toMatchObject({ complete: true, listings: [
      { listingId: "a", databaseId: "db-a", priceE8s: "18446744073709551615" },
      { listingId: "b", databaseId: "db-b", priceE8s: "18446744073709551615" }
    ] });
    expect(market.mock.calls).toEqual([[[], 100], [["a"], 100]]);
  });

  it("preserves earlier rows and flags incomplete results on a stalled cursor or later page error", async () => {
    for (const laterPage of [
      { Ok: { listings: [], next_cursor: ["a"] } },
      { Err: "unavailable" }
    ]) {
      const market = vi.fn()
        .mockResolvedValueOnce({ Ok: { listings: [row("a")], next_cursor: ["a"] } })
        .mockResolvedValueOnce(laterPage);
      mocks.createActor.mockReturnValue({ market_list_listings: market });
      await expect(listMarketListings(env)).resolves.toMatchObject({ complete: false, listings: [{ listingId: "a" }] });
      expect(market).toHaveBeenCalledTimes(2);
    }
  });
});
