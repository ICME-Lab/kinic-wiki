// Where: skill-registry-web/lib/vfs-client.ts
// What: Minimal browser-side VFS client for the Skill Registry dashboard.
// Why: The web UI reads and writes Skill Registry records without importing the public browser app.

import { Actor, HttpAgent, type Identity } from "@icp-sdk/core/agent";
import { Principal } from "@icp-sdk/core/principal";
import { isLocalReplicaHost } from "@kinic/vfs-client-core";
import {
  encodeWriteNode, normalizeChild, normalizeDatabaseMember, normalizeDatabaseMetadata, normalizeDatabaseRole,
  normalizeNode, normalizeRecentNode, type RawChild, type RawDatabaseMember, type RawDatabaseMetadata,
  type RawDatabaseSummary, type RawNode, type RawNodeMutationError, type RawWriteNodeRequest,
  type RawWriteNodeResult, type Variant
} from "@kinic/vfs-client-core/candid-codecs";
import { classifyApiError, invalidCanisterIdError } from "@/lib/api-errors";
import { sortChildNodes } from "@/lib/child-sort";
import { normalizeSearchHit, type RawSearchHit } from "@/lib/search-normalizer";
import { idlFactory } from "@kinic/vfs-candid";
import type { ChildNode, DatabaseMember, DatabaseStatus, DatabaseSummary, WikiNode, WriteNodeRequest, WriteNodeResult, MkdirNodeRequest, MkdirNodeResult } from "@/lib/types";
import { ApiError } from "@/lib/wiki-helpers";


type VfsActor = {
  list_children: (request: { database_id: string; path: string }) => Promise<{ Ok: RawChild[] } | { Err: string }>;
  list_databases: () => Promise<{ Ok: RawDatabaseSummary[] } | { Err: string }>;
  list_database_members: (databaseId: string) => Promise<{ Ok: RawDatabaseMember[] } | { Err: string }>;
  mkdir_node: (request: { database_id: string; path: string }) => Promise<{ Ok: MkdirNodeResult } | { Err: RawNodeMutationError }>;
  read_node: (databaseId: string, path: string) => Promise<{ Ok: [] | [RawNode] } | { Err: string }>;
  search_nodes: (request: { database_id: string; query_text: string; prefix: [] | [string]; top_k: number; preview_mode: [] | [Variant] }) => Promise<{ Ok: RawSearchHit[] } | { Err: string }>;
  write_node: (request: RawWriteNodeRequest) => Promise<{ Ok: RawWriteNodeResult } | { Err: RawNodeMutationError }>;
};

const DEFAULT_WIKI_IC_HOST = "https://icp0.io";
const actorCache = new Map<string, Promise<VfsActor>>();

function wikiIcHost(): string {
  const viteHost = import.meta.env?.VITE_WIKI_IC_HOST;
  if (viteHost) return viteHost;
  return typeof process !== "undefined" ? process.env.VITE_WIKI_IC_HOST ?? DEFAULT_WIKI_IC_HOST : DEFAULT_WIKI_IC_HOST;
}

export function validateCanisterId(canisterId: string): Principal | string {
  try {
    return Principal.fromText(canisterId);
  } catch (error) {
    return error instanceof Error ? error.message : "invalid canister id";
  }
}

export async function readNode(canisterId: string, databaseId: string, path: string, identity?: Identity): Promise<WikiNode | null> {
  return callVfs(async () => {
    const result = await (await createReadActor(canisterId, identity)).read_node(databaseId, path);
    if ("Err" in result) throwCanisterError(result.Err);
    return result.Ok[0] ? normalizeNode(result.Ok[0]) : null;
  });
}

export async function listChildren(canisterId: string, databaseId: string, path: string, identity?: Identity): Promise<ChildNode[]> {
  return callVfs(async () => {
    const result = await (await createReadActor(canisterId, identity)).list_children({ database_id: databaseId, path });
    if ("Err" in result) throwCanisterError(result.Err);
    return sortChildNodes(result.Ok.map(normalizeChild));
  });
}

export async function searchNodes(canisterId: string, databaseId: string, queryText: string, limit: number, prefix: string | null, identity?: Identity) {
  return callVfs(async () => {
    const result = await (await createReadActor(canisterId, identity)).search_nodes({
      database_id: databaseId,
      query_text: queryText,
      prefix: prefix ? [prefix] : [],
      top_k: limit,
      preview_mode: [{ ContentStart: null }]
    });
    if ("Err" in result) throwCanisterError(result.Err);
    return result.Ok.map(normalizeSearchHit);
  });
}

export async function listDatabasesAuthenticated(canisterId: string, identity: Identity): Promise<DatabaseSummary[]> {
  return callVfs(async () => {
    const result = await (await createAuthenticatedActor(canisterId, identity)).list_databases();
    if ("Err" in result) throw new Error(result.Err);
    return result.Ok.map(normalizeDatabaseSummary);
  });
}

export async function listDatabaseMembersAuthenticated(canisterId: string, identity: Identity, databaseId: string): Promise<DatabaseMember[]> {
  return callVfs(async () => {
    const result = await (await createAuthenticatedActor(canisterId, identity)).list_database_members(databaseId);
    if ("Err" in result) throw new Error(result.Err);
    return result.Ok.map(normalizeDatabaseMember);
  });
}

export async function listDatabaseMembersPublic(canisterId: string, databaseId: string): Promise<DatabaseMember[]> {
  return callVfs(async () => {
    const result = await (await createVfsActor(canisterId)).list_database_members(databaseId);
    if ("Err" in result) throw new Error(result.Err);
    return result.Ok.map(normalizeDatabaseMember);
  });
}

export async function writeNodeAuthenticated(canisterId: string, identity: Identity, request: WriteNodeRequest): Promise<WriteNodeResult> {
  return callVfs(async () => {
    const result = await (await createAuthenticatedActor(canisterId, identity)).write_node({
      database_id: request.databaseId,
      ...encodeWriteNode(request)
    });
    if ("Err" in result) throwCanisterError(result.Err.message);
    return { created: result.Ok.created, node: normalizeRecentNode(result.Ok.node) };
  });
}

export async function mkdirNodeAuthenticated(canisterId: string, identity: Identity, request: MkdirNodeRequest): Promise<MkdirNodeResult> {
  return callVfs(async () => {
    const result = await (await createAuthenticatedActor(canisterId, identity)).mkdir_node({ database_id: request.databaseId, path: request.path });
    if ("Err" in result) throwCanisterError(result.Err.message);
    return result.Ok;
  });
}

async function createVfsActor(canisterId: string): Promise<VfsActor> {
  const principal = principalOrThrow(canisterId);
  const host = wikiIcHost();
  const cacheKey = `${host}\n${canisterId}`;
  const cached = actorCache.get(cacheKey);
  if (cached) return cached;
  const actor = createActor(principal, host);
  actorCache.set(cacheKey, actor);
  return actor;
}

async function createAuthenticatedActor(canisterId: string, identity: Identity): Promise<VfsActor> {
  const principal = principalOrThrow(canisterId);
  const host = wikiIcHost();
  const agent = HttpAgent.createSync({ host, identity });
  if (isLocalReplicaHost(host)) await agent.fetchRootKey();
  return Actor.createActor<VfsActor>((idl) => idlFactory(idl), { agent, canisterId: principal });
}

async function createReadActor(canisterId: string, identity?: Identity): Promise<VfsActor> {
  return identity ? createAuthenticatedActor(canisterId, identity) : createVfsActor(canisterId);
}

async function createActor(principal: Principal, host: string): Promise<VfsActor> {
  const agent = HttpAgent.createSync({ host });
  if (isLocalReplicaHost(host)) await agent.fetchRootKey();
  return Actor.createActor<VfsActor>((idl) => idlFactory(idl), { agent, canisterId: principal });
}

async function callVfs<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const host = wikiIcHost();
    const publicError = classifyApiError(error, host);
    throw new ApiError(publicError.error, 502, publicError.hint, publicError.code);
  }
}

function principalOrThrow(canisterId: string): Principal {
  const principal = validateCanisterId(canisterId);
  if (typeof principal !== "string") return principal;
  const error = invalidCanisterIdError(principal);
  throw new ApiError(error.error, 400, error.hint, error.code);
}

function throwCanisterError(message: string): never {
  throw new ApiError(message, 400);
}

function normalizeDatabaseSummary(raw: RawDatabaseSummary): DatabaseSummary {
  const metadata = normalizeDatabaseMetadata(requiredDatabaseMetadata(raw.metadata));
  return {
    databaseId: raw.database_id,
    metadata,
    name: raw.name,
    role: normalizeDatabaseRole(raw.role),
    status: normalizeDatabaseStatus(raw.status),
    logicalSizeBytes: raw.logical_size_bytes.toString(),
    cyclesBalance: raw.cycles_balance[0]?.toString() ?? null,
    cyclesSuspendedAtMs: raw.cycles_suspended_at_ms[0]?.toString() ?? null,
    deletedAtMs: raw.deleted_at_ms[0]?.toString() ?? null,
  };
}

function requiredDatabaseMetadata(raw: [] | [RawDatabaseMetadata]): RawDatabaseMetadata {
  const metadata = raw[0];
  if (!metadata) throw new ApiError("Database metadata is required", 502);
  return metadata;
}

function normalizeDatabaseStatus(status: Variant): DatabaseStatus {
  if ("Active" in status) return "active";
  if ("Pending" in status) return "pending";
  if ("Deleted" in status) return "deleted";
  throw new ApiError(`Unknown database status variant: ${Object.keys(status).join(",")}`, 502);
}
