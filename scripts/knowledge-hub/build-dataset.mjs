#!/usr/bin/env node
// Where: scripts/knowledge-hub/build-dataset.mjs
// What: Builds and validates Kinic Wiki Knowledge Hub dataset bundles (/Sources, /Knowledge, /Skills + routing metadata).
// Why: Provides a deterministic, spec-compliant scaffold and ingestion prep pipeline for Phase 1 datasets.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CATALOG_PATH = join(HERE, "catalog.json");

export function loadCatalog(catalogPath = DEFAULT_CATALOG_PATH) {
  const raw = readFileSync(catalogPath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || !Array.isArray(parsed.datasets)) {
    throw new Error(`Invalid catalog format at ${catalogPath}`);
  }
  return parsed;
}

export function buildDatabaseMetadata(dataset, syncedDate) {
  const structuredTags = [
    "hub:dataset",
    `domain:${dataset.domain}`,
    ...(dataset.jurisdictions ?? []).map((j) => `jurisdiction:${j}`),
    `source:${dataset.source}`,
    `synced:${syncedDate}`,
    `cadence:${dataset.cadence ?? "weekly"}`,
    ...(dataset.plain_tags ?? [])
  ];

  const llmSummary = [
    `Summary: ${dataset.description}`,
    `When to use: ${dataset.when_to_use}`,
    `When not to use: ${dataset.when_not_to_use}`
  ].join("\n");

  return {
    slug: dataset.slug,
    track: dataset.track ?? "showcase",
    name: dataset.name,
    description: dataset.description,
    llm_summary: llmSummary,
    tags: structuredTags,
    tags_json: JSON.stringify(structuredTags),
    synced_at: syncedDate
  };
}

export function buildDatasetBundle(dataset, options = {}) {
  const syncedDate = options.syncedDate ?? new Date().toISOString().slice(0, 10);
  const metadata = buildDatabaseMetadata(dataset, syncedDate);
  const files = new Map();

  // /Sources/<upstream-id>.md
  const sourceLinks = [];
  for (const src of dataset.upstream_sources ?? []) {
    const sourcePath = `/Sources/${src.id}.md`;
    sourceLinks.push({ id: src.id, path: sourcePath, title: src.title, url: src.url });
    files.set(
      sourcePath,
      [
        `# ${src.title}`,
        "",
        `- **Upstream URL**: ${src.url}`,
        `- **License / Type**: ${src.license ?? "Unspecified"}`,
        `- **Last Synced**: ${syncedDate}`,
        `- **Dataset**: ${dataset.name} (\`${dataset.slug}\`)`,
        "",
        "## Provenance Notes",
        "",
        "Primary source reference captured for Knowledge Hub grounding. Always verify latest upstream amendments before high-stakes use.",
        ""
      ].join("\n")
    );
  }

  // /Knowledge/<topic>/overview.md, rules.md, edge-cases.md
  const topicIndexLines = [];
  for (const topic of dataset.topics ?? []) {
    const base = `/Knowledge/${topic.path}`;
    topicIndexLines.push(`- **${topic.title}**: [[${base}/overview.md|Overview]] · [[${base}/rules.md|Deterministic Rules]] · [[${base}/edge-cases.md|Discretion & Edge Cases]]`);

    const citationsBlock = sourceLinks
      .map((s) => `- [${s.title}](${s.path}) (${s.url})`)
      .join("\n");

    files.set(
      `${base}/overview.md`,
      [
        `# ${topic.title}`,
        "",
        `- **Domain**: \`${dataset.domain}\``,
        `- **Jurisdictions**: ${(dataset.jurisdictions ?? []).join(", ") || "global"}`,
        `- **Last Synced**: ${syncedDate}`,
        "",
        "## Scope",
        "",
        dataset.description,
        "",
        "## Primary Sources",
        "",
        citationsBlock || "- (No upstream sources listed)",
        ""
      ].join("\n")
    );

    files.set(
      `${base}/rules.md`,
      [
        `# ${topic.title} — Deterministic Rules`,
        "",
        "These items represent verifiable requirements, thresholds, or specification rules grounded in primary sources.",
        "",
        ...(topic.deterministic_rules ?? []).map((rule, idx) => `${idx + 1}. ${rule}`),
        "",
        "## Cited Evidence",
        "",
        citationsBlock || "- (No upstream sources listed)",
        ""
      ].join("\n")
    );

    files.set(
      `${base}/edge-cases.md`,
      [
        `# ${topic.title} — Discretion & Edge Cases`,
        "",
        "These items require contextual judgment, runtime verification, or qualified professional review.",
        "",
        ...(topic.edge_cases ?? []).map((item) => `- ${item}`),
        "",
        "## Cited Evidence",
        "",
        citationsBlock || "- (No upstream sources listed)",
        ""
      ].join("\n")
    );
  }

  // /Skills/<slug>/SKILL.md
  const skillIndexLines = [];
  for (const skill of dataset.skills ?? []) {
    const skillPath = `/Skills/${skill.slug}/SKILL.md`;
    skillIndexLines.push(`- [[${skillPath}|${skill.title}]] — ${skill.goal}`);
    files.set(
      skillPath,
      [
        "---",
        `name: ${skill.slug}`,
        `description: ${skill.goal}`,
        "---",
        "",
        `# ${skill.title}`,
        "",
        "## Goal",
        "",
        skill.goal,
        "",
        "## Workflow",
        "",
        "1. Read `/Knowledge/index.md` and identify the relevant topic nodes.",
        "2. Check `rules.md` for deterministic requirements and cite the linked `/Sources/...` entries.",
        "3. Check `edge-cases.md` and explicitly flag any discretion points or items requiring human/expert review.",
        "4. Report the dataset name and last synced date (`" + syncedDate + "`) in your response.",
        ""
      ].join("\n")
    );
  }

  // /Knowledge/index.md
  files.set(
    "/Knowledge/index.md",
    [
      `# ${dataset.name}`,
      "",
      dataset.description,
      "",
      "## Routing Scope",
      "",
      `- **Domain**: \`${dataset.domain}\``,
      `- **Jurisdictions**: ${(dataset.jurisdictions ?? []).join(", ") || "global"}`,
      `- **Upstream**: \`${dataset.source}\``,
      `- **Last Synced**: ${syncedDate}`,
      `- **When to use**: ${dataset.when_to_use}`,
      `- **When not to use**: ${dataset.when_not_to_use}`,
      "",
      "## Topics",
      "",
      ...(topicIndexLines.length > 0 ? topicIndexLines : ["- (No topics yet)"]),
      "",
      "## Agent Skills",
      "",
      ...(skillIndexLines.length > 0 ? skillIndexLines : ["- (No skills yet)"]),
      "",
      "## Sources",
      "",
      ...sourceLinks.map((s) => `- [[${s.path}|${s.title}]] — ${s.url}`),
      ""
    ].join("\n")
  );

  return { metadata, files };
}

export function validateBundle(bundle) {
  const errors = [];
  const { metadata, files } = bundle;

  if (!metadata || typeof metadata !== "object") {
    return { ok: false, errors: ["Missing metadata object"] };
  }

  let parsedTags = [];
  try {
    parsedTags = JSON.parse(metadata.tags_json ?? "[]");
  } catch {
    errors.push("metadata.tags_json must be valid JSON array");
  }

  if (!parsedTags.includes("hub:dataset")) {
    errors.push("metadata.tags_json must include 'hub:dataset'");
  }
  if (!parsedTags.some((t) => typeof t === "string" && t.startsWith("domain:"))) {
    errors.push("metadata.tags_json must include a 'domain:<slug>' tag");
  }
  if (!parsedTags.some((t) => typeof t === "string" && t.startsWith("source:"))) {
    errors.push("metadata.tags_json must include a 'source:<ref>' tag");
  }
  if (!parsedTags.some((t) => typeof t === "string" && /^synced:\d{4}-\d{2}-\d{2}$/u.test(t))) {
    errors.push("metadata.tags_json must include a 'synced:YYYY-MM-DD' tag");
  }
  if (!/when to use\s*:/i.test(metadata.llm_summary ?? "")) {
    errors.push("metadata.llm_summary must include 'When to use:' guidance");
  }
  if (!/when not to use\s*:/i.test(metadata.llm_summary ?? "")) {
    errors.push("metadata.llm_summary must include 'When not to use:' guidance");
  }

  const paths = [...files.keys()];
  if (!files.has("/Knowledge/index.md")) {
    errors.push("Bundle must include /Knowledge/index.md");
  }
  if (!paths.some((p) => p.startsWith("/Sources/") && p.endsWith(".md"))) {
    errors.push("Bundle must include at least one /Sources/*.md file");
  }
  if (!paths.some((p) => p.startsWith("/Skills/") && p.endsWith("/SKILL.md"))) {
    errors.push("Bundle must include at least one /Skills/<slug>/SKILL.md file");
  }

  return { ok: errors.length === 0, errors };
}

export function buildUploadScript(bundle) {
  const lines = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "# Upload this Knowledge Hub dataset bundle using kinic-vfs-cli.",
    "# Usage: DB_ID=<database-id> bash upload.sh",
    'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'CLI="${KINIC_VFS_CLI:-kinic-vfs-cli}"',
    'DB_ID="${DB_ID:?Set DB_ID=<target-database-id> before running upload.sh}"',
    ""
  ];

  for (const vfsPath of bundle.files.keys()) {
    const relPath = vfsPath.replace(/^\/+/u, "");
    const kind = vfsPath.startsWith("/Sources/") ? "source" : "file";
    lines.push(
      `"$CLI" --database-id "$DB_ID" write-node --path ${JSON.stringify(vfsPath)} --kind ${kind} --input "$SCRIPT_DIR/vfs/${relPath}"`
    );
  }

  lines.push("", `echo "Uploaded ${bundle.files.size} nodes to $DB_ID (${bundle.metadata.slug})"`, "");
  return lines.join("\n");
}

export function writeBundleToDisk(bundle, outputRoot) {
  const datasetDir = join(outputRoot, bundle.metadata.slug);
  mkdirSync(datasetDir, { recursive: true });
  writeFileSync(join(datasetDir, "database-metadata.json"), JSON.stringify(bundle.metadata, null, 2) + "\n", "utf8");
  writeFileSync(join(datasetDir, "upload.sh"), buildUploadScript(bundle), { encoding: "utf8", mode: 0o755 });

  for (const [vfsPath, content] of bundle.files.entries()) {
    const relPath = vfsPath.replace(/^\/+/u, "");
    const targetPath = join(datasetDir, "vfs", relPath);
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, content, "utf8");
  }
  return datasetDir;
}

function parseArgs(argv) {
  const args = { list: false, dataset: "all", out: null, dryRun: false, syncedDate: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list") args.list = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--dataset" && argv[i + 1]) args.dataset = argv[++i];
    else if (arg === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (arg === "--synced-date" && argv[i + 1]) args.syncedDate = argv[++i];
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog();

  if (args.list) {
    for (const ds of catalog.datasets) {
      console.log(`${ds.slug.padEnd(28)} [${ds.track}] domain:${ds.domain} (${ds.source})`);
    }
    return;
  }

  const selected =
    args.dataset === "all"
      ? catalog.datasets
      : catalog.datasets.filter((d) => d.slug === args.dataset);

  if (selected.length === 0) {
    console.error(`Dataset not found: ${args.dataset}`);
    process.exit(1);
  }

  const outputRoot = resolve(args.out ?? join(HERE, "..", "..", ".tmp", "knowledge-hub-bundles"));

  for (const ds of selected) {
    const bundle = buildDatasetBundle(ds, { syncedDate: args.syncedDate });
    const validation = validateBundle(bundle);
    if (!validation.ok) {
      console.error(`Validation failed for ${ds.slug}:`, validation.errors);
      process.exit(1);
    }

    if (args.dryRun) {
      console.log(`[dry-run] ${ds.slug} (${bundle.files.size} VFS files) — valid`);
      for (const p of bundle.files.keys()) {
        console.log(`  - ${p}`);
      }
    } else {
      const writtenDir = writeBundleToDisk(bundle, outputRoot);
      console.log(`[built] ${ds.slug} -> ${writtenDir} (${bundle.files.size} VFS files)`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
