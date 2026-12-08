import { readFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VAULT_PATH_RE = /^(?:package\.json$|pnpm-(?:lock|workspace)\.yaml$|\.npmrc$|tools\/candid\/|patches\/|scripts\/cloudflare\/|crates\/(?:vault_|vfs_|wiki_|kinic_sqlite_compat\/|kinic_cycle_grants\/|credit_bridge_types\/)|crates\/vfs_canister\/vfs\.did$|packages\/|(?:vaultbrowser|wikibrowser)\/|scripts\/.*vault.*|pocketic-tests\/|Cargo\.(?:toml|lock)$|rust-toolchain\.toml$|\.github\/workflows\/ci\.yml$)/;

// Wikibrowser paths that are strictly isolated from Vault cross-origin auth,
// credit bridge, shared payments, and Vault embed acceptance tests.
// Changes limited to these paths still trigger vault-fast-check (boundary graph)
// via selectsVault, while skipping the heavy Wasm + browser acceptance jobs.
const WIKI_ONLY_NON_VAULT_ACCEPTANCE_RE = /^wikibrowser\/(?:app\/(?:page\.tsx|home-ui\.tsx|sitemap(?:\.test)?\.ts|docs\/|skills\/|marketplace\/|legal\/|privacy-policy\/|terms\/|ios\/)|components\/public-hub-[^/]+$|lib\/(?:public-hub|public-seo-)[^/]+$|src\/routes\/(?:llms\[\.\]txt\.ts|sitemap\[\.\]xml\.ts|docs(?:\.|\/)|ios(?:\.|\/)|privacy-policy(?:\.|\/)|terms(?:\.|\/)|skills(?:\.|\/))|e2e\/|scripts\/check-[^/]+$|.*\.test\.(?:ts|tsx|js|mjs)$)/;

export function selectsVault(paths) {
  return paths.some(p => VAULT_PATH_RE.test(p));
}

export function selectsVaultAcceptance(paths) {
  return paths.some(p => VAULT_PATH_RE.test(p) && !WIKI_ONLY_NON_VAULT_ACCEPTANCE_RE.test(p));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lines = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const selected = selectsVault(lines);
  const acceptance = selectsVaultAcceptance(lines);
  appendFileSync(process.env.GITHUB_OUTPUT, `vault=${selected}\nvault_acceptance=${acceptance}\n`);
}
