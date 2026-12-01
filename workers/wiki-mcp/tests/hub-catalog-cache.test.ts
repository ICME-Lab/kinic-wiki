import { afterEach, describe, expect, it, vi } from "vitest";
import { routeAndQueryHub } from "../src/hub-router.js";
import type { DatabaseSummary, MarketListingSummary, QueryContext, RuntimeEnv } from "../src/vfs.js";

const mocks = vi.hoisted(() => ({ databases: vi.fn(), listings: vi.fn(), context: vi.fn() }));
vi.mock("../src/vfs.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/vfs.js")>()),
  listDatabases: mocks.databases,
  listMarketListings: mocks.listings,
  queryContext: mocks.context
}));

const db = (databaseId: string, description = ""): DatabaseSummary => ({
  databaseId, name: "privacy", description, llmSummary: null, tagsJson: "[]", status: "active"
});
const marketRows = (...listings: MarketListingSummary[]) =>
  ({ listings, complete: true });
const context: QueryContext = {
  task: "privacy", namespace: "/Knowledge", nodes: [], truncated: false, graphLinks: [], evidence: [], searchHits: []
};
const env = (id: string, host?: string): RuntimeEnv => ({
  KINIC_WIKI_CANISTER_ID: id, ...(host ? { KINIC_WIKI_IC_HOST: host } : {})
});
const ask = (deployment: RuntimeEnv) => routeAndQueryHub(deployment, { question: "privacy" });

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("anonymous Hub catalog cache", () => {
  it("shares normalized host aliases, separates identities/hosts/canisters and expires exactly at TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    mocks.databases.mockImplementation(async (deployment: RuntimeEnv) => [
      db(deployment.KINIC_WIKI_IDENTITY ? "private" : `public-${deployment.KINIC_WIKI_CANISTER_ID?.trim()}`)
    ]);
    mocks.listings.mockResolvedValue(marketRows());
    mocks.context.mockResolvedValue(context);
    const key = env("ttl");
    const otherHost = env("ttl", "https://other.example");
    const otherCanister = env("another");
    const identity = { ...key, KINIC_WIKI_IDENTITY: {} as NonNullable<RuntimeEnv["KINIC_WIKI_IDENTITY"]> };
    expect((await ask(key)).selected_databases[0]?.database_id).toBe("public-ttl");
    await ask(env(" ttl ", " https://icp0.io "));
    await ask(otherHost);
    await ask(otherCanister);
    expect((await ask(identity)).selected_databases[0]?.database_id).toBe("private");
    await ask(identity);
    await ask(key);
    expect(mocks.databases).toHaveBeenCalledTimes(5);
    vi.setSystemTime(30_999);
    await ask(key);
    expect(mocks.databases).toHaveBeenCalledTimes(5);
    vi.setSystemTime(31_000);
    await ask(key);
    expect(mocks.databases).toHaveBeenCalledTimes(6);
  });

  it("retries upstream errors, partial failures, and fully empty snapshots", async () => {
    const key = env("recover");
    mocks.context.mockResolvedValue(context);
    mocks.databases.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]).mockResolvedValue([db("fresh")]);
    const offer = { ...db("locked"), listingId: "offer", priceE8s: "1" };
    mocks.listings.mockResolvedValueOnce(marketRows()).mockResolvedValueOnce(marketRows())
      .mockRejectedValueOnce(new Error("market offline"))
      .mockResolvedValueOnce({ listings: [offer], complete: false })
      .mockResolvedValue(marketRows(offer));
    await expect(ask(key)).rejects.toThrow("offline");
    expect((await ask(key)).reason).toBe("no_visible_databases");
    expect((await ask(key)).purchasable_listings).toEqual([]);
    expect((await ask(key)).purchasable_listings[0]?.listing_id).toBe("offer");
    expect((await ask(key)).purchasable_listings[0]?.listing_id).toBe("offer");
    expect((await ask(key)).matched).toBe(true);
    expect(mocks.databases).toHaveBeenCalledTimes(5);
    expect(mocks.listings).toHaveBeenCalledTimes(5);
  });

  it("keeps the newer snapshot when an older catalog request completes last", async () => {
    let resolve!: (value: DatabaseSummary[]) => void;
    const pending = new Promise<DatabaseSummary[]>((done) => { resolve = done; });
    const key = env("race");
    mocks.databases.mockReturnValueOnce(pending).mockResolvedValueOnce([db("newer")]);
    mocks.listings.mockResolvedValue(marketRows());
    mocks.context.mockResolvedValue(context);
    const earlier = ask(key);
    expect((await ask(key)).selected_databases[0]?.database_id).toBe("newer");
    resolve([db("earlier")]);
    expect((await earlier).selected_databases[0]?.database_id).toBe("earlier");
    expect((await ask(key)).selected_databases[0]?.database_id).toBe("newer");
    expect(mocks.databases).toHaveBeenCalledTimes(2);
  });

  it("evicts the oldest deployment and never keeps an oversized catalog", async () => {
    mocks.databases.mockImplementation(async (deployment: RuntimeEnv) => [
      db(deployment.KINIC_WIKI_CANISTER_ID!, deployment.KINIC_WIKI_CANISTER_ID === "oversized" ? "a".repeat(512_001) : "")
    ]);
    mocks.listings.mockResolvedValue(marketRows());
    mocks.context.mockResolvedValue(context);
    for (let i = 0; i < 9; i++) await ask(env(`cache-${i}`));
    await ask(env("cache-8"));
    expect(mocks.databases).toHaveBeenCalledTimes(9);
    await ask(env("cache-0"));
    const oversized = env("oversized");
    await ask(oversized);
    await ask(oversized);
    expect(mocks.databases).toHaveBeenCalledTimes(12);
  });
});
