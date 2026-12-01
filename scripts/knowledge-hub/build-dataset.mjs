#!/usr/bin/env node
// Where: scripts/knowledge-hub/build-dataset.mjs
// What: Builds, validates, and emits CLI upload scripts for Kinic Wiki Knowledge Hub dataset bundles.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CATALOG_PATH = join(HERE, "catalog.json");

export function loadCatalog(catalogPath = DEFAULT_CATALOG_PATH) {
  const parsed = JSON.parse(readFileSync(catalogPath, "utf8"));
  if (!Array.isArray(parsed?.datasets)) throw new Error(`Invalid catalog at ${catalogPath}`);
  return parsed;
}

export function buildDatabaseMetadata(ds, syncedDate) {
  const tags = [
    "hub:dataset",
    `domain:${ds.domain}`,
    ...(ds.jurisdictions ?? []).map((j) => `jurisdiction:${j}`),
    `source:${ds.source}`,
    `synced:${syncedDate}`,
    `cadence:${ds.cadence ?? "weekly"}`,
    ...(ds.plain_tags ?? [])
  ];
  return {
    slug: ds.slug,
    track: ds.track ?? "showcase",
    name: ds.name,
    description: ds.description,
    llm_summary: `Summary: ${ds.description}\nWhen to use: ${ds.when_to_use}\nWhen not to use: ${ds.when_not_to_use}`,
    tags,
    tags_json: JSON.stringify(tags),
    synced_at: syncedDate
  };
}

export function buildDatasetBundle(ds, { syncedDate = new Date().toISOString().slice(0, 10) } = {}) {
  const metadata = buildDatabaseMetadata(ds, syncedDate);
  const files = new Map();
  const sources = (ds.upstream_sources ?? []).map((s) => ({ ...s, path: `/Sources/${s.id}.md` }));
  const citations = sources.map((s) => `- [${s.title}](${s.path}) (${s.url})`).join("\n") || "- (none)";

  for (const s of sources) {
    files.set(s.path, `# ${s.title}\n\n- **URL**: ${s.url}\n- **License**: ${s.license ?? "Unspecified"}\n- **Synced**: ${syncedDate}\n`);
  }

  const topicLines = [];
  for (const t of ds.topics ?? []) {
    const base = `/Knowledge/${t.path}`;
    topicLines.push(`- **${t.title}**: [[${base}/overview.md|Overview]] · [[${base}/rules.md|Rules]] · [[${base}/edge-cases.md|Edge Cases]]`);
    files.set(`${base}/overview.md`, `# ${t.title}\n\n- **Domain**: \`${ds.domain}\` · **Synced**: ${syncedDate}\n\n${ds.description}\n\n## Sources\n${citations}\n`);
    files.set(`${base}/rules.md`, `# ${t.title} — Deterministic Rules\n\n${(t.deterministic_rules ?? []).map((r, i) => `${i + 1}. ${r}`).join("\n")}\n\n## Sources\n${citations}\n`);
    files.set(`${base}/edge-cases.md`, `# ${t.title} — Discretion & Edge Cases\n\n${(t.edge_cases ?? []).map((e) => `- ${e}`).join("\n")}\n\n## Sources\n${citations}\n`);
  }

  const skillLines = [];
  for (const sk of ds.skills ?? []) {
    const path = `/Skills/${sk.slug}/SKILL.md`;
    skillLines.push(`- [[${path}|${sk.title}]] — ${sk.goal}`);
    files.set(path, `---\nname: ${sk.slug}\ndescription: ${sk.goal}\n---\n\n# ${sk.title}\n\n${sk.goal}\n\n1. Read \`/Knowledge/index.md\`.\n2. Verify deterministic requirements in \`rules.md\` and cite \`/Sources/...\`. \n3. Flag discretion items from \`edge-cases.md\`.\n`);
  }

  files.set(
    "/Knowledge/index.md",
    `# ${ds.name}\n\n${ds.description}\n\n- **Domain**: \`${ds.domain}\` · **Upstream**: \`${ds.source}\` · **Synced**: ${syncedDate}\n- **When to use**: ${ds.when_to_use}\n- **When not to use**: ${ds.when_not_to_use}\n\n## Topics\n${topicLines.join("\n")}\n\n## Skills\n${skillLines.join("\n")}\n\n## Sources\n${sources.map((s) => `- [[${s.path}|${s.title}]]`).join("\n")}\n`
  );

  return { metadata, files };
}

export function validateBundle(bundle) {
  const errors = [];
  let tags = [];
  try {
    tags = JSON.parse(bundle?.metadata?.tags_json ?? "[]");
  } catch {
    errors.push("metadata.tags_json must be valid JSON array");
  }
  const summary = bundle?.metadata?.llm_summary ?? "";
  const paths = [...(bundle?.files?.keys() ?? [])];

  if (!tags.includes("hub:dataset")) errors.push("Missing 'hub:dataset' tag");
  if (!tags.some((t) => typeof t === "string" && t.startsWith("domain:"))) errors.push("Missing 'domain:' tag");
  if (!tags.some((t) => typeof t === "string" && t.startsWith("source:"))) errors.push("Missing 'source:' tag");
  if (!tags.some((t) => typeof t === "string" && /^synced:\d{4}-\d{2}-\d{2}$/u.test(t))) errors.push("Missing 'synced:YYYY-MM-DD' tag");
  if (!/when to use\s*:/i.test(summary)) errors.push("Missing 'When to use:' guidance");
  if (!/when not to use\s*:/i.test(summary)) errors.push("Missing 'When not to use:' guidance");
  if (!bundle?.files?.has("/Knowledge/index.md")) errors.push("Missing /Knowledge/index.md");
  if (!paths.some((p) => p.startsWith("/Sources/") && p.endsWith(".md"))) errors.push("Missing /Sources/*.md");
  if (!paths.some((p) => p.startsWith("/Skills/") && p.endsWith("/SKILL.md"))) errors.push("Missing /Skills/*/SKILL.md");

  return { ok: errors.length === 0, errors };
}

export function buildUploadScript(bundle) {
  const cmds = [...bundle.files.keys()].map((p) => {
    const kind = p.startsWith("/Sources/") ? "source" : "file";
    return `"$CLI" --database-id "$DB_ID" write-node --path ${JSON.stringify(p)} --kind ${kind} --input "$DIR/vfs/${p.replace(/^\/+/u, "")}"`;
  });
  return `#!/usr/bin/env bash\nset -euo pipefail\nDIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"\nCLI="\${KINIC_VFS_CLI:-kinic-vfs-cli}"\nDB_ID="\${DB_ID:?Set DB_ID=<database-id>}"\n${cmds.join("\n")}\n`;
}

export function writeBundleToDisk(bundle, outputRoot) {
  const dir = join(outputRoot, bundle.metadata.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "database-metadata.json"), JSON.stringify(bundle.metadata, null, 2) + "\n");
  writeFileSync(join(dir, "upload.sh"), buildUploadScript(bundle), { mode: 0o755 });
  for (const [p, content] of bundle.files) {
    const target = join(dir, "vfs", p.replace(/^\/+/u, ""));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return dir;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const flag = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const catalog = loadCatalog();
  if (argv.includes("--list")) {
    catalog.datasets.forEach((d) => console.log(`${d.slug.padEnd(28)} [${d.track}] domain:${d.domain}`));
  } else {
    const target = flag("--dataset") ?? "all";
    const list = target === "all" ? catalog.datasets : catalog.datasets.filter((d) => d.slug === target);
    if (!list.length) process.exit(1);
    const outRoot = resolve(flag("--out") ?? join(HERE, "..", "..", ".tmp", "knowledge-hub-bundles"));
    for (const ds of list) {
      const bundle = buildDatasetBundle(ds, { syncedDate: flag("--synced-date") });
      const check = validateBundle(bundle);
      if (!check.ok) { console.error(ds.slug, check.errors); process.exit(1); }
      console.log(argv.includes("--dry-run") ? `[dry-run] ${ds.slug} (${bundle.files.size} files) — valid` : `[built] ${ds.slug} -> ${writeBundleToDisk(bundle, outRoot)}`);
    }
  }
}
