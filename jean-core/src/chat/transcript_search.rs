//! [strajk-fork] Full-text search across session transcripts.
//!
//! Jean's built-in session search only matches metadata (session/worktree/
//! project names). This adds "find in transcripts": searching the actual text of
//! user prompts and assistant replies across every session. See
//! `.strajk/customizations/xx-transcript-search.md`.
//!
//! ## Why this is two-stage
//!
//! This archive is large (hundreds of sessions, hundreds of MB of transcript
//! JSONL). Fully parsing every transcript per query would take seconds, so search
//! runs in two stages:
//!   1. A cheap ASCII-case-insensitive byte substring pre-filter over the raw
//!      JSONL (plus the parsed user-prompt strings) rejects the vast majority of
//!      sessions without deserializing anything.
//!   2. Only the surviving candidates are parsed via `load_session_messages`
//!      (which normalizes every backend's format to plain text) for an
//!      authoritative match + clean snippet extraction.
//!
//! Sessions are scanned in parallel across CPU cores. The pre-filter is ASCII-CI
//! and may in rare cases miss a term containing characters that JSON escapes
//! (`"`, `\`, control chars) inside assistant text — an accepted tradeoff to keep
//! search responsive over hundreds of MB (documented as a non-goal in the spec).

use serde::Serialize;
use tauri::AppHandle;

use super::run_log;
use super::storage;
use super::types::{MessageRole, SessionMetadata};

/// Chars of surrounding context kept on each side of a matched term in a snippet.
const SNIPPET_CONTEXT: usize = 64;
/// Max snippets returned per session (highest-scoring messages first).
const MAX_SNIPPETS_PER_SESSION: usize = 3;
/// Default cap on the number of matching sessions returned.
const DEFAULT_RESULT_LIMIT: usize = 60;
/// Minimum trimmed query length before we bother searching.
const MIN_QUERY_LEN: usize = 2;
/// Upper bound on parallel scan threads (IO-bound; more just thrashes the disk).
const MAX_SCAN_THREADS: usize = 8;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSearchMatch {
    /// "user" or "assistant" — which side of the conversation the snippet is from.
    pub role: String,
    /// A whitespace-normalized excerpt around the match, ellipsized at both ends.
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSearchSessionResult {
    pub session_id: String,
    pub worktree_id: String,
    pub session_name: String,
    /// Number of messages in the session that contained at least one query term.
    pub match_count: usize,
    /// Best snippets (messages packing the most distinct terms first), capped.
    pub matches: Vec<TranscriptSearchMatch>,
    /// Session recency, for tie-break ordering on the frontend.
    pub updated_at: u64,
}

/// Search every session's transcript for `query`. Multi-word queries use AND
/// semantics (every whitespace-separated term must appear in the transcript).
///
/// Archived sessions are excluded unless `include_archived` is set (the
/// "Include archived" toggle) — they're intentionally set aside, so they're
/// noise in the common case.
pub async fn search_session_transcripts(
    app: AppHandle,
    query: String,
    limit: Option<usize>,
    include_archived: bool,
) -> Result<Vec<TranscriptSearchSessionResult>, String> {
    let query = query.trim().to_string();
    if query.chars().count() < MIN_QUERY_LEN {
        return Ok(Vec::new());
    }
    let limit = limit.unwrap_or(DEFAULT_RESULT_LIMIT);

    // Heavy, blocking file IO — keep it off the async runtime.
    tokio::task::spawn_blocking(move || search_blocking(&app, &query, limit, include_archived))
        .await
        .map_err(|e| format!("transcript search task panicked: {e}"))?
}

fn search_blocking(
    app: &AppHandle,
    query: &str,
    limit: usize,
    include_archived: bool,
) -> Result<Vec<TranscriptSearchSessionResult>, String> {
    let terms: Vec<String> = query
        .split_whitespace()
        .map(|t| t.to_ascii_lowercase())
        .collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }

    let session_ids = storage::list_all_session_ids(app)?;
    if session_ids.is_empty() {
        return Ok(Vec::new());
    }

    let n_threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .clamp(1, MAX_SCAN_THREADS);
    let chunk_size = session_ids.len().div_ceil(n_threads).max(1);

    let mut results: Vec<TranscriptSearchSessionResult> = Vec::new();
    std::thread::scope(|scope| {
        let mut handles = Vec::new();
        for chunk in session_ids.chunks(chunk_size) {
            let chunk = chunk.to_vec();
            let terms = &terms;
            handles.push(scope.spawn(move || {
                let mut local = Vec::new();
                for id in &chunk {
                    match scan_session(app, id, terms, include_archived) {
                        Ok(Some(result)) => local.push(result),
                        Ok(None) => {}
                        Err(e) => log::warn!("transcript search: skipping {id}: {e}"),
                    }
                }
                local
            }));
        }
        for handle in handles {
            if let Ok(local) = handle.join() {
                results.extend(local);
            }
        }
    });

    // Rank: most matching messages first, then most recent.
    results.sort_by(|a, b| {
        b.match_count
            .cmp(&a.match_count)
            .then(b.updated_at.cmp(&a.updated_at))
    });
    results.truncate(limit);
    Ok(results)
}

fn scan_session(
    app: &AppHandle,
    session_id: &str,
    terms: &[String],
    include_archived: bool,
) -> Result<Option<TranscriptSearchSessionResult>, String> {
    let Some(metadata) = storage::load_metadata(app, session_id)? else {
        return Ok(None);
    };

    // Archived sessions are hidden unless the caller opted in.
    if !include_archived && metadata.archived_at.is_some() {
        return Ok(None);
    }

    // Stage 1: cheap byte pre-filter. Rejects the vast majority of sessions
    // without any JSON parsing.
    if !prefilter_matches(app, &metadata, terms) {
        return Ok(None);
    }

    // Stage 2: authoritative parse + snippet extraction on the (few) candidates.
    let messages = run_log::load_session_messages(app, session_id)?;

    let mut seen = vec![false; terms.len()];
    let mut match_count = 0usize;
    // (distinct-terms-in-message, match) — used to keep the richest snippets.
    let mut candidates: Vec<(usize, TranscriptSearchMatch)> = Vec::new();

    for msg in &messages {
        if msg.content.trim().is_empty() {
            continue;
        }
        let display: Vec<char> = normalize_ws(&msg.content).chars().collect();
        let lower: Vec<char> = display.iter().map(|c| c.to_ascii_lowercase()).collect();

        let mut earliest: Option<(usize, usize)> = None; // (term_idx, char_pos)
        let mut distinct = 0usize;
        for (ti, term) in terms.iter().enumerate() {
            let needle: Vec<char> = term.chars().collect();
            if let Some(pos) = find_subslice(&lower, &needle) {
                seen[ti] = true;
                distinct += 1;
                if earliest.is_none_or(|(_, p)| pos < p) {
                    earliest = Some((ti, pos));
                }
            }
        }

        if let Some((ti, pos)) = earliest {
            match_count += 1;
            let term_len = terms[ti].chars().count();
            candidates.push((
                distinct,
                TranscriptSearchMatch {
                    role: role_str(&msg.role).to_string(),
                    snippet: build_snippet(&display, pos, term_len),
                },
            ));
        }
    }

    // The pre-filter can over-include (a term appeared only in JSON structure or
    // tool internals, not the readable message text). Confirm every term is
    // present in actual message content before reporting a match.
    if !seen.iter().all(|&s| s) {
        return Ok(None);
    }

    // Prefer snippets that pack the most distinct terms.
    candidates.sort_by_key(|c| std::cmp::Reverse(c.0));
    let matches: Vec<TranscriptSearchMatch> = candidates
        .into_iter()
        .take(MAX_SNIPPETS_PER_SESSION)
        .map(|(_, m)| m)
        .collect();

    Ok(Some(TranscriptSearchSessionResult {
        session_id: metadata.id.clone(),
        worktree_id: metadata.worktree_id.clone(),
        session_name: metadata.name.clone(),
        match_count,
        matches,
        updated_at: metadata.to_session().updated_at,
    }))
}

/// Cheap ASCII-CI substring pre-filter. Returns true if *every* term appears in
/// either a parsed user prompt or the raw run JSONL bytes.
fn prefilter_matches(app: &AppHandle, metadata: &SessionMetadata, terms: &[String]) -> bool {
    let mut found = vec![false; terms.len()];

    // Parsed user prompts live in metadata and aren't always echoed in the JSONL.
    for run in &metadata.runs {
        if found.iter().all(|&f| f) {
            return true;
        }
        mark_found(&mut found, terms, run.user_message.as_bytes());
    }

    // Raw assistant/tool JSONL — the bulk of the transcript text. Read as bytes
    // and scanned without allocating a lowercased copy.
    for run in &metadata.runs {
        if found.iter().all(|&f| f) {
            return true;
        }
        if let Ok(path) = run_log::get_run_log_path(app, &metadata.id, &run.run_id) {
            if let Ok(bytes) = std::fs::read(&path) {
                mark_found(&mut found, terms, &bytes);
            }
        }
    }

    found.iter().all(|&f| f)
}

fn mark_found(found: &mut [bool], terms: &[String], bytes: &[u8]) {
    for (i, term) in terms.iter().enumerate() {
        if !found[i] && contains_ci(bytes, term.as_bytes()) {
            found[i] = true;
        }
    }
}

/// ASCII-case-insensitive substring search over raw bytes. `needle` is assumed
/// already ASCII-lowercased; non-ASCII bytes are compared verbatim.
fn contains_ci(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() {
        return true;
    }
    if haystack.len() < needle.len() {
        return false;
    }
    (0..=haystack.len() - needle.len()).any(|start| {
        haystack[start..start + needle.len()]
            .iter()
            .zip(needle)
            .all(|(h, n)| h.to_ascii_lowercase() == *n)
    })
}

fn find_subslice(haystack: &[char], needle: &[char]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    (0..=haystack.len() - needle.len()).find(|&i| haystack[i..i + needle.len()] == *needle)
}

/// Collapse all whitespace runs (incl. newlines) into single spaces for tidy,
/// single-line snippets.
fn normalize_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn role_str(role: &MessageRole) -> &'static str {
    match role {
        MessageRole::User => "user",
        MessageRole::Assistant => "assistant",
    }
}

fn build_snippet(display: &[char], pos: usize, term_len: usize) -> String {
    let start = pos.saturating_sub(SNIPPET_CONTEXT);
    let end = (pos + term_len + SNIPPET_CONTEXT).min(display.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(display[start..end].iter());
    if end < display.len() {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contains_ci_is_case_insensitive() {
        assert!(contains_ci(b"Hello World", b"world"));
        assert!(contains_ci(b"WEBHOOK retry", b"webhook"));
        assert!(!contains_ci(b"hello", b"world"));
        assert!(contains_ci(b"anything", b""));
        assert!(!contains_ci(b"ab", b"abc"));
    }

    #[test]
    fn find_subslice_returns_char_position() {
        let hay: Vec<char> = "the quick brown fox".chars().collect();
        let needle: Vec<char> = "brown".chars().collect();
        assert_eq!(find_subslice(&hay, &needle), Some(10));
        let missing: Vec<char> = "zebra".chars().collect();
        assert_eq!(find_subslice(&hay, &missing), None);
    }

    #[test]
    fn build_snippet_ellipsizes_and_centers() {
        let display: Vec<char> = "a".repeat(200).chars().collect();
        let snippet = build_snippet(&display, 100, 3);
        assert!(snippet.starts_with('…'));
        assert!(snippet.ends_with('…'));
    }

    #[test]
    fn build_snippet_no_ellipsis_when_whole_text_fits() {
        let display: Vec<char> = "short text".chars().collect();
        let snippet = build_snippet(&display, 0, 5);
        assert_eq!(snippet, "short text");
    }

    #[test]
    fn normalize_ws_collapses_newlines() {
        assert_eq!(normalize_ws("a\n\n  b\tc"), "a b c");
    }
}
