//! Shared blocking one-shot text dispatch for read-only side features
//! (highlight threads, display-only message rewrite). Magic-prompt JSON callers
//! keep their own schema wrappers.

use std::io::Write;
use std::path::Path;
use std::process::Stdio;

use tauri::AppHandle;

use crate::claude_cli::resolve_cli_binary;

use super::types::Backend;

const KIMI_TEXT_SCHEMA: &str = r#"{"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}"#;

/// Models pinned for Ask-about-this / message rewrite. Claude and Codex stay
/// on these even if the main chat is on Opus / a heavier Codex model.
const CLAUDE_SIDE_QA_MODEL: &str = "claude-sonnet-4-6[1m]";
const CODEX_SIDE_QA_MODEL: &str = "gpt-5.5";

/// Same model table Ask-about-this uses: pinned Sonnet / GPT-5.5, otherwise
/// the backend's selected model or a cheap fallback.
pub(crate) fn pinned_side_qa_model(
    backend: &Backend,
    preferences: Option<&crate::AppPreferences>,
) -> String {
    match backend {
        Backend::Claude => CLAUDE_SIDE_QA_MODEL.to_string(),
        Backend::Codex => CODEX_SIDE_QA_MODEL.to_string(),
        other => preferences
            .and_then(|prefs| default_model_for_backend(other, prefs))
            .unwrap_or_else(|| fallback_model(other)),
    }
}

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
        Backend::Claude => execute_one_shot_claude_text(app, prompt, model),
        Backend::Codex => {
            let json = super::codex::execute_one_shot_codex(
                app,
                prompt,
                model,
                KIMI_TEXT_SCHEMA,
                working_dir,
                None,
            )?;
            unwrap_text_object(&json)
        }
    }
}

fn execute_one_shot_claude_text(
    app: &AppHandle,
    prompt: &str,
    model: &str,
) -> Result<String, String> {
    let cli_path = resolve_cli_binary(app);
    if !cli_path.exists() {
        return Err("Claude CLI not installed".to_string());
    }

    let mut cmd = crate::platform::silent_command(&cli_path);
    super::claude::apply_custom_profile_settings(&mut cmd, None);
    cmd.args([
        "--print",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--model",
        model,
        "--no-session-persistence",
        "--allowed-tools",
        "",
        "--permission-mode",
        "plan",
        "--max-turns",
        "2",
    ]);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn Claude CLI: {e}"))?;

    {
        let stdin = child.stdin.as_mut().ok_or("Failed to open stdin")?;
        let input_message = serde_json::json!({
            "type": "user",
            "message": { "role": "user", "content": prompt },
        });
        writeln!(stdin, "{input_message}").map_err(|e| format!("Failed to write to stdin: {e}"))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("Failed to wait for Claude CLI: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!(
            "Claude CLI failed (exit code {:?}): stderr={}, stdout={}",
            output.status.code(),
            stderr.trim(),
            stdout.trim()
        ));
    }

    extract_plain_text_from_stream_json(&String::from_utf8_lossy(&output.stdout))
}

fn extract_plain_text_from_stream_json(output: &str) -> Result<String, String> {
    let mut text_content = String::new();

    for line in output.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let parsed: serde_json::Value = match serde_json::from_str(line) {
            Ok(value) => value,
            Err(_) => continue,
        };

        if parsed.get("type").and_then(|value| value.as_str()) == Some("assistant") {
            if let Some(content) = parsed
                .get("message")
                .and_then(|message| message.get("content"))
                .and_then(|content| content.as_array())
            {
                for block in content {
                    if block.get("type").and_then(|value| value.as_str()) == Some("text") {
                        if let Some(text) = block.get("text").and_then(|value| value.as_str()) {
                            text_content.push_str(text);
                        }
                    }
                }
            }
        }

        if parsed.get("type").and_then(|value| value.as_str()) == Some("result") {
            if let Some(result) = parsed.get("result").and_then(|value| value.as_str()) {
                if text_content.is_empty() {
                    text_content = result.to_string();
                }
            }
        }
    }

    let trimmed = text_content.trim();
    if trimmed.is_empty() {
        return Err("Empty response from Claude CLI".to_string());
    }
    Ok(trimmed.to_string())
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

    #[test]
    fn pinned_side_qa_models_match_ask_about_this() {
        assert_eq!(
            pinned_side_qa_model(&Backend::Claude, None),
            "claude-sonnet-4-6[1m]"
        );
        assert_eq!(pinned_side_qa_model(&Backend::Codex, None), "gpt-5.5");
        assert_eq!(pinned_side_qa_model(&Backend::Grok, None), "grok/grok-4.5");
    }

    #[test]
    fn extract_plain_text_reads_assistant_text_blocks() {
        let stream = r#"
{"type":"assistant","message":{"content":[{"type":"text","text":"Hello "},{"type":"text","text":"world"}]}}
{"type":"result","result":"ignored when text exists"}
"#;
        assert_eq!(
            extract_plain_text_from_stream_json(stream).unwrap(),
            "Hello world"
        );
    }
}
