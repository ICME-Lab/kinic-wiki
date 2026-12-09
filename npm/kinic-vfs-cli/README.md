# kinic-vfs-cli

Operator CLI for Kinic Wiki databases, Skill Registry packages, and Kinic Vault encrypted `.env` secrets.

## Install

```bash
npm install -g kinic-vfs-cli
kinic-vfs-cli --help
```

The npm package downloads the matching release binary from GitHub Releases and verifies its SHA-256 checksum.

Canonical guide: https://wiki.kinic.xyz/docs/cli

Repo docs:

- CLI operations: ../../docs/CLI.md
- Skill Registry: ../../docs/SKILL_REGISTRY.md
- Store API: ../../docs/STORE_API.md
- Validation: ../../docs/validation/VFS_VALIDATION_PLAN.md

Supported platforms:

- macOS arm64
- Linux x64

## Vault `.env` Secrets

List, pull, push, or inject encrypted `.env` secrets stored in [Kinic Vault](https://vault.kinic.xyz) without writing plaintext to disk during `run`:

```bash
kinic-vfs-cli env list --json
kinic-vfs-cli env pull "my-app/.env" -o .env --force
kinic-vfs-cli env push "my-app/.env" -i .env --create
kinic-vfs-cli env run "my-app/.env" -- npm run dev
```

## Codex Plugin

```bash
kinic-vfs-cli codex setup
```

Restart Codex after setup.
