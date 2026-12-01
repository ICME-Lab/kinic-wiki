#!/usr/bin/env node
// Where: scripts/knowledge-hub/ingest-github.mjs
// What: Ingests Markdown/docs from a GitHub repo (or local checkout) into a validated Kinic Wiki Knowledge Hub bundle.

import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDatabaseMetadata, validateBundle, writeBundleToDisk } from "./build-dataset.mjs";

const MAX_SOURCE_CHARS = 32_000;
const MAX_SUMMARY_BULLETS = 8;

export function extractHeadingSummary(markdown) {
  const headings = [];
  for (const line of markdown.split(/\r?\n/u)) {
    const m = line.match(/^#{1,3}\s+(.+?)\s*$/u);
    if (m && headings.length < MAX_SUMMARY_BULLETS) headings.push(m[1].trim());
  }
  return headings;
}

export function buildIngestedBundle(spec, documents, { syncedDate = new Date().toISOString().slice(0, 10) } = {}) {
  const metadata = buildDatabaseMetadata(
    {
      slug: spec.slug,
      track: spec.track ?? "showcase",
      name: spec.name,
      description: spec.description,
      domain: spec.domain,
      jurisdictions: spec.jurisdictions ?? ["global"],
      source: `github:${spec.repo}`,
      cadence: spec.cadence ?? "weekly",
      plain_tags: spec.plainTags ?? [],
      when_to_use: spec.whenToUse,
      when_not_to_use: spec.whenNotToUse
    },
    syncedDate
  );

  const files = new Map();
  const topicLines = [];
  const sourceLines = [];
  const repoSlug = spec.repo.replace(/[^a-zA-Z0-9._-]+/gu, "-").toLowerCase();

  for (const doc of documents) {
    const cleanRel = doc.relPath.replace(/^\/+/u, "").replace(/\.md$/iu, "");
    const safeName = cleanRel.replace(/[^a-zA-Z0-9/_-]+/gu, "-");
    const sourcePath = `/Sources/${repoSlug}/${safeName}.md`;
    const knowledgePath = `/Knowledge/${safeName}.md`;
    const clipped = doc.content.length > MAX_SOURCE_CHARS ? doc.content.slice(0, MAX_SOURCE_CHARS) + "\n\n<!-- truncated -->\n" : doc.content;
    const headings = extractHeadingSummary(doc.content);
    const title = headings[0] ?? basename(cleanRel);

    files.set(
      sourcePath,
      `# Source: ${doc.relPath}\n\n- **Repository**: https://github.com/${spec.repo}\n- **Upstream URL**: ${doc.url}\n- **Synced**: ${syncedDate}\n\n---\n\n${clipped}\n`
    );
    files.set(
      knowledgePath,
      [
        `# ${title}`,
        "",
        `- **Domain**: \`${spec.domain}\` · **Synced**: ${syncedDate}`,
        `- **Primary Source**: [[${sourcePath}|${doc.relPath}]] (${doc.url})`,
        "",
        "## Key Sections",
        ...(headings.length > 0 ? headings.map((h) => `- ${h}`) : ["- See linked source document."]),
        ""
      ].join("\n")
    );

    topicLines.push(`- [[${knowledgePath}|${title}]] (from \`${doc.relPath}\`)`);
    sourceLines.push(`- [[${sourcePath}|${doc.relPath}]] — ${doc.url}`);
  }

  const skillSlug = `${spec.slug}-lookup`;
  const skillPath = `/Skills/${skillSlug}/SKILL.md`;
  files.set(
    skillPath,
    `---\nname: ${skillSlug}\ndescription: ${spec.whenToUse}\n---\n\n# ${spec.name} Lookup Workflow\n\n1. Start at \`/Knowledge/index.md\` to locate the relevant section.\n2. Open the linked \`/Sources/...\` node before stating exact clauses or specs.\n3. Report the upstream repo (\`${spec.repo}\`) and sync date (\`${syncedDate}\`).\n`
  );

  files.set(
    "/Knowledge/index.md",
    `# ${spec.name}\n\n${spec.description}\n\n- **Domain**: \`${spec.domain}\` · **Upstream**: \`github:${spec.repo}\` · **Synced**: ${syncedDate}\n- **When to use**: ${spec.whenToUse}\n- **When not to use**: ${spec.whenNotToUse}\n\n## Topics\n${topicLines.join("\n")}\n\n## Skills\n- [[${skillPath}|${spec.name} Lookup Workflow]]\n\n## Sources\n${sourceLines.join("\n")}\n`
  );

  return { metadata, files };
}

async function fetchRepoDocs(repo, branch, relPaths, localDir) {
  const docs = [];
  for (const relPath of relPaths) {
    if (localDir) {
      const content = readFileSync(join(localDir, relPath), "utf8");
      docs.push({ relPath, url: `https://github.com/${repo}/blob/${branch}/${relPath}`, content });
    } else {
      const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/${relPath}`;
      const res = await fetch(rawUrl);
      if (!res.ok) throw new Error(`Failed to fetch ${rawUrl}: ${res.status}`);
      docs.push({ relPath, url: `https://github.com/${repo}/blob/${branch}/${relPath}`, content: await res.text() });
    }
  }
  return docs;
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (k, def) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : def);
  const repo = flag("--repo");
  const slug = flag("--slug");
  const pathsArg = flag("--paths");
  if (!repo || !slug || !pathsArg) {
    console.error("Usage: ingest-github.mjs --repo <owner/name> --slug <slug> --paths <p1,p2> [--branch main] [--domain dev] [--local-dir dir] [--dry-run]");
    process.exit(1);
  }
  const branch = flag("--branch", "main");
  const domain = flag("--domain", "dev");
  const spec = {
    repo,
    slug,
    name: flag("--name", `${slug} Pack`),
    description: flag("--description", `Structured Knowledge Hub dataset ingested from ${repo}.`),
    domain,
    jurisdictions: (flag("--jurisdictions", "global") ?? "global").split(",").map((s) => s.trim()).filter(Boolean),
    plainTags: (flag("--tags", "") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    whenToUse: flag("--when-to-use", `Questions about ${repo} specifications, rules, or documentation.`),
    whenNotToUse: flag("--when-not-to-use", "Unrelated domains or casual conversation.")
  };

  const docs = await fetchRepoDocs(repo, branch, pathsArg.split(",").map((s) => s.trim()).filter(Boolean), flag("--local-dir"));
  const bundle = buildIngestedBundle(spec, docs, { syncedDate: flag("--synced-date") });
  const check = validateBundle(bundle);
  if (!check.ok) {
    console.error("Validation failed:", check.errors);
    process.exit(1);
  }
  if (argv.includes("--dry-run")) {
    console.log(`[dry-run] ${slug} from ${repo} (${bundle.files.size} files) — valid`);
  } else {
    const out = resolve(flag("--out", ".tmp/knowledge-hub-bundles"));
    console.log(`[ingested] ${slug} -> ${writeBundleToDisk(bundle, out)} (${bundle.files.size} files)`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
