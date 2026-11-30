export type MkdirNodeFn<TIdentity> = (
  canisterId: string,
  identity: TIdentity,
  input: { databaseId: string; path: string }
) => Promise<unknown>;

export async function ensureParentFoldersWith<TIdentity>(
  mkdirNode: MkdirNodeFn<TIdentity>,
  canisterId: string,
  databaseId: string,
  identity: TIdentity,
  path: string
): Promise<void> {
  const segments = path.split("/").filter(Boolean);
  let current = "";
  for (const segment of segments.slice(0, -1)) {
    current = `${current}/${segment}`;
    await mkdirNode(canisterId, identity, { databaseId, path: current });
  }
}
