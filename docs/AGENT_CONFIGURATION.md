# Agent configuration and diagnostics

Configure a project once, then use the ordinary commands:

```sh
kinic-vfs-cli agent setup --engine codex
kinic-vfs-cli agent doctor --engine codex
kinic-vfs-cli agent run --engine codex --task 'Fix the regression and run the tests'
kinic-vfs-cli agent recall --task 'Find the earlier authentication decisions'
```

A database link and the existing icp-cli identity are still required for learning
reads/writes. Setup does not create a database, authenticate to a model, enable
learning jobs, or publish knowledge. The existing evaluation and promotion rules
remain in force.

## Explicit local activation

Inspect privileged steps before applying them:

```sh
kinic-vfs-cli agent setup --engine codex --authorize-keyring --install-plugin --dry-run --json
kinic-vfs-cli agent setup --engine codex --authorize-keyring --install-plugin --apply
```

`--authorize-keyring` is optional for users already using Internet Identity. It
pins the currently selected **keyring** identity's name and principal, canonical
project directory, replica, canister and database in a private user file under
`~/.config/kinic-vfs-cli/identity-grants/`. It does not change the active identity
or enable non-II identities for other projects. A changed destination, identity
name, identity kind or principal stops ordinary commands, hooks and background
delivery, including anonymous reads in that bound project. Dry-run never exports
a key. Apply exports through icp-cli only in memory; no private key is stored in
the grant. Reapplying the same binding is idempotent; replacing a different grant
requires deliberate reconciliation of that user file.

Billing (`database purchase-cycles`), workspace linking (`database link`), and
remote agent/learning commands (`agent` hooks/recall/flush, `learn` remote
sync) remain pinned to the authorized database in the grant, and marketplace
commands (`market`) remain excluded. Implicit database defaults from
`.kinic/config.toml`, `VFS_DATABASE_ID`, or user config also remain pinned so
background hooks (such as transcript `write-nodes`) cannot be redirected to
another database. Explicit operator CLI commands on the same authorized replica
host and canister — including `database create`, `database list`, `database
metadata`, `identity show`, `cycles config`, `read-public-node`, and node
operations with an explicit `--database-id` CLI flag — are allowed without
being blocked by the single-database pin. Replica host and canister checks run
before invoking `icp`, identity name and kind checks run before key export, and
principal verification runs immediately after export before creating a canister
client. Local commands that do not acquire credentials, such as `database
current`, `unlink`, and opening the browser cycles page, retain their existing
behavior.

`--install-plugin` uses `codex plugin list` and `codex plugin add`, and verifies the
expected installed/enabled version. It preserves the existing marketplace name
and unrelated metadata and honors `CODEX_HOME`. File placement alone does not
mean installation, hook trust or operation. Review `/hooks` in Codex and trust the
Kinic hooks; restart the application if requested. Neither setup nor doctor
silently trusts hooks. Without `--apply`, these two privileged steps are only
reported; setup's existing file-preparation behavior remains unchanged.

Register automatic learning separately using a runner JSON. For a proposal-only
project, omit `--validation-suite`:

```sh
kinic-vfs-cli learn setup --project-root . --runner-file /absolute/path/runner.json
kinic-vfs-cli agent doctor --engine codex
kinic-vfs-cli agent status --json
```

For the agreed local trial the runner uses `engine: "codex"`,
`model: "gpt-6.1-sol"`, `reasoning_effort: "high"`, and `read_only: true`.
The runner file uses the existing RunnerConfig format; `learn setup --help`
lists optional explicit shared knowledge scopes. No validation suite means
candidate storage only: it does not authorize automatic knowledge publication.
A justified `keep` response with no changes is saved as evidence and held with
`no_revision_needed`; it does not trigger repeated model attempts.

To pause project learning, run `kinic-vfs-cli learn disable --project-root .`;
`learn enable` restores it. Disable the Kinic hooks in Codex to stop all automatic
intake. Preserve pending local state while diagnosing; do not delete queues to
clear an error. To revoke scoped keyring authorization, remove only this
project's reviewed grant file, then use explicit setup to authorize again.
Never replace it with a global non-II environment flag. Check `agent status`
and retry delivery with `agent flush --replay-inbox --engine codex` after fixing
the reported cause; do not repeatedly drain failing model jobs.

## Project and user settings

Connection settings retain their existing names and precedence. Add learning and
engine tables to `.kinic/config.toml`:

```toml
# Existing connection values belong at the top level.
# replica_host = "https://icp0.io"
# canister_id = "..."
# database_id = "..."

[learning]
namespace = "/Knowledge"
budget_tokens = 4000
fts = true
graph = true
semantic = false
max_index_nodes = 1000
# A relative state_dir is relative to this TOML file, hence .kinic/state here.
# state_dir = "state"

[agents.codex]
model = "your-selected-model"
timeout_seconds = 600
max_output_bytes = 8388608

[agents.dsh]
model = "your-provider/your-model"
timeout_seconds = 600
```

Models are examples to replace, not defaults or recommendations. Omit `model` and
`reasoning_effort` to retain the engine's existing default behavior. No semantic
provider or reranker is enabled automatically. If semantic search is enabled,
configure the existing embedding endpoint/model and `api_key_env` fields under
`[learning.embedding]`; the named environment variable holds the credential.

Machine-specific executables normally go in the existing user file
`~/.config/kinic-vfs-cli/config.toml`. If that file does not exist but
`~/.kinic-vfs-cli.toml` does, the existing fallback file is used. Example:

```toml
[agents.dsh]
executable = "/absolute/path/to/your/dsh-launcher"
```

A bare executable name uses PATH. A path in TOML is relative to the file defining
that value. Runner fields retain their existing names: `model`,
`reasoning_effort`, `timeout_seconds`, `max_output_bytes`, `extra_args`,
`read_only`, `env_clear`, and `inherited_environment`. Literal runner `environment`
values are not accepted in TOML. Name required runtime credentials explicitly:

```toml
[agents.dsh]
inherited_environment = ["DEEPSEEK_API_KEY"]
```

Runner JSON and the portable project's `runner` accept the same array of names.
Set their values in the launching process environment. Missing or empty values
fail with a sanitized error naming the variable. Evaluation passes these values
only to the agent process and redacts them from persisted evidence; external
verification keeps its isolated task environment. `HOME`, `TMPDIR`, `PATH`, and
other reserved task environment variables cannot be inherited this way. Names
participate in runner configuration identity; rotating credential values does not
change evaluation environment fingerprints. Normal execution keeps its existing
ambient-environment behavior. Legacy runner JSON continues to support its
previous explicit environment map; during evaluation, recognized credential
keys in that map also go only to the agent process.

Learning/engine fields resolve individually in this order: explicit command
arguments, explicitly provided JSON fields, project TOML, user TOML, existing
runtime defaults. Arrays replace rather than concatenate. Unspecified JSON fields
do not mask TOML fields. With no TOML learning/engine settings, existing JSON
inputs retain their defaults and path interpretation. Existing connection
argument/environment/file precedence is unchanged.

`--runner-file` and `--recall-config` remain available. Legacy recall JSON may also be supplied as
`--recall-config -` to `agent recall` or `agent run`. The CLI reads it once
before identity setup and reuses it in memory; no temporary configuration file
or automatic job policy is created. Versioned portable-project configuration
requires an on-disk file. Runner and recall configuration cannot both use stdin.
 A conflicting `--engine`
and JSON engine is an error. `agent run` requires either engine or runner-file;
there is no new implicit engine selection. An explicit legacy runner with no
recall configuration and no TOML learning table retains its previous empty-context
behavior for an unversioned legacy project. A versioned portable project always retains its scoped recall. Recall/hooks also support the legacy `.kinic-learning.json` fallback.

## Working directory

Use `--cwd` on agent commands to choose another project before configuration,
connection and identity resolution:

```sh
kinic-vfs-cli agent doctor --cwd /path/to/project --json
kinic-vfs-cli agent run --cwd /path/to/project --engine codex --task 'Run the tests'
```

Project discovery walks upwards to the first `.kinic/config.toml` or Git root,
matching existing connection discovery. Explicit CLI file paths retain the
invocation directory as their base. Relative paths inside legacy JSON retain
legacy interpretation; TOML paths use their defining file's directory. Hooks use
their event/session cwd; a conflicting explicit hook cwd is rejected.

`--state-dir` takes precedence over `KINIC_LEARNING_HOME`, then TOML's
`learning.state_dir`, then `~/.kinic/learning`. Setup without any existing recall
configuration creates a starter project budget of 4096 tokens; it does not
rewrite the budget of existing TOML or legacy JSON configurations.

## Setup and changes

```sh
kinic-vfs-cli agent setup --engine dsh --executable /absolute/path/to/launcher --dry-run --json
kinic-vfs-cli agent setup --engine dsh --executable /absolute/path/to/launcher
# If replacements were reported, review them and then apply explicitly:
kinic-vfs-cli agent setup --engine dsh --executable /absolute/path/to/launcher --apply
```

Setup lists PATH candidates without running them or inspecting model responses.
When DSH has no configured/explicit executable, a unique PATH candidate is
required; otherwise choose `--executable`. An explicit bare name can be prepared
before installation; doctor will report its absence until it is available.

New files can be created on the first invocation. If any existing file would
change, setup reports `changes_pending` and writes nothing until `--apply` is
provided. `--dry-run` never writes. Reports include changed file paths, before/after
hashes, and executable-setting changes. Unknown TOML tables, comments, unrelated
marketplace entries and unmanaged plugin files are preserved. An unchanged setup
returns `unchanged`.

Executable settings default to the user file. Use `--project` to explicitly save a
machine path in project configuration. If an existing project executable would
mask a user change, setup requests `--project` instead of claiming the new user
value took effect.

`codex setup` and `dsh setup` use this same implementation. Existing DSH
`--output` and `--recall-config` flags are retained. The legacy DSH alias preserves
a configured launcher; with none configured, it can prepare artifacts with the
bare `dsh` name before installation. Pass `--executable` to pin a launcher; doctor
reports whether it is available. The default DSH package/overlay location is
`.kinic/plugins/dsh`. `--output` selects a different directory.

Codex setup prepares the self-contained plugin and marketplace entry. Installation,
plugin enablement, hook trust, restart and observed operation are separate facts.
Check the Codex plugin UI and `/hooks`, then restart when needed. Placement is
reported as prepared, not proof that hooks ran.

DSH setup prepares a package and `kinic-learning.patch.yml`. Install that package
in the chosen profile and load the overlay using DSH's supported commands. Setup
does not edit active profiles or connect to running sessions. Both adapters call
the CLI to resolve TOML and perform learning; they do not implement a second TOML
resolver. Durable hook intake and retry now belong to the CLI, as in the portable-learning
foundation. The Codex adapter has no independent learning queue or TOML parser.
Intake is partitioned by the destination, engine, project/cwd and a fingerprint of
all contributing JSON/TOML files. Portable project records pin the configured
principal, which is checked against the actual caller before replay; legacy input
without a known principal stays pending for explicit reconciliation. Existing
Python-queue files from older installations are not deleted or silently imported.

The portable foundation's versioned `.kinic-learning.json` remains the authority
for project identity, private/shared scopes, enablement and validation policy.
Its runtime values are a compatibility fallback beneath new TOML settings;
explicit JSON overrides remain highest priority. TOML may tune budget, retrieval
conditions and normal engine defaults, but may not change a portable project's
identity or scopes. Conflicting scope settings fail with an explanation. The automatic learner continues to pass its explicitly pinned project runner and
validation configuration to evaluation; those explicit snapshots outrank normal
engine defaults. Update that policy with the existing learn setup flow rather than
silently changing an evaluation's model or criteria through a runtime default.
Automatic learning still requires the existing explicit `learn setup`/enable flow; `agent
setup` does not activate it. See [portable learning](PORTABLE_LEARNING.md).

## Doctor contract

```sh
kinic-vfs-cli agent doctor
kinic-vfs-cli agent doctor --engine dsh --json
kinic-vfs-cli agent doctor --strict
```

With no engine flag, doctor checks configured engines plus common settings. It
loads configuration, checks executable attributes and default payload placement,
inspects stored identity/delegation where accessible without external commands,
and makes bounded read-only database/revision API calls when a target is known.
Each remote read (status, node/scope revision, node read and a one-item snapshot) has a five-second bound; a failed prerequisite skips dependent
API checks. An inaccessible keyring identity remains unknown; any anonymous
fallback is labeled and does not establish that identity's access. For portable
projects, doctor separately compares the resolved destination and stored caller
with the project binding. A successful remote read cannot hide a binding mismatch;
an unavailable stored caller leaves the identity comparison unknown.

For a selected keyring identity, diagnostics distinguish a missing scoped grant
(`keyring_authorization_missing`) from a matching saved grant whose credential
access has not been tested (`keyring_access_unverified`). The former points to
`kinic-vfs-cli agent setup --engine codex --authorize-keyring --apply` (use
`dsh` for that engine); the latter points to a normal `agent recall` operation.
A saved grant contains an expected identity binding, not evidence of successful
keyring access. Doctor and status never run a credential helper to validate it.

Doctor never starts an executable (including wrappers or `--version`), creates a
model/embedding request, writes to the Wiki, opens/creates queues, refreshes
credentials, creates directories/databases, retries records or repairs state.
Existing file presence does not prove model connectivity, hook activation or
write permission. Custom DSH payload locations require separate inspection.

Both doctor and status include a `readiness` report. Recall configuration and
portable automatic learning configuration are separate stages: `[learning]` in
`.kinic/config.toml` can configure recall while `.kinic-learning.json` is still
missing. In that case, `learning.project` reports `learning_project_missing` and
points to `kinic-vfs-cli learn setup --help`. A configured portable project can
also be disabled or invalid; neither is reported as ready.

Engine stages distinguish payload placement, plugin installation, persisted
plugin enablement, hook trust and observed operation. Codex enablement is read
from the selected Codex home's `config.toml` (`CODEX_HOME`, otherwise
`~/.codex`), and only describes that file's configuration. Installation and hook
trust remain unknown without reliable local evidence. File placement and an
`enabled=true` setting do not establish that the current application loaded the
plugin or executed a hook. Incomplete stages include a `next_action`; no
diagnostic invokes plugin commands or changes application settings.

Checks have `ok`, `warning`, `error`, `unknown` or `skipped`, a stable code,
evidence and a suggested next action. JSON includes `schema_version: 1`, UTC
`checked_at`, target, configuration sources and independent check results. Raw
configuration parse excerpts, credential values and remote error bodies are not
printed. Missing identity/configuration does not suppress available local checks.

Exit codes are 0 for no confirmed errors, 1 for diagnosed errors, and 2 for failure
to run/produce diagnostics. Warning/unknown normally allow 0; `--strict` makes them
1. An optional skipped check alone is not a failure. A timeout remains unknown;
it is not reported as permission denial or a missing API.

This release implements configuration/setup/ordinary doctor (proposal stage A).
`doctor --probe`, remote status refresh and a new learning-state
index are deferred. Stage B local `agent status` is described below. Existing receipts and evaluation/publication artifacts remain
the evidence; no new claim of learning quality is inferred from setup or diagnosis.

## Local learning status

```sh
kinic-vfs-cli agent status
kinic-vfs-cli agent status --cwd /path/to/project --json
kinic-vfs-cli agent status --recall-config /path/to/external-project.json --state-dir /path/to/state --json
```

`agent status` displays existing local evidence and performs no network requests,
engine/credential-helper execution, queue replay, learning, schema migration or
state creation. It uses the same cwd and state-directory precedence as other
agent commands. Explicit file paths retain the invocation directory as their
base; stdin configuration is not supported.

The report includes:

- Project/DB, configuration sources and engines. A principal from portable project
  configuration is labeled as configured, not proof of active authentication.
  A readable stored identity is checked against that binding. A destination or
  caller mismatch suppresses bound queue reads.
- Pending/acknowledged outbox records for identified runs of the selected project,
  destination and principal. Last record means local insertion order. Events
  without enough project evidence are withheld; incomplete attribution or
  truncated input makes exact counts unknown. Conflicting owners for a reused
  run ID, or a recorded repository whose workspace can no longer be resolved,
  are also withheld as unattributed evidence.
- The latest locally recorded context receipt and run. Receipt assembly does not
  prove delivery to an engine, adoption, task success or better learning quality.
- Existing learning-job states, candidate/evaluation references and sanitized
  reason codes. A recorded job state does not establish current process health.
- Pending CLI hook inputs, separately for both supported engines' current cwd/configuration
  partition. These are a different stage from outbox records, so counts are not
  added. Old configuration partitions and legacy Python adapter queues are
  excluded explicitly, rather than silently counted as empty.

JSON has `schema_version: 1`, UTC `checked_at`, `mode: local_read_only`, target,
configuration, records, context, learning, intake, publication and rollback, plus
additive `readiness` and `summary` fields. Existing fields retain their meanings.
Each available source carries its path and scope. Values without evidence remain
`unknown`/`null`; partially readable data is `partial`. Configuration or source
errors produce partial reports without raw parser, transcript or error bodies.
A successfully produced report exits 0, including unknown/partial sections;
use doctor for connection diagnosis and its diagnostic exit-code contract.

The summary exposes pending outbox events, the latest observed send outcome,
recorded candidate/job states, and the last actual context delivery. Pending
hook inputs remain separate. Send outcomes use persisted delivery timestamps
when available; an attempt newer than the last result remains unknown. Delivery
metadata is shared by the selected destination and principal across projects.
Receipt assembly is not actual engine delivery, so `last_context_delivered`
remains unknown when no delivery evidence exists. A local run record establishes
recorded activity only, not that a trusted application hook produced it.

Existing events and jobs do not persist reliable event timestamps. Status
therefore shows event time as unknown. A storage-file modification time is
labeled as such and is never substituted for an event or send time. Remote
publication/rollback details remain unknown without remote evidence. Even a job
recorded as published is not remote verification of its publication artifact.

SQLite reads use a dedicated read-only path with a short lock timeout, without
opening the creation-capable outbox or job APIs. Live WAL/shared-memory files and
rollback journals are reported as unavailable to avoid modifying sidecars or
pretending an incomplete checkpoint is current. Retry status after the writer
closes; status does not checkpoint, unlock or repair anything. Missing, locked,
corrupt and unsupported stores leave other sections available. Each source is
read independently; the report is not an atomic system-wide snapshot. Reads are
bounded to 4096 records/jobs/inputs, 1 MiB per body and 16 MiB of returned bodies per database or inbox source;
truncation is explicit and never becomes an exact pending count. SQLite may scan other rows while selecting the current scope. Local startup
configuration and stored identity files must be regular files of at most 8 MiB;
oversized or nonregular files leave the relevant evidence unavailable.

This implements proposal stage B. `doctor --probe`, `status --refresh` and new
observation indices remain conditional additions, based on operational gaps.


## Claude Code

This source revision adds `claude` alongside `codex` and `dsh` as an engine.
Use a CLI built from this revision until a release containing this feature is available.

```sh
kinic-vfs-cli agent setup --engine claude --dry-run --json
kinic-vfs-cli agent setup --engine claude
# Existing file replacements require an explicit apply:
kinic-vfs-cli agent setup --engine claude --apply
kinic-vfs-cli agent doctor --engine claude --json
```

Setup prepares the bundled plugin and local marketplace at
`~/.claude/plugins/kinic`, plus the shared engine configuration. It leaves
`~/.claude/settings.json`, unrelated plugins and automatic-learning enrollment
unchanged. Register that directory as a local marketplace in Claude Code, install
the plugin, review `/hooks`, and restart if needed:

```sh
claude plugin marketplace add "$HOME/.claude/plugins/kinic"
claude plugin install kinic-skill-recorder@kinic
```

These are explicit application activation steps. Generic
`--install-plugin` currently applies only to Codex. Custom Claude configuration
locations require separate inspection; doctor checks the default location only.

The older `kinic-vfs-cli claude setup` command still installs and enables the
recorder through its existing settings path. It does not create a portable
learning project or enable learning jobs. In an unconfigured project, the new
learning hooks skip their work while skill and SessionEnd recording remain
available. In a configured project, UserPromptSubmit supplies recall context,
PostToolUse records bounded metadata and Stop retains a redacted current-turn
snapshot and queues the existing finite learning job. A Stop notification is not
a successful-task attestation. Identical Stop retries preserve one observation. A genuine continuation retains
a new immutable snapshot and refreshes the existing job against the complete
evidence generation, rather than reusing its earlier candidate. An operator pause
or failed-model pause is not automatically resumed. Evidence arriving after a
completed or ambiguous publication is retained and reported for explicit
reconciliation; it does not automatically republish knowledge.

For CLI-owned runs, configure Claude Code **2.1.286 or newer**. The runner uses
`claude --print --bare --restricted` with structured `stream-json` output. Bare
mode disables hooks, plugins, CLAUDE.md and automatic MCP discovery, preventing
learning inference from recursively recording itself. It also **does not use
subscription OAuth/keychain login**: provide existing API or supported provider
credentials in the environment. No setup command obtains or copies credentials.
Ordinary interactive Claude Code sessions keep their normal login; this
credential requirement applies to the owned runner, not the interactive hooks.

Optional shared configuration:

```toml
[agents.claude]
executable = "claude"
model = "sonnet"
reasoning_effort = "high"
timeout_seconds = 600
inherited_environment = ["ANTHROPIC_API_KEY"]
```

Omit model and effort to retain Claude's defaults. Supported explicit effort
values are `low`, `medium`, `high`, `xhigh` and `max`; the chosen model must support
the level. TOML stores environment variable names, never secret values. For
isolated evaluation, list the credential variables in `inherited_environment` so
they are available after the evaluator clears the environment.

```sh
kinic-vfs-cli agent run --engine claude --task 'Fix the regression and run the tests'
kinic-vfs-cli learn setup --project-root . --runner-file /absolute/path/claude-runner.json
kinic-vfs-cli agent status --json
```

A runner JSON for the separate learning registration can be:

```json
{"engine":"claude","executable":"claude","model":"sonnet","timeout_seconds":600,"inherited_environment":["ANTHROPIC_API_KEY"]}
```

The runner checks its executable version only when explicitly executing a task.
Setup and doctor never start Claude or a model; authentication, model access,
plugin activation and observed operation remain unverified until exercised.

Read-only proposal/source-assessment inference exposes only `Read`, `Glob` and
`Grep`, denies MCP, disables hooks and rejects extra arguments that could widen
policy. This is a Claude tool restriction, **not an OS sandbox**. Coding tasks and
coding-suite evaluation expose `Edit`, `Write` and `Bash` as well, with explicit
tool permission and no bypass-permissions flag. Evaluation runs in an exported
workspace and checks allowed paths; shell commands are not confined by a new OS
sandbox. Use an appropriately isolated execution environment for untrusted coding
tasks. User/project settings and installed plugins are not loaded by owned bare
runs. Shared runner environment settings cannot re-enable Claude customizations;
provider-selection variables remain supported. `extra_args` are unsupported for
Claude; use the typed model/effort/limit fields instead.

The existing candidate, evaluation, promotion and rollback rules are unchanged.
Without a validation suite, a proposal remains a candidate. Missing terminal
results, permission denials, failed results, nonzero exits, timeouts and malformed
output are not successful runs. The transport removes thinking blocks before
retaining events. A passing fake-CLI test proves this adapter's contract, not
native Claude compatibility or improved learning quality.

References: [programmatic execution](https://code.claude.com/docs/en/headless),
[CLI options](https://code.claude.com/docs/en/cli-reference), and
[hook events](https://code.claude.com/docs/en/hooks).
