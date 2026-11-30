export type Variant = Record<string, null>;

type NodeKind = "file" | "folder" | "source";
type NodeEntryKind = NodeKind | "directory";
type DatabaseRole = "owner" | "writer" | "reader";

export type RawRecent = {
  path: string;
  kind: Variant;
  updated_at: bigint;
  etag: string;
};

export type RawNode = {
  path: string;
  kind: Variant;
  content: string;
  created_at: bigint;
  updated_at: bigint;
  etag: string;
  metadata_json: string;
};

export type RawChild = {
  path: string;
  name: string;
  kind: Variant;
  updated_at: [] | [bigint];
  etag: [] | [string];
  size_bytes: [] | [bigint];
  is_virtual: boolean;
  has_children: boolean;
};

export type RawDatabaseMetadata = {
  name: string;
  description: string;
  llm_summary: [] | [string];
  tags_json: string;
};

export type RawDatabaseMember = {
  database_id: string;
  principal: string;
  role: Variant;
  created_at_ms: bigint;
};

export type RawDatabaseSummary = {
  status: Variant;
  role: Variant;
  logical_size_bytes: bigint;
  database_id: string;
  name: string;
  metadata: [] | [RawDatabaseMetadata];
  cycles_balance: [] | [bigint];
  cycles_suspended_at_ms: [] | [bigint];
  deleted_at_ms: [] | [bigint];
};

export type RawNodeMutationError = {
  code: Variant;
  message: string;
  failed_index: [] | [number];
  conflict_path: [] | [string];
};

export type RawWriteNodeResult = {
  created: boolean;
  node: RawRecent;
};

export type RawWriteNodeItem = {
  path: string;
  kind: Variant;
  content: string;
  metadata_json: string;
  expected_etag: [] | [string];
};

export type RawWriteNodeRequest = RawWriteNodeItem & { database_id: string };

export function normalizeNode(raw: RawNode) {
  return {
    path: raw.path,
    kind: normalizeNodeKind(raw.kind),
    content: raw.content,
    createdAt: raw.created_at.toString(),
    updatedAt: raw.updated_at.toString(),
    etag: raw.etag,
    metadataJson: raw.metadata_json
  };
}

export function normalizeRecentNode(raw: RawRecent) {
  return {
    path: raw.path,
    kind: normalizeNodeKind(raw.kind),
    updatedAt: raw.updated_at.toString(),
    etag: raw.etag
  };
}

export function normalizeChild(raw: RawChild) {
  return {
    path: raw.path,
    name: raw.name,
    kind: normalizeEntryKind(raw.kind),
    updatedAt: raw.updated_at[0]?.toString() ?? null,
    etag: raw.etag[0] ?? null,
    sizeBytes: raw.size_bytes[0]?.toString() ?? null,
    isVirtual: raw.is_virtual,
    hasChildren: raw.has_children
  };
}

export function normalizeDatabaseMember(raw: RawDatabaseMember) {
  return {
    databaseId: raw.database_id,
    principal: raw.principal,
    role: normalizeDatabaseRole(raw.role),
    createdAtMs: raw.created_at_ms.toString()
  };
}

function normalizeNodeKind(kind: Variant): NodeKind {
  if ("Folder" in kind) return "folder";
  return "Source" in kind ? "source" : "file";
}

function normalizeEntryKind(kind: Variant): NodeEntryKind {
  if ("Folder" in kind) {
    return "folder";
  }
  if ("Directory" in kind) {
    return "directory";
  }
  return "Source" in kind ? "source" : "file";
}

function nodeKindVariant(kind: NodeKind): Variant {
  if (kind === "folder") return { Folder: null };
  if (kind === "source") return { Source: null };
  return { File: null };
}

export function encodeWriteNode(node: {
  path: string;
  kind: NodeKind;
  content: string;
  metadataJson: string;
  expectedEtag: string | null;
}): RawWriteNodeItem {
  return {
    path: node.path,
    kind: nodeKindVariant(node.kind),
    content: node.content,
    metadata_json: node.metadataJson,
    expected_etag: node.expectedEtag ? [node.expectedEtag] : []
  };
}

export function normalizeDatabaseMetadata(raw: RawDatabaseMetadata) {
  return {
    name: raw.name,
    description: raw.description,
    llmSummary: raw.llm_summary[0] ?? null,
    tagsJson: raw.tags_json
  };
}

export function normalizeDatabaseRole(role: Variant): DatabaseRole {
  if ("Owner" in role) {
    return "owner";
  }
  if ("Writer" in role) {
    return "writer";
  }
  return "reader";
}
