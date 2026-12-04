//! Bounded producer-side excerpt, matching the frozen retrieval experiment.
//! UTF-16 budgets agree with the Worker; stored content is never modified.
use std::borrow::Cow;

const STOP_WORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "be", "been", "by", "can", "could", "do", "does", "explain",
    "for", "from", "get", "how", "in", "is", "of", "on", "or", "please", "set", "tell", "that",
    "the", "this", "to", "use", "using", "was", "were", "what", "when", "which", "why", "with",
];

const WINDOW_STEP: usize = 256;
const WINDOW_SIZE: usize = 512;
const MAX_BODY_UTF16: usize = 40_000;
const MAX_WINDOWS: usize = MAX_BODY_UTF16.div_ceil(WINDOW_STEP) + 1;

fn js_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

fn prefix(value: &str, budget: usize) -> &str {
    // Mathematical invariant: for every valid UTF-8 string, utf16_len(s) <= s.len()
    // (1B->1, 2B->1, 3B->1, 4B->2). So if byte length <= budget, the whole string fits.
    if value.len() <= budget {
        return value;
    }
    let mut units = 0;
    for (index, c) in value.char_indices() {
        units += c.len_utf16();
        if units > budget {
            return &value[..index];
        }
    }
    value
}

fn terms(intent: &str) -> Vec<String> {
    let mut result = Vec::new();
    let input = prefix(intent, 512).as_bytes();
    let mut i = 0;
    while i < input.len() && result.len() < 16 {
        if !(input[i].is_ascii_alphabetic() || b"_$".contains(&input[i])) {
            i += 1;
            continue;
        }
        let start = i;
        i += 1;
        while i < input.len() && (input[i].is_ascii_alphanumeric() || b"_.$-".contains(&input[i])) {
            i += 1;
        }
        let word = intent[start..i].to_ascii_lowercase();
        if word.len() > 1
            && STOP_WORDS.binary_search(&word.as_str()).is_err()
            && !result.contains(&word)
        {
            result.push(word);
        }
    }
    result
}

fn citation_line(line: &str) -> bool {
    let line = line.trim_start_matches(js_space);
    if ["Source evidence:", "Canonical citation:", "Refs:"]
        .iter()
        .any(|s| line.starts_with(s))
    {
        return true;
    }
    let line = line.strip_prefix("- ").unwrap_or(line);
    if let Some(rest) = line.strip_prefix('[') {
        let n = rest.bytes().take_while(u8::is_ascii_digit).count();
        return n > 0 && rest[n..].starts_with(" source]");
    }
    false
}

fn strip_citations(section: &str) -> Cow<'_, str> {
    if !section.split('\n').any(citation_line) {
        return Cow::Borrowed(section);
    }
    let mut out = String::with_capacity(section.len());
    let mut first = true;
    for line in section.split('\n') {
        if citation_line(line) {
            continue;
        }
        if !first {
            out.push('\n');
        }
        first = false;
        out.push_str(line);
    }
    Cow::Owned(out)
}

#[inline]
fn utf16_len_bytes(bytes: &[u8]) -> usize {
    let mut units = 0usize;
    for &b in bytes {
        // Count every non-continuation UTF-8 byte (+1) and add +1 for 4-byte scalars (>= 0xF0).
        units += usize::from((b & 0xC0) != 0x80) + usize::from(b >= 0xF0);
    }
    units
}

#[inline]
fn scan_utf16_and_special(bytes: &[u8]) -> (usize, bool) {
    let mut units = 0usize;
    let mut has_special = false;
    let mut i = 0usize;
    let len = bytes.len();
    while i < len {
        let b = bytes[i];
        if b < 0x80 {
            units += 1;
            i += 1;
        } else if b < 0xE0 {
            // 2-byte UTF-8: only U+0130 ('İ' = C4 B0 -> "i\u{307}") lowers into an ASCII byte.
            if b == 0xC4 && i + 1 < len && bytes[i + 1] == 0xB0 {
                has_special = true;
            }
            units += 1;
            i += 2;
        } else if b < 0xF0 {
            // 3-byte UTF-8: only U+212A ('K' = E2 84 AA -> "k") lowers into an ASCII byte.
            if b == 0xE2 && i + 2 < len && bytes[i + 1] == 0x84 && bytes[i + 2] == 0xAA {
                has_special = true;
            }
            units += 1;
            i += 3;
        } else {
            units += 2;
            i += 4;
        }
    }
    (units, has_special)
}

fn slice_utf16_window(body: &str, start_u16: usize, max_u16: usize) -> &str {
    if body.is_ascii() {
        let end = (start_u16 + max_u16).min(body.len());
        return &body[start_u16.min(end)..end];
    }
    let end_u16 = start_u16 + max_u16;
    let mut u16_pos = 0;
    let mut start_byte = None;
    let mut end_byte = body.len();
    for (byte_idx, c) in body.char_indices() {
        let clen = c.len_utf16();
        let next_pos = u16_pos + clen;
        if start_byte.is_none() {
            // If start_u16 falls on the low surrogate (u16_pos < start_u16 < next_pos),
            // skip this supplementary scalar to match `if is_low_surrogate(utf16[best]) { best += 1 }`.
            if u16_pos >= start_u16 {
                start_byte = Some(byte_idx);
            }
        }
        if next_pos > end_u16 {
            // If end_u16 falls between high and low surrogate (u16_pos < end_u16 < next_pos),
            // stop before this scalar to match `if is_high_surrogate(utf16[end - 1]) { end -= 1 }`.
            end_byte = byte_idx;
            break;
        }
        u16_pos = next_pos;
    }
    let start_byte = start_byte.unwrap_or(end_byte);
    &body[start_byte.min(end_byte)..end_byte]
}

fn excerpt_fallback_unicode(body: &str, terms: &[String]) -> String {
    let utf16: Vec<u16> = body.encode_utf16().collect();
    let mut best = 0;
    let mut best_score = None;
    for offset in (0..utf16.len()).step_by(WINDOW_STEP) {
        let window =
            String::from_utf16_lossy(&utf16[offset..(offset + WINDOW_SIZE).min(utf16.len())])
                .to_lowercase();
        let score = terms
            .iter()
            .filter(|term| window.contains(term.as_str()))
            .count();
        if best_score.is_none_or(|s| score > s) {
            best = offset;
            best_score = Some(score);
        }
        if score == terms.len() {
            break;
        }
    }
    let mut end = (best + WINDOW_SIZE).min(utf16.len());
    if best < end && (0xdc00..=0xdfff).contains(&utf16[best]) {
        best += 1;
    }
    if best < end && (0xd800..=0xdbff).contains(&utf16[end - 1]) {
        end -= 1;
    }
    String::from_utf16(&utf16[best..end]).expect("excerpt keeps Unicode boundaries")
}

pub(crate) fn excerpt(intent: &str, raw: &str) -> String {
    let head = prefix(raw, MAX_BODY_UTF16);
    let mut content_splits = head.split("## Content\n");
    let first_part = content_splits.next().unwrap_or("");
    let section = content_splits.next().unwrap_or(first_part);
    let section = section
        .split_once("## Metadata")
        .map_or(section, |(before, _)| before);
    let stripped = strip_citations(section);
    let body = stripped.trim_matches(js_space);
    if body.is_empty() {
        return String::new();
    }
    let terms = terms(intent);
    if terms.is_empty() {
        return prefix(body, WINDOW_SIZE).to_string();
    }
    if body.len() <= WINDOW_SIZE {
        return body.to_string();
    }
    let bytes = body.as_bytes();
    let is_ascii = body.is_ascii();
    let (total_u16, has_special) = if is_ascii {
        (bytes.len(), false)
    } else {
        scan_utf16_and_special(bytes)
    };
    if total_u16 <= WINDOW_SIZE {
        return body.to_string();
    }
    if has_special {
        return excerpt_fallback_unicode(body, &terms);
    }

    let num_windows = total_u16.div_ceil(WINDOW_STEP);
    let mut masks = [0u16; MAX_WINDOWS];
    let all_mask: u16 = if terms.len() == 16 {
        u16::MAX
    } else {
        (1u16 << terms.len()) - 1
    };
    let mut first_byte_mask = [0u16; 256];
    for (term_idx, term) in terms.iter().enumerate() {
        let b = term.as_bytes()[0];
        let bit = 1u16 << term_idx;
        first_byte_mask[b as usize] |= bit;
        first_byte_mask[b.to_ascii_uppercase() as usize] |= bit;
    }

    let mut tracked_byte = 0usize;
    let mut tracked_u16 = 0usize;
    let mut best_full_w: Option<usize> = None;
    let mut early_stop_byte = bytes.len();
    for pos in 0..bytes.len() {
        if pos >= early_stop_byte {
            let full_w = best_full_w.expect("early_stop_byte set with best_full_w");
            return slice_utf16_window(body, full_w * WINDOW_STEP, WINDOW_SIZE).to_string();
        }
        let mut cand = first_byte_mask[bytes[pos] as usize];
        if cand == 0 {
            continue;
        }
        let mut match_u16_cached: Option<usize> = None;
        while cand != 0 {
            let term_idx = cand.trailing_zeros() as usize;
            cand &= cand - 1;
            let needle = terms[term_idx].as_bytes();
            let nlen = needle.len();
            if pos + nlen <= bytes.len() && bytes[pos..pos + nlen].eq_ignore_ascii_case(needle) {
                let match_u16 = *match_u16_cached.get_or_insert_with(|| {
                    if is_ascii {
                        pos
                    } else {
                        tracked_u16 += utf16_len_bytes(&bytes[tracked_byte..pos]);
                        tracked_byte = pos;
                        tracked_u16
                    }
                });
                let w_min = (match_u16 + nlen)
                    .saturating_sub(WINDOW_SIZE)
                    .div_ceil(WINDOW_STEP);
                let w_max = (match_u16 / WINDOW_STEP).min(num_windows - 1);
                let bit = 1u16 << term_idx;
                for (w, mask) in masks.iter_mut().enumerate().take(w_max + 1).skip(w_min) {
                    *mask |= bit;
                    if *mask == all_mask {
                        if w == 0 {
                            return slice_utf16_window(body, 0, WINDOW_SIZE).to_string();
                        }
                        if best_full_w.is_none_or(|prev| w < prev) {
                            best_full_w = Some(w);
                            // Once scanning reaches utf16 offset `w * WINDOW_STEP + WINDOW_SIZE`,
                            // no earlier window (< w) can receive any new match.
                            let target_u16 = w * WINDOW_STEP + WINDOW_SIZE;
                            early_stop_byte = if is_ascii {
                                target_u16.min(bytes.len())
                            } else {
                                let remaining_u16 = target_u16.saturating_sub(match_u16);
                                pos + prefix(&body[pos..], remaining_u16).len()
                            };
                        }
                    }
                }
            }
        }
    }

    let mut best_w = 0usize;
    let mut best_score = masks[0].count_ones();
    for (w, &mask) in masks.iter().enumerate().take(num_windows).skip(1) {
        let score = mask.count_ones();
        if score > best_score {
            best_score = score;
            best_w = w;
        }
    }
    slice_utf16_window(body, best_w * WINDOW_STEP, WINDOW_SIZE).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn excerpt_reference(intent: &str, raw: &str) -> String {
        let head = prefix(raw, 40_000);
        let section = if head.contains("## Content\n") {
            head.split("## Content\n").nth(1).unwrap_or("")
        } else {
            head
        };
        let body = section
            .split("## Metadata")
            .next()
            .unwrap_or("")
            .split('\n')
            .filter(|line| !citation_line(line))
            .collect::<Vec<_>>()
            .join("\n");
        let body = body.trim_matches(js_space);
        let terms = terms(intent);
        excerpt_fallback_unicode(body, &terms)
    }

    #[test]
    fn selects_body_and_keeps_embedded_bom_nul_and_unicode() {
        let body = "日本語\0\u{feff} 😀 app.request";
        assert_eq!(
            excerpt(
                "app.request",
                &format!(
                    "metadata\n## Content\nSource evidence: skip\n{body}\n## Metadata\nignore"
                )
            ),
            body
        );
        assert_eq!(excerpt("query", ""), "");
    }

    #[test]
    fn bounds_scan_and_never_splits_surrogates() {
        let text = format!("{}needle", "😀".repeat(20_000));
        let result = excerpt("needle", &text);
        assert_eq!(result.encode_utf16().count(), 512);
        assert!(!result.contains("needle"));
        assert!(!result.contains('\u{fffd}'));
    }

    #[test]
    fn fast_excerpt_matches_reference_for_head_mid_and_tail_matches() {
        let filler = "The quick brown fox jumps over the lazy dog. 日本語テキスト😀 ";
        let mut tail_doc = String::with_capacity(40_000);
        while tail_doc.len() < 35_000 {
            tail_doc.push_str(filler);
        }
        tail_doc.push_str(" target_alpha target_beta target_gamma ");
        let head_doc = format!("target_alpha target_beta target_gamma {tail_doc}");
        let mid_prefix = filler.repeat(30);
        let mid_suffix = filler.repeat(400);
        let mid_doc = format!("{mid_prefix} target_alpha target_beta target_gamma {mid_suffix}");
        let intent = "how to use target_alpha target_beta target_gamma";

        assert_eq!(
            excerpt(intent, &tail_doc),
            excerpt_reference(intent, &tail_doc)
        );
        assert_eq!(
            excerpt(intent, &head_doc),
            excerpt_reference(intent, &head_doc)
        );
        assert_eq!(
            excerpt(intent, &mid_doc),
            excerpt_reference(intent, &mid_doc)
        );
    }

    #[test]
    #[ignore = "microbenchmark"]
    fn benchmark_excerpt_speedup_over_reference() {
        let filler = "The quick brown fox jumps over the lazy dog. 日本語テキスト😀 ";
        let mut tail_doc = String::with_capacity(40_000);
        while tail_doc.len() < 35_000 {
            tail_doc.push_str(filler);
        }
        tail_doc.push_str(" target_alpha target_beta target_gamma ");
        let head_doc = format!("target_alpha target_beta target_gamma {tail_doc}");
        let mid_doc = format!(
            "{} target_alpha target_beta target_gamma {}",
            filler.repeat(30),
            filler.repeat(400)
        );
        let intent = "how to use target_alpha target_beta target_gamma";

        for (label, doc) in [
            ("head_match", &head_doc),
            ("mid_match_no_tail", &mid_doc),
            ("tail_match", &tail_doc),
        ] {
            assert_eq!(excerpt(intent, doc), excerpt_reference(intent, doc));
            let iters = 200;
            let t0 = std::time::Instant::now();
            for _ in 0..iters {
                std::hint::black_box(excerpt_reference(intent, doc));
            }
            let ref_ns = t0.elapsed().as_nanos();

            let t1 = std::time::Instant::now();
            for _ in 0..iters {
                std::hint::black_box(excerpt(intent, doc));
            }
            let fast_ns = t1.elapsed().as_nanos().max(1);
            let speedup = ref_ns as f64 / fast_ns as f64;
            eprintln!(
                "retrieval_excerpt [{label}] ({iters} iters, {} bytes): ref={:.2}ms fast={:.2}ms speedup={:.1}x",
                doc.len(),
                ref_ns as f64 / 1e6,
                fast_ns as f64 / 1e6,
                speedup
            );
        }
    }

    #[test]
    fn stop_words_are_strictly_sorted_for_binary_search() {
        assert!(STOP_WORDS.windows(2).all(|w| w[0] < w[1]));
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        #[test]
        fn fast_excerpt_matches_reference_when_terms_are_embedded_across_boundaries(
            picked_terms in prop::collection::vec("[a-z][a-z0-9_.-]{1,10}", 1..18),
            placements in prop::collection::vec((0usize..18, 0usize..12, any::<bool>()), 1..20),
            pad_kind in 0u8..3,
        ) {
            let intent = picked_terms.join(" ");
            let pad = match pad_kind {
                0 => "x".repeat(120),
                1 => "日本語テスト😀".repeat(20),
                _ => "éa😀 ".repeat(35),
            };
            let mut segments: Vec<String> = (0..12).map(|_| pad.clone()).collect();
            for (term_idx, slot, upper) in placements {
                let term = &picked_terms[term_idx % picked_terms.len()];
                let rendered = if upper { term.to_ascii_uppercase() } else { term.clone() };
                let seg_idx = slot % segments.len();
                segments[seg_idx].push_str(&rendered);
                segments[seg_idx].push(' ');
            }
            let raw = segments.concat();
            let actual = excerpt(&intent, &raw);
            let expected = excerpt_reference(&intent, &raw);
            prop_assert_eq!(&actual, &expected);
            prop_assert!(actual.encode_utf16().count() <= WINDOW_SIZE);
        }

        #[test]
        fn fast_excerpt_matches_reference_and_enforces_invariants(
            intent in "[a-zA-Z0-9_.$ 日本語😀-]{0,120}",
            chunks in prop::collection::vec(
                prop_oneof![
                    "[a-zA-Z0-9_.$ \n-]{0,160}",
                    "Source evidence: [a-z0-9]{0,20}\n",
                    "- [12 source] [a-z0-9]{0,20}\n",
                    Just("## Content\n".to_string()),
                    Just("## Metadata\n".to_string()),
                    Just("😀".repeat(130)),
                    Just("日本語テスト\u{feff}\0".repeat(30)),
                    Just("İKſ".to_string()),
                ],
                0..15,
            )
        ) {
            let raw = chunks.concat();
            let actual = excerpt(&intent, &raw);
            let expected = excerpt_reference(&intent, &raw);
            prop_assert_eq!(&actual, &expected);
            prop_assert!(actual.encode_utf16().count() <= WINDOW_SIZE);
        }
    }
}
