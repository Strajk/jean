//! Shared blocking one-shot text dispatch for read-only side features
//! (highlight threads). Magic-prompt JSON callers keep their own schema wrappers.

use std::path::Path;

use tauri::AppHandle;

use super::types::Backend;

const KIMI_TEXT_SCHEMA: &str = r#"{"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}"#;

pub(crate) fn default_model_for_backend(
    backend: &Backend,
    preferences: &crate::AppPreferences,
) -> Option<String> {
    let model = match backend {
        Backend::Codex => &preferences.selected_codex_model,
        Backend::Opencode => &preferences.selected_opencode_model,
        Backend::Cursor => &preferences.selected_cursor_model,
        Backend::Pi => &preferences.selected_pi_model,
        Backend::Commandcode => &preferences.selected_commandcode_model,
        Backend::Grok => &preferences.selected_grok_model,
        Backend::Kimi => &preferences.selected_kimi_model,
        Backend::Antigravity => &preferences.selected_antigravity_model,
        Backend::Claude => &preferences.selected_model,
    };

    if model.trim().is_empty() {
        None
    } else {
        Some(model.clone())
    }
}

pub(crate) fn fallback_model(backend: &Backend) -> String {
    match backend {
        Backend::Claude => "claude-sonnet-4-6[1m]".to_string(),
        Backend::Codex => "gpt-5.5".to_string(),
        Backend::Opencode => "opencode/gpt-5.6-sol".to_string(),
        Backend::Cursor => "cursor/auto".to_string(),
        Backend::Pi => "pi/sonnet".to_string(),
        Backend::Commandcode => "commandcode/default".to_string(),
        Backend::Grok => "grok/grok-4.5".to_string(),
        Backend::Kimi => "kimi/default".to_string(),
        Backend::Antigravity => "antigravity/auto".to_string(),
    }
}

pub(crate) fn execute_one_shot_text(
    app: &AppHandle,
    backend: Backend,
    prompt: &str,
    model: &str,
    working_dir: Option<&Path>,
) -> Result<String, String> {
    match backend {
        Backend::Opencode => {
            super::opencode::execute_one_shot_opencode(app, prompt, model, None, working_dir, None)
        }
        Backend::Cursor => super::cursor::execute_one_shot_cursor(app, prompt, model, working_dir),
        Backend::Grok => {
            super::grok::execute_one_shot_grok_text(app, prompt, model, working_dir, None)
        }
        Backend::Pi => super::pi::execute_one_shot_pi(app, prompt, model, working_dir, None),
        Backend::Commandcode => super::commandcode::execute_one_shot_commandcode(
            app,
            prompt,
            working_dir.and_then(|path| path.to_str()),
            Some("plan"),
            Some(model),
        ),
        Backend::Kimi => {
            let json = super::kimi::execute_one_shot_kimi(
                app,
                prompt,
                model,
                Some(KIMI_TEXT_SCHEMA),
                working_dir,
            )?;
            unwrap_text_object(&json)
        }
        Backend::Antigravity => {
            super::antigravity::execute_one_shot_antigravity(app, prompt, model, None, working_dir)
        }
        Backend::Claude | Backend::Codex => Err(format!(
            "execute_one_shot_text is not used for {backend:?} (detached stream path)"
        )),
    }
}

fn unwrap_text_object(json: &str) -> Result<String, String> {
    let value: serde_json::Value = serde_json::from_str(json)
        .map_err(|e| format!("Failed to parse one-shot text JSON: {e}"))?;
    if let Some(text) = value.get("text").and_then(|v| v.as_str()) {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if let Some(text) = value.as_str() {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    Err("One-shot response did not contain text".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unwrap_text_object_reads_text_field() {
        assert_eq!(
            unwrap_text_object(r#"{"text":"  hello  "}"#).unwrap(),
            "hello"
        );
    }

    #[test]
    fn fallback_models_cover_side_qa_backends() {
        assert_eq!(fallback_model(&Backend::Grok), "grok/grok-4.5");
        assert_eq!(fallback_model(&Backend::Opencode), "opencode/gpt-5.6-sol");
        assert_eq!(fallback_model(&Backend::Cursor), "cursor/auto");
    }
}
