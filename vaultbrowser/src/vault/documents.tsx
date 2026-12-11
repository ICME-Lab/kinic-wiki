import { useState, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import {
  ArrowLeftRight,
  Check,
  Download,
  Eye,
  FileKey2,
  FileText,
  History,
  KeyRound,
  LoaderCircle,
  Paperclip,
  Pencil,
  Plus,
  Save,
  Search,
  Star,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { bytes, type Item, type VaultClient } from "@kinic/vault-client";
import { utf8 } from "@kinic/vault-crypto";
import {
  type CredentialCustomField,
  buildCredentialMetadata,
  extractDomains,
  matchesMetadataQuery,
  parseCredential,
  parseTagsInput,
  serializeCredential,
  truncateMetadataText,
} from "@kinic/vault-crypto/credential";
import { b64, type Metadata } from "@kinic/vault-crypto/documents";
import type { Revision } from "@kinic/vault-client/contracts";
import { MarkdownEditor } from "@kinic/ui/editor";
import { credentialProblem, emptyLogin, isBlankLogin, type CredentialLogin } from "./credential";
import { CredentialLoginFields } from "./credential-login-fields";
import { EnvSecretsEditor, type EditableEnvEntry } from "./env-editor";
import {
  ENV_MIME,
  emptyEnvEntry,
  envEntriesProblem,
  isBlankEnvEntry,
  isEnvMetadata,
  parseEnvTextStrict,
  serializeEnvEntries,
} from "./env-secrets";
import {
  PASSPHRASE_MIME,
  isPassphraseMetadata,
  parsePassphrase,
  passphraseProblem,
  serializePassphrase,
} from "./passphrase";
import { PassphraseEditor } from "./passphrase-editor";
import { VaultPortabilityPanel } from "./portability";
import { VaultPreview } from "./preview";
import { VaultReadOnly } from "./read-only";
import { DocumentActions } from "./document-actions";
import { DraftGuardProvider, useDirtyDraft, useDraftGuard } from "../draft-guard";
import { VaultButton, VaultField, VaultPanel } from "./ui";
import type { VaultWork } from "./workspace";

type CategoryFilter = "all" | "favorites" | "credential" | "passphrase" | "env" | "note" | "attachment";
type EditorKind = Metadata["kind"] | "env" | "passphrase";
function Documents({
  client,
  items,
  disabled,
  writesDisabled,
  canEdit = true,
  canPurge = true,
  run,
  onCommitted,
  refresh,
}: {
  client: VaultClient;
  items: Item[];
  disabled: boolean;
  writesDisabled: boolean;
  canEdit?: boolean;
  canPurge?: boolean;
  run: VaultWork;
  onCommitted: (item: Item) => void;
  refresh: () => Promise<void>;
}) {
  const sensitiveCleanup = useCallback(
    (wipe: () => void) => client.session.addLockCleanup(wipe),
    [client],
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (disabled || event.defaultPrevented || event.altKey || event.shiftKey) return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        target !== searchInput.current &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setSearchOpen(true);
      window.requestAnimationFrame(() => searchInput.current?.focus());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disabled]);
  const [portabilityOpen, setPortabilityOpen] = useState(false);
  const [importPending, setImportPending] = useState(false);
  const closePortability = useCallback(() => setPortabilityOpen(false), []);
  const [saving, setSaving] = useState(false);
  const [noteView, setNoteView] = useState<"edit" | "preview">("edit");
  const [credentialEditing, setCredentialEditing] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "renamed">();
  const pendingRename = useRef<Item | undefined>(undefined);
  const pendingMetadata = useRef<Metadata | undefined>(undefined);
  useLayoutEffect(() => {
    const detach = client.session.addLockCleanup(() => {
      setSearchOpen(false);
      setQuery("");
      setCategory("all");
      setPortabilityOpen(false);
      setImportPending(false);
      setSaving(false);
      setNoteView("edit");
      setCredentialEditing(false);
      setSaveStatus(undefined);
      setEnvEntries([{ ...emptyEnvEntry, id: 0 }]);
      setEnvParseError(undefined);
      setPassphraseText("");
      draftGeneration.current += 1;
      pendingRename.current = undefined;
      pendingMetadata.current = undefined;
      pendingDraftGeneration.current = undefined;
    });
    return () => { detach(); };
  }, [client]);
  const [current, setCurrent] = useState<Item>();
  const [viewedRevision, setViewedRevision] = useState<Revision>();
  const historical = !!current && !!viewedRevision && viewedRevision.revision !== current.revision.revision;
  const [viewedMetadata, setViewedMetadata] = useState<Metadata>();
  const [kind, setKind] = useState<EditorKind>("note");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [savedBody, setSavedBody] = useState("");
  const nextLoginId = useRef(1);
  const addLoginButton = useRef<HTMLButtonElement>(null);
  const [logins, setLogins] = useState<(CredentialLogin & { id: number; focusUsername?: boolean })[]>([{ ...emptyLogin, id: 0 }]);
  const nextEnvId = useRef(1);
  const [envEntries, setEnvEntries] = useState<EditableEnvEntry[]>([{ ...emptyEnvEntry, id: 0 }]);
  const [envParseError, setEnvParseError] = useState<string>();
  const [passphraseText, setPassphraseText] = useState("");
  const draftGeneration = useRef(0);
  const pendingDraftGeneration = useRef<number | undefined>(undefined);
  const [extraUrls, setExtraUrls] = useState("");
  const [totp, setTotp] = useState("");
  const [customFields, setCustomFields] = useState<CredentialCustomField[]>([]);
  const [favorite, setFavorite] = useState(false);
  const [tagsText, setTagsText] = useState("");
  // Focus moves to Add login after the confirm dialog has closed and returned focus.
  const focusAddLogin = useRef(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!focusAddLogin.current) return;
    focusAddLogin.current = false;
    addLoginButton.current?.focus();
  }, [logins]);
  const [file, setFile] = useState<File>();
  const [editorKey, setEditorKey] = useState(0);
  const [history, setHistory] = useState<{
    entries: Revision[];
    cursor?: bigint;
    visible: boolean;
  }>();
  const historyLabel = history?.visible ? "Hide version history" : "Show version history";
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const focusHistory = useRef(false);
  useLayoutEffect(() => {
    if (!focusHistory.current || disabled) return;
    focusHistory.current = false;
    historyHeading.current?.focus();
  }, [disabled, history]);
  const [progress, setProgress] = useState(0);
  const [dirty, setDirty] = useState(false);
  const guard = useDraftGuard();
  useDirtyDraft(dirty, client);
  const editorEpoch=useRef(0);
  const reset = () => {
    editorEpoch.current++;
    setSaveStatus(undefined);
    setCurrent(undefined);
    setViewedRevision(undefined);
    setViewedMetadata(undefined);
    setTitle("");
    setBody("");
    setSavedBody("");
    setLogins([{ ...emptyLogin, id: 0 }]);
    setEnvEntries([{ ...emptyEnvEntry, id: 0 }]);
    setEnvParseError(undefined);
    setPassphraseText("");
    draftGeneration.current += 1;
    setExtraUrls("");
    setTotp("");
    setCustomFields([]);
    setFavorite(false);
    setTagsText("");
    setNotesOpen(false);
    setFile(undefined);
    setHistory(undefined);
    setProgress(0);
    setDirty(false);
    setNoteView("edit");
    setCredentialEditing(false);
    setEditorKey((k) => k + 1);
  };
  const startNewDocument = () => {
    reset();
    setKind("note");
    const ticket = client.session.capture();
    requestAnimationFrame(() => {
      if (client.session.capture() === ticket) titleInput.current?.focus();
    });
  };
  const open = async (item: Item, revision: Revision = item.revision) => {
    const g = client.session.capture();
    const epoch = editorEpoch.current;
    const sameDocument = current && b64(bytes(current.revision.object)) === b64(bytes(item.revision.object));
    const retainedHistory = sameDocument ? history : undefined;
    if (revision.deleted) {
      reset();
      setCurrent(item);
      setTitle(item.metadata.title);
      setKind(isPassphraseMetadata(item.metadata) ? "passphrase" : isEnvMetadata(item.metadata) ? "env" : item.metadata.kind);
      return;
    }
    const doc = await client.read(revision);
    try {
      client.session.check(g);
      if (editorEpoch.current !== epoch) return;
      const text = new TextDecoder().decode(doc.plaintext);
      const record = doc.metadata.kind === "credential" ? parseCredential(text) : undefined;
      const isEnv = isEnvMetadata(doc.metadata);
      const isPassphrase = isPassphraseMetadata(doc.metadata);
      reset();
      setCurrent(item);
      setViewedRevision(revision);
      setViewedMetadata(doc.metadata);
      setHistory(retainedHistory);
      setTitle(doc.metadata.title);
      setKind(isPassphrase ? "passphrase" : isEnv ? "env" : doc.metadata.kind);
      if (record) {
        const parsedLogins: CredentialLogin[] = [
          { username: record.username, password: record.password, url: record.URL },
          ...(record.additionalLogins ?? []).map((entry) => ({
            username: entry.username,
            password: entry.password,
            url: entry.URL,
          })),
        ];
        setLogins(parsedLogins.map((login) => ({ ...login, id: nextLoginId.current++ })));
        const others = record.urls.filter((entry) => entry !== record.URL);
        setExtraUrls(others.join("\n"));
        setTotp(record.totp);
        setCustomFields(record.customFields);
        setBody(record.notes);
        setFavorite(record.favorite || doc.metadata.favorite === true);
        setTagsText((record.tags.length ? record.tags : doc.metadata.tags ?? []).join(", "));
      } else if (isPassphrase) {
        const parsed = parsePassphrase(text);
        setPassphraseText(parsed.phrase);
        setBody(parsed.notes);
        setSavedBody(parsed.notes);
        setFavorite(doc.metadata.favorite === true);
        setTagsText((doc.metadata.tags ?? []).join(", "));
      } else if (isEnv) {
        const parsed = parseEnvTextStrict(text, { rejectInvalidLines: true });
        if (parsed.error) {
          setEnvParseError(parsed.error);
          setEnvEntries([{ ...emptyEnvEntry, id: nextEnvId.current++ }]);
        } else {
          setEnvParseError(undefined);
          setEnvEntries(
            (parsed.entries.length > 0 ? parsed.entries : [emptyEnvEntry]).map((entry) => ({
              ...entry,
              id: nextEnvId.current++,
            })),
          );
        }
        setBody(text);
        setSavedBody(text);
        setFavorite(doc.metadata.favorite === true);
        setTagsText((doc.metadata.tags ?? []).join(", "));
      } else if (doc.metadata.kind === "note") {
        setBody(text);
        setSavedBody(text);
        setFavorite(doc.metadata.favorite === true);
        setTagsText((doc.metadata.tags ?? []).join(", "));
      }
    } finally {
      doc.plaintext.fill(0);
    }
  };
  const editorMetadata = (): Metadata => {
    const base: Metadata = {
      ...current?.metadata,
      kind: kind === "env" || kind === "passphrase" ? "note" : kind,
      title,
    };
    if (kind === "env") {
      base.mime = ENV_MIME;
    } else if (kind === "passphrase") {
      base.mime = PASSPHRASE_MIME;
    } else if (kind === "note" && (base.mime === ENV_MIME || base.mime === PASSPHRASE_MIME)) {
      delete base.mime;
    }
    if (file) {
      base.filename = file.name;
      base.mime = file.type;
    }
    return base;
  };
  const confirmed = (
    ticket: number,
    revision: Revision,
    metadata: Metadata = editorMetadata(),
    savedGeneration?: number,
  ) => {
    client.session.check(ticket);
    const item = { revision, metadata };
    editorEpoch.current++;
    setCurrent(item);
    setViewedRevision(undefined);
    setViewedMetadata(metadata);
    const stillMatches =
      savedGeneration === undefined || savedGeneration === draftGeneration.current;
    if (stillMatches) {
      setSavedBody(body);
      setDirty(false);
      setCredentialEditing(false);
    }
    setProgress(0);
    setHistory(undefined);
    onCommitted(item);
    if (stillMatches) setSaveStatus("saved");
  };
  const isCurrentBase = (item: Item) =>
    current?.revision.revision === item.revision.revision &&
    b64(bytes(current.revision.object)) === b64(bytes(item.revision.object));
  const finishRename = (ticket: number, renamed: Item, revision: Revision) => {
    client.session.check(ticket);
    pendingRename.current = undefined;
    setProgress(0);
    const item = { revision, metadata: renamed.metadata };
    if (isCurrentBase(renamed)) {
      setCurrent(item);
      setHistory(undefined);
      if (!historical) {
        setViewedRevision(undefined);
        setViewedMetadata(renamed.metadata);
        setTitle(renamed.metadata.title);
      }
    }
    onCommitted(item);
    setSaveStatus("renamed");
  };
  const rename = (item: Item, name: string) => run(async () => {
    const ticket = client.session.capture();
    const doc = await client.read(item.revision);
    let plaintext = doc.plaintext;
    try {
      client.session.check(ticket);
      if (doc.metadata.kind === "credential") {
        const credential: unknown = JSON.parse(new TextDecoder().decode(plaintext));
        if (!credential || typeof credential !== "object" || Array.isArray(credential))
          throw Error("InvalidInput");
        plaintext = utf8.encode(JSON.stringify({ ...credential, label: name }));
      }
      const renamed = { ...item, metadata: { ...doc.metadata, title: name } };
      pendingRename.current = renamed;
      const revision = await client.save(renamed.metadata, plaintext, item, (n) => {
        client.session.check(ticket);
        setProgress(n);
      });
      finishRename(ticket, renamed, revision);
    } finally {
      if (plaintext !== doc.plaintext) plaintext.fill(0);
      doc.plaintext.fill(0);
      if (!client.hasPendingSave) pendingRename.current = undefined;
    }
  });
  const save = () => {
    if (readOnly || !dirty || saveProblem) return;
    run(async () => {
      const g = client.session.capture();
      let plain: Uint8Array | undefined;
      setSaving(true);
      try {
        const documentTitle = truncateMetadataText(title, 512);
        let metadata: Metadata = { kind: kind === "env" || kind === "passphrase" ? "note" : kind, title: documentTitle };
        const parsedTags = parseTagsInput(tagsText);
        let savedEnvText: string | undefined;
        if (kind === "attachment") {
          if (!file || file.size > 10 * 1024 * 1024) throw Error("SizeLimit");
          plain = new Uint8Array(await file.arrayBuffer());
          metadata = { ...metadata, filename: file.name, mime: file.type };
        } else if (kind === "credential") {
          const [primary = emptyLogin, ...additional] = logins.filter((login) => !isBlankLogin(login));
          const extraUrlList = extraUrls
            .split(/\r?\n/)
            .map((entry) => entry.trim())
            .filter(Boolean);
          const credentialPayload = {
            label: documentTitle,
            username: primary.username,
            password: primary.password,
            URL: primary.url,
            urls: [primary.url, ...extraUrlList].filter(Boolean),
            additionalLogins: additional.map(({ username, password, url }) => ({
              username,
              password,
              URL: url,
            })),
            totp: totp.trim(),
            customFields,
            notes: body,
            favorite,
            tags: parsedTags,
          };
          metadata = buildCredentialMetadata(documentTitle, credentialPayload);
          plain = utf8.encode(serializeCredential(credentialPayload));
        } else if (kind === "passphrase") {
          metadata = {
            kind: "note",
            title: documentTitle,
            mime: PASSPHRASE_MIME,
            ...(favorite ? { favorite: true } : {}),
            ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
          };
          plain = utf8.encode(serializePassphrase({ phrase: passphraseText, notes: body }));
        } else if (kind === "env") {
          metadata = {
            kind: "note",
            title: documentTitle,
            mime: ENV_MIME,
            ...(favorite ? { favorite: true } : {}),
            ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
          };
          savedEnvText = serializeEnvEntries(envEntries);
          plain = utf8.encode(savedEnvText);
        } else {
          metadata = {
            kind: "note",
            title: documentTitle,
            ...(favorite ? { favorite: true } : {}),
            ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
          };
          plain = utf8.encode(body);
        }
        if (kind !== "attachment" && plain.length > 256 * 1024) throw Error("SizeLimit");
        client.session.check(g);
        const savedGeneration = draftGeneration.current;
        pendingMetadata.current = metadata;
        pendingDraftGeneration.current = savedGeneration;
        const revision = await client.save(metadata, plain, current, (n) => {
          client.session.check(g);
          setProgress(n);
        });
        client.session.check(g);
        confirmed(g, revision, metadata, savedGeneration);
        if (kind === "credential") setLogins(current => current.filter(login => !isBlankLogin(login)));
        if (kind === "env" && savedGeneration === draftGeneration.current) {
          if (savedEnvText !== undefined) {
            setBody(savedEnvText);
            setSavedBody(savedEnvText);
          }
          setEnvEntries((current) =>
            current
              .filter((entry) => !isBlankEnvEntry(entry))
              .map((entry) => ({ ...entry, key: entry.key.trim() })),
          );
        }
      } finally {
        plain?.fill(0);
        if (!client.hasPendingSave) {
          pendingMetadata.current = undefined;
          pendingDraftGeneration.current = undefined;
        }
        setSaving(false);
      }
    });
  };
  const download = async (revision: Revision) => {
    if (!canEdit && (kind === "credential" || kind === "env" || kind === "passphrase")) return;
    const g = client.session.capture();
    const doc = await client.read(revision);
    try {
      client.session.check(g);
      if (!canEdit && (doc.metadata.kind === "credential" || isEnvMetadata(doc.metadata) || isPassphraseMetadata(doc.metadata))) return;
      const ext =
        doc.metadata.mime === "application/pdf"
          ? ".pdf"
          : doc.metadata.mime === ENV_MIME
            ? ".env"
            : doc.metadata.mime === PASSPHRASE_MIME
              ? ".json"
              : ".bin";
      client.session.download(
        doc.plaintext,
        `document-${b64(bytes(revision.object))}-revision-${revision.revision}${ext}`,
      );
    } finally {
      doc.plaintext.fill(0);
    }
  };
  const changed = () => {
    draftGeneration.current += 1;
    setDirty(true);
    setSaveStatus(undefined);
  };
  const pendingSave = client.hasPendingSave;
  const saved = saveStatus === "saved";
  const displayedRevision = viewedRevision ?? current?.revision;
  const displayedObject = displayedRevision && b64(bytes(displayedRevision.object));
  const readOnly =
    !canEdit || disabled || writesDisabled || pendingSave || !!displayedRevision?.deleted || historical;
  const usesEditToggle = kind === "credential" || kind === "passphrase";
  const credentialReadOnly = readOnly || (usesEditToggle && !!current && !credentialEditing);
  const byteCount =
    kind === "env"
      ? utf8.encode(serializeEnvEntries(envEntries)).length
      : utf8.encode(body).length;
  const saveProblem =
    kind === "credential"
      ? credentialProblem(logins)
      : kind === "passphrase"
        ? passphraseProblem(passphraseText)
        : kind === "env"
          ? envParseError ?? envEntriesProblem(envEntries)
          : undefined;
  const showNotes = notesOpen || body !== "";
  const kindLabel = (k: EditorKind) =>
    k === "credential"
      ? "Login"
      : k === "passphrase"
        ? "Passphrase"
        : k === "env"
          ? "Env / Secrets"
          : k === "attachment"
            ? "Attachment"
            : "Note";
  const visibleItems = items.filter(({ metadata }) =>
    (category === "all" ||
      (category === "favorites"
        ? metadata.favorite === true
        : category === "passphrase"
          ? isPassphraseMetadata(metadata)
          : category === "env"
            ? isEnvMetadata(metadata)
            : category === "note"
              ? metadata.kind === "note" && !isEnvMetadata(metadata) && !isPassphraseMetadata(metadata)
              : metadata.kind === category)) &&
    matchesMetadataQuery(metadata, query)
  );
  const extractedDomains = extractDomains([
    ...logins.map((entry) => entry.url),
    ...extraUrls.split(/\r?\n/),
  ]);
  return (
    <VaultPanel label="Private documents" sensitive className="vault-documents">
      {saveStatus === "renamed" ? (
        <output aria-live="polite">Name changed.</output>
      ) : null}
      <output className="sr-only" aria-live="polite">
        {saving ? "Saving document…" : saved ? "Saved." : ""}
      </output>
      {canEdit && portabilityOpen ? (
        <VaultPortabilityPanel
          client={client}
          items={items}
          disabled={disabled || (pendingSave && !importPending)}
          writesDisabled={writesDisabled}
          run={run}
          onPendingSaveChange={setImportPending}
          onClose={closePortability}
          refresh={refresh}
        />
      ) : null}
      {canEdit && pendingSave && !importPending ? (
        <div className="vault-notice vault-notice--warn vault-pending-save">
          <output>
            {disabled
              ? "An encrypted save is in progress."
              : "The encrypted save is paused. Resume this save, or cancel its unfinished upload before editing. Closing this Vault discards the local save job."}
          </output>
          <div>
            <VaultButton
              size="sm"
              tone="primary"
              disabled={disabled}
              onClick={() =>
                run(async () => {
                  const ticket = client.session.capture();
                  const renamed = pendingRename.current;
                  if (!renamed) setSaving(true);
                  try {
                    const revision = await client.resumeSave((n) => {
                      client.session.check(ticket);
                      setProgress(n);
                    });
                    if (renamed) finishRename(ticket, renamed, revision);
                    else confirmed(ticket, revision, pendingMetadata.current, pendingDraftGeneration.current);
                  } finally {
                    setSaving(false);
                    if (!client.hasPendingSave) {
                      pendingRename.current = undefined;
                      pendingMetadata.current = undefined;
                      pendingDraftGeneration.current = undefined;
                    }
                  }
                })
              }
            >
              Resume save
            </VaultButton>
            <VaultButton
              size="sm"
              disabled={disabled}
              onClick={() =>
                run(async () => {
                  const ticket = client.session.capture();
                  const renamed = pendingRename.current;
                  let revision: Revision | undefined;
                  const result = await client.cancelSave((committed) => { revision = committed; });
                  client.session.check(ticket);
                  pendingRename.current = undefined;
                  if ("Committed" in result) {
                    if (!revision) throw Error("InvalidReceipt");
                    if (renamed) finishRename(ticket, renamed, revision);
                    else {
                      onCommitted({ revision, metadata: pendingMetadata.current ?? editorMetadata() });
                      reset();
                      setSaveStatus("saved");
                    }
                  } else {
                    setProgress(0);
                    await refresh();
                  }
                  pendingMetadata.current = undefined;
                })
              }
            >
              Cancel save
            </VaultButton>
          </div>
        </div>
      ) : null}
      <div className="vault-document-grid">
        <div className="vault-document-list">
          <div className="vault-list-actions">
            <VaultButton
              tone="ghost"
              size="icon"
              aria-label="Search and filter documents"
              title="Search and filter documents (⌘K / Ctrl+K)"
              aria-expanded={searchOpen}
              disabled={disabled}
              onClick={() => {
                setSearchOpen(!searchOpen);
                if (searchOpen) {
                  setQuery("");
                  setCategory("all");
                }
              }}
            >
              <Search size={16} aria-hidden />
            </VaultButton>
            {canEdit ? (
              <>
                <VaultButton
                  tone="ghost"
                  size="icon"
                  aria-label="Import / Export"
                  title="Import / Export"
                  aria-expanded={portabilityOpen}
                  disabled={disabled || pendingSave}
                  onClick={() => setPortabilityOpen((open) => !open)}
                >
                  <ArrowLeftRight size={16} aria-hidden />
                </VaultButton>
                <VaultButton
                  tone="primary"
                  size="icon"
                  aria-label="New document"
                  title="New document"
                  disabled={disabled || pendingSave}
                  onClick={() => guard.protect(startNewDocument)}
                >
                  <Plus size={16} aria-hidden />
                </VaultButton>
              </>
            ) : null}
          </div>
          {searchOpen ? (
            <div className="vault-search">
              <div className="vault-search-input">
                <Search size={15} aria-hidden />
                <VaultField
                  ref={searchInput}
                  label="Search this Vault locally"
                  labelHidden
                  type="search"
                  placeholder="Search titles, domains, usernames… (⌘K)"
                  value={query}
                  disabled={disabled}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      if (query) {
                        setQuery("");
                      } else {
                        setSearchOpen(false);
                        setCategory("all");
                      }
                    }
                  }}
                />
              </div>
              <fieldset
                className="vault-category-filters"
                aria-label="Filter by category"
              >
                {(
                  [
                    ["all", "All"],
                    ["favorites", "Favorites"],
                    ["credential", "Logins"],
                    ["passphrase", "Passphrases"],
                    ["env", "Secrets"],
                    ["note", "Notes"],
                    ["attachment", "Files"],
                  ] as const
                ).map(([value, label]) => (
                  <VaultButton
                    key={value}
                    size="sm"
                    tone={category === value ? "primary" : "ghost"}
                    aria-pressed={category === value}
                    disabled={disabled}
                    onClick={() => setCategory(value)}
                  >
                    {label}
                  </VaultButton>
                ))}
              </fieldset>
            </div>
          ) : null}
          <div className="vault-document-items">
            {visibleItems.map((item) => (
              <div className="vault-document-card" key={b64(bytes(item.revision.object))}>
              <VaultButton
                disabled={disabled || pendingSave}
                aria-pressed={displayedObject === b64(bytes(item.revision.object))}
                onClick={() => {
                  if (
                    displayedRevision &&
                    displayedObject === b64(bytes(item.revision.object)) &&
                    displayedRevision.revision === item.revision.revision &&
                    displayedRevision.deleted === item.revision.deleted
                  ) return;
                  guard.protect(() => run(() => open(item)));
                }}
                className="vault-document-item"
              >
                <span className="vault-document-icon" aria-hidden>
                  {item.metadata.kind === "credential" ? (
                    <FileKey2 size={16} />
                  ) : isPassphraseMetadata(item.metadata) ? (
                    <KeyRound size={16} />
                  ) : isEnvMetadata(item.metadata) ? (
                    <Terminal size={16} />
                  ) : item.metadata.kind === "attachment" ? (
                    <Paperclip size={16} />
                  ) : (
                    <FileText size={16} />
                  )}
                </span>
                <span className="vault-document-text">
                  <span>
                    {item.metadata.title || "Untitled"}
                    {item.revision.deleted ? " (deleted)" : ""}
                  </span>
                  {item.metadata.favorite || item.metadata.username || item.metadata.domains?.[0] ? (
                    <span aria-hidden className="vault-document-meta">
                      {item.metadata.favorite ? (
                        <Star size={11} className="vault-meta-star" />
                      ) : null}
                      {item.metadata.username || item.metadata.domains?.[0]}
                    </span>
                  ) : null}
                </span>
              </VaultButton>
              {canEdit && (canPurge || !item.revision.deleted) ? <DocumentActions
                key={String(item.revision.revision)}
                item={item}
                client={client}
                disabled={disabled || pendingSave}
                writesDisabled={writesDisabled}
                canPurge={canPurge}
                onRename={rename}
                onDelete={(target, permanent) => run(async () => {
                  const ticket = client.session.capture();
                  const epoch = editorEpoch.current;
                  if (permanent) await client.purgeObject(target.revision);
                  else await client.deleteObject(target.revision);
                  client.session.check(ticket);
                  if (current && b64(bytes(current.revision.object)) === b64(bytes(target.revision.object)) && editorEpoch.current === epoch) reset();
                  await refresh();
                })}
              /> : null}
              </div>
            ))}
            {!items.length ? (
              <p className="vault-document-empty">
                {canEdit ? "No documents yet. Create a note, credential or attachment." : "No documents yet."}
              </p>
            ) : null}
          </div>
        </div>
        <div className="vault-document-editor">
          {historical ? (
            <div className="vault-notice" aria-label="Historical version">
              <span>Viewing revision {String(viewedRevision!.revision)} · Read-only</span>
              <VaultButton size="sm" disabled={disabled || pendingSave} onClick={() => guard.protect(() => run(() => open(current!)))}>
                Return to latest version
              </VaultButton>
            </div>
          ) : null}
          <div className="vault-editor-head">
            <div className="vault-editor-bar-title">
              {canEdit ? (
                <VaultField
                  ref={titleInput}
                  fieldClassName="vault-editor-title"
                  label="Document title"
                  labelHidden
                  placeholder="Untitled"
                  value={title}
                  maxLength={512}
                  disabled={readOnly}
                  readOnly={credentialReadOnly && !readOnly}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    changed();
                  }}
                />
              ) : current ? (
                <h3 className="vault-editor-readonly-title">{title || "Untitled"}</h3>
              ) : null}
            </div>
            <div className="vault-editor-bar-actions">
              {current ? <span className="vault-editor-kind-badge">{kindLabel(kind)}</span> : canEdit ? (
                <label className="vault-field vault-editor-kind">
                  <span className="sr-only">Document type</span>
                  <select
                    className="vault-select"
                    value={kind}
                    disabled={readOnly}
                    onChange={(e) => {
                      const nextKind = e.target.value as EditorKind;
                      if (nextKind === "env" && kind === "note") {
                        if (!body.trim()) {
                          setEnvEntries([{ ...emptyEnvEntry, id: nextEnvId.current++ }]);
                        } else {
                          const parsed = parseEnvTextStrict(body);
                          if (parsed.error) return;
                          setEnvEntries(
                            parsed.entries.length > 0
                              ? parsed.entries.map((entry) => ({ ...entry, id: nextEnvId.current++ }))
                              : [{ ...emptyEnvEntry, id: nextEnvId.current++ }],
                          );
                        }
                      } else if (nextKind === "note" && kind === "env") {
                        setBody(serializeEnvEntries(envEntries));
                      }
                      setKind(nextKind);
                      changed();
                    }}
                  >
                    <option value="note">Note</option>
                    <option value="env">Env / Secrets</option>
                    <option value="credential">Credential</option>
                    <option value="passphrase">Passphrase</option>
                    <option value="attachment">Attachment</option>
                  </select>
                </label>
              ) : null}
              {canEdit && kind === "note" && !displayedRevision?.deleted ? (
                <fieldset className="vault-view-switch">
                  <legend className="sr-only">Note view</legend>
                  <VaultButton size="icon" tone="ghost" className="vault-icon-button" aria-label="Edit" title="Edit" aria-pressed={noteView === "edit"} onClick={() => setNoteView("edit")}><Pencil aria-hidden /></VaultButton>
                  <VaultButton size="icon" tone="ghost" className="vault-icon-button" aria-label="Preview" title="Preview" aria-pressed={noteView === "preview"} onClick={() => setNoteView("preview")}><Eye aria-hidden /></VaultButton>
                </fieldset>
              ) : null}
              {current ? (
                <>
                  <VaultButton
                    size="icon"
                    aria-label={historyLabel}
                    aria-expanded={!!history?.visible}
                    title={historyLabel}
                    tone="ghost"
                    disabled={disabled}
                    onClick={() => {
                      if (history) {
                        focusHistory.current = !history.visible;
                        setHistory({ ...history, visible: !history.visible });
                        return;
                      }
                      run(async () => {
                        const g = client.session.capture();
                        const page = await client.history(current.revision);
                        client.session.check(g);
                        focusHistory.current = true;
                        setHistory({ entries: page.entries, cursor: page.next[0], visible: true });
                      });
                    }}
                  >
                    <History size={14} aria-hidden />
                  </VaultButton>
                  {!displayedRevision?.deleted && (canEdit || (kind !== "credential" && kind !== "env" && kind !== "passphrase")) ? (
                    <VaultButton
                      size="icon"
                      aria-label="Download document"
                      title="Download document"
                      tone="ghost"
                      disabled={disabled}
                      onClick={() => run(() => download(displayedRevision!))}
                    >
                      <Download size={14} aria-hidden />
                    </VaultButton>
                  ) : null}
                </>
              ) : null}
              {progress > 0 ? (
                <output className="vault-editor-progress">
                  Upload {progress}%
                </output>
              ) : null}
              {canEdit && !displayedRevision?.deleted ? (
                usesEditToggle ? (
                  current && !credentialEditing ? (
                    <VaultButton
                      tone="ghost"
                      size="icon"
                      className="vault-icon-button"
                      aria-label={kind === "passphrase" ? "Edit passphrase" : "Edit credential"}
                      title={kind === "passphrase" ? "Edit passphrase" : "Edit credential"}
                      disabled={readOnly}
                      onClick={() => setCredentialEditing(true)}
                    >
                      <Pencil aria-hidden />
                    </VaultButton>
                  ) : (
                    <>
                      {current ? (
                        <VaultButton
                          tone="ghost"
                          size="icon"
                          className="vault-icon-button"
                          aria-label="Cancel editing"
                          title="Cancel editing"
                          disabled={readOnly || saving}
                          onClick={() => {
                            if (dirty) {
                              run(() => open(current));
                            } else {
                              setCredentialEditing(false);
                            }
                          }}
                        >
                          <X aria-hidden />
                        </VaultButton>
                      ) : null}
                      <VaultButton
                        tone="primary"
                        size="icon"
                        className="vault-editor-save"
                        aria-label={dirty || !current ? "Save document" : "Done editing"}
                        aria-busy={saving}
                        title={
                          saving
                            ? "Saving document…"
                            : dirty && saveProblem
                              ? saveProblem
                              : dirty || !current
                                ? "Save document"
                                : "Done editing"
                        }
                        disabled={readOnly || (dirty ? !!saveProblem : !current)}
                        onClick={dirty ? save : () => setCredentialEditing(false)}
                      >
                        {saving ? (
                          <LoaderCircle className="vault-save-spinner" aria-hidden />
                        ) : (
                          <Check className="vault-save-check" aria-hidden />
                        )}
                      </VaultButton>
                    </>
                  )
                ) : (
                  <VaultButton
                    tone="primary"
                    size="icon"
                    className="vault-editor-save"
                    aria-label="Save document"
                    aria-busy={saving}
                    title={saving ? "Saving document…" : saved ? "Document saved" : dirty && saveProblem ? saveProblem : "Save document"}
                    disabled={
                      readOnly || !dirty || (kind === "attachment" && !file) || !!saveProblem
                    }
                    onClick={save}
                  >
                    {saving ? <LoaderCircle className="vault-save-spinner" aria-hidden /> :
                      saved ? <Check className="vault-save-check" aria-hidden /> :
                      <Save aria-hidden />}
                  </VaultButton>
                )
              ) : null}
            </div>
          </div>
          <div className="vault-editor-body">
            {current && history?.visible ? (
              <div className="vault-history">
                <h3 ref={historyHeading} tabIndex={-1}>Version history</h3>
                {history.entries.map((revision) => (
                  <div
                    className="vault-history-row"
                    key={String(revision.revision)}
                  >
                    <span>
                      Revision {String(revision.revision)}
                      {revision.deleted ? " (deleted)" : ""}
                    </span>
                    {!revision.deleted ? (
                      <VaultButton
                        size="sm"
                        disabled={disabled || pendingSave}
                        aria-pressed={displayedRevision?.revision === revision.revision}
                        onClick={() => guard.protect(() => run(() => open(current, revision)))}
                      >
                        <Eye size={14} aria-hidden />
                        View revision {String(revision.revision)}
                      </VaultButton>
                    ) : null}
                  </div>
                ))}
                {history.cursor !== undefined ? (
                  <VaultButton
                    size="sm"
                    tone="ghost"
                    disabled={disabled}
                    onClick={() =>
                      run(async () => {
                        const g = client.session.capture(),
                          page = await client.history(
                            current.revision,
                            history.cursor,
                          );
                        client.session.check(g);
                        setHistory({
                          ...history,
                          entries: [...history.entries, ...page.entries],
                          cursor: page.next[0],
                        });
                      })
                    }
                  >
                    Load more history
                  </VaultButton>
                ) : null}
              </div>
            ) : null}
            {!displayedRevision?.deleted ? (
              !canEdit ? (
                current ? (
                  <VaultReadOnly
                    key={editorKey}
                    content={kind === "note" ? { kind, body }
                      : kind === "env" ? { kind: "env", entries: envEntries.filter((entry) => !isBlankEnvEntry(entry)), error: envParseError }
                      : kind === "passphrase" ? { kind: "passphrase", phrase: passphraseText, notes: body }
                      : kind === "credential" ? { kind, logins, notes: body }
                      : { kind }}
                  />
                ) : null
              ) : kind === "env" ? (
                envParseError ? (
                  <p className="vault-notice vault-notice--warn" role="alert">
                    This .env document could not be parsed safely ({envParseError}). Saving is disabled to preserve the stored revision.
                  </p>
                ) : (
                  <div className="vault-env-editor">
                    <EnvSecretsEditor
                      key={editorKey}
                      entries={envEntries}
                      readOnly={readOnly}
                      disabled={disabled}
                      sensitiveCleanup={sensitiveCleanup}
                      nextId={() => nextEnvId.current++}
                      onChange={(next) => {
                        setEnvEntries(next);
                        changed();
                      }}
                    />
                    {dirty && saveProblem ? <output className="vault-field-hint">{saveProblem}</output> : null}
                    <div className="vault-env-meta">
                      <VaultField
                        fieldClassName="vault-env-tags"
                        label="Tags (comma separated)"
                        placeholder="production, backend, openai"
                        value={tagsText}
                        disabled={readOnly}
                        onChange={(e) => {
                          setTagsText(e.target.value);
                          changed();
                        }}
                      />
                      <VaultButton
                        size="icon"
                        tone="ghost"
                        className={favorite ? "vault-icon-button vault-meta-star" : "vault-icon-button"}
                        aria-label={favorite ? "Favorited" : "Favorite"}
                        title={favorite ? "Favorited" : "Favorite"}
                        aria-pressed={favorite}
                        disabled={readOnly}
                        onClick={() => {
                          setFavorite((prev) => !prev);
                          changed();
                        }}
                      >
                        <Star size={14} fill={favorite ? "currentColor" : "none"} aria-hidden />
                      </VaultButton>
                    </div>
                  </div>
                )
              ) : kind === "note" ? (
                <>
                  <div className="vault-editor-frame" hidden={noteView === "preview"}>
                    <MarkdownEditor
                      key={editorKey}
                      content={body}
                      indentWithTab={false}
                      sensitiveCleanup={sensitiveCleanup}
                      disabled={readOnly}
                      lineCount={body.split("\n").length}
                      byteCount={byteCount}
                      saveState={saving ? "saving" : dirty ? "dirty" : "idle"}
                      error={null}
                      warning={
                        byteCount > 256 * 1024
                          ? "Notes are limited to 256 KiB."
                          : null
                      }
                      onChange={(value) => {
                        setBody(value);
                        changed();
                      }}
                      onRevert={() => {
                        setTitle(current?.metadata.title ?? "");
                        setBody(savedBody);
                        setDirty(false);
                        setEditorKey((k) => k + 1);
                      }}
                      onSave={save}
                    />
                  </div>
                  {noteView === "preview" ? (
                    <div className="vault-preview-pane">
                      {body.trim()
                        ? <VaultPreview content={body} />
                        : <p className="vault-preview-empty">Nothing to preview yet.</p>}
                    </div>
                  ) : null}
                </>
              ) : kind === "passphrase" ? (
                <PassphraseEditor
                  key={editorKey}
                  phrase={passphraseText}
                  notes={body}
                  editing={!credentialReadOnly}
                  readOnly={readOnly}
                  disabled={disabled}
                  favorite={favorite}
                  dirty={dirty}
                  saveProblem={saveProblem}
                  onPhraseChange={(value) => {
                    setPassphraseText(value);
                    changed();
                  }}
                  onNotesChange={(value) => {
                    setBody(value);
                    changed();
                  }}
                  onToggleFavorite={() => {
                    setFavorite((prev) => !prev);
                    changed();
                  }}
                />
              ) : kind === "credential" ? (
                <div className="vault-credential">
                  <div className="vault-credential-logins">
                    {logins.map(({ id, focusUsername, ...login }, index) => (
                      <CredentialLoginFields
                        key={`${editorKey}:${id}`}
                        login={login}
                        number={index + 1}
                        editing={!credentialReadOnly}
                        focusUsername={focusUsername}
                        readOnly={readOnly}
                        disabled={disabled}
                        onChange={(value) => {
                          setLogins((current) =>
                            current.map((entry) =>
                              entry.id === id ? { ...entry, ...value } : entry,
                            ),
                          );
                          changed();
                        }}
                        onRemove={
                          !historical && logins.length > 1
                            ? () => {
                                focusAddLogin.current = true;
                                setLogins((current) =>
                                  current.filter((entry) => entry.id !== id),
                                );
                                changed();
                              }
                            : undefined
                        }
                      />
                    ))}
                  </div>
                  <div className="vault-inline-actions vault-credential-wide">
                    {!historical && !credentialReadOnly ? (
                      <VaultButton
                        ref={addLoginButton}
                        size="sm"
                        tone="ghost"
                        className="vault-credential-add"
                        disabled={credentialReadOnly}
                        onClick={() => {
                          const id = nextLoginId.current++;
                          setLogins((current) => [
                            ...current,
                            { ...emptyLogin, id, focusUsername: true },
                          ]);
                          changed();
                        }}
                      >
                        <Plus size={14} aria-hidden />
                        Add login
                      </VaultButton>
                    ) : null}
                    {!showNotes && !credentialReadOnly ? (
                      <VaultButton
                        size="sm"
                        tone="ghost"
                        onClick={() => {
                          setNotesOpen(true);
                          requestAnimationFrame(() => notesInput.current?.focus());
                        }}
                      >
                        <Plus size={14} aria-hidden />
                        Add notes
                      </VaultButton>
                    ) : null}
                    <VaultButton
                      size="icon"
                      tone="ghost"
                      className={favorite ? "vault-icon-button vault-meta-star" : "vault-icon-button"}
                      aria-label={favorite ? "Favorited" : "Favorite"}
                      title={favorite ? "Favorited" : "Favorite"}
                      aria-pressed={favorite}
                      disabled={credentialReadOnly}
                      onClick={() => {
                        setFavorite((prev) => !prev);
                        changed();
                      }}
                    >
                      <Star size={14} fill={favorite ? "currentColor" : "none"} aria-hidden />
                    </VaultButton>
                  </div>
                  {dirty && saveProblem ? <output className="vault-field-hint vault-credential-wide">{saveProblem}</output> : null}
                  <p className="vault-field-hint vault-credential-wide">
                    The clipboard is not cleared automatically.
                  </p>
                  <label className="vault-field vault-credential-wide">
                    <span>Additional URLs (one per line)</span>
                    <textarea
                      className="vault-textarea vault-textarea--compact"
                      placeholder="https://app.example.com"
                      value={extraUrls}
                      disabled={credentialReadOnly}
                      onChange={(e) => {
                        setExtraUrls(e.target.value);
                        changed();
                      }}
                    />
                  </label>
                  {extractedDomains.length > 0 ? (
                    <div
                      className="vault-credential-wide vault-domain-pills"
                      aria-label="Indexed AutoFill domains"
                    >
                      {extractedDomains.map((domain) => (
                        <span key={domain} className="vault-domain-pill">
                          {domain}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {showNotes ? (
                    <label className="vault-field vault-credential-wide">
                      <span>Credential notes</span>
                      <textarea
                        ref={notesInput}
                        className="vault-textarea"
                        value={body}
                        disabled={credentialReadOnly}
                        onChange={(e) => {
                          setBody(e.target.value);
                          changed();
                        }}
                      />
                    </label>
                  ) : null}
                </div>
              ) : (
                <div className="vault-attachment">
                  <Upload size={26} aria-hidden />
                  {viewedMetadata?.filename ? <p>{viewedMetadata.filename}</p> : null}
                  <VaultField
                    key={`file-${editorKey}`}
                    label="Attachment (10 MiB maximum)"
                    type="file"
                    disabled={readOnly}
                    onChange={(e) => {
                      setFile(e.target.files?.[0]);
                      changed();
                    }}
                  />
                </div>
              )
            ) : (
              <p className="vault-notice vault-deleted-note">
                This document is deleted. Historical versions remain available
                until permanent deletion.
              </p>
            )}

          </div>

        </div>
      </div>
    </VaultPanel>
  );
}

export function VaultDocuments(props:Parameters<typeof Documents>[0]){return <DraftGuardProvider><Documents {...props}/></DraftGuardProvider>;}
