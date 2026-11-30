// Where: crates/vfs_store/src/glob_match.rs
// What: Linear-time shell-style glob matching for FS-first node paths.
// Why: VFS glob must work without adding a new dependency or changing persistence contracts,
//      while avoiding exponential `**` backtracking and per-segment Vec<char> allocations.
const MAX_GLOB_PATTERN_LEN: usize = 512;

pub(crate) fn validate_pattern(pattern: &str) -> Result<(), String> {
    if pattern.len() > MAX_GLOB_PATTERN_LEN {
        return Err(format!(
            "pattern is too long: {} > {MAX_GLOB_PATTERN_LEN}",
            pattern.len()
        ));
    }
    Ok(())
}

pub(crate) fn matches_path(pattern: &str, path: &str) -> Result<bool, String> {
    validate_pattern(pattern)?;
    let pattern_segments = split_segments(pattern);
    let path_segments = split_segments(path);
    Ok(matches_segments_linear(&pattern_segments, &path_segments))
}

fn split_segments(input: &str) -> Vec<&str> {
    if input.is_empty() {
        return Vec::new();
    }
    input
        .split('/')
        .filter(|segment| !segment.is_empty())
        .collect()
}

/// Standard two-pointer glob matcher over path segments.
/// `**` acts as a wildcard over zero or more segments without exponential backtracking.
fn matches_segments_linear(patterns: &[&str], segments: &[&str]) -> bool {
    let mut p_idx = 0usize;
    let mut s_idx = 0usize;
    let mut star_p: Option<usize> = None;
    let mut star_s = 0usize;

    while s_idx < segments.len() {
        if p_idx < patterns.len() && patterns[p_idx] == "**" {
            // Collapse consecutive `**` segments in O(1) per extra `**`.
            while p_idx < patterns.len() && patterns[p_idx] == "**" {
                p_idx += 1;
            }
            if p_idx == patterns.len() {
                return true;
            }
            star_p = Some(p_idx);
            star_s = s_idx;
        } else if p_idx < patterns.len() && matches_segment(patterns[p_idx], segments[s_idx]) {
            p_idx += 1;
            s_idx += 1;
        } else if let Some(sp) = star_p {
            star_s += 1;
            s_idx = star_s;
            p_idx = sp;
        } else {
            return false;
        }
    }

    while p_idx < patterns.len() && patterns[p_idx] == "**" {
        p_idx += 1;
    }
    p_idx == patterns.len()
}

fn matches_segment(pattern: &str, segment: &str) -> bool {
    if pattern == "*" {
        return true;
    }
    if pattern.is_ascii() && segment.is_ascii() {
        return matches_slice(pattern.as_bytes(), segment.as_bytes(), b'*', b'?');
    }
    let pattern_chars = pattern.chars().collect::<Vec<_>>();
    let segment_chars = segment.chars().collect::<Vec<_>>();
    matches_slice(&pattern_chars, &segment_chars, '*', '?')
}

fn matches_slice<T: Copy + PartialEq>(
    pattern: &[T],
    segment: &[T],
    star: T,
    question: T,
) -> bool {
    let mut pattern_index = 0usize;
    let mut segment_index = 0usize;
    let mut star_index = None;
    let mut star_match_index = 0usize;

    while segment_index < segment.len() {
        if pattern_index < pattern.len()
            && (pattern[pattern_index] == question
                || pattern[pattern_index] == segment[segment_index])
        {
            pattern_index += 1;
            segment_index += 1;
        } else if pattern_index < pattern.len() && pattern[pattern_index] == star {
            star_index = Some(pattern_index);
            pattern_index += 1;
            star_match_index = segment_index;
        } else if let Some(s) = star_index {
            pattern_index = s + 1;
            star_match_index += 1;
            segment_index = star_match_index;
        } else {
            return false;
        }
    }

    while pattern_index < pattern.len() && pattern[pattern_index] == star {
        pattern_index += 1;
    }
    pattern_index == pattern.len()
}

#[cfg(test)]
mod tests {
    use super::{matches_path, matches_segment, split_segments};
    use proptest::prelude::*;
    use std::time::Instant;

    const LEGACY_MAX_GLOB_STEPS: usize = 50_000;

    fn legacy_matches_segments(
        patterns: &[&str],
        segments: &[&str],
        steps: &mut usize,
    ) -> Result<bool, String> {
        *steps += 1;
        if *steps > LEGACY_MAX_GLOB_STEPS {
            return Err("glob pattern is too complex".to_string());
        }
        if patterns.is_empty() {
            return Ok(segments.is_empty());
        }
        if patterns[0] == "**" {
            for index in 0..=segments.len() {
                if legacy_matches_segments(&patterns[1..], &segments[index..], steps)? {
                    return Ok(true);
                }
            }
            return Ok(false);
        }
        if segments.is_empty() {
            return Ok(false);
        }
        if !matches_segment(patterns[0], segments[0]) {
            return Ok(false);
        }
        legacy_matches_segments(&patterns[1..], &segments[1..], steps)
    }

    #[test]
    fn matches_single_segment_and_nested_patterns() {
        assert!(matches_path("*.md", "foo.md").expect("match should succeed"));
        assert!(!matches_path("*.md", "nested/foo.md").expect("match should succeed"));
        assert!(matches_path("**/*.md", "nested/foo.md").expect("match should succeed"));
        assert!(matches_path("**/*.md", "deep/nested/foo.md").expect("match should succeed"));
        assert!(matches_path("n?sted/*.md", "nested/foo.md").expect("match should succeed"));
        assert!(
            !matches_path("n?sted/*.md", "nested/deeper/foo.md").expect("match should succeed")
        );
    }

    #[test]
    fn rejects_inputs_that_exceed_limits() {
        let long_pattern = "*".repeat(513);
        assert!(matches_path(&long_pattern, "foo.md").is_err());
    }

    #[test]
    fn allows_long_paths_to_match_without_failing_the_whole_query() {
        let long_path = format!("{}/note.md", "nested".repeat(1024));
        assert!(matches_path("**/*.md", &long_path).expect("long path should still match"));
    }

    #[test]
    fn segment_wildcards_handle_backtracking_without_recursive_blowup() {
        let long_segment = format!("{}b", "a".repeat(4096));
        assert!(
            matches_path("*a*a*a*b", &long_segment)
                .expect("segment wildcard match should remain bounded")
        );
        assert!(
            !matches_path("*a*a*a*c", &long_segment)
                .expect("segment wildcard mismatch should remain bounded")
        );
    }

    #[test]
    fn repeated_double_star_no_longer_hits_exponential_blowup() {
        let pattern = "**/a/**/a/**/a/**/a/**/a/**/z";
        let path = "a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/a/y";
        let p_segs = split_segments(pattern);
        let s_segs = split_segments(path);

        let t_legacy = Instant::now();
        let mut steps = 0usize;
        let legacy_res = legacy_matches_segments(&p_segs, &s_segs, &mut steps);
        let legacy_ns = t_legacy.elapsed().as_nanos();
        assert!(legacy_res.is_err(), "legacy recursive glob hits step limit");

        let t_linear = Instant::now();
        let linear_res = matches_path(pattern, path);
        let linear_ns = t_linear.elapsed().as_nanos();
        assert_eq!(linear_res.unwrap(), false);
        println!(
            "glob_bench repeated_double_star: legacy_ns={legacy_ns} (failed at {steps} steps) linear_ns={linear_ns} speedup={:.1}x",
            legacy_ns as f64 / (linear_ns.max(1) as f64)
        );
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(512))]

        /// Differential PBT: linear-time two-pointer matcher matches legacy recursive
        /// reference on every input where legacy terminates within step limits.
        #[test]
        fn prop_linear_glob_matches_recursive_reference(
            pat_segs in prop::collection::vec(
                prop_oneof![
                    Just("**".to_string()),
                    Just("*".to_string()),
                    Just("a".to_string()),
                    Just("b".to_string()),
                    Just("a*".to_string()),
                    Just("*b".to_string()),
                    Just("?".to_string()),
                    Just("日本語*".to_string()),
                ],
                0..7,
            ),
            path_segs in prop::collection::vec(
                prop_oneof![
                    Just("a".to_string()),
                    Just("b".to_string()),
                    Just("ab".to_string()),
                    Just("ba".to_string()),
                    Just("日本語テスト".to_string()),
                ],
                0..8,
            ),
        ) {
            let pattern = pat_segs.join("/");
            let path = path_segs.join("/");
            let p_refs = split_segments(&pattern);
            let s_refs = split_segments(&path);
            let mut steps = 0usize;
            if let Ok(expected) = legacy_matches_segments(&p_refs, &s_refs, &mut steps) {
                let actual = matches_path(&pattern, &path).unwrap();
                prop_assert_eq!(actual, expected, "pattern={:?} path={:?}", pattern, path);
            }
        }
    }
}
