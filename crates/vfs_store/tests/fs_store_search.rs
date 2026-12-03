// Where: crates/vfs_store/tests/fs_store_search.rs
// What: Search and SQL-budget integration tests for FsStore.
// Why: Keep basic store tests below the file-size ratchet while preserving search coverage.
mod common;

use common::{ensure_parent_folders, new_store, write_file};
use rusqlite::{Connection, params};
use std::path::Path;
use vfs_types::{
    DeleteNodeRequest, MoveNodeRequest, NodeKind, SearchNodePathsRequest, SearchNodesRequest,
    SearchPreviewField, SearchPreviewMode, WriteNodeRequest,
};

#[test]
fn search_nodes_keeps_sse_evidence_above_incidental_title_substrings() {
    let (_dir, store) = new_store();
    for index in 0..32 {
        let path = format!("/Knowledge/ranking/WebAssembly-precompressed-{index}.md");
        ensure_parent_folders(&store, &path, 1);
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_owned(),
                    path,
                    kind: NodeKind::File,
                    content: "precompressed WebAssembly assets".to_owned(),
                    metadata_json: "{}".to_owned(),
                    expected_etag: None,
                },
                2,
            )
            .unwrap();
    }
    let path = "/Knowledge/ranking/notes.md";
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_owned(),
                path: path.to_owned(),
                kind: NodeKind::File,
                content: "SSE timeout: call stream.close() to close the SSE stream.".to_owned(),
                metadata_json: "{}".to_owned(),
                expected_etag: None,
            },
            2,
        )
        .unwrap();
    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_owned(),
            query_text: "SSE".to_owned(),
            prefix: Some("/Knowledge/ranking".to_owned()),
            top_k: 20,
            preview_mode: Some(SearchPreviewMode::Light),
        })
        .unwrap();
    assert!(
        hits.iter().any(|hit| hit.path == path),
        "SSE evidence was displaced by incidental title matches"
    );
}

#[test]
fn search_nodes_boosts_only_term_boundaries_in_ascii_titles_and_paths() {
    let (_dir, store) = new_store();
    let cases = [
        ("streamSSE.md", "sSe", true),
        ("SSEHandler.md", "SSE", true),
        ("log-SSE_notes.md", "sse", true),
        ("WebAssembly.md", "SSE", false),
        ("precompressed.md", "SSE", false),
        ("myreq.jsonBackup.md", "req.json", false),
        ("read-req.json.md", "req.json", true),
        ("ML-guides.md", "ML", true),
        ("日本語-streamSSE.md", "SSE", true),
        ("İ-streamSSE.md", "SSE", true),
        ("日本語検索改善.md", "検索", true),
    ];
    for (index, (name, query, boosted)) in cases.into_iter().enumerate() {
        let path = format!("/Knowledge/boundaries-{index}/{name}");
        ensure_parent_folders(&store, &path, 1);
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_owned(),
                    path: path.clone(),
                    kind: NodeKind::File,
                    content: format!("Search evidence: {query}"),
                    metadata_json: "{}".to_owned(),
                    expected_etag: None,
                },
                2,
            )
            .unwrap();
        let hits = store
            .search_nodes(SearchNodesRequest {
                database_id: "default".to_owned(),
                query_text: query.to_owned(),
                prefix: Some(path.clone()),
                top_k: 1,
                preview_mode: Some(SearchPreviewMode::Light),
            })
            .unwrap();
        assert_eq!(hits.len(), 1, "partial candidate must remain for {name}");
        let reasons = &hits[0].match_reasons;
        assert_eq!(
            reasons.iter().any(|r| r == "title_fts"),
            boosted,
            "title: {name}"
        );
        assert_eq!(
            reasons.iter().any(|r| r == "path_substring"),
            boosted,
            "path: {name}"
        );
    }
}

fn seed_sql_budget_rows(database_path: &Path, count: i64) {
    let mut conn = Connection::open(database_path).expect("db should open");
    let tx = conn.transaction().expect("seed transaction should start");
    {
        let mut insert = tx
            .prepare(
                "INSERT INTO fs_nodes
                 (path, kind, content, created_at, updated_at, etag, metadata_json, name)
                 VALUES (?1, 'file', ?2, ?3, ?3, ?4, '{}', ?5)",
            )
            .expect("seed insert should prepare");
        for index in 0_i64..count {
            let name = format!("node-{index:05}.md");
            insert
                .execute(params![
                    format!("/Knowledge/budget/{name}"),
                    format!("budget content row {index}"),
                    index,
                    format!("etag-{index}"),
                    name,
                ])
                .expect("seed row should insert");
        }
    }
    tx.commit().expect("seed transaction should commit");
}

fn heavy_missing_sql() -> String {
    let predicates = vec!["length(content) >= 0"; 50].join(" AND ");
    format!(
        "SELECT json_object('path', path) FROM fs_nodes WHERE {predicates} AND content LIKE '%missing-budget-token%' LIMIT 1"
    )
}

#[test]
fn search_nodes_clamps_snippets_from_large_single_token_content() {
    let (_dir, store) = new_store();
    let ascii_content = "x".repeat(1024 * 1024);
    let multibyte_content = "検索".repeat(600);

    for (index, (path, content)) in [
        ("/Knowledge/large-ascii.md", ascii_content),
        ("/Knowledge/large-multibyte.md", multibyte_content),
    ]
    .into_iter()
    .enumerate()
    {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: path.to_string(),
                    kind: NodeKind::File,
                    content: content.clone(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                100 + index as i64,
            )
            .expect("large token write should succeed");

        let hits = store
            .search_nodes(SearchNodesRequest {
                database_id: "default".to_string(),
                query_text: content,
                prefix: Some("/Knowledge".to_string()),
                top_k: 5,
                preview_mode: Some(SearchPreviewMode::None),
            })
            .expect("large token search should succeed");

        assert!(
            hits.iter().any(|hit| hit.path == path),
            "large token search should return the written node"
        );
        for hit in hits {
            assert!(
                hit.snippet.is_none(),
                "content hits should not materialize content snippet"
            );
        }
    }
}

#[test]
fn search_nodes_light_preview_reports_content_offset_and_excerpt() {
    let (_dir, store) = new_store();
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/preview.md".to_string(),
                kind: NodeKind::File,
                content: "prefix text AlphaBeta suffix text".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            200,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "alphabeta".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::Light),
        })
        .expect("search should succeed");

    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].path, "/Knowledge/preview.md");
    assert!(hits[0].snippet.is_none());
    let preview = hits[0]
        .preview
        .as_ref()
        .expect("light preview should exist");
    assert_eq!(preview.field, SearchPreviewField::Content);
    assert_eq!(preview.match_reason, "content_fts");
    assert_eq!(preview.char_offset, 12);
    assert!(
        preview
            .excerpt
            .as_deref()
            .expect("excerpt should exist")
            .to_ascii_lowercase()
            .contains("alphabeta")
    );
}

#[test]
fn search_nodes_defaults_to_light_preview_when_mode_is_omitted() {
    let (_dir, store) = new_store();
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/default-preview.md".to_string(),
                kind: NodeKind::File,
                content: "prefix text AlphaBeta suffix text".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            201,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "alphabeta".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: None,
        })
        .expect("search should succeed");

    assert_eq!(hits.len(), 1);
    assert!(hits[0].preview.is_some());
}

#[test]
fn search_node_paths_content_start_preview_returns_body_prefix() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/path-preview/topic-note.md", 201);
    let content = format!("{}\n\nignored tail", "x".repeat(240));
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/path-preview/topic-note.md".to_string(),
                kind: NodeKind::File,
                content,
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            202,
        )
        .expect("write should succeed");

    let hits = store
        .search_node_paths(SearchNodePathsRequest {
            database_id: "default".to_string(),
            query_text: "topic-note".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::ContentStart),
        })
        .expect("path search should succeed");

    assert_eq!(hits.len(), 1);
    let preview = hits[0]
        .preview
        .as_ref()
        .expect("content start preview should exist");
    assert_eq!(preview.field, SearchPreviewField::Content);
    assert_eq!(preview.match_reason, "content_start");
    assert_eq!(preview.char_offset, 0);
    assert_eq!(preview.excerpt.as_deref(), Some("x".repeat(200).as_str()));
}

#[test]
fn search_nodes_content_start_preview_covers_content_and_path_hits() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/content-start/path-hit.md", 202);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/content-start/path-hit.md".to_string(),
                kind: NodeKind::File,
                content: "path body\nwith\tspacing".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            203,
        )
        .expect("path hit write should succeed");
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/content-start/content-hit.md".to_string(),
                kind: NodeKind::File,
                content: "shared-token content\nwith\tspacing".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            204,
        )
        .expect("content hit write should succeed");

    let path_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "path-hit".to_string(),
            prefix: Some("/Knowledge/content-start".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::ContentStart),
        })
        .expect("path hit search should succeed");
    let content_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "shared-token".to_string(),
            prefix: Some("/Knowledge/content-start".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::ContentStart),
        })
        .expect("content hit search should succeed");

    assert_eq!(
        path_hits[0]
            .preview
            .as_ref()
            .and_then(|preview| preview.excerpt.as_deref()),
        Some("path body with spacing")
    );
    assert_eq!(
        content_hits[0]
            .preview
            .as_ref()
            .and_then(|preview| preview.excerpt.as_deref()),
        Some("shared-token content with spacing")
    );
}

#[test]
fn search_content_start_preview_keeps_empty_body_excerpt_empty() {
    let (_dir, store) = new_store();
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/empty-body.md".to_string(),
                kind: NodeKind::File,
                content: " \n\t ".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            205,
        )
        .expect("write should succeed");

    let hits = store
        .search_node_paths(SearchNodePathsRequest {
            database_id: "default".to_string(),
            query_text: "empty-body".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::ContentStart),
        })
        .expect("path search should succeed");

    assert_eq!(hits.len(), 1);
    assert_eq!(
        hits[0]
            .preview
            .as_ref()
            .and_then(|preview| preview.excerpt.as_ref()),
        None
    );
}

#[test]
fn search_nodes_handles_ten_large_hits_without_loading_full_content() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/large/node-000.md", 499);
    let payload = format!("shared-bench-search {}", "x".repeat(1024 * 1024 - 20));
    for index in 0..100 {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: format!("/Knowledge/large/node-{index:03}.md"),
                    kind: NodeKind::File,
                    content: payload.clone(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                500 + index as i64,
            )
            .expect("large write should succeed");
    }

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "shared-bench-search".to_string(),
            prefix: Some("/Knowledge/large".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert_eq!(hits.len(), 10);
    for window in hits.windows(2) {
        assert!(window[0].score <= window[1].score);
    }
    for hit in hits {
        assert!(hit.path.starts_with("/Knowledge/large/"));
        assert!(
            hit.snippet.is_none(),
            "large content hits should skip content snippet materialization"
        );
    }
}

#[test]
fn search_nodes_mixed_large_and_small_hits_can_omit_content_snippets() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/mixed/large.md", 1_399);
    let large_payload = format!("shared-bench-search {}", "x".repeat(1024 * 1024 - 20));
    let small_payload = "shared-bench-search compact preview".to_string();

    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/mixed/large.md".to_string(),
                kind: NodeKind::File,
                content: large_payload,
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_400,
        )
        .expect("large write should succeed");
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/mixed/small.md".to_string(),
                kind: NodeKind::File,
                content: small_payload,
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_401,
        )
        .expect("small write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "shared-bench-search".to_string(),
            prefix: Some("/Knowledge/mixed".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    let large_hit = hits
        .iter()
        .find(|hit| hit.path == "/Knowledge/mixed/large.md")
        .expect("large hit should exist");
    let small_hit = hits
        .iter()
        .find(|hit| hit.path == "/Knowledge/mixed/small.md")
        .expect("small hit should exist");

    assert!(large_hit.snippet.is_none());
    assert!(small_hit.snippet.is_none());
}

#[test]
fn search_nodes_prefers_basename_matches_over_content_only_hits() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/ranking/alpha-beta.md", 1_499);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/ranking/alpha-beta.md".to_string(),
                kind: NodeKind::File,
                content: "ranking body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_500,
        )
        .expect("write should succeed");
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/ranking/other.md".to_string(),
                kind: NodeKind::File,
                content: "alpha beta body only".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_501,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "alpha-beta".to_string(),
            prefix: Some("/Knowledge/ranking".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert_eq!(hits[0].path, "/Knowledge/ranking/alpha-beta.md");
    assert!(
        hits[0]
            .match_reasons
            .contains(&"basename_exact".to_string()),
        "basename exact should dominate ranking"
    );
}

#[test]
fn search_nodes_recovers_partial_multi_term_matches() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/recall/node-0.md", 1_599);
    for (index, content) in ["alpha beta gamma", "alpha beta", "alpha only", "gamma only"]
        .into_iter()
        .enumerate()
    {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: format!("/Knowledge/recall/node-{index}.md"),
                    kind: NodeKind::File,
                    content: content.to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                1_600 + index as i64,
            )
            .expect("write should succeed");
    }

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "alpha beta missing".to_string(),
            prefix: Some("/Knowledge/recall".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert!(
        hits.iter()
            .any(|hit| hit.path == "/Knowledge/recall/node-0.md"),
        "exact-ish match should remain"
    );
    assert!(
        hits.iter()
            .any(|hit| hit.path == "/Knowledge/recall/node-1.md"),
        "recall stage should keep partial multi-term match"
    );
}

#[test]
fn search_nodes_requires_short_ascii_term_in_mixed_query() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/short/agents-a.md", 1_650);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/short/agents-a.md".to_string(),
                kind: NodeKind::File,
                content: "autonomous agents are useful".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_651,
        )
        .expect("write should succeed");
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/short/agents-b.md".to_string(),
                kind: NodeKind::File,
                content: "AI agents are here".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_652,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "AI agents".to_string(),
            prefix: Some("/Knowledge/short".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert!(
        !hits
            .iter()
            .any(|hit| hit.path == "/Knowledge/short/agents-a.md"),
        "document matching only the long term (agents) but missing the short term (AI) should not surface"
    );
    assert!(
        hits.iter()
            .any(|hit| hit.path == "/Knowledge/short/agents-b.md"),
        "document matching both terms should surface"
    );
}

#[test]
fn search_nodes_matches_all_short_terms_across_content() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/short-query/unrelated.md", 1_660);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/short-query/unrelated.md".to_string(),
                kind: NodeKind::File,
                content: "AI and ML are related".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_661,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "AI ML".to_string(),
            prefix: Some("/Knowledge/short-query".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert!(
        hits.iter()
            .any(|hit| hit.path == "/Knowledge/short-query/unrelated.md"),
        "all-short query should surface a document where the terms are not adjacent"
    );
}

#[test]
fn search_nodes_supports_japanese_queries_without_spaces() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/日本語/検索改善メモ.md", 1_699);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/日本語/検索改善メモ.md".to_string(),
                kind: NodeKind::File,
                content: "検索精度改善の作業メモ".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_700,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "検索改善".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert_eq!(hits[0].path, "/Knowledge/日本語/検索改善メモ.md");
    assert!(
        hits[0]
            .match_reasons
            .iter()
            .any(|reason| reason == "path_substring" || reason == "content_substring"),
        "japanese query should surface path or content recall reason"
    );
}

#[test]
fn search_nodes_cjk_content_only_match_uses_content_substring() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/ascii-dir/design-notes.md", 1_699);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/ascii-dir/design-notes.md".to_string(),
                kind: NodeKind::File,
                content: "設計の作業メモと検索方針".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_700,
        )
        .expect("write should succeed");

    // A 2-char CJK query is below the trigram FTS minimum, and an ASCII path
    // cannot match path_substring, so the body substring stage is the only way
    // this node surfaces. Recall must keep these hits.
    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "設計".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert_eq!(hits[0].path, "/Knowledge/ascii-dir/design-notes.md");
    assert!(
        hits[0]
            .match_reasons
            .contains(&"content_substring".to_string()),
        "2-char CJK body match on an ASCII path should use content_substring: {:?}",
        hits[0].match_reasons
    );
}

#[test]
fn search_nodes_handles_unspaced_natural_language_cjk_and_mixed_queries() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/tax/side-job.md", 1_710);
    for (index, (path, content)) in [
        (
            "/Knowledge/tax/side-job.md",
            "給与所得者の副業所得が20万円を超える場合は確定申告が必要です。",
        ),
        (
            "/Knowledge/tax/rental.md",
            "賃貸物件の退去時にカーペットのシミや通常損耗の家賃精算ルールを確認します。",
        ),
        (
            "/Knowledge/tax/hono-cors.md",
            "Configure Hono CORS middleware with allowed origin headers.",
        ),
        (
            "/Knowledge/tax/korean-breach.md",
            "개인정보 유출 사고 발생 시 72시간 이내에 신고해야 합니다.",
        ),
    ]
    .into_iter()
    .enumerate()
    {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: path.to_string(),
                    kind: NodeKind::File,
                    content: content.to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                1_711 + index as i64,
            )
            .expect("write should succeed");
    }

    // Unspaced colloquial Japanese query hits directly on first search with verified Light preview.
    let jp_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "今年副業で35万円くらい稼いだんだけど確定申告いる？".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::Light),
        })
        .expect("jp natural search should succeed");
    assert_eq!(jp_hits[0].path, "/Knowledge/tax/side-job.md");
    let jp_preview = jp_hits[0].preview.as_ref().expect("preview should exist");
    assert_eq!(jp_preview.field, SearchPreviewField::Content);
    assert_eq!(jp_preview.char_offset, 13);
    assert!(
        jp_preview
            .excerpt
            .as_deref()
            .expect("excerpt should exist")
            .contains("確定申告")
    );

    // All-2-char CJK query where terms are non-adjacent in body matches via per-term substring AND/OR.
    let short_cjk_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "家賃 退去".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("2-char CJK multi-term search should succeed");
    assert_eq!(short_cjk_hits[0].path, "/Knowledge/tax/rental.md");

    // Mixed EN + CJK query with an untranslated 2-char CJK term falls back to FTS recall instead of 0 hits.
    let mixed_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "Hono 日本語 CORS origin 許可".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("mixed EN+CJK search should succeed");
    assert_eq!(mixed_hits[0].path, "/Knowledge/tax/hono-cors.md");

    // 2-char Korean (Hangul) query matches via content_substring.
    let kr_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "유출".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("2-char Korean search should succeed");
    assert_eq!(kr_hits[0].path, "/Knowledge/tax/korean-breach.md");

    // query_context with natural-language task + entities hits on first call (no retry needed).
    let ctx = store
        .query_context(vfs_types::QueryContextRequest {
            database_id: "default".to_string(),
            task: "今年副業で35万円くらい稼いだんだけど確定申告いる？".to_string(),
            entities: vec![
                "今年副業".to_string(),
                "35".to_string(),
                "万円".to_string(),
                "確定申告".to_string(),
            ],
            namespace: Some("/Knowledge".to_string()),
            budget_tokens: 4_000,
            include_evidence: false,
            depth: 0,
        })
        .expect("query_context should succeed");
    assert!(
        ctx.search_hits
            .iter()
            .any(|hit| hit.path == "/Knowledge/tax/side-job.md"),
        "query_context should find side-job.md on first call: {:?}",
        ctx.search_hits
    );
}

#[test]
fn search_nodes_preserves_literal_cjk_disjoint_or_merge_order_english_precision_and_nul_safety() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/edge/z-exact.md", 1_750);
    ensure_parent_folders(&store, "/Sources/edge/distractor.md", 1_751);
    let put = |path: &str, content: &str, ts: i64| {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: path.to_string(),
                    kind: NodeKind::File,
                    content: content.to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                ts,
            )
            .expect("write should succeed");
    };

    // 1. High finding: 4 earlier docs with only "導入" must not crowd out exact "ＡＩ導入" at top_k = 1.
    for i in 0..4 {
        put(
            &format!("/Knowledge/edge/a-distractor-{i}.md"),
            "導入のみの説明です",
            1_752 + i as i64,
        );
    }
    put(
        "/Knowledge/edge/z-exact.md",
        "社内でのＡＩ導入ガイドライン",
        1_756,
    );
    let literal_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "ＡＩ導入".to_string(),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 1,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("fullwidth literal search should succeed");
    assert_eq!(literal_hits.len(), 1);
    assert_eq!(literal_hits[0].path, "/Knowledge/edge/z-exact.md");

    // 2. Medium finding: disjoint 2-char CJK OR fallback survives short-term filter and respects prefix.
    put("/Knowledge/edge/rent-only.md", "家賃の改定ルール", 1_757);
    put("/Knowledge/edge/moveout-only.md", "退去時の原状回復", 1_758);
    put(
        "/Sources/edge/distractor.md",
        "家賃と退去の別スコープ",
        1_759,
    );
    let disjoint_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "家賃 退去".to_string(),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("disjoint 2-char CJK search should succeed");
    let disjoint_paths: Vec<&str> = disjoint_hits.iter().map(|h| h.path.as_str()).collect();
    assert!(disjoint_paths.contains(&"/Knowledge/edge/rent-only.md"));
    assert!(disjoint_paths.contains(&"/Knowledge/edge/moveout-only.md"));
    assert!(!disjoint_paths.contains(&"/Sources/edge/distractor.md"));

    // 3. Medium finding: pure-English multi-term query with short ASCII term keeps strict precision.
    put(
        "/Knowledge/edge/agents-only.md",
        "autonomous agents workflow guide without the short acronym",
        1_760,
    );
    let en_strict_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "AI agents workflow".to_string(),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 10,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("strict English search should succeed");
    assert!(
        en_strict_hits.is_empty(),
        "pure-English query must not drop required short ASCII term AI: {:?}",
        en_strict_hits
    );

    // 4. Medium finding: strict substring evidence survives merge over repeated FTS-only mentions.
    put(
        "/Knowledge/edge/repeat-only.md",
        "契約更新方法 契約更新方法 契約更新方法 契約更新方法",
        1_761,
    );
    put(
        "/Knowledge/edge/both-segments.md",
        "家賃の契約更新方法について",
        1_762,
    );
    let merged_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "家賃の契約更新方法".to_string(),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("merged evidence search should succeed");
    assert_eq!(merged_hits[0].path, "/Knowledge/edge/both-segments.md");
    assert!(
        merged_hits[0]
            .match_reasons
            .contains(&"content_substring".to_string())
    );

    // 5. Low finding: >64-char query matches indexed 64-char prefix AND still produces a Light preview.
    let prefix64 = "a".repeat(64);
    put(
        "/Knowledge/edge/long-prefix.md",
        &format!("intro {prefix64} outro"),
        1_763,
    );
    let long_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: format!("{prefix64}tail"),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::Light),
        })
        .expect("long-prefix search should succeed");
    assert_eq!(long_hits[0].path, "/Knowledge/edge/long-prefix.md");
    let long_preview = long_hits[0].preview.as_ref().expect("preview should exist");
    assert_eq!(long_preview.char_offset, 6);

    // 6. Low finding: embedded NUL, control chars, and pure-symbol queries must not error in FTS5.
    for query in ["ab\0cd", "alpha\x07beta", "???", "ーーー", "！？。"] {
        let res = store.search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: query.to_string(),
            prefix: Some("/Knowledge/edge".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::Light),
        });
        assert!(res.is_ok(), "query {query:?} must not fail: {:?}", res);
    }
}

#[test]
fn search_nodes_path_only_hits_keep_path_snippets() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/path-only/unique-title.md", 1_799);
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/path-only/unique-title.md".to_string(),
                kind: NodeKind::File,
                content: "irrelevant body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_800,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "unique-title".to_string(),
            prefix: Some("/Knowledge/path-only".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::Light),
        })
        .expect("search should succeed");

    assert_eq!(
        hits[0].snippet.as_deref(),
        Some("/Knowledge/path-only/unique-title.md")
    );
    let preview = hits[0].preview.as_ref().expect("path preview should exist");
    assert_eq!(preview.field, SearchPreviewField::Path);
    assert_eq!(preview.match_reason, "basename_exact");
    assert_eq!(preview.char_offset, 21);
    assert!(preview.excerpt.is_none());
}

#[test]
fn search_nodes_keeps_basename_exact_hits_above_fts_only_hits() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/fts-heavy/doc-00.md", 1_849);
    for index in 0..12 {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: format!("/Knowledge/fts-heavy/doc-{index:02}.md"),
                    kind: NodeKind::File,
                    content: "focus-token appears in the body".to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                1_850 + index as i64,
            )
            .expect("write should succeed");
    }
    store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/fts-heavy/focus-token.md".to_string(),
                kind: NodeKind::File,
                content: "body without the keyword".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_900,
        )
        .expect("write should succeed");

    let hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "focus-token".to_string(),
            prefix: Some("/Knowledge/fts-heavy".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");

    assert_eq!(hits[0].path, "/Knowledge/fts-heavy/focus-token.md");
    assert!(
        hits[0]
            .match_reasons
            .contains(&"basename_exact".to_string()),
        "basename exact hit should survive FTS candidate truncation"
    );
}

#[test]
fn move_node_refreshes_search_indexes_for_path_and_basename_queries() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/move/source-name.md", 1_899);
    let created = store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/move/source-name.md".to_string(),
                kind: NodeKind::File,
                content: "stable body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_900,
        )
        .expect("write should succeed");
    store
        .move_node(
            MoveNodeRequest {
                database_id: "default".to_string(),
                from_path: "/Knowledge/move/source-name.md".to_string(),
                to_path: "/Knowledge/move/renamed-note.md".to_string(),
                expected_etag: Some(created.node.etag),
                expected_target_etag: None,
                overwrite: false,
            },
            1_901,
        )
        .expect("move should succeed");

    let new_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "renamed-note".to_string(),
            prefix: Some("/Knowledge/move".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");
    assert_eq!(new_hits.len(), 1);
    assert_eq!(new_hits[0].path, "/Knowledge/move/renamed-note.md");
    assert!(
        new_hits[0]
            .match_reasons
            .contains(&"basename_exact".to_string())
    );

    let stale_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "source-name".to_string(),
            prefix: Some("/Knowledge/move".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");
    assert!(stale_hits.is_empty());

    let path_hits = store
        .search_node_paths(SearchNodePathsRequest {
            database_id: "default".to_string(),
            query_text: "renamed-note".to_string(),
            prefix: Some("/Knowledge/move".to_string()),
            top_k: 5,
            preview_mode: None,
        })
        .expect("path search should succeed");
    assert_eq!(path_hits.len(), 1);
    assert_eq!(path_hits[0].path, "/Knowledge/move/renamed-note.md");
    assert!(
        path_hits[0]
            .match_reasons
            .contains(&"basename_exact".to_string())
    );
}

#[test]
fn move_node_allows_safe_nonstandard_target_for_source_nodes() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Sources/source/source.md", 1_909);
    ensure_parent_folders(&store, "/Sources/renamed/wrong.md", 1_909);
    let created = store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Sources/source/source.md".to_string(),
                kind: NodeKind::Source,
                content: "source body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_910,
        )
        .expect("write should succeed");

    let moved = store
        .move_node(
            MoveNodeRequest {
                database_id: "default".to_string(),
                from_path: "/Sources/source/source.md".to_string(),
                to_path: "/Sources/renamed/wrong.md".to_string(),
                expected_etag: Some(created.node.etag),
                expected_target_etag: None,
                overwrite: false,
            },
            1_911,
        )
        .expect("move should succeed");

    assert_eq!(moved.node.path, "/Sources/renamed/wrong.md");
}

#[test]
fn move_node_accepts_canonical_target_for_source_nodes() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Sources/source/source.md", 1_919);
    ensure_parent_folders(&store, "/Sources/sessions/claudecode/renamed.md", 1_919);
    let created = store
        .write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: "/Sources/source/source.md".to_string(),
                kind: NodeKind::Source,
                content: "source body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_920,
        )
        .expect("write should succeed");

    let moved = store
        .move_node(
            MoveNodeRequest {
                database_id: "default".to_string(),
                from_path: "/Sources/source/source.md".to_string(),
                to_path: "/Sources/sessions/claudecode/renamed.md".to_string(),
                expected_etag: Some(created.node.etag),
                expected_target_etag: None,
                overwrite: false,
            },
            1_921,
        )
        .expect("move should succeed");

    assert_eq!(moved.node.path, "/Sources/sessions/claudecode/renamed.md");
    let current = store
        .read_node("/Sources/sessions/claudecode/renamed.md")
        .expect("read should succeed")
        .expect("moved source should exist");
    assert_eq!(current.kind, NodeKind::Source);
}

#[test]
fn source_nodes_allow_domain_specific_prefix_lookalike_paths() {
    let (_dir, store) = new_store();
    for path in ["/Sourcesfoo/foo.md", "/Sources/sessions-foo/x.md"] {
        ensure_parent_folders(&store, path, 1_929);
        let result = store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: path.to_string(),
                    kind: NodeKind::Source,
                    content: "source body".to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                1_930,
            )
            .expect("generic store should not enforce wiki source policy");

        assert_eq!(result.node.path, path);
    }
}

#[test]
fn source_nodes_accept_canonical_paths_under_both_roots() {
    let (_dir, store) = new_store();
    for (index, path) in [
        "/Sources/source/source.md",
        "/Sources/sessions/claudecode/session-1.md",
    ]
    .into_iter()
    .enumerate()
    {
        ensure_parent_folders(&store, path, 1_939 + index as i64);
        let result = store.write_node(
            WriteNodeRequest {
                database_id: "default".to_string(),
                path: path.to_string(),
                kind: NodeKind::Source,
                content: "source body".to_string(),
                metadata_json: "{}".to_string(),
                expected_etag: None,
            },
            1_940 + index as i64,
        );

        assert!(result.is_ok(), "safe source path should succeed: {path}");
    }
}

#[test]
fn query_limits_are_capped_at_one_hundred() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/capped/node-000.md", 999);
    for index in 0..150 {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: format!("/Knowledge/capped/node-{index:03}.md"),
                    kind: NodeKind::File,
                    content: format!("shared-cap-token path-cap-{index}"),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                1_000 + index,
            )
            .expect("write should succeed");
    }

    let search = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "shared-cap-token".to_string(),
            prefix: Some("/Knowledge/capped".to_string()),
            top_k: 1_000,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("search should succeed");
    assert_eq!(search.len(), 100);

    let path_search = store
        .search_node_paths(SearchNodePathsRequest {
            database_id: "default".to_string(),
            query_text: "node".to_string(),
            prefix: Some("/Knowledge/capped".to_string()),
            top_k: 1_000,
            preview_mode: None,
        })
        .expect("path search should succeed");
    assert_eq!(path_search.len(), 100);
}

#[test]
fn database_sql_json_interrupts_heavy_scan_and_clears_progress_handler() {
    let (_dir, store) = new_store();
    seed_sql_budget_rows(store.database_path(), 10_000);

    let normal = store
        .query_sql_json(
            "SELECT json_object('path', path) FROM fs_nodes WHERE path >= '/Knowledge/budget/node-00000.md' ORDER BY path ASC LIMIT 10",
            10,
        )
        .expect("indexed database SQL should succeed");

    assert_eq!(normal.row_count, 10);
    assert_eq!(
        normal.rows[0],
        r#"{"path":"/Knowledge/budget/node-00000.md"}"#
    );

    let error = store
        .query_sql_json(&heavy_missing_sql(), 1)
        .expect_err("heavy database SQL should exceed budget");

    assert!(
        error.contains("database SQL execution budget exceeded"),
        "unexpected error: {error}"
    );

    let after_interrupt = store
        .query_sql_json(
            "SELECT json_object('path', path) FROM fs_nodes WHERE path = '/Knowledge/budget/node-00001.md' LIMIT 1",
            1,
        )
        .expect("progress handler should be cleared after interrupt");

    assert_eq!(
        after_interrupt.rows,
        vec![r#"{"path":"/Knowledge/budget/node-00001.md"}"#]
    );
}

#[test]
fn search_node_paths_filters_deleted_terms_and_orders_deterministically() {
    let (_dir, store) = new_store();
    let first = write_file(&store, "/Knowledge/aaa/nested-note.md", None, 10);
    write_file(&store, "/Knowledge/nested-note.md", None, 11);
    write_file(&store, "/Knowledge/zzz/nested-note.md", None, 12);

    store
        .delete_node(
            DeleteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/zzz/nested-note.md".to_string(),
                expected_etag: Some(first),
                expected_folder_index_etag: None,
            },
            13,
        )
        .expect_err("mismatched etag should fail");

    let latest = store
        .read_node("/Knowledge/zzz/nested-note.md")
        .expect("read should succeed")
        .expect("node should exist");
    store
        .delete_node(
            DeleteNodeRequest {
                database_id: "default".to_string(),
                path: "/Knowledge/zzz/nested-note.md".to_string(),
                expected_etag: Some(latest.etag),
                expected_folder_index_etag: None,
            },
            14,
        )
        .expect("delete should succeed");

    let hits = store
        .search_node_paths(SearchNodePathsRequest {
            database_id: "default".to_string(),
            query_text: "NESTED note".to_string(),
            prefix: Some("/Knowledge".to_string()),
            top_k: 10,
            preview_mode: None,
        })
        .expect("path search should succeed");
    let paths = hits.into_iter().map(|hit| hit.path).collect::<Vec<_>>();
    assert_eq!(
        paths,
        vec![
            "/Knowledge/nested-note.md".to_string(),
            "/Knowledge/aaa/nested-note.md".to_string()
        ]
    );
}

#[test]
fn codex_review_regression_cjk_bm25_long_and_or_short_and_ext_han() {
    let (_dir, store) = new_store();
    ensure_parent_folders(&store, "/Knowledge/rev/placeholder.md", 1);
    let put = |path: &str, content: &str, ts: i64| {
        store
            .write_node(
                WriteNodeRequest {
                    database_id: "default".to_string(),
                    path: path.to_string(),
                    kind: NodeKind::File,
                    content: content.to_string(),
                    metadata_json: "{}".to_string(),
                    expected_etag: None,
                },
                ts,
            )
            .expect("write");
    };

    // 1. Single CJK term preserves BM25 ranking instead of collapsing to path order.
    let filler = "関連する一般事項の説明文です。";
    put(
        "/Knowledge/rev/a.md",
        &format!("契約更新 {filler}{filler}{filler}{filler}{filler}{filler}{filler}"),
        10,
    );
    put(
        "/Knowledge/rev/b.md",
        &format!("契約更新 {filler}{filler}{filler}{filler}{filler}{filler}{filler}"),
        11,
    );
    put(
        "/Knowledge/rev/c.md",
        &format!("契約更新 {filler}{filler}{filler}{filler}{filler}{filler}{filler}"),
        12,
    );
    put(
        "/Knowledge/rev/z.md",
        "契約更新 契約更新 契約更新 契約更新 契約更新 契約更新 契約更新 契約更新",
        13,
    );
    let bm25_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "契約更新".to_string(),
            prefix: Some("/Knowledge/rev".to_string()),
            top_k: 1,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("bm25 search");
    assert_eq!(bm25_hits.len(), 1);
    assert_eq!(bm25_hits[0].path, "/Knowledge/rev/z.md");

    // 2. 13+ terms in ASCII short-term query still require the 13th term ("needle").
    put(
        "/Knowledge/rev/numbers-only.md",
        "01 02 03 04 05 06 07 08 09 10 11 12 only",
        20,
    );
    let long_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "01 02 03 04 05 06 07 08 09 10 11 12 needle".to_string(),
            prefix: Some("/Knowledge/rev".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("long query search");
    assert!(long_hits.is_empty());

    // 3. CJK OR fallback enforces required ASCII short term before SQL LIMIT.
    for i in 1..=4 {
        put(
            &format!("/Knowledge/rev/or-a-{i}.md"),
            "家賃だけの解説",
            30 + i,
        );
    }
    put("/Knowledge/rev/or-z-match.md", "AI と 退去 の手続き", 35);
    let or_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "AI 家賃 退去".to_string(),
            prefix: Some("/Knowledge/rev".to_string()),
            top_k: 1,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("or short query search");
    assert_eq!(or_hits.len(), 1);
    assert_eq!(or_hits[0].path, "/Knowledge/rev/or-z-match.md");

    // 4. Supplementary-plane Han (𠮷 U+20BB7) is preserved during CJK segmentation.
    put("/Knowledge/rev/ext-han-miss.md", "テストだけの別ページ", 39);
    put(
        "/Knowledge/rev/ext-han.md",
        "テスト向けの𠮷野の案内ページ",
        40,
    );
    let ext_hits = store
        .search_nodes(SearchNodesRequest {
            database_id: "default".to_string(),
            query_text: "テスト𠮷野".to_string(),
            prefix: Some("/Knowledge/rev".to_string()),
            top_k: 5,
            preview_mode: Some(SearchPreviewMode::None),
        })
        .expect("ext han search");
    assert_eq!(ext_hits[0].path, "/Knowledge/rev/ext-han.md");
}
