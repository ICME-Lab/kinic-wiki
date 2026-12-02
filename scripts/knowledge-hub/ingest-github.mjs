#!/usr/bin/env node
// Where: scripts/knowledge-hub/ingest-github.mjs
// What: Generic GitHub / local-dir ingester producing validated Kinic Wiki Knowledge Hub bundles and safe upload scripts.

import { constants, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_SOURCE_CHARS = 32_000;
const MAX_SUMMARY_BULLETS = 8;
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/u;

export function shellQuote(value) {
  return `'${String(value).replace(/'/gu, "'\\''")}'`;
}

export function assertSafeSlug(slug) {
  if (typeof slug !== "string" || !SAFE_SLUG_RE.test(slug)) {
    throw new Error(`Invalid dataset slug '${slug}': must match ${SAFE_SLUG_RE}`);
  }
  return slug;
}

export function assertSafeVfsPath(vfsPath) {
  if (typeof vfsPath !== "string" || !vfsPath.startsWith("/") || vfsPath.includes("\0")) {
    throw new Error(`Invalid VFS path: ${vfsPath}`);
  }
  const segments = vfsPath.slice(1).split("/");
  if (segments.some((s) => !s || s === "." || s === ".." || !SAFE_SEGMENT_RE.test(s))) {
    throw new Error(`Unsafe VFS path segment in: ${vfsPath}`);
  }
  return vfsPath;
}

export function resolveContainedPath(rootDir, relPath) {
  const realRoot = realpathSync(rootDir);
  const candidate = resolve(realRoot, relPath);
  const realCandidate = realpathSync(candidate);
  const rel = relative(realRoot, realCandidate);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Path escapes root directory: ${relPath}`);
  }
  return realCandidate;
}

export function extractHeadingSummary(markdown) {
  const headings = [];
  for (const [, heading] of markdown.matchAll(/^#{1,3}[^\S\r\n]+([^\r\n]+)$/gmu)) {
    if (heading.trim()) headings.push(heading.trim());
    if (headings.length === MAX_SUMMARY_BULLETS) break;
  }
  return headings;
}

export function buildDatabaseMetadata(spec, syncedDate) {
  assertSafeSlug(spec.slug);
  const tags = [
    "hub:dataset",
    `domain:${spec.domain}`,
    ...(spec.jurisdictions ?? ["global"]).map((j) => `jurisdiction:${j}`),
    `source:github:${spec.repo}`,
    `synced:${syncedDate}`,
    `cadence:${spec.cadence ?? "weekly"}`,
    ...(spec.plainTags ?? [])
  ];
  return {
    slug: spec.slug,
    name: spec.name,
    description: spec.description,
    llm_summary: `Summary: ${spec.description}\nWhen to use: ${spec.whenToUse}\nWhen not to use: ${spec.whenNotToUse}`,
    tags,
    tags_json: JSON.stringify(tags),
    synced_at: syncedDate
  };
}

export function buildIngestedBundle(spec, documents, { syncedDate = new Date().toISOString().slice(0, 10) } = {}) {
  const metadata = buildDatabaseMetadata(spec, syncedDate);
  const files = new Map();
  const topicLines = [];
  const sourceLines = [];
  const repoSlug = spec.repo.replace(/[^a-zA-Z0-9._-]+/gu, "-").toLowerCase();

  for (const doc of documents) {
    const cleanRel = doc.relPath.replace(/^\/+/u, "").replace(/\.md$/iu, "");
    const safeSegments = cleanRel
      .split("/")
      .map((s) => s.replace(/[^a-zA-Z0-9._-]+/gu, "-").replace(/^\.+$/u, "doc"))
      .filter(Boolean);
    const safeRel = safeSegments.join("/") || "document";
    const sourcePath = assertSafeVfsPath(`/Sources/${repoSlug}/${safeRel}.md`);
    const knowledgePath = assertSafeVfsPath(`/Knowledge/${safeRel.toLowerCase() === "index" ? "documents/index" : safeRel}.md`);
    if (files.has(sourcePath) || files.has(knowledgePath)) throw new Error(`Duplicate document path: ${doc.relPath}`);
    const chars = /[\uD800-\uDBFF]/u.test(doc.content.charAt(MAX_SOURCE_CHARS - 1)) ? MAX_SOURCE_CHARS - 1 : MAX_SOURCE_CHARS;
    const clipped = doc.content.length > MAX_SOURCE_CHARS ? `${doc.content.slice(0, chars)}\n\n<!-- truncated -->\n` : doc.content;
    const headings = extractHeadingSummary(doc.content);
    const title = headings[0] ?? basename(safeRel);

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

  const skillSlug = assertSafeSlug(`${spec.slug}-lookup`.slice(0, 64).replace(/-+$/u, ""));
  const skillPath = assertSafeVfsPath(`/Skills/${skillSlug}/SKILL.md`);
  files.set(
    skillPath,
    `---\nname: ${skillSlug}\ndescription: ${spec.whenToUse}\n---\n\n# ${spec.name} Lookup Workflow\n\n1. Start at \`/Knowledge/index.md\` to locate the relevant section.\n2. Open the linked \`/Sources/...\` node before stating exact clauses or specs.\n3. Report the upstream repo (\`${spec.repo}\`) and sync date (\`${syncedDate}\`).\n`
  );

  files.set("/Knowledge/index.md", buildCompactIndex(spec, syncedDate, skillPath, topicLines, sourceLines, files));

  return { metadata, files };
}

export const MAX_INDEX_MD_CHARS = 2_000;

function buildCompactIndex(spec, syncedDate, skillPath, topicLines, sourceLines, files) {
  const header = [
    `# ${spec.name}`,
    "",
    spec.description,
    "",
    `- **Domain**: \`${spec.domain}\` · **Upstream**: \`github:${spec.repo}\` · **Synced**: ${syncedDate}`,
    `- **When to use**: ${spec.whenToUse}`,
    `- **When not to use**: ${spec.whenNotToUse}`,
    ""
  ].join("\n");
  const skillsSection = `## Skills\n- [[${skillPath}|${spec.name} Lookup Workflow]]\n`;
  const fullIndex = `${header}\n## Topics\n${topicLines.join("\n")}\n\n${skillsSection}\n## Sources\n${sourceLines.join("\n")}\n`;
  if (fullIndex.length <= MAX_INDEX_MD_CHARS) return fullIndex;

  const catalogPath = assertSafeVfsPath(files.has("/Knowledge/catalog.md") ? "/Knowledge/_catalog.md" : "/Knowledge/catalog.md");
  files.set(
    catalogPath,
    `# ${spec.name} — Full Catalog\n\n## Topics (${topicLines.length})\n${topicLines.join("\n")}\n\n## Sources (${sourceLines.length})\n${sourceLines.join("\n")}\n`
  );

  const footer = `\n- ... see [[${catalogPath}|Full Catalog (${topicLines.length} topics, ${sourceLines.length} sources)]]\n\n${skillsSection}`;
  const prefix = `${header}\n## Topics\n`;
  const budget = Math.max(0, MAX_INDEX_MD_CHARS - prefix.length - footer.length);
  const kept = [];
  let used = 0;
  for (const line of topicLines) {
    const addition = (kept.length ? 1 : 0) + line.length;
    if (used + addition > budget) break;
    kept.push(line);
    used += addition;
  }
  const compact = `${prefix}${kept.join("\n")}${footer}`;
  return compact.length <= MAX_INDEX_MD_CHARS ? compact : `${compact.slice(0, MAX_INDEX_MD_CHARS - 1)}\n`;
}

export function validateBundle(bundle) {
  const errors = [];
  let tags = [];
  try {
    const decoded = JSON.parse(bundle?.metadata?.tags_json ?? "[]");
    if (!Array.isArray(decoded)) throw new Error("Expected array");
    tags = decoded;
  } catch {
    errors.push("metadata.tags_json must be valid JSON array");
  }
  const summary = bundle?.metadata?.llm_summary ?? "";
  const paths = [...(bundle?.files?.keys() ?? [])];

  try {
    validatedParentFolders(paths);
  } catch (error) {
    errors.push(error.message);
  }
  if (!tags.includes("hub:dataset")) errors.push("Missing 'hub:dataset' tag");
  if (!tags.some((t) => typeof t === "string" && t.startsWith("domain:"))) errors.push("Missing 'domain:' tag");
  if (!tags.some((t) => typeof t === "string" && t.startsWith("source:"))) errors.push("Missing 'source:' tag");
  if (!tags.some((t) => typeof t === "string" && /^synced:\d{4}-\d{2}-\d{2}$/u.test(t))) errors.push("Missing 'synced:YYYY-MM-DD' tag");
  if (!/when to use\s*:/i.test(summary)) errors.push("Missing 'When to use:' guidance");
  if (!/when not to use\s*:/i.test(summary)) errors.push("Missing 'When not to use:' guidance");
  if (!bundle?.files?.has("/Knowledge/index.md")) errors.push("Missing /Knowledge/index.md");
  else if (String(bundle.files.get("/Knowledge/index.md")).length > MAX_INDEX_MD_CHARS) {
    errors.push(`/Knowledge/index.md exceeds ${MAX_INDEX_MD_CHARS} chars (keep index.md compact so it does not crowd out topic pages in query_context)`);
  }
  if (!paths.some((p) => p.startsWith("/Sources/") && p.endsWith(".md"))) errors.push("Missing /Sources/*.md");
  if (!paths.some((p) => p.startsWith("/Skills/") && p.endsWith("/SKILL.md"))) errors.push("Missing /Skills/*/SKILL.md");

  return { ok: errors.length === 0, errors };
}

const VFS_ROOTS = new Set(["/Sources", "/Knowledge", "/Skills", "/Memory", "/Sessions"]);

export function collectParentFolders(vfsPaths) {

  const folders = new Set();
  for (const raw of vfsPaths) {
    const safe = assertSafeVfsPath(raw);
    const parts = safe.slice(1).split("/");
    for (let i = 1; i < parts.length; i++) {
      const folder = `/${parts.slice(0, i).join("/")}`;
      if (!VFS_ROOTS.has(folder)) folders.add(folder);
    }
  }
  return [...folders].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

function validatedParentFolders(paths) {
  const files = new Set();
  for (const path of paths) {
    const key = assertSafeVfsPath(path).toLowerCase();
    if (files.has(key)) throw new Error(`Duplicate file path: ${path}`);
    files.add(key);
  }
  const folders = collectParentFolders(paths);
  for (const folder of [...VFS_ROOTS, ...folders]) {
    if (files.has(folder.toLowerCase())) throw new Error(`File conflicts with folder: ${folder}`);
  }
  return folders;
}

export function buildUploadScript(bundle) {
  const paths = [...bundle.files.keys()];
  const folders = validatedParentFolders(paths);
  const mkdirCmds = folders.map((folder) => `"$CLI" --database-id "$DB_ID" mkdir-node --path ${shellQuote(folder)}`);
  const writeCmds = paths.map((p) => {
    const kind = p.startsWith("/Sources/") ? "source" : "file";
    const rel = p.replace(/^\/+/u, "");
    return `"$CLI" --database-id "$DB_ID" write-node --path ${shellQuote(p)} --kind ${kind} --input "$DIR/vfs/"${shellQuote(rel)}`;
  });
  return [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    'DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'CLI="${KINIC_VFS_CLI:-kinic-vfs-cli}"',
    'DB_ID="${DB_ID:?Set DB_ID=<database-id>}"',
    ...mkdirCmds,
    ...writeCmds,
    ""
  ].join("\n");
}

export function writeBundleToDisk(bundle, outputRoot) {
  const slug = assertSafeSlug(bundle.metadata.slug);
  const script = buildUploadScript(bundle);
  mkdirSync(outputRoot, { recursive: true });
  const dir = join(realpathSync(outputRoot), slug);
  const files = [
    [join(dir, "database-metadata.json"), `${JSON.stringify(bundle.metadata, null, 2)}\n`, 0o644],
    [join(dir, "upload.sh"), script, 0o755],
    ...[...bundle.files].map(([path, content]) => [join(dir, "vfs", path), content, 0o644])
  ];

  const checked = new Set([dirname(dir)]);
  function ensureDirectory(path) {
    if (checked.has(path)) return;
    ensureDirectory(dirname(path));
    const existing = lstatSync(path, { throwIfNoEntry: false });
    if (!existing) mkdirSync(path);
    else if (!existing.isDirectory()) throw new Error(`Unsafe output directory: ${path}`);
    checked.add(path);
  }

  for (const [path] of files) {
    ensureDirectory(dirname(path));
    const existing = lstatSync(path, { throwIfNoEntry: false });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) throw new Error(`Unsafe output file: ${path}`);
  }
  const flag = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
  for (const [path, content, mode] of files) writeFileSync(path, content, { mode, flag });
  return resolve(outputRoot, slug);
}

async function fetchRepoDocs(repo, branch, relPaths, localDir) {
  const docs = [];
  for (const relPath of relPaths) {
    if (localDir) {
      const safeFile = resolveContainedPath(localDir, relPath);
      docs.push({ relPath, url: `https://github.com/${repo}/blob/${branch}/${relPath}`, content: readFileSync(safeFile, "utf8") });
    } else {
      const path = relPath.split("/");
      if (path.some((part) => !part || part === "." || part === "..")) throw new Error(`Invalid repository path: ${relPath}`);
      const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/${path.map(encodeURIComponent).join("/")}`;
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
    slug: assertSafeSlug(slug),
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
