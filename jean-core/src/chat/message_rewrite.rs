//! ============================================================================
//! [STRAJK FORK] Display-only message rewrite
//! ============================================================================
//!
//! Rewrites the visible prose of a chat message for the user's own reading.
//! Does not touch the underlying session, run log, or resume id.
//!
//! Uses the same backend + pinned models as Ask-about-this
//! (`highlight_thread_backend`, Sonnet 4.6 / GPT-5.5 / that backend's fallback).
//! Does not follow Steward's Magic Prompt override — rewrite is the same class
//! of job as Ask (transform this text), not Steward (suggest next steps).

use tauri::AppHandle;

use super::one_shot::{execute_one_shot_text, pinned_side_qa_model};
use super::types::Backend;

pub fn build_rewrite_prompt(text: &str, instruction: &str) -> String {
    format!(
        "Rewrite the <message> below according to the <instruction>.\n\
         Return only the rewritten message as markdown. No preamble, no quotes, \
         no 'here is the rewrite'. Keep facts, names, paths, and commands. \
         Do not invent work that was not in the original.\n\n\
         <instruction>\n{instruction}\n</instruction>\n\n\
         <message>\n{text}\n</message>"
    )
}

fn configured_backend(app: &AppHandle) -> Backend {
    crate::get_preferences_path(app)
        .ok()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|contents| serde_json::from_str::<crate::AppPreferences>(&contents).ok())
        .map(|prefs| Backend::from_preference(&prefs.highlight_thread_backend))
        .unwrap_or(Backend::Claude)
}

/// One-shot rewrite of displayed message text. Read-only, no session.
pub async fn rewrite_message_text(
    app: AppHandle,
    text: String,
    instruction: String,
) -> Result<String, String> {
    let text = text.trim().to_string();
    let instruction = instruction.trim().to_string();
    if text.is_empty() {
        return Err("text is required".to_string());
    }
    if instruction.is_empty() {
        return Err("instruction is required".to_string());
    }

    let backend = configured_backend(&app);
    let prefs = crate::load_preferences_sync(&app).ok();
    let model = pinned_side_qa_model(&backend, prefs.as_ref());
    let prompt = build_rewrite_prompt(&text, &instruction);
    let working_dir = crate::chat::storage::get_data_dir(&app).ok();

    execute_one_shot_text(&app, backend, &prompt, &model, working_dir.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrite_prompt_includes_instruction_and_message() {
        let prompt = build_rewrite_prompt("long answer", "Make this shorter");
        assert!(prompt.contains("<instruction>\nMake this shorter\n</instruction>"));
        assert!(prompt.contains("<message>\nlong answer\n</message>"));
        assert!(prompt.contains("Return only the rewritten message"));
    }
}
