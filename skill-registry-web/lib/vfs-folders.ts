import type { Identity } from "@icp-sdk/core/agent";
import { ensureParentFoldersWith } from "@kinic/vfs-client-core/vfs-folders";
import { mkdirNodeAuthenticated } from "@/lib/vfs-client";

export function ensureParentFoldersAuthenticated(canisterId: string, databaseId: string, identity: Identity, path: string): Promise<void> {
  return ensureParentFoldersWith(mkdirNodeAuthenticated, canisterId, databaseId, identity, path);
}
