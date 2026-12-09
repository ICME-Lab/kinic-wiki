// Where: crates/vfs_cli_app/src/vault_env/crypto.rs
// What: Vault v3 vetKD root key verification and AES-GCM document encryption/decryption.
// Why: CLI env commands must decrypt Vault secrets with the exact same cryptographic invariants as vaultbrowser.

use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit, Payload},
};
use anyhow::{Context, Result, anyhow, bail};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use candid::Principal;
use ic_vetkeys::{EncryptedVetKey, MasterPublicKey, TransportSecretKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use vault_types::{Header, KEY_CONTEXT, KeyReply};
use zeroize::Zeroizing;

pub const DOCUMENT_V3_DOMAIN: &[u8] = b"kinic-vault/document/v3";
pub const ROOT_V3_DOMAIN: &str = "kinic-vault/root/v3";
pub const CHUNK_SIZE: usize = 1_048_576;
pub const MAX_METADATA_BYTES: usize = 8_192;
pub const MAX_MANIFEST_BYTES: usize = 65_536;
pub const MAX_NOTE_BYTES: usize = 256 * 1024;
pub const MAX_ATTACHMENT_BYTES: usize = 10 * CHUNK_SIZE;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VaultContext {
    pub canister: Principal,
    pub owner: Principal,
    pub vault: [u8; 16],
    pub nonce: [u8; 32],
    pub key_name: String,
}

impl VaultContext {
    pub fn from_header(canister: Principal, owner: Principal, header: &Header) -> Result<Self> {
        if canister == Principal::anonymous() || canister.as_slice().is_empty() {
            bail!("invalid Vault canister principal");
        }
        if owner == Principal::anonymous() || owner.as_slice().is_empty() {
            bail!("invalid Vault owner principal");
        }
        let vault: [u8; 16] = header
            .id
            .as_slice()
            .try_into()
            .map_err(|_| anyhow!("invalid Vault id length: expected 16 bytes"))?;
        let nonce: [u8; 32] = header
            .nonce
            .as_slice()
            .try_into()
            .map_err(|_| anyhow!("invalid Vault nonce length: expected 32 bytes"))?;
        if header.key_name.is_empty() || header.key_name.len() > 64 {
            bail!("invalid Vault key_name");
        }
        Ok(Self {
            canister,
            owner,
            vault,
            nonce,
            key_name: header.key_name.clone(),
        })
    }
}

fn push_sized(out: &mut Vec<u8>, bytes: &[u8]) -> Result<()> {
    let len: u32 = bytes
        .len()
        .try_into()
        .map_err(|_| anyhow!("length-prefixed field exceeds u32"))?;
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(bytes);
    Ok(())
}

pub fn context_input(context: &VaultContext) -> Result<Vec<u8>> {
    if context.canister == Principal::anonymous()
        || context.owner == Principal::anonymous()
        || context.canister.as_slice().is_empty()
        || context.owner.as_slice().is_empty()
        || context.key_name.is_empty()
        || context.key_name.len() > 64
    {
        bail!("InvalidContext");
    }
    let mut out = Vec::new();
    push_sized(&mut out, context.canister.as_slice())?;
    push_sized(&mut out, context.owner.as_slice())?;
    push_sized(&mut out, &context.vault)?;
    push_sized(&mut out, &context.nonce)?;
    push_sized(&mut out, context.key_name.as_bytes())?;
    Ok(out)
}

pub fn context_hash(context: &VaultContext) -> Result<Vec<u8>> {
    let input = context_input(context)?;
    Ok(Sha256::digest(&input).to_vec())
}

pub fn document_aad(
    context: &VaultContext,
    object: &[u8; 16],
    revision: u64,
    usage: &str,
    index: u32,
) -> Result<Vec<u8>> {
    let ctx_input = context_input(context)?;
    let mut out = Vec::new();
    push_sized(&mut out, DOCUMENT_V3_DOMAIN)?;
    push_sized(&mut out, &ctx_input)?;
    push_sized(&mut out, object)?;
    push_sized(&mut out, &revision.to_be_bytes())?;
    push_sized(&mut out, usage.as_bytes())?;
    push_sized(&mut out, &index.to_be_bytes())?;
    Ok(out)
}

// Canonical IC mainnet and PocketIC BLS12-381 G2 vetKD master public keys (same as ic-vetkeys / @icp-sdk/vetkeys).
const MAINNET_KEY_1_HEX: &str = "a9caf9ae8af0c7c7272f8a122133e2e0c7c0899b75e502bda9e109ca8193ded3ef042ed96db1125e1bdaad77d8cc60d917e122fe2501c45b96274f43705edf0cfd455bc66c3c060faa2fcd15486e76351edf91fecb993797273bbc8beaa47404";
const MAINNET_TEST_KEY_1_HEX: &str = "ad86e8ff845912f022a0838a502d763fdea547c9948f8cb20ea7738dd52c1c38dcb4c6ca9ac29f9ac690fc5ad7681cb41922b8dffbd65d94bff141f5fb5b6624eccc03bf850f222052df888cf9b1e47203556d7522271cbb879b2ef4b8c2bfb1";
const POCKETIC_KEY_1_HEX: &str = "8c800b5cff00463d26e8167369168827f1e48f4d8d60f71dd6a295580f65275b5f5f8e6a792c876b2c72492136530d0710a27522ee63977a76216c3cef9e70bfcb45b88736fc62142e7e0737848ce06cbb1f45a4a6a349b142ae5cf7853561e0";
const POCKETIC_TEST_KEY_1_HEX: &str = "9069b82c7aae418cef27678291e7f2cb1a008a500eceba7199bffca12421b07c158987c6a22618af3d1958738b2835691028801f7663d311799733286c557c8979184bb62cb559a4d582fca7d2e48b860f08ed6641aef66a059ec891889a6218";

pub fn anchored_master(key_name: &str, local: bool) -> Result<MasterPublicKey> {
    let key_hex = match (local, key_name) {
        (false, "key_1") => MAINNET_KEY_1_HEX,
        (false, "test_key_1") => MAINNET_TEST_KEY_1_HEX,
        (true, "key_1") => POCKETIC_KEY_1_HEX,
        (true, "test_key_1") => POCKETIC_TEST_KEY_1_HEX,
        _ => bail!("UnsupportedKey: {key_name}"),
    };
    let bytes = hex::decode(key_hex).context("invalid master key hex")?;
    MasterPublicKey::deserialize(&bytes)
        .map_err(|err| anyhow!("failed to deserialize master public key `{key_name}`: {err:?}"))
}

pub fn verified_root(
    context: &VaultContext,
    header_public_key: &[u8],
    reply: &KeyReply,
    transport: &TransportSecretKey,
    local: bool,
) -> Result<Zeroizing<[u8; 32]>> {
    let input = context_input(context)?;
    let pk = anchored_master(&context.key_name, local)?
        .derive_canister_key(context.canister.as_slice())
        .derive_sub_key(KEY_CONTEXT);
    let expected_pk = pk.serialize();
    if input != reply.input
        || expected_pk.as_slice() != header_public_key
        || header_public_key != reply.public_key.as_slice()
    {
        bail!("InvalidKeyContext");
    }
    let encrypted = EncryptedVetKey::deserialize(&reply.encrypted_key)
        .map_err(|err| anyhow!("failed to deserialize encrypted vetKey: {err}"))?;
    let vetkey = encrypted
        .decrypt_and_verify(transport, &pk, &input)
        .map_err(|err| anyhow!("vetKey verification failed: {err}"))?;
    let raw = Zeroizing::new(vetkey.derive_symmetric_key(ROOT_V3_DOMAIN, 32));
    let mut root = Zeroizing::new([0u8; 32]);
    if raw.len() != 32 {
        bail!("unexpected derived root key length");
    }
    root.copy_from_slice(&raw);
    Ok(root)
}

pub fn random_transport_key() -> Result<TransportSecretKey> {
    let mut seed = Zeroizing::new(vec![0u8; 32]);
    getrandom::getrandom(&mut seed)
        .map_err(|err| anyhow!("failed to generate random transport seed: {err}"))?;
    TransportSecretKey::from_seed(seed.to_vec())
        .map_err(|err| anyhow!("failed to construct transport secret key: {err}"))
}

pub fn random_operation_id() -> Result<[u8; 16]> {
    let mut id = [0u8; 16];
    getrandom::getrandom(&mut id)
        .map_err(|err| anyhow!("failed to generate random operation id: {err}"))?;
    Ok(id)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct PackedEnvelope {
    pub version: u8,
    pub nonce: String,
    pub ciphertext: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub version: u8,
    pub dek: PackedEnvelope,
    pub metadata: PackedEnvelope,
    pub nonces: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Metadata {
    pub kind: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filename: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domains: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_totp: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favorite: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct MetadataPayload {
    metadata: Metadata,
    plaintext_length: u64,
    chunk_count: u32,
}

pub struct ParsedManifest {
    pub manifest: Manifest,
    pub dek: Zeroizing<[u8; 32]>,
    pub metadata: Metadata,
    pub plaintext_length: u64,
    pub chunk_count: u32,
}

fn unb64(encoded: &str) -> Result<Vec<u8>> {
    if !encoded
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        bail!("InvalidEncoding");
    }
    let decoded = URL_SAFE_NO_PAD
        .decode(encoded)
        .map_err(|_| anyhow!("InvalidEncoding"))?;
    if URL_SAFE_NO_PAD.encode(&decoded) != encoded {
        bail!("InvalidEncoding");
    }
    Ok(decoded)
}

fn valid_string_list(list: &Option<Vec<String>>, max_items: usize, max_utf16_len: usize) -> bool {
    let Some(items) = list else {
        return true;
    };
    items.len() <= max_items
        && items
            .iter()
            .all(|s| !s.is_empty() && s.encode_utf16().count() <= max_utf16_len)
}

fn valid_metadata(m: &Metadata) -> bool {
    matches!(m.kind.as_str(), "note" | "credential" | "attachment")
        && m.title.encode_utf16().count() <= 512
        && m.username
            .as_ref()
            .is_none_or(|u| u.encode_utf16().count() <= 256)
        && valid_string_list(&m.domains, 32, 255)
        && valid_string_list(&m.tags, 32, 64)
}

fn expected_chunk_count(length: u64) -> u32 {
    if length == 0 {
        1
    } else {
        length.div_ceil(CHUNK_SIZE as u64) as u32
    }
}

fn valid_length(metadata: &Metadata, length: u64) -> bool {
    let limit = if metadata.kind == "attachment" {
        MAX_ATTACHMENT_BYTES as u64
    } else {
        MAX_NOTE_BYTES as u64
    };
    length <= limit
}

fn aes_open(
    key_bytes: &[u8; 32],
    nonce_bytes: &[u8],
    ciphertext: &[u8],
    aad: &[u8],
) -> Result<Zeroizing<Vec<u8>>> {
    if nonce_bytes.len() != 12 || ciphertext.len() < 16 {
        bail!("InvalidEnvelope");
    }
    let cipher = Aes256Gcm::new_from_slice(key_bytes)
        .map_err(|_| anyhow!("failed to initialize AES-256-GCM"))?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plain = cipher
        .decrypt(
            nonce,
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map_err(|_| anyhow!("AES-GCM decryption failed"))?;
    Ok(Zeroizing::new(plain))
}

fn open_envelope(
    key_bytes: &[u8; 32],
    envelope: &PackedEnvelope,
    aad: &[u8],
) -> Result<Zeroizing<Vec<u8>>> {
    if envelope.version != 3 {
        bail!("InvalidEnvelope");
    }
    let nonce = unb64(&envelope.nonce)?;
    let ciphertext = unb64(&envelope.ciphertext)?;
    aes_open(key_bytes, &nonce, &ciphertext, aad)
}

pub fn read_manifest_v3(
    root: &[u8; 32],
    context: &VaultContext,
    object: &[u8; 16],
    revision: u64,
    bytes: &[u8],
) -> Result<ParsedManifest> {
    if bytes.len() > MAX_MANIFEST_BYTES {
        bail!("InvalidManifest");
    }
    let text = std::str::from_utf8(bytes).context("InvalidManifest")?;
    let manifest: Manifest = serde_json::from_str(text).context("InvalidManifest")?;
    if manifest.version != 3 || manifest.nonces.is_empty() || manifest.nonces.len() > 10 {
        bail!("InvalidManifest");
    }
    for n in &manifest.nonces {
        if unb64(n)?.len() != 12 {
            bail!("InvalidManifest");
        }
    }

    let dek_aad = document_aad(context, object, revision, "dek", 0)?;
    let raw_dek = open_envelope(root, &manifest.dek, &dek_aad)?;
    if raw_dek.len() != 32 {
        bail!("InvalidEnvelope");
    }
    let mut dek = Zeroizing::new([0u8; 32]);
    dek.copy_from_slice(&raw_dek);

    let meta_aad = document_aad(context, object, revision, "metadata", 0)?;
    let meta_bytes = open_envelope(&dek, &manifest.metadata, &meta_aad)?;
    if meta_bytes.len() > MAX_METADATA_BYTES {
        bail!("InvalidMetadata");
    }
    let meta_text = std::str::from_utf8(&meta_bytes).context("InvalidMetadata")?;
    let payload: MetadataPayload = serde_json::from_str(meta_text).context("InvalidMetadata")?;
    if !valid_metadata(&payload.metadata)
        || !valid_length(&payload.metadata, payload.plaintext_length)
        || payload.chunk_count != expected_chunk_count(payload.plaintext_length)
        || payload.chunk_count as usize != manifest.nonces.len()
    {
        bail!("InvalidMetadata");
    }

    Ok(ParsedManifest {
        manifest,
        dek,
        metadata: payload.metadata,
        plaintext_length: payload.plaintext_length,
        chunk_count: payload.chunk_count,
    })
}

pub fn decrypt_document_v3(
    root: &[u8; 32],
    context: &VaultContext,
    object: &[u8; 16],
    revision: u64,
    manifest_bytes: &[u8],
    chunks: &[Vec<u8>],
    hashes: &[Vec<u8>],
) -> Result<(Metadata, Zeroizing<Vec<u8>>)> {
    let parsed = read_manifest_v3(root, context, object, revision, manifest_bytes)?;
    if chunks.len() != parsed.chunk_count as usize || hashes.len() != parsed.chunk_count as usize {
        bail!("MissingChunk");
    }
    let mut plaintext = Zeroizing::new(Vec::with_capacity(parsed.plaintext_length as usize));
    let total_chunks = chunks.len();
    for (idx, (chunk, expected_hash)) in chunks.iter().zip(hashes.iter()).enumerate() {
        let actual_hash = Sha256::digest(chunk);
        if actual_hash.as_slice() != expected_hash.as_slice() {
            bail!("CorruptChunk");
        }
        let nonce = unb64(&parsed.manifest.nonces[idx])?;
        let aad = document_aad(context, object, revision, "chunk", idx as u32)?;
        let decrypted_chunk = aes_open(&parsed.dek, &nonce, chunk, &aad)?;
        let is_last = idx + 1 == total_chunks;
        if (!is_last && decrypted_chunk.len() != CHUNK_SIZE)
            || (is_last && decrypted_chunk.len() > CHUNK_SIZE)
        {
            bail!("InvalidLength");
        }
        plaintext.extend_from_slice(&decrypted_chunk);
    }
    if plaintext.len() as u64 != parsed.plaintext_length {
        bail!("InvalidLength");
    }
    Ok((parsed.metadata, plaintext))
}

pub struct EncryptedDocument {
    pub manifest: Vec<u8>,
    pub chunks: Vec<Vec<u8>>,
    pub hashes: Vec<Vec<u8>>,
}

pub fn encrypt_document_v3(
    root: &[u8; 32],
    context: &VaultContext,
    object: &[u8; 16],
    revision: u64,
    metadata: &Metadata,
    plaintext: &[u8],
) -> Result<EncryptedDocument> {
    if !valid_metadata(metadata) || !valid_length(metadata, plaintext.len() as u64) {
        bail!("SizeLimit");
    }
    let count = expected_chunk_count(plaintext.len() as u64);
    let meta_payload = MetadataPayload {
        metadata: metadata.clone(),
        plaintext_length: plaintext.len() as u64,
        chunk_count: count,
    };
    let meta_bytes = Zeroizing::new(serde_json::to_vec(&meta_payload)?);
    if meta_bytes.len() > MAX_METADATA_BYTES {
        bail!("SizeLimit");
    }

    let mut raw_dek = Zeroizing::new([0u8; 32]);
    getrandom::getrandom(raw_dek.as_mut())?;

    let seal_env = |key: &[u8; 32], plain: &[u8], aad: &[u8]| -> Result<PackedEnvelope> {
        let mut nonce_bytes = [0u8; 12];
        getrandom::getrandom(&mut nonce_bytes)?;
        let cipher = Aes256Gcm::new_from_slice(key)?;
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), Payload { msg: plain, aad })
            .map_err(|_| anyhow!("AES-GCM encrypt failed"))?;
        Ok(PackedEnvelope {
            version: 3,
            nonce: URL_SAFE_NO_PAD.encode(nonce_bytes),
            ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
        })
    };

    let dek_env = seal_env(
        root,
        raw_dek.as_slice(),
        &document_aad(context, object, revision, "dek", 0)?,
    )?;
    let meta_env = seal_env(
        &raw_dek,
        &meta_bytes,
        &document_aad(context, object, revision, "metadata", 0)?,
    )?;

    let mut chunks = Vec::with_capacity(count as usize);
    let mut nonces = Vec::with_capacity(count as usize);
    let mut hashes = Vec::with_capacity(count as usize);
    for i in 0..count as usize {
        let start = i * CHUNK_SIZE;
        let end = ((i + 1) * CHUNK_SIZE).min(plaintext.len());
        let slice = if start < plaintext.len() {
            &plaintext[start..end]
        } else {
            &[]
        };
        let mut nonce_bytes = [0u8; 12];
        getrandom::getrandom(&mut nonce_bytes)?;
        let cipher = Aes256Gcm::new_from_slice(raw_dek.as_slice())?;
        let aad = document_aad(context, object, revision, "chunk", i as u32)?;
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), Payload { msg: slice, aad: &aad })
            .map_err(|_| anyhow!("AES-GCM chunk encrypt failed"))?;
        let hash = Sha256::digest(&ciphertext).to_vec();
        nonces.push(URL_SAFE_NO_PAD.encode(nonce_bytes));
        chunks.push(ciphertext);
        hashes.push(hash);
    }

    let manifest = serde_json::to_vec(&Manifest {
        version: 3,
        dek: dek_env,
        metadata: meta_env,
        nonces,
    })?;
    Ok(EncryptedDocument {
        manifest,
        chunks,
        hashes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use vault_types::VaultState;

    fn sample_context() -> VaultContext {
        VaultContext {
            canister: Principal::from_text("mcx4q-2qaaa-aaaao-qqn3a-cai").unwrap(),
            owner: Principal::from_text("r75h6-lqd7b-5jack-at55d-vvti2-lg5qy-ly73a-5ezve-odnkc-kagu3-nae").unwrap(),
            vault: [0x11; 16],
            nonce: [0x22; 32],
            key_name: "key_1".to_string(),
        }
    }

    #[test]
    fn context_input_matches_vault_types_key_input() {
        let ctx = sample_context();
        let header = Header {
            id: ctx.vault.to_vec(),
            nonce: ctx.nonce.to_vec(),
            state: VaultState::Active,
            sequence: 1,
            key_name: ctx.key_name.clone(),
            public_key: vec![],
            name: None,
        };
        let expected = vault_types::key_input(ctx.canister, ctx.owner, &header).unwrap();
        let actual = context_input(&ctx).unwrap();
        assert_eq!(actual, expected);
    }

    #[test]
    fn encrypt_and_decrypt_document_v3_round_trip() {
        let ctx = sample_context();
        let root = [0x42u8; 32];
        let object = [0x99u8; 16];
        let revision = 7;
        let metadata = Metadata {
            kind: "note".to_string(),
            title: "prod-api/.env".to_string(),
            filename: None,
            mime: Some("text/x-dotenv".to_string()),
            username: None,
            domains: None,
            has_totp: None,
            favorite: Some(true),
            tags: Some(vec!["prod".to_string()]),
        };
        let plaintext = b"DATABASE_URL=postgres://user:pass@localhost/db\nAPI_KEY=secret123";
        let encrypted =
            encrypt_document_v3(&root, &ctx, &object, revision, &metadata, plaintext).unwrap();

        let parsed =
            read_manifest_v3(&root, &ctx, &object, revision, &encrypted.manifest).unwrap();
        assert_eq!(parsed.metadata, metadata);
        assert_eq!(parsed.plaintext_length, plaintext.len() as u64);
        assert_eq!(parsed.chunk_count, 1);

        let (dec_meta, dec_plain) = decrypt_document_v3(
            &root,
            &ctx,
            &object,
            revision,
            &encrypted.manifest,
            &encrypted.chunks,
            &encrypted.hashes,
        )
        .unwrap();
        assert_eq!(dec_meta, metadata);
        assert_eq!(dec_plain.as_slice(), plaintext);
    }

    #[test]
    fn decrypt_rejects_tampered_chunk_and_wrong_revision() {
        let ctx = sample_context();
        let root = [0x42u8; 32];
        let object = [0x99u8; 16];
        let metadata = Metadata {
            kind: "note".to_string(),
            title: ".env".to_string(),
            filename: None,
            mime: Some("text/x-dotenv".to_string()),
            username: None,
            domains: None,
            has_totp: None,
            favorite: None,
            tags: None,
        };
        let mut encrypted =
            encrypt_document_v3(&root, &ctx, &object, 1, &metadata, b"FOO=bar").unwrap();

        // Wrong revision fails AAD check on DEK.
        assert!(read_manifest_v3(&root, &ctx, &object, 2, &encrypted.manifest).is_err());

        // Tampered chunk fails hash check.
        encrypted.chunks[0][0] ^= 0xff;
        let err = decrypt_document_v3(
            &root,
            &ctx,
            &object,
            1,
            &encrypted.manifest,
            &encrypted.chunks,
            &encrypted.hashes,
        )
        .unwrap_err();
        assert!(err.to_string().contains("CorruptChunk"));
    }

    #[test]
    fn anchored_master_keys_load_for_mainnet_and_local() {
        assert!(anchored_master("key_1", false).is_ok());
        assert!(anchored_master("test_key_1", false).is_ok());
        assert!(anchored_master("key_1", true).is_ok());
        assert!(anchored_master("test_key_1", true).is_ok());
        assert!(anchored_master("unknown_key", false).is_err());
    }

    #[test]
    fn metadata_limits_match_browser_utf16_code_units() {
        let ctx = sample_context();
        let root = [0x42u8; 32];
        let object = [0x99u8; 16];
        // 33 astral emojis = 33 Unicode scalars, 66 UTF-16 code units (> 64 browser limit).
        let emoji_tag: String = std::iter::repeat_n('🔑', 33).collect();
        let metadata = Metadata {
            kind: "note".to_string(),
            title: ".env".to_string(),
            filename: None,
            mime: Some("text/x-dotenv".to_string()),
            username: None,
            domains: None,
            has_totp: None,
            favorite: None,
            tags: Some(vec![emoji_tag]),
        };
        assert!(encrypt_document_v3(&root, &ctx, &object, 1, &metadata, b"A=1").is_err());
    }
}
