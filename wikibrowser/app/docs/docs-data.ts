// Where: /docs pages.
// What: centralizes static documentation navigation and skill workflow summaries.
// Why: docs index, sidebar links, and skill detail pages should share labels and routes.

export type DocsLink = {
  href: string;
  title: string;
  description: string;
};

export type SkillDoc = DocsLink & {
  slug: string;
  eyebrow: string;
  summary: string;
};

export const primaryDocs: DocsLink[] = [
  {
    href: "/products",
    title: "Products & Ecosystem",
    description: "Explore all 10 shipped apps, canisters, AI connectors, extensions, and developer interfaces in one catalog."
  },
  {
    href: "/docs/connect",
    title: "Connect AI",
    description: "Connect ChatGPT & Codex (official app), Claude Code (Private Remote MCP), or the free no-login Public Knowledge Hub."
  },
  {
    href: "/vault",
    title: "Private Vault",
    description: "End-to-end client-encrypted passwords, .env secrets, private notes, and files across Web, iOS, Chrome, and CLI."
  },
  {
    href: "/docs/ios",
    title: "iOS App",
    description: "Save Safari & X links, manage Work Items, ask cited questions, and unlock Kinic Vault with Face ID & iOS AutoFill."
  },
  {
    href: "/docs/clipper",
    title: "Wiki Clipper",
    description: "Save ChatGPT, Claude & Gemini chats or web pages, recall Wiki notes inside ChatGPT, and open the built-in Kinic Vault popup."
  },
  {
    href: "/docs/cli",
    title: "CLI Guide",
    description: "Install kinic-vfs-cli for Wiki reads & etag writes, Vault encrypted .env secrets (env run), local agent hooks, and Skill Registry commands."
  },
  {
    href: "/docs/canister-api",
    title: "Canister API",
    description: "Call the Kinic Wiki canister directly through ICP CLI for query, SQL, access, and write endpoint debugging."
  },
  {
    href: "/docs/skills",
    title: "Skills",
    description: "Use agent workflow skills for wiki query, edit, MCP recall, ingest, lint, and repeated maintenance."
  }
];

export const skillDocs: SkillDoc[] = [
  {
    slug: "query",
    href: "/docs/skills/query",
    title: "Query",
    eyebrow: "Read workflow",
    description: "Search and read Kinic Wiki VFS databases before answering from stored evidence.",
    summary: "Use query workflows when an agent needs to inspect wiki content, read known nodes, or answer from a public wiki URL or database ID."
  },
  {
    slug: "edit",
    href: "/docs/skills/edit",
    title: "Edit",
    eyebrow: "Safe mutation",
    description: "Apply explicit, etag-aware wiki edits without adding compatibility branches.",
    summary: "Use edit workflows for remote wiki page corrections, redactions, leakage cleanup, and multi-node repair after reading the current node revision."
  },
  {
    slug: "mcp",
    href: "/docs/skills/mcp",
    title: "MCP",
    eyebrow: "Remote OAuth workflow",
    description: "Use the OAuth-protected Kinic Wiki Private MCP to read private databases and apply explicit atomic writes.",
    summary: "Use the MCP workflow for authenticated Private Kinic Wiki recall and user-requested atomic batch writes when local CLI access is not used."
  },
  {
    slug: "ingest",
    href: "/docs/skills/ingest",
    title: "Ingest",
    eyebrow: "Evidence capture",
    description: "Bring source material into /Sources before organized /Knowledge synthesis.",
    summary: "Use ingest workflows when source material needs to become durable wiki evidence before review, synthesis, or later query."
  },
  {
    slug: "lint",
    href: "/docs/skills/lint",
    title: "Lint",
    eyebrow: "Health inspection",
    description: "Inspect local or remote wiki health without silently repairing content.",
    summary: "Use lint workflows to find wiki structure issues, missing source evidence, stale paths, malformed skill packages, or inconsistent store layout."
  },
  {
    slug: "maintain",
    href: "/docs/skills/maintain",
    title: "Maintain",
    eyebrow: "Repeated improvement",
    description: "Inspect, repair, and reinspect Wiki content within an explicit scope and budget.",
    summary: "Use maintenance workflows to improve agent catalogs, reader descriptions, links, and evidence-backed article organization. Inspect mode is read-only; repair mode requires explicit authorization."
  }
];

export function findSkillDoc(slug: string): SkillDoc | null {
  return skillDocs.find((doc) => doc.slug === slug) ?? null;
}
