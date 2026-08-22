//! ============================================================================
//! [STRAJK FORK] Prompt wording review — better original prompts, on the side
//! ============================================================================
//!
//! Reviews an already-sent user message as a prompt (not grammar) and returns
//! three rewrite variants. Does not touch the session transcript.
//!
//! Uses the same backend + pinned models as Ask-about-this
//! (`highlight_thread_backend`, Sonnet 4.6 / GPT-5.5 / that backend's fallback).
//! Context is the prior transcript plus a glance at that turn's assistant reply
//! (hindsight for misreads). Output is a better *original* prompt, not a follow-up.
//!
//! Persistence mirrors ephemeral: the frontend owns the run schema; we pass an
//! opaque JSON blob through to `<app data>/wording-reviews/runs.json`.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use super::one_shot::{execute_one_shot_text, pinned_side_qa_model};
use super::run_log;
use super::types::{Backend, ChatMessage, MessageRole};

const PRIOR_CHAR_BUDGET: usize = 12_000;
const ORIGINAL_CHAR_BUDGET: usize = 8_000;
const REPLY_CHAR_BUDGET: usize = 6_000;

const STYLE_ORDER: [&str; 3] = ["tightened", "structured", "minimal"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordingReviewVariant {
    pub style: String,
    pub why: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordingReviewResult {
    pub critique: String,
    pub variants: Vec<WordingReviewVariant>,
}

#[derive(Debug, Clone)]
pub(crate) struct WordingReviewContext {
    pub prior: String,
    pub original: String,
    pub reply: Option<String>,
    pub backend_label: String,
}

fn backend_label(backend: Backend) -> String {
    match backend {
        Backend::Claude => "claude",
        Backend::Codex => "codex",
        Backend::Opencode => "opencode",
        Backend::Cursor => "cursor",
        Backend::Pi => "pi",
        Backend::Commandcode => "commandcode",
        Backend::Grok => "grok",
        Backend::Kimi => "kimi",
        Backend::Antigravity => "antigravity",
    }
    .to_string()
}

fn configured_backend(app: &AppHandle) -> Backend {
    crate::get_preferences_path(app)
        .ok()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|contents| serde_json::from_str::<crate::AppPreferences>(&contents).ok())
        .map(|prefs| Backend::from_preference(&prefs.highlight_thread_backend))
        .unwrap_or(Backend::Claude)
}

fn truncate_chars(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max {
        return trimmed.to_string();
    }
    let mut out = trimmed.chars().take(max).collect::<String>();
    out.push_str("\n…(truncated)");
    out
}

fn format_messages(messages: &[ChatMessage]) -> String {
    if messages.is_empty() {
        return "(no prior messages)".to_string();
    }
    messages
        .iter()
        .map(|msg| {
            let role = match msg.role {
                MessageRole::User => "User",
                MessageRole::Assistant => "Assistant",
            };
            format!("### {role}\n{}", msg.content)
        })
        .collect::<Vec<_>>()
        .join("\n\n---\n\n")
}

/// Walk backward from `end` collecting whole messages until `budget` chars.
fn take_recent_within_budget(messages: &[ChatMessage], budget: usize) -> &[ChatMessage] {
    if messages.is_empty() {
        return messages;
    }
    let mut used = 0usize;
    let mut start = messages.len();
    while start > 0 {
        let next = start - 1;
        let extra = messages[next].content.len().saturating_add(16);
        if used > 0 && used.saturating_add(extra) > budget {
            break;
        }
        used = used.saturating_add(extra);
        start = next;
        if used >= budget {
            break;
        }
    }
    &messages[start..]
}

pub(crate) fn slice_wording_context(
    messages: &[ChatMessage],
    message_id: &str,
    fallback_original: Option<&str>,
) -> Result<WordingReviewContext, String> {
    let index = messages.iter().position(|msg| msg.id == message_id);

    let (original, prior, reply, backend_label) = match index {
        Some(i) => {
            let msg = &messages[i];
            if msg.role != MessageRole::User {
                return Err("wording review is only for user messages".to_string());
            }
            let original = if msg.content.trim().is_empty() {
                fallback_original.unwrap_or("").to_string()
            } else {
                msg.content.clone()
            };
            let prior = take_recent_within_budget(&messages[..i], PRIOR_CHAR_BUDGET);
            let reply = messages.get(i + 1).and_then(|next| {
                if next.role == MessageRole::Assistant && !next.content.trim().is_empty() {
                    Some(truncate_chars(&next.content, REPLY_CHAR_BUDGET))
                } else {
                    None
                }
            });
            let backend_label = backend_label(msg.backend.unwrap_or(Backend::Claude));
            (
                original,
                truncate_chars(&format_messages(prior), PRIOR_CHAR_BUDGET),
                reply,
                backend_label,
            )
        }
        None => {
            let original = fallback_original.unwrap_or("").to_string();
            (
                original,
                "(message not found in transcript — reviewing the provided text only)".to_string(),
                None,
                "unknown".to_string(),
            )
        }
    };

    let original = truncate_chars(&original, ORIGINAL_CHAR_BUDGET);
    if original.is_empty() {
        return Err("user message is empty".to_string());
    }

    Ok(WordingReviewContext {
        prior,
        original,
        reply,
        backend_label,
    })
}

pub(crate) fn build_wording_review_prompt(ctx: &WordingReviewContext) -> String {
    let reply_block = match &ctx.reply {
        Some(reply) => format!(
            "=== AGENT REPLY TO THIS PROMPT (hindsight only — do not write a follow-up) ===\n{reply}\n\n"
        ),
        None => "=== AGENT REPLY TO THIS PROMPT ===\n(no reply yet)\n\n".to_string(),
    };

    format!(
        "IMPORTANT: You have NO access to any files, tools, or the codebase. Do NOT attempt to \
         read, search, or explore anything. Reason ONLY over the text below and output JSON now.\n\n\
         You are a prompt-engineering coach for a coding agent. The user already SENT the prompt \
         in <original>. Rewrite it as a better ORIGINAL prompt (not a follow-up). Keep their intent. \
         Do not invent requirements they did not imply. This is not a grammar or tone linter — \
         judge the text as a prompt: goal, constraints, success criteria, ambiguity.\n\n\
         Principles (backend-agnostic; the session backend is {backend}):\n\
         - State the goal and what done looks like.\n\
         - Put constraints, non-goals, and output format in the prompt.\n\
         - Prefer specific names/paths over pronouns like \"this\" / \"it\".\n\
         - Cut filler, hedging, and unspecified \"please look into\".\n\
         - Do not add personality or roleplay unless it helps the task.\n\n\
         Return ONLY a JSON object (no markdown fences, no preamble):\n\
         {{\n\
           \"critique\": \"1-3 sentences on why the original is weak as a prompt\",\n\
           \"variants\": [\n\
             {{\"style\": \"tightened\", \"why\": \"1-2 sentences\", \"text\": \"full rewritten prompt\"}},\n\
             {{\"style\": \"structured\", \"why\": \"1-2 sentences\", \"text\": \"full rewritten prompt\"}},\n\
             {{\"style\": \"minimal\", \"why\": \"1-2 sentences\", \"text\": \"full rewritten prompt\"}}\n\
           ]\n\
         }}\n\n\
         Style meanings:\n\
         - tightened: same intent, sharper and more specific.\n\
         - structured: goal / constraints / format / done-when.\n\
         - minimal: shortest prompt that still works.\n\n\
         Each variant's text must be the complete prompt the user could paste and send.\n\n\
         === PRIOR CONVERSATION (what the agent already knew) ===\n{prior}\n\n\
         === ORIGINAL PROMPT ===\n{original}\n\n\
         {reply_block}",
        backend = ctx.backend_label,
        prior = ctx.prior,
        original = ctx.original,
    )
}

fn extract_json_object(text: &str) -> Result<&str, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Empty response from backend".to_string());
    }
    let mut start: Option<usize> = None;
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for (idx, ch) in trimmed.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        match ch {
            '"' => in_string = true,
            '{' => {
                if depth == 0 {
                    start = Some(idx);
                }
                depth += 1;
            }
            '}' => {
                if depth == 0 {
                    continue;
                }
                depth -= 1;
                if depth == 0 {
                    if let Some(s) = start {
                        return Ok(&trimmed[s..=idx]);
                    }
                }
            }
            _ => {}
        }
    }
    Err("No JSON object found in wording-review response".to_string())
}

fn normalize_style(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    match lower.as_str() {
        "tight" | "tighten" | "tightened" => "tightened".to_string(),
        "structure" | "structured" => "structured".to_string(),
        "min" | "short" | "shortest" | "minimal" => "minimal".to_string(),
        other => other.to_string(),
    }
}

pub(crate) fn parse_wording_review(raw: &str) -> Result<WordingReviewResult, String> {
    let json = extract_json_object(raw)?;
    let parsed: Value = serde_json::from_str(json)
        .map_err(|e| format!("Failed to parse wording-review JSON: {e}"))?;

    let critique = parsed
        .get("critique")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "wording-review JSON missing critique".to_string())?
        .to_string();

    let items = parsed
        .get("variants")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "wording-review JSON missing variants".to_string())?;

    let mut variants: Vec<WordingReviewVariant> = Vec::new();
    for item in items {
        let style = item
            .get("style")
            .and_then(|v| v.as_str())
            .map(normalize_style)
            .filter(|s| !s.is_empty());
        let why = item
            .get("why")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let text = item
            .get("text")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let (Some(style), Some(text)) = (style, text) else {
            continue;
        };
        if let Some(existing) = variants.iter_mut().find(|v| v.style == style) {
            existing.why = why;
            existing.text = text.to_string();
        } else {
            variants.push(WordingReviewVariant {
                style,
                why,
                text: text.to_string(),
            });
        }
    }

    if variants.is_empty() {
        return Err("wording-review JSON had no usable variants".to_string());
    }

    variants.sort_by_key(|v| {
        STYLE_ORDER
            .iter()
            .position(|s| *s == v.style)
            .unwrap_or(STYLE_ORDER.len())
    });

    Ok(WordingReviewResult { critique, variants })
}

/// One-shot wording review of a sent user message. Read-only, no session write.
pub async fn run_wording_review(
    app: AppHandle,
    session_id: String,
    message_id: String,
    original_text: Option<String>,
    working_dir: Option<String>,
) -> Result<WordingReviewResult, String> {
    let session_id = session_id.trim().to_string();
    let message_id = message_id.trim().to_string();
    if session_id.is_empty() {
        return Err("sessionId is required".to_string());
    }
    if message_id.is_empty() {
        return Err("messageId is required".to_string());
    }

    let messages = run_log::load_session_messages(&app, &session_id).unwrap_or_default();
    let ctx = slice_wording_context(
        &messages,
        &message_id,
        original_text.as_deref().map(str::trim),
    )?;
    let prompt = build_wording_review_prompt(&ctx);

    let backend = configured_backend(&app);
    let prefs = crate::load_preferences_sync(&app).ok();
    let model = pinned_side_qa_model(&backend, prefs.as_ref());
    let data_dir = crate::chat::storage::get_data_dir(&app).ok();
    let dir = working_dir
        .as_deref()
        .map(std::path::Path::new)
        .or(data_dir.as_deref());

    let raw = execute_one_shot_text(&app, backend, &prompt, &model, dir)?;
    parse_wording_review(&raw)
}

fn runs_store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = crate::chat::storage::get_data_dir(app)?;
    let dir = data_dir
        .parent()
        .unwrap_or(&data_dir)
        .join("wording-reviews");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create wording-reviews dir: {e}"))?;
    Ok(dir.join("runs.json"))
}

pub async fn load_wording_reviews(app: AppHandle) -> Result<Value, String> {
    let path = runs_store_path(&app)?;
    if !path.exists() {
        return Ok(serde_json::json!({}));
    }
    let contents = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read wording reviews: {e}"))?;
    Ok(serde_json::from_str(&contents).unwrap_or_else(|_| serde_json::json!({})))
}

pub async fn save_wording_reviews(app: AppHandle, data: Value) -> Result<(), String> {
    let path = runs_store_path(&app)?;
    let json = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("Failed to serialize wording reviews: {e}"))?;
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    std::fs::write(&temp, json).map_err(|e| format!("Failed to write wording reviews: {e}"))?;
    std::fs::rename(&temp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("Failed to persist wording reviews: {e}")
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(id: &str, role: MessageRole, content: &str) -> ChatMessage {
        ChatMessage {
            id: id.to_string(),
            role,
            content: content.to_string(),
            backend: Some(Backend::Codex),
            ..Default::default()
        }
    }

    #[test]
    fn slice_includes_prior_and_following_assistant() {
        let messages = vec![
            msg("u0", MessageRole::User, "setup the repo"),
            msg("a0", MessageRole::Assistant, "done"),
            msg("u1", MessageRole::User, "fix the bug"),
            msg(
                "a1",
                MessageRole::Assistant,
                "I guessed you meant the login bug",
            ),
        ];
        let ctx = slice_wording_context(&messages, "u1", None).unwrap();
        assert!(ctx.prior.contains("setup the repo"));
        assert_eq!(ctx.original, "fix the bug");
        assert_eq!(
            ctx.reply.as_deref(),
            Some("I guessed you meant the login bug")
        );
        assert_eq!(ctx.backend_label, "codex");
    }

    #[test]
    fn slice_rejects_assistant_messages() {
        let messages = vec![msg("a1", MessageRole::Assistant, "hello")];
        let err = slice_wording_context(&messages, "a1", None).unwrap_err();
        assert!(err.contains("user messages"));
    }

    #[test]
    fn slice_falls_back_when_message_missing() {
        let ctx = slice_wording_context(&[], "missing", Some("please look into this")).unwrap();
        assert_eq!(ctx.original, "please look into this");
        assert!(ctx.prior.contains("not found"));
        assert!(ctx.reply.is_none());
    }

    #[test]
    fn prompt_asks_for_three_styles_and_json() {
        let prompt = build_wording_review_prompt(&WordingReviewContext {
            prior: "### User\nhello".to_string(),
            original: "fix it".to_string(),
            reply: Some("I changed random files".to_string()),
            backend_label: "claude".to_string(),
        });
        assert!(prompt.contains("tightened"));
        assert!(prompt.contains("structured"));
        assert!(prompt.contains("minimal"));
        assert!(prompt.contains("fix it"));
        assert!(prompt.contains("I changed random files"));
        assert!(prompt.contains("better ORIGINAL prompt"));
        assert!(prompt.contains("session backend is claude"));
    }

    #[test]
    fn parse_reads_fenced_json_and_normalizes_styles() {
        let raw = r#"Sure:
```json
{
  "critique": "Too vague.",
  "variants": [
    {"style": "Tightened", "why": "Names the file.", "text": "Fix src/a.ts null crash."},
    {"style": "min", "why": "Short.", "text": "Fix the null crash in src/a.ts."},
    {"style": "structured", "why": "Adds done-when.", "text": "Goal: fix null crash in src/a.ts.\nDone when tests pass."}
  ]
}
```
"#;
        let parsed = parse_wording_review(raw).unwrap();
        assert_eq!(parsed.critique, "Too vague.");
        assert_eq!(
            parsed
                .variants
                .iter()
                .map(|v| v.style.as_str())
                .collect::<Vec<_>>(),
            vec!["tightened", "structured", "minimal"]
        );
        assert_eq!(parsed.variants[0].text, "Fix src/a.ts null crash.");
    }

    #[test]
    fn parse_rejects_missing_variants() {
        let err = parse_wording_review(r#"{"critique":"x","variants":[]}"#).unwrap_err();
        assert!(err.contains("no usable variants"));
    }

    #[test]
    fn take_recent_drops_oldest_to_fit_budget() {
        let messages = vec![
            msg("u0", MessageRole::User, &"a".repeat(80)),
            msg("u1", MessageRole::User, &"b".repeat(80)),
            msg("u2", MessageRole::User, &"c".repeat(80)),
        ];
        let slice = take_recent_within_budget(&messages, 120);
        assert_eq!(slice.last().unwrap().id, "u2");
        assert!(slice.len() < 3);
    }
}
