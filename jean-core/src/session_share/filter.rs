use serde::Serialize;
use serde_json::Value;

use crate::chat::types::{ChatMessage, MessageRole};

/// One tool breadcrumb shown to a colleague — name + primary target, no payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedTool {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
}

/// A filtered transcript entry. Thinking, images, and tool payloads are gone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub text: String,
    pub timestamp: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tools: Vec<SharedTool>,
}

/// Public transcript payload. camelCase — this is API data, not persisted settings.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedTranscript {
    pub session_name: String,
    pub updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<u64>,
    pub running: bool,
    pub entries: Vec<SharedEntry>,
}

/// Strip thinking/images/tool payloads and keep user + assistant text plus breadcrumbs.
pub fn filter_session_messages(messages: &[ChatMessage]) -> Vec<SharedEntry> {
    let mut entries = Vec::new();

    for message in messages {
        let text = match message.role {
            MessageRole::User => strip_images(&message.content),
            MessageRole::Assistant => assistant_text(message),
        };
        let tools = match message.role {
            MessageRole::Assistant => filter_tools(&message.tool_calls),
            MessageRole::User => Vec::new(),
        };

        if text.is_empty() && tools.is_empty() {
            continue;
        }

        entries.push(SharedEntry {
            id: message.id.clone(),
            kind: match message.role {
                MessageRole::User => "user",
                MessageRole::Assistant => "assistant",
            },
            text,
            timestamp: message.timestamp,
            tools,
        });
    }

    entries
}

fn assistant_text(message: &ChatMessage) -> String {
    let from_blocks: String = message
        .content_blocks
        .iter()
        .filter_map(|block| match block {
            crate::chat::types::ContentBlock::Text { text } => Some(text.as_str()),
            crate::chat::types::ContentBlock::UserInput { text } => Some(text.as_str()),
            crate::chat::types::ContentBlock::Thinking { .. }
            | crate::chat::types::ContentBlock::ToolUse { .. } => None,
        })
        .collect::<Vec<_>>()
        .join("\n\n");

    let text = if from_blocks.trim().is_empty() {
        message.content.trim()
    } else {
        from_blocks.trim()
    };

    text.to_string()
}

fn filter_tools(calls: &[crate::chat::types::ToolCall]) -> Vec<SharedTool> {
    calls
        .iter()
        .filter(|call| !call.name.trim().is_empty())
        .map(|call| SharedTool {
            name: display_tool_name(&call.name),
            target: tool_target(&call.name, &call.input),
        })
        .collect()
}

fn display_tool_name(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return "Tool".to_string();
    }
    // Keep the backend's given name; colleagues recognize Read/Edit/Bash.
    trimmed.to_string()
}

fn tool_target(name: &str, input: &Value) -> Option<String> {
    let lowered = name.to_ascii_lowercase();

    match lowered.as_str() {
        "bash" | "shell" | "command" | "bash_tool" => {
            first_string(input, &["command", "cmd", "script"]).map(|cmd| first_line_truncated(&cmd))
        }
        "grep" | "search" | "rg" => {
            let pattern = first_string(input, &["pattern", "query", "search"]);
            let path = first_string(input, &["path", "glob"]);
            match (pattern, path) {
                (Some(pattern), Some(path)) => {
                    Some(format!("{pattern} in {}", shorten_path(&path)))
                }
                (Some(pattern), None) => Some(truncate(&pattern, 80)),
                _ => None,
            }
        }
        "glob" => first_string(input, &["pattern", "glob_pattern", "globPattern"]),
        "webfetch" | "web_fetch" | "fetch" | "web_fetch_tool" => {
            first_string(input, &["url", "href"]).map(|url| host_or_url(&url))
        }
        "websearch" | "web_search" | "search_web" => {
            first_string(input, &["query", "search_term", "q"]).map(|q| truncate(&q, 80))
        }
        "task" | "todowrite" | "todo_write" | "todoread" => {
            first_string(input, &["description", "prompt", "content"]).map(|s| truncate(&s, 80))
        }
        _ => first_string(
            input,
            &[
                "path",
                "file_path",
                "filePath",
                "target_file",
                "targetFile",
                "file",
            ],
        )
        .map(|path| shorten_path(&path))
        .or_else(|| {
            first_string(
                input,
                &["command", "query", "url", "pattern", "description"],
            )
            .map(|s| truncate(&s, 80))
        }),
    }
}

fn first_string(input: &Value, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(value) = input.get(*key) {
            if let Some(text) = value.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                return Some(text.to_string());
            }
        }
    }
    None
}

fn shorten_path(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    let parts: Vec<&str> = normalized
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    if parts.len() <= 3 {
        return normalized;
    }
    format!("…/{}", parts[parts.len() - 3..].join("/"))
}

fn first_line_truncated(command: &str) -> String {
    let line = command.lines().next().unwrap_or(command).trim();
    truncate(line, 80)
}

fn truncate(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max {
        return trimmed.to_string();
    }
    let shortened: String = trimmed.chars().take(max.saturating_sub(1)).collect();
    format!("{shortened}…")
}

fn host_or_url(raw: &str) -> String {
    let rest = raw.split("://").nth(1).unwrap_or(raw);
    let hostport = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    let host = hostport
        .rsplit('@')
        .next()
        .unwrap_or(hostport)
        .trim()
        .trim_matches(|c| c == '[' || c == ']');
    if host.is_empty() {
        truncate(raw, 80)
    } else {
        host.to_string()
    }
}

/// Drop markdown image embeds — colleagues do not get pasted screenshots.
fn strip_images(text: &str) -> String {
    let without_markdown = IMAGE_MARKDOWN.replace_all(text, "");
    without_markdown
        .lines()
        .map(str::trim_end)
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

static IMAGE_MARKDOWN: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(r"!\[(?:[^\]]*)\]\([^)]+\)").expect("image markdown regex")
});

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chat::types::{ContentBlock, ToolCall};
    use serde_json::json;

    fn msg(role: MessageRole, content: &str, tools: Vec<ToolCall>) -> ChatMessage {
        ChatMessage {
            id: "m1".into(),
            session_id: "s1".into(),
            role,
            content: content.into(),
            timestamp: 1,
            tool_calls: tools,
            ..ChatMessage::default()
        }
    }

    fn tool(name: &str, input: Value) -> ToolCall {
        ToolCall {
            id: "t1".into(),
            name: name.into(),
            input,
            output: Some("SECRET STDOUT".into()),
            parent_tool_use_id: None,
        }
    }

    #[test]
    fn drops_empty_and_thinking_only_messages() {
        let mut thinking = msg(MessageRole::Assistant, "", vec![]);
        thinking.content_blocks = vec![ContentBlock::Thinking {
            thinking: "secret chain of thought".into(),
        }];
        let entries = filter_session_messages(&[thinking]);
        assert!(entries.is_empty());
    }

    #[test]
    fn keeps_user_and_assistant_text_without_tool_payloads() {
        let user = msg(
            MessageRole::User,
            "Look at this ![shot](file:///tmp/a.png) please",
            vec![],
        );
        let assistant = msg(
            MessageRole::Assistant,
            "I fixed the parser",
            vec![tool(
                "Read",
                json!({ "path": "/Users/me/dev/coollabsio--jean/src/foo.ts" }),
            )],
        );
        // Output must never leak.
        assert_eq!(
            assistant.tool_calls[0].output.as_deref(),
            Some("SECRET STDOUT")
        );

        let entries = filter_session_messages(&[user, assistant]);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].kind, "user");
        assert_eq!(entries[0].text, "Look at this  please");
        assert!(entries[0].tools.is_empty());
        assert_eq!(entries[1].kind, "assistant");
        assert_eq!(entries[1].text, "I fixed the parser");
        assert_eq!(entries[1].tools[0].name, "Read");
        assert_eq!(
            entries[1].tools[0].target.as_deref(),
            Some("…/coollabsio--jean/src/foo.ts")
        );
    }

    #[test]
    fn prefers_text_blocks_over_thinking() {
        let mut assistant = msg(MessageRole::Assistant, "fallback", vec![]);
        assistant.content_blocks = vec![
            ContentBlock::Thinking {
                thinking: "nope".into(),
            },
            ContentBlock::Text {
                text: "Visible answer".into(),
            },
        ];
        let entries = filter_session_messages(&[assistant]);
        assert_eq!(entries[0].text, "Visible answer");
    }

    #[test]
    fn bash_breadcrumb_is_first_line_only() {
        let assistant = msg(
            MessageRole::Assistant,
            "",
            vec![tool(
                "Bash",
                json!({ "command": "rg dispatch_command\ncat ~/.secrets" }),
            )],
        );
        let entries = filter_session_messages(&[assistant]);
        assert_eq!(
            entries[0].tools[0].target.as_deref(),
            Some("rg dispatch_command")
        );
        assert!(!format!("{:?}", entries).contains(".secrets"));
    }

    #[test]
    fn webfetch_breadcrumb_is_host_only() {
        let assistant = msg(
            MessageRole::Assistant,
            "checked docs",
            vec![tool(
                "WebFetch",
                json!({ "url": "https://docs.example.com/secret/path?token=abc" }),
            )],
        );
        let entries = filter_session_messages(&[assistant]);
        assert_eq!(
            entries[0].tools[0].target.as_deref(),
            Some("docs.example.com")
        );
    }

    #[test]
    fn grep_includes_pattern_and_path() {
        let target = tool_target(
            "Grep",
            &json!({ "pattern": "dispatch_command", "path": "jean-core/src" }),
        );
        assert_eq!(target.as_deref(), Some("dispatch_command in jean-core/src"));
    }
}
