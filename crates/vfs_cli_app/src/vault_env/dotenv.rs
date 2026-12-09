// Where: crates/vfs_cli_app/src/vault_env/dotenv.rs
// What: Strict .env parser, validator, and formatter matching vaultbrowser/src/vault/env-secrets.ts.
// Why: CLI env pull/run must enforce the same parsing, control-character, and size invariants as the web Vault.

use std::collections::{BTreeMap, HashSet};
use std::fmt;

use anyhow::{Result, bail};
use serde::Serialize;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use super::crypto::Metadata;

pub const ENV_MIME: &str = "text/x-dotenv";
pub const MAX_ENV_BYTES: usize = 256 * 1024;
pub const MAX_ENV_ENTRIES: usize = 500;

#[derive(Clone, PartialEq, Eq, Serialize, Zeroize, ZeroizeOnDrop)]
pub struct EnvEntry {
    pub key: String,
    pub value: String,
}

impl fmt::Debug for EnvEntry {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("EnvEntry")
            .field("key", &self.key)
            .field("value", &"<redacted>")
            .finish()
    }
}

/// Matches ECMAScript String.prototype.trim() whitespace (notably excluding U+0085 NEL).
fn is_js_whitespace(c: char) -> bool {
    c != '\u{0085}' && (c.is_whitespace() || c == '\u{feff}')
}

fn trim_js_whitespace(s: &str) -> &str {
    s.trim_matches(is_js_whitespace)
}

pub fn is_env_metadata(metadata: &Metadata) -> bool {
    metadata.kind == "note" && metadata.mime.as_deref() == Some(ENV_MIME)
}

fn has_disallowed_ctrl(s: &str) -> bool {
    s.chars().any(|c| {
        let code = c as u32;
        matches!(code, 0x00..=0x08 | 0x0b | 0x0c | 0x0e..=0x1f | 0x7f)
    })
}

pub fn is_valid_env_key(key: &str) -> bool {
    if key.is_empty() || key.starts_with('#') {
        return false;
    }
    key.chars().all(|c| {
        let code = c as u32;
        !c.is_whitespace() && c != '=' && !matches!(code, 0x00..=0x1f | 0x7f)
    })
}

fn is_posix_shell_identifier(key: &str) -> bool {
    let mut chars = key.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn skip_horizontal_spaces(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    i
}

fn find_byte(bytes: &[u8], start: usize, needle: u8) -> Option<usize> {
    bytes[start..]
        .iter()
        .position(|&b| b == needle)
        .map(|off| start + off)
}

fn find_inline_comment_start(raw: &str) -> Option<usize> {
    let mut prev_was_space = false;
    for (idx, ch) in raw.char_indices() {
        if ch == '#' && prev_was_space {
            return Some(idx);
        }
        prev_was_space = ch == ' ' || ch == '\t';
    }
    None
}

pub fn parse_env_text_strict(text: &str, reject_invalid_lines: bool) -> Result<Vec<EnvEntry>> {
    let stripped = text.strip_prefix('\u{feff}').unwrap_or(text);
    let source = Zeroizing::new(stripped.replace("\r\n", "\n").replace('\r', "\n"));
    let effective_len = source.strip_suffix('\n').unwrap_or(&source).len();
    if effective_len > MAX_ENV_BYTES {
        bail!("Stored .env exceeds 256 KiB limit.");
    }
    if has_disallowed_ctrl(&source) {
        bail!("Input contains NUL or unsupported control characters.");
    }

    let bytes = source.as_bytes();
    let mut entries = Vec::new();
    let mut seen_keys = HashSet::new();
    let mut i = 0usize;

    while i < bytes.len() {
        i = skip_horizontal_spaces(bytes, i);
        if i >= bytes.len() {
            break;
        }
        if bytes[i] == b'\n' {
            i += 1;
            continue;
        }
        if bytes[i] == b'#' {
            i = find_byte(bytes, i, b'\n').map_or(bytes.len(), |nl| nl + 1);
            continue;
        }

        // Optional `export` prefix followed by horizontal whitespace.
        if source[i..].starts_with("export") {
            let after_export = i + 6;
            if after_export < bytes.len()
                && (bytes[after_export] == b' ' || bytes[after_export] == b'\t')
            {
                i = skip_horizontal_spaces(bytes, after_export);
            }
        }

        let line_end = find_byte(bytes, i, b'\n');
        let segment_end = line_end.unwrap_or(bytes.len());
        let eq_index = (i..segment_end).find(|&p| bytes[p] == b'=');
        let Some(eq_index) = eq_index else {
            if reject_invalid_lines {
                bail!("Stored .env contains a line without '='.");
            }
            i = segment_end.saturating_add(1).min(bytes.len());
            continue;
        };

        let key = trim_js_whitespace(&source[i..eq_index]);
        if !is_valid_env_key(key) {
            if reject_invalid_lines {
                bail!("Stored .env contains an invalid variable key: {key}");
            }
            i = segment_end.saturating_add(1).min(bytes.len());
            continue;
        }

        if entries.len() >= MAX_ENV_ENTRIES {
            bail!("Too many environment variables (limit: {MAX_ENV_ENTRIES}).");
        }
        if !seen_keys.insert(key.to_string()) {
            bail!("Duplicate variable key: {key}");
        }

        i = skip_horizontal_spaces(bytes, eq_index + 1);
        if i >= bytes.len() || bytes[i] == b'\n' {
            entries.push(EnvEntry {
                key: key.to_string(),
                value: String::new(),
            });
            if i < bytes.len() {
                i += 1;
            }
            continue;
        }

        if bytes[i] == b'"' {
            i += 1;
            let mut value = String::new();
            let mut closed = false;
            let mut chars = source[i..].char_indices().peekable();
            let mut consumed = 0usize;
            while let Some((off, ch)) = chars.next() {
                if ch == '\\'
                    && let Some(&(_, next)) = chars.peek()
                {
                    match next {
                        'n' => {
                            value.push('\n');
                            let (next_off, next_ch) = chars.next().unwrap();
                            consumed = next_off + next_ch.len_utf8();
                            continue;
                        }
                        'r' => {
                            value.push('\r');
                            let (next_off, next_ch) = chars.next().unwrap();
                            consumed = next_off + next_ch.len_utf8();
                            continue;
                        }
                        't' => {
                            value.push('\t');
                            let (next_off, next_ch) = chars.next().unwrap();
                            consumed = next_off + next_ch.len_utf8();
                            continue;
                        }
                        '"' | '\\' => {
                            value.push(next);
                            let (next_off, next_ch) = chars.next().unwrap();
                            consumed = next_off + next_ch.len_utf8();
                            continue;
                        }
                        _ => {}
                    }
                }
                if ch == '"' {
                    consumed = off + 1;
                    closed = true;
                    break;
                }
                value.push(ch);
                consumed = off + ch.len_utf8();
            }
            if !closed {
                bail!("Unterminated double-quoted value for {key}.");
            }
            i += consumed;
            let trailing_start = skip_horizontal_spaces(bytes, i);
            let next_nl = find_byte(bytes, trailing_start, b'\n');
            let trailing_end = next_nl.unwrap_or(bytes.len());
            let trailing = source[trailing_start..trailing_end].trim();
            if !trailing.is_empty() && !trailing.starts_with('#') {
                bail!("Unexpected characters after closing quote for {key}.");
            }
            entries.push(EnvEntry {
                key: key.to_string(),
                value,
            });
            i = next_nl.map_or(bytes.len(), |nl| nl + 1);
            continue;
        }

        if bytes[i] == b'\'' {
            i += 1;
            let Some(close_idx) = find_byte(bytes, i, b'\'') else {
                bail!("Unterminated single-quoted value for {key}.");
            };
            let value = source[i..close_idx].to_string();
            let trailing_start = skip_horizontal_spaces(bytes, close_idx + 1);
            let next_nl = find_byte(bytes, trailing_start, b'\n');
            let trailing_end = next_nl.unwrap_or(bytes.len());
            let trailing = source[trailing_start..trailing_end].trim();
            if !trailing.is_empty() && !trailing.starts_with('#') {
                bail!("Unexpected characters after closing quote for {key}.");
            }
            entries.push(EnvEntry {
                key: key.to_string(),
                value,
            });
            i = next_nl.map_or(bytes.len(), |nl| nl + 1);
            continue;
        }

        let raw_unquoted = &source[i..segment_end];
        let without_comment = match find_inline_comment_start(raw_unquoted) {
            Some(comment_start) => &raw_unquoted[..comment_start],
            None => raw_unquoted,
        };
        entries.push(EnvEntry {
            key: key.to_string(),
            value: trim_js_whitespace(without_comment).to_string(),
        });
        i = segment_end.saturating_add(1).min(bytes.len());
    }

    Ok(entries)
}

fn format_env_value(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    let needs_quotes = value.chars().any(|c| {
        is_js_whitespace(c)
            || c.is_whitespace()
            || matches!(c, '#' | '"' | '\'' | '`' | '\\' | '=' | '\r' | '\n' | '\t')
    });
    if !needs_quotes {
        return value.to_string();
    }
    let escaped = value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
        .replace('\t', "\\t");
    format!("\"{escaped}\"")
}

pub fn serialize_env_entries(entries: &[EnvEntry]) -> String {
    let mut out = entries
        .iter()
        .map(|entry| format!("{}={}", entry.key.trim(), format_env_value(&entry.value)))
        .collect::<Vec<_>>()
        .join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

pub fn format_env_export(entries: &[EnvEntry]) -> Result<String> {
    let mut lines = Vec::with_capacity(entries.len());
    for entry in entries {
        let key = entry.key.trim();
        if !is_posix_shell_identifier(key) {
            bail!(
                "variable key `{key}` is not a valid POSIX shell identifier for --format export"
            );
        }
        let escaped = entry.value.replace('\'', "'\\''");
        lines.push(format!("export {key}='{escaped}'"));
    }
    let mut out = lines.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    Ok(out)
}

pub fn format_env_json(entries: &[EnvEntry]) -> Result<String> {
    let map: BTreeMap<&str, &str> = entries
        .iter()
        .map(|e| (e.key.trim(), e.value.as_str()))
        .collect();
    let mut out = serde_json::to_string_pretty(&map)?;
    out.push('\n');
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bom_crlf_comments_exports_quotes_and_multiline() {
        let input = "\u{feff}# header comment\r\n\
            export API_KEY = secret_123 # inline comment\r\n\
            EMPTY=\r\n\
            DOUBLE=\"line1\\nline2\\\"quoted\\\"\"\r\n\
            SINGLE='literal\\nno-escape\nsecond line'\r\n\
            URL=https://example.com/a?x=1#frag\r\n";
        let entries = parse_env_text_strict(input, true).unwrap();
        assert_eq!(
            entries,
            vec![
                EnvEntry {
                    key: "API_KEY".into(),
                    value: "secret_123".into(),
                },
                EnvEntry {
                    key: "EMPTY".into(),
                    value: "".into(),
                },
                EnvEntry {
                    key: "DOUBLE".into(),
                    value: "line1\nline2\"quoted\"".into(),
                },
                EnvEntry {
                    key: "SINGLE".into(),
                    value: "literal\\nno-escape\nsecond line".into(),
                },
                EnvEntry {
                    key: "URL".into(),
                    value: "https://example.com/a?x=1#frag".into(),
                },
            ]
        );
    }

    #[test]
    fn rejects_control_chars_invalid_lines_and_duplicates() {
        assert!(parse_env_text_strict("FOO=bar\0baz", true).is_err());
        assert!(parse_env_text_strict("NO_EQUALS_LINE", true).is_err());
        assert!(parse_env_text_strict("DUP=1\nDUP=2", true).is_err());
        assert!(parse_env_text_strict("BAD KEY=1", true).is_err());
        assert!(parse_env_text_strict("UNTERM=\"abc", true).is_err());
        assert!(parse_env_text_strict("TRAILING=\"abc\" extra", true).is_err());
    }

    #[test]
    fn serializes_dotenv_export_and_json() {
        let entries = vec![
            EnvEntry {
                key: "SIMPLE".into(),
                value: "abc123".into(),
            },
            EnvEntry {
                key: "COMPLEX".into(),
                value: "hello 'world'\nline2".into(),
            },
        ];

        let dotenv = serialize_env_entries(&entries);
        assert_eq!(dotenv, "SIMPLE=abc123\nCOMPLEX=\"hello 'world'\\nline2\"\n");
        let reparsed = parse_env_text_strict(&dotenv, true).unwrap();
        assert_eq!(reparsed, entries);

        let exported = format_env_export(&entries).unwrap();
        assert_eq!(
            exported,
            "export SIMPLE='abc123'\nexport COMPLEX='hello '\\''world'\\''\nline2'\n"
        );

        let json = format_env_json(&entries).unwrap();
        let parsed_json: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed_json["SIMPLE"], "abc123");
        assert_eq!(parsed_json["COMPLEX"], "hello 'world'\nline2");
    }

    #[test]
    fn export_rejects_non_posix_key() {
        let entries = vec![EnvEntry {
            key: "BAD-KEY;rm".into(),
            value: "1".into(),
        }];
        assert!(format_env_export(&entries).is_err());
    }

    #[test]
    fn preserves_bom_char_in_value_round_trip() {
        let entries = vec![EnvEntry {
            key: "WITH_BOM".into(),
            value: "\u{feff}val".into(),
        }];
        let serialized = serialize_env_entries(&entries);
        assert_eq!(serialized, "WITH_BOM=\"\u{feff}val\"\n");
        let reparsed = parse_env_text_strict(&serialized, true).unwrap();
        assert_eq!(reparsed, entries);
    }
}
