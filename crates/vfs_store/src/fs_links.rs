// Where: crates/vfs_store/src/fs_links.rs
// What: Markdown link extraction and SQLite backlink index helpers.
// Why: Backlinks should be cheap to query, so writes maintain a small edge table.
use std::collections::{BTreeSet, VecDeque};

use crate::sqlite::{Connection, Transaction, params};
use vfs_types::{LinkEdge, Node};

use crate::fs_helpers::{normalize_node_path, prefix_filter_sql_for_column};

pub(crate) fn sync_node_links(tx: &Transaction<'_>, node: &Node) -> Result<(), String> {
    delete_source_links(tx, &node.path)?;
    for edge in extract_link_edges(&node.path, &node.content, node.updated_at) {
        tx.execute(
            "INSERT OR REPLACE INTO fs_links
             (source_path, target_path, raw_href, link_text, link_kind, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                edge.source_path,
                edge.target_path,
                edge.raw_href,
                edge.link_text,
                edge.link_kind,
                edge.updated_at
            ],
        )
        .map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub(crate) fn delete_source_links(tx: &Transaction<'_>, source_path: &str) -> Result<(), String> {
    tx.execute(
        "DELETE FROM fs_links WHERE source_path = ?1",
        params![source_path],
    )
    .map(|_| ())
    .map_err(|error| error.to_string())
}

pub(crate) fn load_incoming_links(
    conn: &Connection,
    target_path: &str,
    limit: i64,
) -> Result<Vec<LinkEdge>, String> {
    load_links(
        conn,
        "SELECT source_path, target_path, raw_href, link_text, link_kind, updated_at
         FROM fs_links
         WHERE target_path = ?1
         ORDER BY source_path ASC, raw_href ASC
         LIMIT ?2",
        params![target_path, limit],
    )
}

pub(crate) fn load_outgoing_links(
    conn: &Connection,
    source_path: &str,
    limit: i64,
) -> Result<Vec<LinkEdge>, String> {
    load_links(
        conn,
        "SELECT source_path, target_path, raw_href, link_text, link_kind, updated_at
         FROM fs_links
         WHERE source_path = ?1
         ORDER BY target_path ASC, raw_href ASC
         LIMIT ?2",
        params![source_path, limit],
    )
}

pub(crate) fn load_graph_links(
    conn: &Connection,
    prefix: &str,
    limit: i64,
) -> Result<Vec<LinkEdge>, String> {
    let mut sql = String::from(
        "SELECT source_path, target_path, raw_href, link_text, link_kind, updated_at
         FROM fs_links WHERE 1 = 1",
    );
    let mut values = Vec::new();
    if prefix != "/" {
        let (scope_sql, scope_values) =
            prefix_filter_sql_for_column("source_path", prefix, values.len() + 1);
        sql.push_str(&scope_sql);
        values.extend(scope_values);
    }
    sql.push_str(" ORDER BY source_path ASC, target_path ASC, raw_href ASC LIMIT ?");
    values.push(crate::sqlite::types::Value::from(limit));
    let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
    crate::sqlite::query_map(
        &mut stmt,
        crate::sqlite::params_from_values(&values),
        edge_from_row,
    )
    .map_err(|error| error.to_string())
}

pub(crate) fn load_graph_neighborhood(
    conn: &Connection,
    center_path: &str,
    depth: u32,
    limit: i64,
) -> Result<Vec<LinkEdge>, String> {
    if !(1..=2).contains(&depth) {
        return Err("depth must be 1 or 2".to_string());
    }
    let mut seen_edges = BTreeSet::new();
    let mut seen_nodes = BTreeSet::from([center_path.to_string()]);
    let mut frontier = VecDeque::from([(center_path.to_string(), 0_u32)]);
    let mut edges = Vec::new();
    while let Some((path, distance)) = frontier.pop_front() {
        if edges.len() >= limit as usize {
            break;
        }
        let adjacent = load_adjacent_links(conn, &path, limit)?;
        for edge in adjacent {
            let edge_key = (
                edge.source_path.clone(),
                edge.target_path.clone(),
                edge.raw_href.clone(),
            );
            if seen_edges.insert(edge_key) {
                if distance + 1 < depth {
                    for next_path in [&edge.source_path, &edge.target_path] {
                        if seen_nodes.insert(next_path.clone()) {
                            frontier.push_back((next_path.clone(), distance + 1));
                        }
                    }
                }
                edges.push(edge);
                if edges.len() >= limit as usize {
                    break;
                }
            }
        }
    }
    Ok(edges)
}

fn load_adjacent_links(conn: &Connection, path: &str, limit: i64) -> Result<Vec<LinkEdge>, String> {
    load_links(
        conn,
        "SELECT source_path, target_path, raw_href, link_text, link_kind, updated_at
         FROM fs_links
         WHERE source_path = ?1 OR target_path = ?1
         ORDER BY source_path ASC, target_path ASC, raw_href ASC
         LIMIT ?2",
        params![path, limit],
    )
}

fn load_links<P>(conn: &Connection, sql: &str, params: P) -> Result<Vec<LinkEdge>, String>
where
    P: crate::sqlite::Params,
{
    let mut stmt = conn.prepare(sql).map_err(|error| error.to_string())?;
    crate::sqlite::query_map(&mut stmt, params, edge_from_row).map_err(|error| error.to_string())
}

fn edge_from_row(row: &crate::sqlite::Row<'_>) -> crate::sqlite::Result<LinkEdge> {
    Ok(LinkEdge {
        source_path: crate::sqlite::row_get::<String>(row, 0)?,
        target_path: crate::sqlite::row_get::<String>(row, 1)?,
        raw_href: crate::sqlite::row_get::<String>(row, 2)?,
        link_text: crate::sqlite::row_get::<String>(row, 3)?,
        link_kind: crate::sqlite::row_get::<String>(row, 4)?,
        updated_at: crate::sqlite::row_get::<i64>(row, 5)?,
    })
}

pub fn extract_link_edges(source_path: &str, content: &str, updated_at: i64) -> Vec<LinkEdge> {
    let mut edges = Vec::new();
    let excluded_ranges = link_excluded_ranges(content);
    extract_markdown_links(
        source_path,
        content,
        updated_at,
        &excluded_ranges,
        &mut edges,
    );
    extract_wikilinks(
        source_path,
        content,
        updated_at,
        &excluded_ranges,
        &mut edges,
    );
    edges
}

fn extract_markdown_links(
    source_path: &str,
    content: &str,
    updated_at: i64,
    excluded_ranges: &[TextRange],
    edges: &mut Vec<LinkEdge>,
) {
    let mut offset = 0;
    while let Some(open) = content[offset..].find('[').map(|index| offset + index) {
        if is_excluded_position(excluded_ranges, open) {
            offset = open + 1;
            continue;
        }
        if open > 0 && content.as_bytes()[open - 1] == b'!' {
            offset = open + 1;
            continue;
        }
        let Some(close) = content[open + 1..].find(']').map(|index| open + 1 + index) else {
            break;
        };
        if !content[close + 1..].starts_with('(') {
            offset = close + 1;
            continue;
        }
        let href_start = close + 2;
        let Some(href_end) = find_markdown_href_end(content, href_start) else {
            break;
        };
        let text = &content[open + 1..close];
        let raw_href = &content[href_start..href_end];
        push_edge(
            source_path,
            raw_href,
            raw_href,
            text,
            "markdown",
            updated_at,
            edges,
        );
        offset = href_end + 1;
    }
}

fn extract_wikilinks(
    source_path: &str,
    content: &str,
    updated_at: i64,
    excluded_ranges: &[TextRange],
    edges: &mut Vec<LinkEdge>,
) {
    let mut offset = 0;
    while let Some(open) = content[offset..].find("[[").map(|index| offset + index) {
        if is_excluded_position(excluded_ranges, open) {
            offset = open + 2;
            continue;
        }
        let href_start = open + 2;
        let Some(close) = content[href_start..]
            .find("]]")
            .map(|index| href_start + index)
        else {
            break;
        };
        let raw_href = &content[href_start..close];
        let (target_href, link_text) = split_wikilink_alias(raw_href);
        push_edge(
            source_path,
            raw_href,
            target_href,
            link_text,
            "wikilink",
            updated_at,
            edges,
        );
        offset = close + 2;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct TextRange {
    start: usize,
    end: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct MarkdownFence {
    marker: u8,
    length: usize,
}

fn link_excluded_ranges(content: &str) -> Vec<TextRange> {
    let mut ranges = Vec::new();
    let mut offset = 0;
    let mut fence = None;
    for line in content.split_inclusive('\n') {
        let line_start = offset;
        let line_end = offset + line.len();
        let line_body = trim_line_ending(line);
        if let Some(open_fence) = fence {
            ranges.push(TextRange {
                start: line_start,
                end: line_end,
            });
            if is_closing_fence_line(line_body, open_fence) {
                fence = None;
            }
        } else if let Some(open_fence) = parse_opening_fence_line(line_body) {
            ranges.push(TextRange {
                start: line_start,
                end: line_end,
            });
            fence = Some(open_fence);
        } else if is_indented_code_line(line_body) {
            ranges.push(TextRange {
                start: line_start,
                end: line_end,
            });
        } else {
            collect_inline_code_ranges(line_body, line_start, &mut ranges);
        }
        offset = line_end;
    }
    ranges
}

fn trim_line_ending(line: &str) -> &str {
    line.trim_end_matches(['\r', '\n'])
}

fn is_excluded_position(ranges: &[TextRange], position: usize) -> bool {
    let idx = ranges.partition_point(|range| range.end <= position);
    ranges
        .get(idx)
        .is_some_and(|range| range.start <= position && position < range.end)
}

fn collect_inline_code_ranges(line: &str, line_start: usize, ranges: &mut Vec<TextRange>) {
    let mut index = 0;
    let bytes = line.as_bytes();
    while index < bytes.len() {
        if bytes[index] == b'`' {
            let run_length = count_backtick_run(bytes, index);
            if let Some(end) = find_inline_code_end(bytes, index, run_length) {
                ranges.push(TextRange {
                    start: line_start + index,
                    end: line_start + end,
                });
                index = end;
            } else {
                // CommonMark: an unmatched backtick run is literal text; skip the whole run
                // so pathological runs of backticks stay O(n) with zero allocations.
                index += run_length;
            }
            continue;
        }
        index += 1;
    }
}

fn find_inline_code_end(bytes: &[u8], start: usize, run_length: usize) -> Option<usize> {
    let mut index = start + run_length;
    while index < bytes.len() {
        if bytes[index] == b'`' {
            let close_length = count_backtick_run(bytes, index);
            if close_length == run_length {
                return Some(index + close_length);
            }
            index += close_length;
            continue;
        }
        index += 1;
    }
    None
}

fn count_backtick_run(bytes: &[u8], start: usize) -> usize {
    let mut index = start;
    while index < bytes.len() && bytes[index] == b'`' {
        index += 1;
    }
    index - start
}

fn parse_opening_fence_line(line: &str) -> Option<MarkdownFence> {
    let bytes = line.as_bytes();
    let spaces = count_leading_spaces(bytes);
    if spaces > 3 {
        return None;
    }
    let marker = *bytes.get(spaces)?;
    if marker != b'`' && marker != b'~' {
        return None;
    }
    let length = count_marker_run(bytes, spaces, marker);
    if length < 3 {
        return None;
    }
    Some(MarkdownFence { marker, length })
}

fn is_closing_fence_line(line: &str, fence: MarkdownFence) -> bool {
    let bytes = line.as_bytes();
    let spaces = count_leading_spaces(bytes);
    if spaces > 3 || bytes.get(spaces) != Some(&fence.marker) {
        return false;
    }
    let length = count_marker_run(bytes, spaces, fence.marker);
    if length < fence.length {
        return false;
    }
    bytes[spaces + length..]
        .iter()
        .all(|byte| *byte == b' ' || *byte == b'\t')
}

fn count_leading_spaces(bytes: &[u8]) -> usize {
    bytes.iter().take_while(|byte| **byte == b' ').count()
}

fn count_marker_run(bytes: &[u8], start: usize, marker: u8) -> usize {
    bytes[start..]
        .iter()
        .take_while(|byte| **byte == marker)
        .count()
}

fn is_indented_code_line(line: &str) -> bool {
    line.starts_with('\t') || line.starts_with("    ")
}

fn push_edge(
    source_path: &str,
    raw_href: &str,
    target_href: &str,
    link_text: &str,
    link_kind: &str,
    updated_at: i64,
    edges: &mut Vec<LinkEdge>,
) {
    let strip_title = link_kind == "markdown";
    let Some(target_path) = resolve_link_target(source_path, target_href, strip_title) else {
        return;
    };
    edges.push(LinkEdge {
        source_path: source_path.to_string(),
        target_path,
        raw_href: raw_href.trim().to_string(),
        link_text: link_text.trim().to_string(),
        link_kind: link_kind.to_string(),
        updated_at,
    });
}

fn split_wikilink_alias(raw_href: &str) -> (&str, &str) {
    let Some((target, alias)) = raw_href.split_once('|') else {
        return (raw_href, raw_href);
    };
    if alias.trim().is_empty() {
        return (target, target);
    }
    (target, alias)
}

fn resolve_link_target(source_path: &str, raw_href: &str, strip_title: bool) -> Option<String> {
    let trimmed = raw_href.trim();
    let link_href = if strip_title {
        strip_markdown_title(trimmed)
    } else {
        trimmed
    };
    if link_href.is_empty() || link_href.starts_with('#') || is_external_href(link_href) {
        return None;
    }
    let path_part = split_href_path(link_href);
    if path_part.is_empty() {
        return None;
    }
    let resolved = if is_internal_wiki_path(path_part) {
        path_part.to_string()
    } else if path_part.starts_with('/') {
        return None;
    } else {
        resolve_relative_path(source_path, path_part)
    };
    normalize_node_path(&resolved, false).ok()
}

fn is_internal_wiki_path(path: &str) -> bool {
    path == "/Knowledge"
        || path.starts_with("/Knowledge/")
        || path == "/Sources"
        || path.starts_with("/Sources/")
}

fn find_markdown_href_end(content: &str, href_start: usize) -> Option<usize> {
    let bytes = content.as_bytes();
    let mut index = href_start;
    let mut paren_depth = 0_u32;
    while index < bytes.len() {
        if bytes[index] == b')' {
            if paren_depth == 0 {
                return Some(index);
            }
            paren_depth -= 1;
        }
        if bytes[index] == b'(' {
            paren_depth += 1;
        }
        index += 1;
    }
    None
}

fn split_href_path(href: &str) -> &str {
    let query = href.find('?');
    let hash = href.find('#');
    let end = match (query, hash) {
        (Some(query), Some(hash)) => query.min(hash),
        (Some(query), None) => query,
        (None, Some(hash)) => hash,
        (None, None) => href.len(),
    };
    &href[..end]
}

fn strip_markdown_title(href: &str) -> &str {
    strip_quoted_markdown_title(href)
        .or_else(|| strip_parenthesized_markdown_title(href))
        .unwrap_or(href)
}

fn strip_quoted_markdown_title(href: &str) -> Option<&str> {
    let quote = href.chars().last()?;
    if !matches!(quote, '"' | '\'') {
        return None;
    }
    let title_start = href[..href.len() - quote.len_utf8()].rfind(quote)?;
    if title_start == 0 || !href[..title_start].chars().last()?.is_whitespace() {
        return None;
    }
    Some(href[..title_start].trim_end())
}

fn strip_parenthesized_markdown_title(href: &str) -> Option<&str> {
    if !href.ends_with(')') {
        return None;
    }
    let mut depth = 0_u32;
    for (index, ch) in href.char_indices().rev() {
        if ch == ')' {
            depth += 1;
            continue;
        }
        if ch == '(' {
            depth -= 1;
            if depth == 0 {
                if index == 0 || !href[..index].chars().last()?.is_whitespace() {
                    return None;
                }
                return Some(href[..index].trim_end());
            }
        }
    }
    None
}

fn resolve_relative_path(source_path: &str, href: &str) -> String {
    let parent =
        source_path.rsplit_once('/').map_or(
            "/",
            |(parent, _name)| {
                if parent.is_empty() { "/" } else { parent }
            },
        );
    let parts = parent
        .split('/')
        .chain(href.split('/'))
        .filter(|part| !part.is_empty())
        .fold(Vec::new(), |mut parts, part| {
            if part == "." {
                return parts;
            }
            if part == ".." {
                parts.pop();
                return parts;
            }
            parts.push(part);
            parts
        });
    format!("/{}", parts.join("/"))
}

fn is_external_href(href: &str) -> bool {
    href.starts_with("//")
        || href.split_once(':').is_some_and(|(scheme, _)| {
            let mut chars = scheme.chars();
            chars.next().is_some_and(|ch| ch.is_ascii_alphabetic())
                && chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '.' | '-'))
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edges_for(content: &str) -> Vec<LinkEdge> {
        extract_link_edges("/Knowledge/topic/source.md", content, 10)
    }

    #[test]
    fn markdown_parser_preserves_titles_and_continues_after_parenthesized_title() {
        let edges = edges_for(
            "[Quoted](../alpha.md \"Alpha title\") [Paren](../paren.md (Paren title)) [After](../after.md)",
        );

        assert_eq!(edges.len(), 3);
        assert_eq!(edges[0].target_path, "/Knowledge/alpha.md");
        assert_eq!(edges[0].raw_href, "../alpha.md \"Alpha title\"");
        assert_eq!(edges[1].target_path, "/Knowledge/paren.md");
        assert_eq!(edges[1].raw_href, "../paren.md (Paren title)");
        assert_eq!(edges[2].target_path, "/Knowledge/after.md");
        assert_eq!(edges[2].raw_href, "../after.md");
    }

    #[test]
    fn markdown_parser_keeps_spaces_and_parentheses_in_target_path() {
        let edges = edges_for("[Project](Project (Alpha).md) [Nested](Project (Alpha (Draft)).md)");

        assert_eq!(edges.len(), 2);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/Project (Alpha).md");
        assert_eq!(edges[0].raw_href, "Project (Alpha).md");
        assert_eq!(
            edges[1].target_path,
            "/Knowledge/topic/Project (Alpha (Draft)).md"
        );
        assert_eq!(edges[1].raw_href, "Project (Alpha (Draft)).md");
    }

    #[test]
    fn markdown_parser_strips_query_hash_and_external_schemes_from_targets() {
        let edges = edges_for(
            "[Query](../gamma.md?view=raw#section \"Gamma\") [Web](web+foo:bar) [Git](git+ssh://example/repo) [Urn](urn:isbn:123) [Anchor](#top)",
        );

        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target_path, "/Knowledge/gamma.md");
        assert_eq!(edges[0].raw_href, "../gamma.md?view=raw#section \"Gamma\"");
    }

    #[test]
    fn wikilink_parser_keeps_spaces_quotes_and_parentheses_in_target_path() {
        let edges = edges_for("[[Project \"Alpha\".md]] [[Project (Alpha).md]]");

        assert_eq!(edges.len(), 2);
        assert_eq!(
            edges[0].target_path,
            "/Knowledge/topic/Project \"Alpha\".md"
        );
        assert_eq!(edges[0].raw_href, "Project \"Alpha\".md");
        assert_eq!(edges[1].target_path, "/Knowledge/topic/Project (Alpha).md");
        assert_eq!(edges[1].raw_href, "Project (Alpha).md");
    }

    #[test]
    fn wikilink_parser_splits_alias_from_target_path() {
        let edges =
            edges_for("[[/Sources/a/a.md|opencode.ai/DESIGN.md]] [[relative.md|]] [[note.md|A|B]]");

        assert_eq!(edges.len(), 3);
        assert_eq!(edges[0].target_path, "/Sources/a/a.md");
        assert_eq!(edges[0].raw_href, "/Sources/a/a.md|opencode.ai/DESIGN.md");
        assert_eq!(edges[0].link_text, "opencode.ai/DESIGN.md");
        assert_eq!(edges[1].target_path, "/Knowledge/topic/relative.md");
        assert_eq!(edges[1].raw_href, "relative.md|");
        assert_eq!(edges[1].link_text, "relative.md");
        assert_eq!(edges[2].target_path, "/Knowledge/topic/note.md");
        assert_eq!(edges[2].raw_href, "note.md|A|B");
        assert_eq!(edges[2].link_text, "A|B");
    }

    #[test]
    fn link_parser_ignores_links_inside_fenced_code_blocks() {
        let edges = edges_for(
            "```md\n[[alpha.md|Alpha]]\n[Alpha](alpha.md)\n``` not close\n[[still-code.md|Still]]\n```\n[[beta.md|Beta]]",
        );

        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/beta.md");
        assert_eq!(edges[0].link_text, "Beta");
    }

    #[test]
    fn link_parser_ignores_links_inside_inline_code() {
        let edges = edges_for(
            "`[[alpha.md|Alpha]]` `[Alpha](alpha.md)` [[beta.md|Beta]] [Gamma](gamma.md)",
        );

        assert_eq!(edges.len(), 2);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/gamma.md");
        assert_eq!(edges[1].target_path, "/Knowledge/topic/beta.md");
    }

    #[test]
    fn link_parser_ignores_links_inside_indented_code_lines() {
        let edges = edges_for("    [[alpha.md|Alpha]]\n\t[Alpha](alpha.md)\n[[beta.md|Beta]]");

        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/beta.md");
    }

    #[test]
    fn link_parser_extracts_links_with_one_to_three_leading_spaces() {
        let edges = edges_for(
            " [[one.md|One]]\n  [[two.md|Two]]\n   [Three](three.md)\n    [[four.md|Four]]\n\t[[tab.md|Tab]]",
        );

        assert_eq!(edges.len(), 3);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/three.md");
        assert_eq!(edges[1].target_path, "/Knowledge/topic/one.md");
        assert_eq!(edges[2].target_path, "/Knowledge/topic/two.md");
    }

    #[test]
    fn absolute_internal_link_targets_require_segment_boundary() {
        let edges = edges_for(
            "[Wiki](/Knowledge) [Wiki page](/Knowledge/a.md) [Sources](/Sources) [Source](/Sources/a.md) [Bad wiki](/Knowledgepedia/a.md) [Bad source](/SourcesBackup/a.md)",
        );

        assert_eq!(edges.len(), 4);
        assert_eq!(edges[0].target_path, "/Knowledge");
        assert_eq!(edges[1].target_path, "/Knowledge/a.md");
        assert_eq!(edges[2].target_path, "/Sources");
        assert_eq!(edges[3].target_path, "/Sources/a.md");
    }

    #[test]
    fn inline_code_matches_exact_backtick_run_and_handles_long_runs_linearly() {
        // CommonMark: a 2-backtick span containing 3 backticks must not close on the
        // first 2 of 3 backticks and leave a dangling backtick that swallows later links.
        let edges = edges_for("``code ``` inside`` [[after.md|After]]");
        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/after.md");

        // Unmatched backtick flood must stay linear (O(n)) instead of O(n^2).
        let flood = format!("x {} [[ok.md]]", "`".repeat(20_000));
        let edges = edges_for(&flood);
        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].target_path, "/Knowledge/topic/ok.md");
    }

    mod pbt {
        use super::*;
        use proptest::prelude::*;

        fn markdown_noise() -> impl Strategy<Value = String> {
            prop::collection::vec(
                prop_oneof![
                    Just("[".to_string()),
                    Just("]".to_string()),
                    Just("(".to_string()),
                    Just(")".to_string()),
                    Just("![".to_string()),
                    Just("[[".to_string()),
                    Just("]]".to_string()),
                    Just("|".to_string()),
                    Just("`".to_string()),
                    Just("```".to_string()),
                    Just("~~~".to_string()),
                    Just("\n".to_string()),
                    Just("    ".to_string()),
                    Just("\t".to_string()),
                    Just("../a.md".to_string()),
                    Just("/Knowledge/x.md".to_string()),
                    Just("https://example.com".to_string()),
                    Just("日本語".to_string()),
                    Just(" \"title\"".to_string()),
                    Just("?q=1#h".to_string()),
                    ".{0,16}",
                ],
                0..48,
            )
            .prop_map(|parts| parts.concat())
        }

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(256))]

            #[test]
            fn arbitrary_markdown_never_panics_and_emits_only_normalized_edges(
                content in markdown_noise(),
            ) {
                let source = "/Knowledge/topic/source.md";
                let edges = extract_link_edges(source, &content, 42);
                for edge in &edges {
                    prop_assert_eq!(&edge.source_path, source);
                    prop_assert_eq!(edge.updated_at, 42);
                    prop_assert!(edge.target_path.starts_with('/'));
                    prop_assert!(!edge.target_path.contains('\0'));
                    for seg in edge.target_path.split('/').skip(1) {
                        prop_assert!(!seg.is_empty() || edge.target_path == "/");
                        prop_assert_ne!(seg, ".");
                        prop_assert_ne!(seg, "..");
                    }
                    prop_assert!(edge.link_kind == "markdown" || edge.link_kind == "wikilink");
                }
            }

            #[test]
            fn links_inside_fenced_or_inline_code_never_leak(
                slug in "[a-z][a-z0-9_-]{0,12}",
                fence_char in prop_oneof![Just('`'), Just('~')],
                fence_len in 3usize..=6,
                inline_ticks in 1usize..=4,
            ) {
                let fence: String = std::iter::repeat_n(fence_char, fence_len).collect();
                let fenced = format!(
                    "{fence}\n[{slug}]({slug}.md)\n[[{slug}.md|{slug}]]\n{fence}\n"
                );
                prop_assert!(edges_for(&fenced).is_empty());

                let ticks: String = std::iter::repeat_n('`', inline_ticks).collect();
                let inline = format!("{ticks}[{slug}]({slug}.md) [[{slug}.md]]{ticks}");
                prop_assert!(edges_for(&inline).is_empty());

                let indented = format!("    [{slug}]({slug}.md)\n\t[[{slug}.md]]\n");
                prop_assert!(edges_for(&indented).is_empty());
            }

            #[test]
            fn excluded_ranges_are_sorted_and_non_overlapping(content in markdown_noise()) {
                let ranges = link_excluded_ranges(&content);
                for window in ranges.windows(2) {
                    prop_assert!(window[0].start <= window[0].end);
                    prop_assert!(window[0].end <= window[1].start);
                }
                if let Some(last) = ranges.last() {
                    prop_assert!(last.start <= last.end);
                    prop_assert!(last.end <= content.len());
                }
            }
        }
    }
}
