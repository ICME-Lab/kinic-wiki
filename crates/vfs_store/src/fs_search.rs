// Where: crates/vfs_store/src/fs_search.rs
// What: Search-specific helpers for FTS schema, query expansion, ranking, and light preview.
// Why: Search behavior blends content, path, and title signals, so isolate it here.
use std::collections::{BTreeMap, BTreeSet};

use crate::sqlite::Connection;
use vfs_types::{NodeKind, SearchNodeHit, SearchPreview, SearchPreviewField, SearchPreviewMode};

use crate::fs_helpers::{file_search_title, prefix_filter_sql_for_column};

const SEARCH_CANDIDATE_MULTIPLIER: u32 = 4;
const FTS_RANK_SCALE: f32 = 10_000.0;
const FTS_TERM_MAX_CHARS: usize = 64;
const MAX_FTS_TERMS: usize = 16;
const MAX_SUBSTRING_TERMS: usize = 12;
const PATH_EXACT_SCORE: f32 = -600_000_000.0;
const BASENAME_EXACT_SCORE: f32 = -500_000_000.0;
const BASENAME_PREFIX_SCORE: f32 = -400_000_000.0;
const TITLE_SCORE: f32 = -300_000_000.0;
const PATH_SCORE: f32 = -200_000_000.0;
const CONTENT_LITERAL_SUBSTRING_SCORE: f32 = -100_010_000.0;
const CONTENT_SUBSTRING_SCORE: f32 = -100_000_000.0;
const CONTENT_START_PREVIEW_MAX_CHARS: usize = 200;
const LIGHT_PREVIEW_CONTEXT_CHARS: usize = 24;
const LIGHT_PREVIEW_MAX_CHARS: usize = 96;

#[derive(Clone, Debug)]
pub(crate) struct SearchQueryPlan {
    pub(crate) raw_query: String,
    pub(crate) lowered_query: String,
    pub(crate) path_terms: Vec<String>,
    // Lowercased whitespace terms below the FTS trigram minimum (fewer than 3
    // characters). These are excluded from FTS, so recall must AND-check them
    // against path/title/content explicitly to avoid both false positives
    // (FTS matches the longer terms alone) and false negatives (an all-short
    // query otherwise relies on a contiguous substring that never occurs).
    pub(crate) short_terms: Vec<String>,
    // Content terms extracted from whitespace terms (with script-boundary
    // segmentation for CJK/mixed-script tokens), used for CJK substring
    // fallback and light-preview anchoring.
    content_terms: Vec<String>,
    // Exact FTS terms (truncated to FTS_TERM_MAX_CHARS) used for MATCH queries,
    // also reused by find_fts_anchor so long-run previews stay aligned with FTS.
    fts_terms: Vec<String>,
    exact_fts: Option<String>,
    recall_fts: Option<String>,
    has_cjk: bool,
    has_short_term: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct SearchPathHit {
    pub(crate) row_id: i64,
    pub(crate) path: String,
    pub(crate) kind: NodeKind,
    pub(crate) score: f32,
}

#[derive(Clone, Debug)]
pub(crate) struct SearchCandidate {
    pub(crate) row_id: i64,
    pub(crate) path: String,
    pub(crate) kind: NodeKind,
    pub(crate) score: f32,
    pub(crate) snippet: Option<String>,
    pub(crate) preview: Option<SearchPreview>,
    pub(crate) match_reasons: BTreeSet<String>,
    pub(crate) has_content_match: bool,
}

pub(crate) fn build_search_query_plan(query_text: &str) -> Option<SearchQueryPlan> {
    let raw_query = query_text.trim().to_string();
    if raw_query.is_empty() {
        return None;
    }
    let whitespace_terms = raw_query
        .split_whitespace()
        .map(str::trim)
        .filter(|term| !term.is_empty())
        .map(str::to_string)
        .collect::<Vec<_>>();
    if whitespace_terms.is_empty() {
        return None;
    }
    let lowered_query = raw_query.to_lowercase();
    let path_terms = whitespace_terms
        .iter()
        .map(|term| term.to_lowercase())
        .collect::<Vec<_>>();
    let has_cjk = whitespace_terms.iter().any(|term| contains_cjk(term));
    // The fs_nodes_fts table uses the FTS5 trigram tokenizer, which requires
    // query tokens of at least 3 characters and matches substrings. Shorter
    // terms are handled by the path/content-substring fallback stages instead.
    // Very long single-token terms are truncated so a huge query (or a huge
    // stored token) cannot blow up the trigram index/query.
    let has_short_term = whitespace_terms.iter().any(|term| term.chars().count() < 3);
    let short_terms = whitespace_terms
        .iter()
        .filter(|term| term.chars().count() < 3)
        .map(|term| term.to_lowercase())
        .collect::<Vec<_>>();
    let mut fts_terms = Vec::new();
    let mut seen_fts = std::collections::HashSet::new();
    let mut content_terms = Vec::new();
    let mut seen_content = std::collections::HashSet::new();
    for term in &whitespace_terms {
        let segments = if contains_cjk(term) {
            segment_cjk_query_token(term)
        } else {
            vec![term.as_str()]
        };
        for seg in segments {
            let lowered_seg = seg.to_lowercase();
            if seen_content.insert(lowered_seg) {
                content_terms.push(seg.to_string());
            }
            if seg.contains('\0') || seg.chars().count() < 3 || fts_terms.len() >= MAX_FTS_TERMS {
                continue;
            }
            let trimmed: String = seg.chars().take(FTS_TERM_MAX_CHARS).collect();
            if seen_fts.insert(trimmed.to_lowercase()) {
                fts_terms.push(trimmed);
            }
        }
    }
    // Preserve FTS trigram lookup for a single-token CJK literal (e.g. "ＡＩ導入")
    // when script segmentation splits it into <3-char subterms.
    if fts_terms.is_empty()
        && whitespace_terms.len() == 1
        && has_cjk
        && !raw_query.contains('\0')
        && raw_query.chars().count() >= 3
    {
        let trimmed: String = raw_query.chars().take(FTS_TERM_MAX_CHARS).collect();
        fts_terms.push(trimmed);
    }
    let exact_fts = (!fts_terms.is_empty()).then(|| join_fts_terms(&fts_terms, " "));
    let recall_fts = (fts_terms.len() > 1).then(|| join_fts_terms(&fts_terms, " OR "));
    Some(SearchQueryPlan {
        raw_query,
        lowered_query,
        path_terms,
        short_terms,
        content_terms,
        fts_terms,
        exact_fts,
        recall_fts,
        has_cjk,
        has_short_term,
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ScriptClass {
    AsciiWord,
    FullwidthAlnum,
    Han,
    Katakana,
    Hiragana,
    Hangul,
    Other,
}

fn char_script_class(ch: char) -> ScriptClass {
    if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-') {
        ScriptClass::AsciiWord
    } else if matches!(
        ch as u32,
        0xFF10..=0xFF19 | 0xFF21..=0xFF3A | 0xFF41..=0xFF5A
    ) {
        ScriptClass::FullwidthAlnum
    } else if matches!(
        ch as u32,
        0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF
    ) {
        ScriptClass::Han
    } else if matches!(
        ch as u32,
        0x30A1..=0x30FA | 0x30FC..=0x30FF | 0xFF66..=0xFF9F
    ) {
        ScriptClass::Katakana
    } else if matches!(ch as u32, 0x3040..=0x309F) {
        ScriptClass::Hiragana
    } else if matches!(
        ch as u32,
        0xAC00..=0xD7AF | 0x1100..=0x11FF | 0x3130..=0x318F
    ) {
        ScriptClass::Hangul
    } else {
        ScriptClass::Other
    }
}

// Zero-copy Unicode script-boundary segmentation for CJK/mixed-script tokens.
fn segment_cjk_query_token(token: &str) -> Vec<&str> {
    fn push_cleaned<'a>(out: &mut Vec<(ScriptClass, &'a str)>, class: ScriptClass, slice: &'a str) {
        let trimmed = match class {
            ScriptClass::Katakana => slice.trim_start_matches(['\u{30FC}', '\u{FF70}']),
            ScriptClass::AsciiWord => slice.trim_matches(['.', '_', '-']),
            _ => slice,
        };
        if !trimmed.is_empty() {
            out.push((class, trimmed));
        }
    }

    let mut cleaned: Vec<(ScriptClass, &str)> = Vec::new();
    let mut run_class: Option<ScriptClass> = None;
    let mut run_start = 0usize;

    for (idx, ch) in token.char_indices() {
        let class = char_script_class(ch);
        if class == ScriptClass::Other {
            if let Some(prev) = run_class.take() {
                push_cleaned(&mut cleaned, prev, &token[run_start..idx]);
            }
            continue;
        }
        if run_class != Some(class) {
            if let Some(prev) = run_class {
                push_cleaned(&mut cleaned, prev, &token[run_start..idx]);
            }
            run_class = Some(class);
            run_start = idx;
        }
    }
    if let Some(prev) = run_class {
        push_cleaned(&mut cleaned, prev, &token[run_start..]);
    }
    if cleaned.is_empty() {
        return vec![token];
    }

    let has_non_hiragana = cleaned.iter().any(|(c, _)| *c != ScriptClass::Hiragana);
    let has_fts_non_hiragana = cleaned
        .iter()
        .any(|(c, s)| *c != ScriptClass::Hiragana && s.chars().count() >= 3);

    let out: Vec<&str> = cleaned
        .into_iter()
        .filter(|(c, s)| match c {
            ScriptClass::Hiragana => {
                !(has_fts_non_hiragana || (has_non_hiragana && s.chars().count() < 3))
            }
            _ => !(has_fts_non_hiragana && s.chars().count() < 2),
        })
        .map(|(_, s)| s)
        .collect();

    if out.is_empty() { vec![token] } else { out }
}

pub(crate) fn load_ranked_fts_candidates(
    conn: &Connection,
    plan: &SearchQueryPlan,
    prefix: Option<&str>,
    top_k: i64,
) -> Result<Vec<SearchCandidate>, String> {
    let limit = candidate_limit(top_k);
    let mut candidates = BTreeMap::new();
    for query in [&plan.exact_fts, &plan.recall_fts].into_iter().flatten() {
        let mut values = vec![crate::sqlite::types::Value::from(query.clone())];
        let (scope_sql, scope_values) = non_root_prefix(prefix)
            .map(|prefix| prefix_filter_sql_for_column("fs_nodes.path", prefix, values.len() + 1))
            .unwrap_or_else(|| (String::new(), Vec::new()));
        values.extend(scope_values);
        let sql = format!(
            "SELECT fs_nodes.id,
                    fs_nodes.path,
                    fs_nodes.kind,
                    bm25(fs_nodes_fts, 0.1, 2.0, 1.0) AS rank
             FROM fs_nodes_fts
             JOIN fs_nodes ON fs_nodes.id = fs_nodes_fts.rowid
             WHERE fs_nodes_fts MATCH ?1{}
             ORDER BY rank ASC, fs_nodes.path ASC
             LIMIT {limit}",
            scope_sql
        );
        let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
        let rows = crate::sqlite::query_map(
            &mut stmt,
            crate::sqlite::params_from_values(&values),
            |row| {
                Ok((
                    crate::sqlite::row_get::<i64>(row, 0)?,
                    crate::sqlite::row_get::<String>(row, 1)?,
                    crate::sqlite::row_get::<String>(row, 2)?,
                    crate::sqlite::row_get::<f64>(row, 3)? as f32,
                ))
            },
        )
        .map_err(|error| error.to_string())?;
        for (row_id, path, kind, rank) in rows {
            let kind = node_kind_from_db(&kind).map_err(|error| error.to_string())?;
            candidates.entry(row_id).or_insert_with(|| SearchCandidate {
                row_id,
                path,
                kind,
                score: rank * FTS_RANK_SCALE,
                snippet: None,
                preview: None,
                match_reasons: BTreeSet::from(["content_fts".to_string()]),
                has_content_match: true,
            });
        }
    }
    Ok(candidates.into_values().collect())
}

fn push_path_fts_prefilter(
    raw: &str,
    seen: &mut std::collections::HashSet<String>,
    fts_terms: &mut Vec<String>,
) {
    if raw.contains('\0') || raw.chars().count() < 3 {
        return;
    }
    // Any >=3-char prefix of `raw` without NUL is a sound superset prefilter
    // under FTS5 `trigram case_sensitive 0` for `instr(lower(path), raw) > 0`.
    let snippet: String = raw.chars().take(FTS_TERM_MAX_CHARS).collect();
    if seen.insert(snippet.clone()) {
        fts_terms.push(format!("path : \"{}\"", snippet.replace('"', "\"\"")));
    }
}

fn build_path_fts_prefilter(terms: &[String]) -> Option<String> {
    let mut fts_terms = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for term in terms {
        push_path_fts_prefilter(term, &mut seen, &mut fts_terms);
    }
    (!fts_terms.is_empty()).then(|| fts_terms.join(" "))
}

pub(crate) fn build_path_candidates_query(
    terms: &[String],
    prefix: Option<&str>,
    limit: i64,
) -> (String, Vec<crate::sqlite::types::Value>) {
    let mut values = vec![crate::sqlite::types::Value::from(terms[0].clone())];
    let fts_query = build_path_fts_prefilter(terms);
    if let Some(ref query) = fts_query {
        values.push(crate::sqlite::types::Value::from(query.clone()));
    }
    let mut term_predicates = String::new();
    for term in terms {
        let index = values.len() + 1;
        term_predicates.push_str(&format!(" AND instr(lower(fs_nodes.path), ?{index}) > 0"));
        values.push(crate::sqlite::types::Value::from(term.clone()));
    }
    let scope_sql = if let Some(prefix) = non_root_prefix(prefix) {
        let (sql, scope_values) =
            prefix_filter_sql_for_column("fs_nodes.path", prefix, values.len() + 1);
        values.extend(scope_values);
        sql
    } else {
        String::new()
    };
    let sql = if fts_query.is_some() {
        // Regular folders created via mkdir_node / write_node(Folder) / initial schema
        // live only in fs_nodes (not fs_nodes_fts) so they do not skew BM25 scores.
        // Union non-folder FTS hits with folder rows so path search preserves exact
        // parity with the full-scan query while avoiding scanning file/source rows.
        format!(
            "SELECT id, path, kind, first_match_position, path_length
             FROM (
                 SELECT fs_nodes.id AS id,
                        fs_nodes.path AS path,
                        fs_nodes.kind AS kind,
                        instr(lower(fs_nodes.path), ?1) AS first_match_position,
                        length(fs_nodes.path) AS path_length
                 FROM fs_nodes_fts
                 JOIN fs_nodes ON fs_nodes.id = fs_nodes_fts.rowid
                 WHERE fs_nodes_fts MATCH ?2
                   AND fs_nodes.kind != 'folder'{term_predicates}{scope_sql}
                 UNION ALL
                 SELECT fs_nodes.id AS id,
                        fs_nodes.path AS path,
                        fs_nodes.kind AS kind,
                        instr(lower(fs_nodes.path), ?1) AS first_match_position,
                        length(fs_nodes.path) AS path_length
                 FROM fs_nodes
                 WHERE fs_nodes.kind = 'folder'{term_predicates}{scope_sql}
             )
             ORDER BY first_match_position ASC, path_length ASC, path ASC
             LIMIT {limit}"
        )
    } else {
        format!(
            "SELECT fs_nodes.id,
                    fs_nodes.path,
                    fs_nodes.kind,
                    instr(lower(fs_nodes.path), ?1) AS first_match_position,
                    length(fs_nodes.path) AS path_length
             FROM fs_nodes
             WHERE 1 = 1{term_predicates}{scope_sql}
             ORDER BY first_match_position ASC, path_length ASC, fs_nodes.path ASC
             LIMIT {limit}"
        )
    };
    (sql, values)
}

pub(crate) fn load_path_candidates(
    conn: &Connection,
    terms: &[String],
    prefix: Option<&str>,
    top_k: i64,
) -> Result<Vec<SearchPathHit>, String> {
    let (sql, values) = build_path_candidates_query(terms, prefix, candidate_limit(top_k));
    let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
    crate::sqlite::query_map(
        &mut stmt,
        crate::sqlite::params_from_values(&values),
        |row| {
            Ok(SearchPathHit {
                row_id: crate::sqlite::row_get::<i64>(row, 0)?,
                path: crate::sqlite::row_get::<String>(row, 1)?,
                kind: node_kind_from_db(&crate::sqlite::row_get::<String>(row, 2)?)?,
                score: path_match_score(
                    crate::sqlite::row_get::<i64>(row, 3)?,
                    crate::sqlite::row_get::<i64>(row, 4)?,
                ),
            })
        },
    )
    .map_err(|error| error.to_string())
}

fn build_content_fts_prefilter(terms: &[String]) -> Option<String> {
    let mut fts_terms = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for term in terms {
        if term.contains('\0') || term.chars().count() < 3 {
            continue;
        }
        let snippet: String = term.chars().take(FTS_TERM_MAX_CHARS).collect();
        if seen.insert(snippet.clone()) {
            fts_terms.push(format!("content : \"{}\"", snippet.replace('"', "\"\"")));
        }
    }
    (!fts_terms.is_empty()).then(|| fts_terms.join(" "))
}

fn run_content_substring_query(
    conn: &Connection,
    source: &str,
    terms: &[String],
    joiner: &str,
    prefix: Option<&str>,
    top_k: i64,
    score: f32,
) -> Result<Vec<SearchCandidate>, String> {
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let fts_prefilter = (joiner == " AND ")
        .then(|| build_content_fts_prefilter(terms))
        .flatten();
    let content_col = if fts_prefilter.is_some() {
        format!("{source}.content")
    } else {
        "content".to_string()
    };
    let (mut values, predicates) = build_content_substring_predicates(terms, joiner, &content_col);
    let fts_sql = if let Some(query) = fts_prefilter {
        let index = values.len() + 1;
        values.push(crate::sqlite::types::Value::from(query));
        Some(format!("fs_nodes_fts MATCH ?{index}"))
    } else {
        None
    };
    let (scope_sql, scope_values) = non_root_prefix(prefix)
        .map(|prefix| {
            let column = if fts_sql.is_some() {
                format!("{source}.path")
            } else {
                "path".to_string()
            };
            prefix_filter_sql_for_column(&column, prefix, values.len() + 1)
        })
        .unwrap_or_else(|| (String::new(), Vec::new()));
    values.extend(scope_values);
    let sql = if let Some(fts_match) = fts_sql {
        format!(
            "SELECT {source}.id, {source}.path, {source}.kind
             FROM fs_nodes_fts
             JOIN {source} ON {source}.id = fs_nodes_fts.rowid
             WHERE {fts_match} AND ({predicates}){}
             ORDER BY {source}.path ASC
             LIMIT {}",
            scope_sql,
            candidate_limit(top_k)
        )
    } else {
        format!(
            "SELECT id, path, kind
             FROM {source}
             WHERE ({predicates}){}
             ORDER BY path ASC
             LIMIT {}",
            scope_sql,
            candidate_limit(top_k)
        )
    };
    let mut candidates = Vec::new();
    let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
    let rows = crate::sqlite::query_map(
        &mut stmt,
        crate::sqlite::params_from_values(&values),
        |row| {
            Ok((
                crate::sqlite::row_get::<i64>(row, 0)?,
                crate::sqlite::row_get::<String>(row, 1)?,
                crate::sqlite::row_get::<String>(row, 2)?,
            ))
        },
    )
    .map_err(|error| error.to_string())?;
    for (row_id, path, kind) in rows {
        candidates.push(SearchCandidate {
            row_id,
            path,
            kind: node_kind_from_db(&kind).map_err(|error| error.to_string())?,
            score,
            snippet: None,
            preview: None,
            match_reasons: BTreeSet::from(["content_substring".to_string()]),
            has_content_match: true,
        });
    }
    Ok(candidates)
}

fn build_content_substring_predicates(
    terms: &[String],
    joiner: &str,
    content_col: &str,
) -> (Vec<crate::sqlite::types::Value>, String) {
    let mut predicates = Vec::with_capacity(terms.len());
    let mut values = Vec::with_capacity(terms.len());
    for (index, term) in terms.iter().enumerate() {
        if term.is_ascii() {
            predicates.push(format!("instr(lower({content_col}), ?{}) > 0", index + 1));
            values.push(crate::sqlite::types::Value::from(term.to_lowercase()));
        } else {
            predicates.push(format!("instr({content_col}, ?{}) > 0", index + 1));
            values.push(crate::sqlite::types::Value::from(term.clone()));
        }
    }
    (values, predicates.join(joiner))
}

pub(crate) fn load_content_substring_candidates(
    conn: &Connection,
    plan: &SearchQueryPlan,
    prefix: Option<&str>,
    top_k: i64,
) -> Result<(Vec<SearchCandidate>, bool), String> {
    if !plan.has_cjk && !plan.has_short_term {
        return Ok((Vec::new(), false));
    }
    let source = if crate::fs_store::evidence::search_storage_enabled(conn)? {
        "fs_search_content"
    } else {
        "fs_nodes"
    };
    let mut merged: BTreeMap<i64, SearchCandidate> = BTreeMap::new();
    let collect = |merged: &mut BTreeMap<i64, SearchCandidate>,
                   terms: &[String],
                   joiner: &str,
                   score: f32|
     -> Result<(), String> {
        for candidate in
            run_content_substring_query(conn, source, terms, joiner, prefix, top_k, score)?
        {
            merged.entry(candidate.row_id).or_insert(candidate);
        }
        Ok(())
    };
    let mut used_cjk_or_fallback = false;
    if plan.has_cjk {
        if plan.content_terms.len() != 1 || plan.content_terms[0] != plan.raw_query {
            collect(
                &mut merged,
                std::slice::from_ref(&plan.raw_query),
                " AND ",
                CONTENT_LITERAL_SUBSTRING_SCORE,
            )?;
        }
        let capped = &plan.content_terms[..plan.content_terms.len().min(MAX_SUBSTRING_TERMS)];
        collect(&mut merged, capped, " AND ", CONTENT_SUBSTRING_SCORE)?;
        if merged.is_empty() && plan.exact_fts.is_none() {
            let recall_terms: Vec<String> = plan
                .content_terms
                .iter()
                .filter(|term| term.chars().count() >= 2)
                .take(MAX_SUBSTRING_TERMS)
                .cloned()
                .collect();
            if recall_terms.len() > 1 {
                collect(&mut merged, &recall_terms, " OR ", CONTENT_SUBSTRING_SCORE)?;
                used_cjk_or_fallback = !merged.is_empty();
            }
        }
    } else {
        let capped = &plan.path_terms[..plan.path_terms.len().min(MAX_SUBSTRING_TERMS)];
        collect(&mut merged, capped, " AND ", CONTENT_SUBSTRING_SCORE)?;
    }
    Ok((merged.into_values().collect(), used_cjk_or_fallback))
}

fn non_root_prefix(prefix: Option<&str>) -> Option<&str> {
    prefix.filter(|value| *value != "/")
}

// Retains content-based candidates that contain every short term (terms below
// the FTS trigram minimum) in their path, title, or content. Pure-ASCII
// queries always enforce strict short-term matching. For CJK/mixed queries
// where recall mode is active (multi-term FTS recall or CJK short-term OR
// fallback) and strict filtering would drop every candidate, relax non-ASCII
// and numeric short terms while still requiring explicit ASCII alphabetic
// short terms (e.g. "AI").
fn is_caseless_cjk_term(term: &str) -> bool {
    !term.is_empty()
        && term.chars().all(|ch| {
            matches!(
                char_script_class(ch),
                ScriptClass::Han
                    | ScriptClass::Katakana
                    | ScriptClass::Hiragana
                    | ScriptClass::Hangul
            )
        })
}

fn contains_ascii_case_insensitive(haystack: &str, needle_lower: &str) -> bool {
    let h = haystack.as_bytes();
    let n = needle_lower.as_bytes();
    if n.is_empty() {
        return true;
    }
    if n.len() > h.len() {
        return false;
    }
    let first = n[0];
    let limit = h.len() - n.len();
    for i in 0..=limit {
        if h[i].to_ascii_lowercase() == first
            && h[i + 1..i + n.len()]
                .iter()
                .zip(&n[1..])
                .all(|(a, b)| a.to_ascii_lowercase() == *b)
        {
            return true;
        }
    }
    false
}

fn contains_lowered_term(
    haystack: &str,
    term_lower: &str,
    lowered_cache: &mut Option<String>,
) -> bool {
    if is_caseless_cjk_term(term_lower) {
        return haystack.contains(term_lower);
    }
    if haystack.is_ascii() && term_lower.is_ascii() {
        return contains_ascii_case_insensitive(haystack, term_lower);
    }
    let lowered = lowered_cache.get_or_insert_with(|| haystack.to_lowercase());
    lowered.contains(term_lower)
}

pub(crate) fn filter_candidates_on_short_terms(
    conn: &Connection,
    candidates: &mut BTreeMap<i64, SearchCandidate>,
    plan: &SearchQueryPlan,
    used_cjk_or_fallback: bool,
) -> Result<(), String> {
    if plan.short_terms.is_empty() {
        return Ok(());
    }
    let content_ids = candidates
        .values()
        .filter(|candidate| candidate.has_content_match)
        .map(|candidate| candidate.row_id)
        .collect::<Vec<_>>();
    if content_ids.is_empty() {
        return Ok(());
    }
    let contents = load_contents_by_id(conn, &content_ids)?;
    let taken = std::mem::take(candidates);
    let can_relax_cjk = plan.has_cjk && (plan.recall_fts.is_some() || used_cjk_or_fallback);
    let required_ascii_short: Vec<&String> = plan
        .short_terms
        .iter()
        .filter(|term| term.is_ascii() && term.chars().any(|ch| ch.is_ascii_alphabetic()))
        .collect();
    let mut strict = BTreeMap::new();
    let mut relaxed = BTreeMap::new();
    for (row_id, candidate) in taken {
        let title = file_search_title(&candidate.path);
        let raw_content = contents.get(&row_id).map(String::as_str);
        let mut path_lower = None;
        let mut title_lower = None;
        let mut content_lower = None;
        let mut matches_term = |term: &str| {
            contains_lowered_term(&candidate.path, term, &mut path_lower)
                || contains_lowered_term(&title, term, &mut title_lower)
                || raw_content
                    .map(|content| contains_lowered_term(content, term, &mut content_lower))
                    .unwrap_or(false)
        };
        if plan
            .short_terms
            .iter()
            .all(|term| matches_term(term.as_str()))
        {
            strict.insert(row_id, candidate);
        } else if can_relax_cjk
            && required_ascii_short
                .iter()
                .all(|term| matches_term(term.as_str()))
        {
            relaxed.insert(row_id, candidate);
        }
    }
    if !strict.is_empty() || !can_relax_cjk {
        *candidates = strict;
    } else {
        *candidates = relaxed;
    }
    Ok(())
}

pub(crate) fn rerank_candidates(
    mut candidates: BTreeMap<i64, SearchCandidate>,
    plan: &SearchQueryPlan,
    path_hits: Vec<SearchPathHit>,
) -> Vec<SearchCandidate> {
    for hit in path_hits {
        let title = file_search_title(&hit.path);
        let path_lower = hit.path.to_lowercase();
        let title_lower = title.to_lowercase();
        let candidate = candidates
            .entry(hit.row_id)
            .or_insert_with(|| SearchCandidate {
                row_id: hit.row_id,
                path: hit.path.clone(),
                kind: hit.kind.clone(),
                score: hit.score,
                snippet: Some(hit.path.clone()),
                preview: None,
                match_reasons: BTreeSet::new(),
                has_content_match: false,
            });
        let title_match = plan
            .path_terms
            .iter()
            .all(|term| matches_search_term(&title, term));
        let path_match = plan
            .path_terms
            .iter()
            .all(|term| matches_search_term(&hit.path, term));
        let basename_prefix = title_lower.starts_with(&plan.lowered_query);
        // An incidental path/title substring can also receive a strong FTS
        // title score. Keep it as a weak path candidate instead of allowing
        // that same accidental match to displace content-only evidence.
        let mut score = if !title_match
            && !path_match
            && !basename_prefix
            && path_lower != plan.lowered_query
        {
            candidate.score.max(hit.score)
        } else {
            candidate.score.min(hit.score)
        };
        if path_lower == plan.lowered_query {
            score = score.min(PATH_EXACT_SCORE);
            candidate.match_reasons.insert("path_exact".to_string());
        }
        if title_lower == plan.lowered_query {
            score = score.min(BASENAME_EXACT_SCORE);
            candidate.match_reasons.insert("basename_exact".to_string());
        } else if basename_prefix {
            score = score.min(BASENAME_PREFIX_SCORE);
            candidate
                .match_reasons
                .insert("basename_prefix".to_string());
        }
        if title_match {
            score = score.min(TITLE_SCORE);
            candidate.match_reasons.insert("title_fts".to_string());
        }
        if path_match {
            score = score.min(PATH_SCORE);
            candidate.match_reasons.insert("path_substring".to_string());
            if candidate.snippet.is_none() || !candidate.has_content_match {
                candidate.snippet = Some(candidate.path.clone());
            }
        }
        candidate.score = score;
    }
    sort_candidates(candidates.into_values().collect())
}

// Partial FTS/path candidates remain searchable; only strong title/path boosts
// require word boundaries. Preserve original casing for stream|SSE / SSE|Handler.
fn matches_search_term(value: &str, term: &str) -> bool {
    if !term.is_ascii() {
        return value.to_lowercase().contains(term);
    }
    let bytes = value.as_bytes();
    let term = term.as_bytes();
    !term.is_empty()
        && bytes.windows(term.len()).enumerate().any(|(start, part)| {
            part.eq_ignore_ascii_case(term)
                && is_search_term_boundary(bytes, start)
                && is_search_term_boundary(bytes, start + term.len())
        })
}

fn is_search_term_boundary(value: &[u8], position: usize) -> bool {
    if position == 0 || position == value.len() {
        return true;
    }
    let before = value[position - 1];
    let after = value[position];
    !before.is_ascii_alphanumeric()
        || !after.is_ascii_alphanumeric()
        || (before.is_ascii_lowercase() && after.is_ascii_uppercase())
        || (before.is_ascii_uppercase()
            && after.is_ascii_uppercase()
            && value.get(position + 1).is_some_and(u8::is_ascii_lowercase))
}

pub(crate) fn sort_candidates(mut ranked: Vec<SearchCandidate>) -> Vec<SearchCandidate> {
    ranked.sort_by(|left, right| {
        left.score
            .total_cmp(&right.score)
            .then_with(|| left.path.cmp(&right.path))
    });
    ranked
}

pub(crate) fn build_previews_for_hits(
    conn: &Connection,
    candidates: &mut [SearchCandidate],
    plan: &SearchQueryPlan,
    preview_mode: SearchPreviewMode,
) -> Result<(), String> {
    match preview_mode {
        SearchPreviewMode::None => Ok(()),
        SearchPreviewMode::Light => build_match_previews_for_hits(conn, candidates, plan),
        SearchPreviewMode::ContentStart => build_content_start_previews_for_hits(conn, candidates),
    }
}

/// Preserve Light output while sharing its content read with the bounded rerank excerpt.
pub(crate) fn build_retrieval_previews(
    conn: &Connection,
    candidates: &mut [SearchCandidate],
    plan: &SearchQueryPlan,
    intent: &str,
) -> Result<Vec<String>, String> {
    let mut full_ids = Vec::new();
    let mut prefix_ids = Vec::new();
    for candidate in candidates.iter_mut() {
        candidate.preview = build_path_preview(candidate, plan);
        if candidate.preview.is_none() && candidate.has_content_match {
            full_ids.push(candidate.row_id);
        } else {
            prefix_ids.push(candidate.row_id);
        }
    }
    // Light content anchors may be anywhere in the body. Only those need the
    // same full read as legacy search; path-only hits need a bounded prefix.
    let mut contents = load_contents_by_id(conn, &full_ids)?;
    contents.extend(load_content_prefixes_by_id(conn, &prefix_ids)?);
    let mut excerpts = Vec::with_capacity(candidates.len());
    for candidate in candidates {
        let content = contents
            .get(&candidate.row_id)
            .map(String::as_str)
            .unwrap_or("");
        if candidate.preview.is_none() && candidate.has_content_match {
            candidate.preview = build_content_preview(candidate, content, plan);
        }
        excerpts.push(crate::retrieval_excerpt::excerpt(intent, content));
    }
    Ok(excerpts)
}

fn build_match_previews_for_hits(
    conn: &Connection,
    candidates: &mut [SearchCandidate],
    plan: &SearchQueryPlan,
) -> Result<(), String> {
    let content_ids = candidates
        .iter_mut()
        .filter_map(|candidate| {
            if let Some(preview) = build_path_preview(candidate, plan) {
                candidate.preview = Some(preview);
                return None;
            }
            if candidate.has_content_match {
                Some(candidate.row_id)
            } else {
                None
            }
        })
        .collect::<Vec<_>>();
    if content_ids.is_empty() {
        return Ok(());
    }
    let contents = load_contents_by_id(conn, &content_ids)?;
    for candidate in candidates
        .iter_mut()
        .filter(|candidate| candidate.preview.is_none())
    {
        let Some(content) = contents.get(&candidate.row_id) else {
            continue;
        };
        candidate.preview = build_content_preview(candidate, content, plan);
    }
    Ok(())
}

fn build_content_start_previews_for_hits(
    conn: &Connection,
    candidates: &mut [SearchCandidate],
) -> Result<(), String> {
    let content_ids = candidates
        .iter()
        .map(|candidate| candidate.row_id)
        .collect::<Vec<_>>();
    let contents = load_contents_by_id(conn, &content_ids)?;
    for candidate in candidates {
        let excerpt = contents
            .get(&candidate.row_id)
            .and_then(|content| content_start_excerpt(content));
        candidate.preview = Some(SearchPreview {
            field: SearchPreviewField::Content,
            match_reason: "content_start".to_string(),
            char_offset: 0,
            excerpt,
        });
    }
    Ok(())
}

pub(crate) fn finalize_hits(candidates: Vec<SearchCandidate>, top_k: i64) -> Vec<SearchNodeHit> {
    candidates
        .into_iter()
        .take(top_k as usize)
        .map(|candidate| SearchNodeHit {
            path: candidate.path,
            kind: candidate.kind,
            snippet: candidate.snippet,
            preview: candidate.preview,
            score: candidate.score,
            match_reasons: candidate.match_reasons.into_iter().collect(),
        })
        .collect()
}

fn build_path_preview(
    candidate: &SearchCandidate,
    plan: &SearchQueryPlan,
) -> Option<SearchPreview> {
    let reason = best_path_reason(&candidate.match_reasons)?;
    let offset = find_path_offset(&candidate.path, reason, plan)?;
    Some(SearchPreview {
        field: SearchPreviewField::Path,
        match_reason: reason.to_string(),
        char_offset: offset,
        excerpt: None,
    })
}

fn build_content_preview(
    candidate: &SearchCandidate,
    content: &str,
    plan: &SearchQueryPlan,
) -> Option<SearchPreview> {
    let reason = best_content_reason(&candidate.match_reasons)?;
    let (offset, matched_len) = match reason {
        "content_substring" => find_query_anchor(content, &plan.raw_query)
            .or_else(|| find_terms_anchor(content, &plan.path_terms))
            .or_else(|| find_terms_anchor(content, &plan.content_terms)),
        "content_fts" => find_fts_anchor(content, plan),
        _ => None,
    }?;
    Some(SearchPreview {
        field: SearchPreviewField::Content,
        match_reason: reason.to_string(),
        char_offset: offset as u32,
        excerpt: build_excerpt(content, offset, matched_len),
    })
}

fn best_path_reason(reasons: &BTreeSet<String>) -> Option<&'static str> {
    [
        "path_exact",
        "basename_exact",
        "basename_prefix",
        "title_fts",
        "path_substring",
    ]
    .into_iter()
    .find(|reason| reasons.contains(*reason))
}

fn best_content_reason(reasons: &BTreeSet<String>) -> Option<&'static str> {
    ["content_substring", "content_fts"]
        .into_iter()
        .find(|reason| reasons.contains(*reason))
}

fn find_path_offset(path: &str, reason: &str, plan: &SearchQueryPlan) -> Option<u32> {
    match reason {
        "path_exact" => Some(0),
        "basename_exact" | "basename_prefix" | "title_fts" => {
            let title = file_search_title(path);
            let title_offset = find_query_anchor(&title, &plan.raw_query)
                .or_else(|| find_terms_anchor(&title, &plan.path_terms))?
                .0;
            let base_start = path.rfind('/').map(|index| index + 1).unwrap_or(0);
            Some(path[..base_start].chars().count() as u32 + title_offset as u32)
        }
        "path_substring" => {
            let (offset, _) = find_terms_anchor(path, &plan.path_terms)?;
            Some(offset as u32)
        }
        _ => None,
    }
}

fn load_contents_by_id(conn: &Connection, ids: &[i64]) -> Result<BTreeMap<i64, String>, String> {
    load_selected_contents(conn, ids, false)
}

fn load_content_prefixes_by_id(
    conn: &Connection,
    ids: &[i64],
) -> Result<BTreeMap<i64, String>, String> {
    load_selected_contents(conn, ids, true)
}

fn load_selected_contents(
    conn: &Connection,
    ids: &[i64],
    prefix_only: bool,
) -> Result<BTreeMap<i64, String>, String> {
    if ids.is_empty() {
        return Ok(BTreeMap::new());
    }
    let placeholders = (1..=ids.len())
        .map(|index| format!("?{index}"))
        .collect::<Vec<_>>()
        .join(", ");
    // Blob slicing preserves embedded NUL. 160K UTF-8 bytes cover the entire
    // 40K UTF-16 scan budget; any split code point at the far end is discarded.
    let column = if prefix_only {
        "substr(CAST(content AS BLOB), 1, 160000)"
    } else {
        "content"
    };
    let sql = format!("SELECT id, {column}, path FROM fs_nodes WHERE id IN ({placeholders})");
    let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
    let rows = crate::sqlite::query_map(&mut stmt, crate::sqlite::params_from_i64s(ids), |row| {
        let content = if prefix_only {
            let bytes = crate::sqlite::row_get::<Option<Vec<u8>>>(row, 1)?.unwrap_or_default();
            let valid = match std::str::from_utf8(&bytes) {
                Ok(text) => text,
                Err(error) => {
                    std::str::from_utf8(&bytes[..error.valid_up_to()]).expect("valid UTF-8 prefix")
                }
            };
            valid.to_owned()
        } else {
            crate::sqlite::row_get::<String>(row, 1)?
        };
        Ok((
            crate::sqlite::row_get::<i64>(row, 0)?,
            content,
            crate::sqlite::row_get::<String>(row, 2)?,
        ))
    })
    .map_err(|error| error.to_string())?;
    let mut contents = BTreeMap::new();
    for (id, mut content, path) in rows {
        if content.starts_with("kinic:evidence:v1:") {
            if let Some(node) = crate::fs_helpers::load_node(conn, &path)? {
                content = node.content;
            }
            if prefix_only && content.len() > 160000 {
                let mut end = 160000;
                while !content.is_char_boundary(end) {
                    end -= 1;
                }
                content.truncate(end);
            }
        }
        contents.insert(id, content);
    }
    Ok(contents)
}

fn find_fts_anchor(content: &str, plan: &SearchQueryPlan) -> Option<(usize, usize)> {
    find_query_anchor(content, &plan.raw_query)
        .or_else(|| find_terms_anchor(content, &plan.path_terms))
        .or_else(|| find_terms_anchor(content, &plan.content_terms))
        .or_else(|| find_terms_anchor(content, &plan.fts_terms))
}

fn find_query_anchor(content: &str, query: &str) -> Option<(usize, usize)> {
    if query.is_empty() {
        return None;
    }
    find_exact_anchor(content, query).or_else(|| {
        if query.is_ascii() {
            find_ascii_case_insensitive_anchor(content, query)
        } else {
            None
        }
    })
}

fn find_terms_anchor(content: &str, terms: &[String]) -> Option<(usize, usize)> {
    terms
        .iter()
        .find_map(|term| find_query_anchor(content, term))
}

fn find_exact_anchor(content: &str, needle: &str) -> Option<(usize, usize)> {
    let byte_offset = content.find(needle)?;
    let char_offset = content[..byte_offset].chars().count();
    Some((char_offset, needle.chars().count()))
}

fn find_ascii_case_insensitive_anchor(content: &str, needle: &str) -> Option<(usize, usize)> {
    if needle.is_empty() || !needle.is_ascii() {
        return None;
    }
    let hay = content.as_bytes();
    let pat = needle.as_bytes();
    let nlen = pat.len();
    if nlen > hay.len() {
        return None;
    }
    let first_lo = pat[0].to_ascii_lowercase();
    let first_hi = pat[0].to_ascii_uppercase();
    let end = hay.len() - nlen;
    let mut pos = 0usize;
    while pos <= end {
        let b = hay[pos];
        if (b == first_lo || b == first_hi) && hay[pos..pos + nlen].eq_ignore_ascii_case(pat) {
            // UTF-8 self-synchronization guarantees an ASCII byte match starts on a char boundary.
            let char_offset = if content.is_ascii() {
                pos
            } else {
                content[..pos].chars().count()
            };
            return Some((char_offset, nlen));
        }
        pos += 1;
    }
    None
}

fn build_excerpt(content: &str, start_char: usize, matched_len: usize) -> Option<String> {
    if content.is_empty() {
        return None;
    }
    let window_start = start_char.saturating_sub(LIGHT_PREVIEW_CONTEXT_CHARS);
    let max_take = start_char
        .saturating_add(matched_len)
        .saturating_add(LIGHT_PREVIEW_CONTEXT_CHARS)
        .saturating_sub(window_start)
        .min(LIGHT_PREVIEW_MAX_CHARS);
    let excerpt = content
        .chars()
        .skip(window_start)
        .take(max_take)
        .collect::<String>();
    (!excerpt.is_empty()).then_some(excerpt)
}

fn content_start_excerpt(content: &str) -> Option<String> {
    let mut out = String::with_capacity(CONTENT_START_PREVIEW_MAX_CHARS.min(content.len()));
    let mut count = 0usize;
    let mut first = true;
    for word in content.split_whitespace() {
        if !first {
            if count >= CONTENT_START_PREVIEW_MAX_CHARS {
                break;
            }
            out.push(' ');
            count += 1;
        }
        first = false;
        for ch in word.chars() {
            if count >= CONTENT_START_PREVIEW_MAX_CHARS {
                return Some(out);
            }
            out.push(ch);
            count += 1;
        }
        if count >= CONTENT_START_PREVIEW_MAX_CHARS {
            break;
        }
    }
    (!out.is_empty()).then_some(out)
}

fn join_fts_terms(terms: &[String], separator: &str) -> String {
    terms
        .iter()
        .map(|term| format!("\"{}\"", term.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(separator)
}

fn contains_cjk(value: &str) -> bool {
    value.chars().any(|ch| {
        matches!(
            ch as u32,
            0x3040..=0x30ff
                | 0x3400..=0x4dbf
                | 0x4e00..=0x9fff
                | 0xf900..=0xfaff
                | 0xac00..=0xd7af
                | 0x1100..=0x11ff
                | 0x3130..=0x318f
                | 0xff66..=0xff9f
        )
    })
}

fn candidate_limit(top_k: i64) -> i64 {
    (top_k.saturating_mul(i64::from(SEARCH_CANDIDATE_MULTIPLIER))).clamp(1, 100)
}

pub(crate) fn path_match_score(first_match_position: i64, path_length: i64) -> f32 {
    ((first_match_position - 1) * 10_000 + path_length) as f32
}

fn node_kind_from_db(value: &str) -> Result<NodeKind, crate::sqlite::Error> {
    match value {
        "file" => Ok(NodeKind::File),
        "source" => Ok(NodeKind::Source),
        "folder" => Ok(NodeKind::Folder),
        _ => Err(crate::sqlite::invalid_column_type(
            1,
            "kind".to_string(),
            crate::sqlite::types::Type::Text,
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        build_excerpt, build_search_query_plan, find_ascii_case_insensitive_anchor, find_fts_anchor,
    };

    #[test]
    fn ascii_query_plan_deduplicates_exact_and_recall_fts() {
        let plan =
            build_search_query_plan("shared-bench-search").expect("ascii query plan should exist");
        assert!(plan.exact_fts.is_some());
        assert!(plan.recall_fts.is_none());
        assert!(!plan.has_cjk);
        assert!(!plan.has_short_term);
    }

    #[test]
    fn cjk_query_plan_deduplicates_single_fts_term() {
        let plan = build_search_query_plan("検索改善").expect("cjk query plan should exist");
        assert!(plan.exact_fts.is_some());
        assert!(plan.recall_fts.is_none());
        assert!(plan.has_cjk);
        assert!(!plan.has_short_term);
    }

    #[test]
    fn multi_term_query_plan_keeps_or_recall_fts() {
        let plan = build_search_query_plan("長期記憶 検索精度")
            .expect("multi-term query plan should exist");
        assert!(plan.exact_fts.is_some());
        assert!(plan.recall_fts.is_some());
        assert!(plan.has_cjk);
        assert!(!plan.has_short_term);
    }

    #[test]
    fn short_term_query_plan_omits_fts_and_keeps_path_terms() {
        let plan = build_search_query_plan("検 索 改").expect("short-term plan should exist");
        assert!(plan.exact_fts.is_none());
        assert!(plan.recall_fts.is_none());
        assert_eq!(plan.path_terms, vec!["検", "索", "改"]);
        assert!(plan.has_cjk);
        assert!(plan.has_short_term);
    }

    #[test]
    fn short_ascii_query_plan_omits_fts_and_marks_short_term() {
        let plan = build_search_query_plan("AI agents").expect("short ascii plan should exist");
        assert!(plan.exact_fts.is_some());
        assert!(plan.recall_fts.is_none());
        assert!(!plan.has_cjk);
        assert!(plan.has_short_term);
    }

    #[test]
    fn short_ascii_query_plan_collects_lowercased_short_terms() {
        let plan = build_search_query_plan("AI agents").expect("short ascii plan should exist");
        assert_eq!(plan.short_terms, vec!["ai"]);
        let all_short = build_search_query_plan("AI ML").expect("all-short plan should exist");
        assert_eq!(all_short.short_terms, vec!["ai", "ml"]);
        assert!(all_short.exact_fts.is_none());
    }

    #[test]
    fn ascii_anchor_supports_case_insensitive_preview() {
        let anchor = find_ascii_case_insensitive_anchor("prefix AlphaBeta suffix", "alphabeta")
            .expect("ascii preview anchor should exist");
        assert_eq!(anchor.0, 7);
        assert_eq!(anchor.1, 9);
    }

    #[test]
    fn excerpt_stays_bounded() {
        let excerpt = build_excerpt(&"x".repeat(500), 120, 5).expect("excerpt should exist");
        assert!(excerpt.chars().count() <= 96);
    }

    #[test]
    fn fts_anchor_falls_back_to_terms() {
        let plan = build_search_query_plan("alpha beta").expect("plan should exist");
        let anchor =
            find_fts_anchor("prefix beta suffix", &plan).expect("term anchor should exist");
        assert_eq!(anchor.0, 7);
    }

    #[test]
    fn cjk_natural_language_plan_segments_mixed_scripts_and_preserves_katakana_prolonged_mark() {
        let plan = build_search_query_plan("フリーランスが請求書未払いの時どうする？")
            .expect("plan should exist");
        assert_eq!(plan.content_terms, vec!["フリーランス", "請求書未払"]);
        assert_eq!(
            plan.exact_fts.as_deref(),
            Some("\"フリーランス\" \"請求書未払\"")
        );
        assert_eq!(
            plan.recall_fts.as_deref(),
            Some("\"フリーランス\" OR \"請求書未払\"")
        );

        let mixed = build_search_query_plan("Hono リクエストJSONをZodスキーマで検証する")
            .expect("mixed plan should exist");
        assert!(mixed.content_terms.contains(&"JSON".to_string()));
        assert!(mixed.content_terms.contains(&"Zod".to_string()));
        assert!(mixed.content_terms.contains(&"スキーマ".to_string()));
        assert!(mixed.recall_fts.as_deref().unwrap().contains("\"Zod\""));

        // Standalone hiragana root with 2-char Han suffix keeps the hiragana root.
        let furusato = build_search_query_plan("ふるさと納税").expect("furusato plan should exist");
        assert_eq!(furusato.content_terms, vec!["ふるさと", "納税"]);
        assert_eq!(furusato.exact_fts.as_deref(), Some("\"ふるさと\""));

        // Leading prolonged mark noise is trimmed from katakana runs.
        let noise = build_search_query_plan("ーネ ルーター").expect("noise plan should exist");
        assert_eq!(noise.content_terms, vec!["ネ", "ルーター"]);
        assert_eq!(noise.exact_fts.as_deref(), Some("\"ルーター\""));
    }

    mod pbt {
        use super::super::*;
        use proptest::prelude::*;
        use tempfile::tempdir;
        use vfs_types::{
            MkdirNodeRequest, SearchNodePathsRequest, SearchNodesRequest, WriteNodeRequest,
        };

        #[test]
        fn path_search_returns_folders_and_handles_nul_terms_without_error() {
            let dir = tempdir().unwrap();
            let store = crate::FsStore::new(dir.path().join("wiki.sqlite3"));
            store.run_fs_migrations().unwrap();
            store
                .mkdir_node(
                    MkdirNodeRequest {
                        database_id: "default".into(),
                        path: "/Knowledge/Example".into(),
                    },
                    2,
                )
                .unwrap();
            store
                .write_node(
                    WriteNodeRequest {
                        database_id: "default".into(),
                        path: "/Knowledge/Example/note.md".into(),
                        kind: NodeKind::File,
                        content: "body".into(),
                        metadata_json: "{}".into(),
                        expected_etag: None,
                    },
                    3,
                )
                .unwrap();

            // Both search_node_paths and search_nodes must return the folder AND the file.
            let path_hits = store
                .search_node_paths(SearchNodePathsRequest {
                    database_id: "default".into(),
                    query_text: "example".into(),
                    prefix: None,
                    top_k: 10,
                    preview_mode: None,
                })
                .unwrap();
            let paths: Vec<&str> = path_hits.iter().map(|h| h.path.as_str()).collect();
            assert_eq!(
                paths,
                vec!["/Knowledge/Example", "/Knowledge/Example/note.md"]
            );

            let search_hits = store
                .search_nodes(SearchNodesRequest {
                    database_id: "default".into(),
                    query_text: "example".into(),
                    prefix: None,
                    top_k: 10,
                    preview_mode: Some(SearchPreviewMode::None),
                })
                .unwrap();
            let search_paths: Vec<&str> = search_hits.iter().map(|h| h.path.as_str()).collect();
            assert!(search_paths.contains(&"/Knowledge/Example"));
            assert!(search_paths.contains(&"/Knowledge/Example/note.md"));

            // NUL-containing terms must return empty results rather than an FTS5 syntax error.
            let nul_path_hits = store
                .search_node_paths(SearchNodePathsRequest {
                    database_id: "default".into(),
                    query_text: "ab\0c".into(),
                    prefix: None,
                    top_k: 10,
                    preview_mode: None,
                })
                .unwrap();
            assert!(nul_path_hits.is_empty());

            let nul_conn = rusqlite::Connection::open(dir.path().join("wiki.sqlite3")).unwrap();
            let nul_candidates =
                load_path_candidates(&nul_conn, &["ab\0c".to_string()], None, 10).unwrap();
            assert!(nul_candidates.is_empty());
        }

        fn full_scan_path_candidates_reference(
            conn: &Connection,
            terms: &[String],
            prefix: Option<&str>,
            top_k: i64,
        ) -> Result<Vec<SearchPathHit>, String> {
            let mut sql = String::from(
                "SELECT id, path, kind, instr(lower(path), ?1) AS first_match_position, length(path) AS path_length
                 FROM fs_nodes
                 WHERE 1 = 1",
            );
            let mut values = vec![crate::sqlite::types::Value::from(terms[0].clone())];
            for term in terms {
                let index = values.len() + 1;
                sql.push_str(&format!(" AND instr(lower(path), ?{index}) > 0"));
                values.push(crate::sqlite::types::Value::from(term.clone()));
            }
            if let Some(prefix) = non_root_prefix(prefix) {
                let (scope_sql, scope_values) =
                    prefix_filter_sql_for_column("fs_nodes.path", prefix, values.len() + 1);
                sql.push_str(&scope_sql);
                values.extend(scope_values);
            }
            sql.push_str(&format!(
                " ORDER BY first_match_position ASC, path_length ASC, path ASC LIMIT {}",
                candidate_limit(top_k)
            ));
            let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
            crate::sqlite::query_map(
                &mut stmt,
                crate::sqlite::params_from_values(&values),
                |row| {
                    Ok(SearchPathHit {
                        row_id: crate::sqlite::row_get::<i64>(row, 0)?,
                        path: crate::sqlite::row_get::<String>(row, 1)?,
                        kind: node_kind_from_db(&crate::sqlite::row_get::<String>(row, 2)?)?,
                        score: path_match_score(
                            crate::sqlite::row_get::<i64>(row, 3)?,
                            crate::sqlite::row_get::<i64>(row, 4)?,
                        ),
                    })
                },
            )
            .map_err(|error| error.to_string())
        }

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(64))]

            #[test]
            fn fts_path_prefilter_matches_full_scan_reference_exactly(
                query_parts in prop::collection::vec(
                    prop_oneof![
                        Just("alpha".to_string()),
                        Just("Beta".to_string()),
                        Just("example".to_string()),
                        Just("knowledge".to_string()),
                        Just("sub".to_string()),
                        Just("node".to_string()),
                        Just("ai".to_string()),
                        Just("日本語".to_string()),
                        Just("doc\"q".to_string()),
                        Just("01".to_string()),
                        Just("ab\0c".to_string()),
                        Just(format!("{}-tail-a", "longsegment".repeat(7))),
                        Just(format!("{}-tail-b", "longsegment".repeat(7))),
                        Just("missing-term".to_string()),
                    ],
                    1..=3,
                ),
                use_prefix in any::<bool>(),
                top_k in 1i64..=3,
            ) {
                let dir = tempdir().unwrap();
                let store = crate::FsStore::new(dir.path().join("wiki.sqlite3"));
                store.run_fs_migrations().unwrap();
                for folder in [
                    "/Knowledge/Sub",
                    "/Knowledge/Sub/Example",
                    "/Knowledge/Sub/Example/Deep",
                    "/Sources/Example",
                ] {
                    store
                        .mkdir_node(
                            MkdirNodeRequest {
                                database_id: "default".into(),
                                path: folder.into(),
                            },
                            1,
                        )
                        .unwrap();
                }
                let long_prefix = "longsegment".repeat(7);
                let long_a = format!("/Knowledge/Sub/{long_prefix}-tail-a.md");
                let long_b = format!("/Knowledge/Sub/{long_prefix}-tail-b.md");
                let sample_files = [
                    ("/Knowledge/Alpha-01.md", NodeKind::File),
                    ("/Knowledge/Sub/beta-node-01.md", NodeKind::File),
                    ("/Knowledge/Sub/beta-node-02.md", NodeKind::File),
                    ("/Knowledge/Sub/beta-node-03.md", NodeKind::File),
                    ("/Knowledge/Sub/beta-node-04.md", NodeKind::File),
                    ("/Knowledge/Sub/beta-node-05.md", NodeKind::File),
                    ("/Knowledge/Sub/Example/Deep/alpha-Beta-ai.md", NodeKind::File),
                    ("/Knowledge/Sub/日本語ノート.md", NodeKind::File),
                    ("/Knowledge/doc\"quote-alpha.md", NodeKind::File),
                    ("/Sources/Example/source-alpha.md", NodeKind::Source),
                    (long_a.as_str(), NodeKind::File),
                    (long_b.as_str(), NodeKind::File),
                ];
                for (idx, (path, kind)) in sample_files.iter().enumerate() {
                    store
                        .write_node(
                            WriteNodeRequest {
                                database_id: "default".into(),
                                path: (*path).into(),
                                kind: kind.clone(),
                                content: format!("body {idx}"),
                                metadata_json: "{}".into(),
                                expected_etag: None,
                            },
                            10 + idx as i64,
                        )
                        .unwrap();
                }

                let terms: Vec<String> = query_parts.iter().map(|t| t.to_lowercase()).collect();
                let prefix = use_prefix.then_some("/Knowledge/Sub");
                let conn = rusqlite::Connection::open(dir.path().join("wiki.sqlite3")).unwrap();
                let actual = load_path_candidates(&conn, &terms, prefix, top_k).unwrap();
                let expected =
                    full_scan_path_candidates_reference(&conn, &terms, prefix, top_k).unwrap();

                prop_assert_eq!(actual.len(), expected.len());
                for (a, e) in actual.iter().zip(expected.iter()) {
                    prop_assert_eq!(a.row_id, e.row_id);
                    prop_assert_eq!(&a.path, &e.path);
                    prop_assert_eq!(&a.kind, &e.kind);
                    prop_assert_eq!(a.score.to_bits(), e.score.to_bits());
                }
            }

            #[test]
            fn segment_and_query_plan_satisfy_all_invariants(
                parts in prop::collection::vec(
                    prop_oneof![
                        Just("Hono".to_string()),
                        Just("hono".to_string()),
                        Just("HONO".to_string()),
                        Just("Zod".to_string()),
                        Just("AI".to_string()),
                        Just("日本語".to_string()),
                        Just("フリーランス".to_string()),
                        Just("ーーー".to_string()),
                        Just("ふるさと納税".to_string()),
                        Just("유출".to_string()),
                        Just("の".to_string()),
                        Just("を".to_string()),
                        Just("で".to_string()),
                        Just("ＡＩ導入".to_string()),
                        Just("ab\0cd".to_string()),
                        Just("...".to_string()),
                        Just(" ".to_string()),
                        Just("？".to_string()),
                    ],
                    1..=10,
                ),
            ) {
                let query = parts.concat();
                if let Some(plan) = build_search_query_plan(&query) {
                    prop_assert!(!plan.content_terms.is_empty());
                    prop_assert!(plan.content_terms.iter().all(|t| !t.is_empty()));
                    prop_assert!(plan.fts_terms.len() <= MAX_FTS_TERMS);
                    prop_assert_eq!(plan.exact_fts.is_some(), !plan.fts_terms.is_empty());
                    prop_assert_eq!(plan.recall_fts.is_some(), plan.fts_terms.len() > 1);
                    let mut seen_lower = std::collections::HashSet::new();
                    for term in &plan.fts_terms {
                        prop_assert!(!term.contains('\0'));
                        let char_len = term.chars().count();
                        prop_assert!((3..=FTS_TERM_MAX_CHARS).contains(&char_len));
                        prop_assert!(
                            seen_lower.insert(term.to_lowercase()),
                            "duplicate case-insensitive FTS term: {term}"
                        );
                    }
                }
            }

            #[test]
            fn zero_copy_lowered_term_search_matches_to_lowercase_reference(
                haystack_parts in prop::collection::vec(
                    prop_oneof![
                        Just("Alpha".to_string()),
                        Just("BETA".to_string()),
                        Just("ai".to_string()),
                        Just("日本語".to_string()),
                        Just("カタカナ".to_string()),
                        Just("유출".to_string()),
                        Just("İ".to_string()),
                        Just(" ".to_string()),
                    ],
                    0..=12,
                ),
                needle in prop_oneof![
                    Just("ai".to_string()),
                    Just("alpha".to_string()),
                    Just("beta".to_string()),
                    Just("日本語".to_string()),
                    Just("カタカナ".to_string()),
                    Just("유출".to_string()),
                    Just("i".to_string()),
                    Just("missing".to_string()),
                ],
            ) {
                let haystack = haystack_parts.concat();
                let expected = haystack.to_lowercase().contains(&needle);
                let mut cache = None;
                let actual = contains_lowered_term(&haystack, &needle, &mut cache);
                prop_assert_eq!(actual, expected, "haystack={:?}, needle={:?}", haystack, needle);
            }

            #[test]
            fn fast_ascii_anchor_and_start_excerpt_match_reference(
                content in "[a-zA-Z0-9 \t\n日本語😀_.-]{0,400}",
                needle in "[a-zA-Z0-9_.-]{0,16}",
            ) {
                let ref_anchor = if needle.is_empty() || !needle.is_ascii() {
                    None
                } else {
                    let nc: Vec<char> = needle.chars().collect();
                    content.char_indices().enumerate().find_map(|(co, (bo, _))| {
                        let mut cc = content[bo..].chars();
                        nc.iter()
                            .all(|n| cc.next().is_some_and(|c| c.eq_ignore_ascii_case(n)))
                            .then_some((co, nc.len()))
                    })
                };
                prop_assert_eq!(find_ascii_case_insensitive_anchor(&content, &needle), ref_anchor);

                let ref_start = {
                    let s = content
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                        .chars()
                        .take(CONTENT_START_PREVIEW_MAX_CHARS)
                        .collect::<String>();
                    (!s.is_empty()).then_some(s)
                };
                let actual_start = content_start_excerpt(&content);
                prop_assert_eq!(&actual_start, &ref_start);
                if let Some(s) = &actual_start {
                    prop_assert!(s.chars().count() <= CONTENT_START_PREVIEW_MAX_CHARS);
                }
            }
        }

        #[test]
        #[ignore = "microbenchmark"]
        fn benchmark_content_start_excerpt_and_ascii_anchor() {
            let doc = "The quick brown fox jumps over the lazy dog. 日本語テキスト\n".repeat(4_000);
            let iters = 200;

            let t0 = std::time::Instant::now();
            for _ in 0..iters {
                let s = doc
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(CONTENT_START_PREVIEW_MAX_CHARS)
                    .collect::<String>();
                std::hint::black_box(s);
            }
            let ref_start_ns = t0.elapsed().as_nanos();

            let t1 = std::time::Instant::now();
            for _ in 0..iters {
                std::hint::black_box(content_start_excerpt(&doc));
            }
            let fast_start_ns = t1.elapsed().as_nanos().max(1);
            eprintln!(
                "content_start_excerpt ({iters} iters, {} bytes): ref={:.2}ms fast={:.4}ms speedup={:.1}x",
                doc.len(),
                ref_start_ns as f64 / 1e6,
                fast_start_ns as f64 / 1e6,
                ref_start_ns as f64 / fast_start_ns as f64
            );

            let needle = "NONEXISTENT_NEEDLE";
            let nc: Vec<char> = needle.chars().collect();
            let t2 = std::time::Instant::now();
            for _ in 0..iters {
                let res = doc.char_indices().enumerate().find_map(|(co, (bo, _))| {
                    let mut cc = doc[bo..].chars();
                    nc.iter()
                        .all(|n| cc.next().is_some_and(|c| c.eq_ignore_ascii_case(n)))
                        .then_some((co, nc.len()))
                });
                std::hint::black_box(res);
            }
            let ref_anchor_ns = t2.elapsed().as_nanos();

            let t3 = std::time::Instant::now();
            for _ in 0..iters {
                std::hint::black_box(find_ascii_case_insensitive_anchor(&doc, needle));
            }
            let fast_anchor_ns = t3.elapsed().as_nanos().max(1);
            eprintln!(
                "find_ascii_case_insensitive_anchor ({iters} iters, {} bytes): ref={:.2}ms fast={:.2}ms speedup={:.1}x",
                doc.len(),
                ref_anchor_ns as f64 / 1e6,
                fast_anchor_ns as f64 / 1e6,
                ref_anchor_ns as f64 / fast_anchor_ns as f64
            );
        }
    }
}
