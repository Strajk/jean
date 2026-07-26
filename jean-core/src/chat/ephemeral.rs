// ============================================================================
// [STRAJK FORK] Ephemeral sessions — disposable, read-only one-shot prompts.
// ============================================================================
//
// Why: session chats are strictly linear (user → assistant → …) and the
// smartest models are slow, which makes quick throwaway experiments
// unappealing — you don't want to block the real thread on a slow reply, and
// you don't want to pollute a carefully built conversation with a speculative
// "what if?" prompt. An ephemeral prompt runs a single read-only Grok pass over
// the FULL current-session transcript and returns free-form markdown, without
// ever touching the linear conversation. The result lives in a side panel the
// user reads and then discards.
//
// One-shot + read-only: we reuse `execute_one_shot_grok`, which already runs
// with `--sandbox read-only --permission-mode dontAsk`. So the model can reason
// and inspect but is forbidden from editing files — exactly the plan/ask
// constraint we want, for free.
//
// Persistence mirrors highlight threads: the frontend owns the run schema and
// we just pass an opaque JSON blob through to
// `<app data>/ephemeral-sessions/runs.json`. To revert: delete this file, its
// exports in `chat/mod.rs`, the three `dispatch.rs` arms, and the frontend
// store / panel / button / persistence hook.

use std::path::PathBuf;

use serde_json::Value;
use tauri::AppHandle;

use crate::chat::run_log;
use crate::chat::types::{ChatMessage, MessageRole};

/// Serialize a session transcript into a plain-text block for the prompt. Grok
/// gets the whole conversation as inherited context so a prompt like "analyze
/// the problem" actually knows what the problem is.
fn format_transcript(messages: &[ChatMessage]) -> String {
    if messages.is_empty() {
        return "(no messages yet in this session)".to_string();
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

/// Run a disposable one-shot prompt against the current session's full
/// transcript. Read-only (enforced by the Grok sandbox flags). Returns the
/// free-form markdown answer. Does NOT persist anything or modify the session.
pub async fn run_ephemeral_grok(
    app: AppHandle,
    session_id: String,
    prompt: String,
    working_dir: Option<String>,
) -> Result<String, String> {
    // Non-fatal: a brand-new session with no transcript can still be prompted.
    let messages = run_log::load_session_messages(&app, &session_id).unwrap_or_default();
    let transcript = format_transcript(&messages);

    // The ephemeral prompt is appended AFTER the inherited transcript so the
    // model treats the existing conversation as context and the new prompt as
    // the task.
    //
    // Two things matter for this to produce a usable answer:
    //   1. We use the plain-text one-shot path (not JSON schema): the answer is
    //      free-form markdown, and wrapping it in a JSON string field is fragile
    //      — code fences / braces / quotes break the wrapper.
    //   2. We must STOP grok-4.5 from going agentic. It is strongly inclined to
    //      reply "I'll go explore the codebase…" and call tools; if it can't it
    //      cancels the turn instead of answering, so the caller gets the
    //      preamble, not a final answer. Tools are disabled at the CLI level
    //      (see `execute_one_shot_grok_text`), and here we tell the model
    //      plainly it has no tools and must answer directly from the transcript.
    //      This is by design: an ephemeral prompt is a FAST reasoning pass over
    //      the conversation, not a slow codebase exploration.
    let full_prompt = format!(
        "IMPORTANT: You have NO access to any files, tools, or the codebase. Do NOT attempt to \
         read, search, or explore anything — any such attempt will fail and waste the turn. \
         This is a disposable, read-only side-analysis of an ongoing coding conversation: reason \
         ONLY over the transcript provided below and output your COMPLETE final answer directly, \
         now, as GitHub-flavored markdown. Do not announce what you are about to do — just answer.\n\n\
         === CONVERSATION TRANSCRIPT ===\n{transcript}\n\n\
         === INSTRUCTION ===\n{prompt}"
    );

    let working_dir_path = working_dir.as_deref().map(std::path::Path::new);

    crate::chat::grok::execute_one_shot_grok_text(
        &app,
        &full_prompt,
        crate::chat::grok::GROK_DEFAULT_MODEL,
        working_dir_path,
        None,
    )
}

/// Path to the persisted ephemeral runs blob. Mirrors the highlight-thread
/// store: opaque JSON the frontend owns, so the schema can evolve without
/// backend churn.
fn runs_store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = crate::chat::storage::get_data_dir(app)?;
    let dir = data_dir
        .parent()
        .unwrap_or(&data_dir)
        .join("ephemeral-sessions");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create ephemeral-sessions dir: {e}"))?;
    Ok(dir.join("runs.json"))
}

/// Load persisted ephemeral runs. Returns `{}` when nothing has been saved.
/// The shape is opaque to Rust (the frontend owns the schema) — we just pass
/// the JSON through.
pub async fn load_ephemeral_runs(app: AppHandle) -> Result<Value, String> {
    let path = runs_store_path(&app)?;
    if !path.exists() {
        return Ok(serde_json::json!({}));
    }
    let contents = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read ephemeral runs: {e}"))?;
    // A corrupt file shouldn't wedge the feature — fall back to empty.
    Ok(serde_json::from_str(&contents).unwrap_or_else(|_| serde_json::json!({})))
}

/// Persist ephemeral runs (atomic write via temp file + rename).
pub async fn save_ephemeral_runs(app: AppHandle, data: Value) -> Result<(), String> {
    let path = runs_store_path(&app)?;
    let json = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("Failed to serialize ephemeral runs: {e}"))?;
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    std::fs::write(&temp, json).map_err(|e| format!("Failed to write ephemeral runs: {e}"))?;
    std::fs::rename(&temp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("Failed to persist ephemeral runs: {e}")
    })?;
    Ok(())
}
