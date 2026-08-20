use super::types::SessionMetadata;

const DEFAULT_CRON_NAME_PREFIX: &str = "Cron: ";
const CRON_PROMPT_MARKER: &str = "Jean project cron `";

/// Infer a project-cron id from session metadata that predates `cron_id`.
///
/// The trigger prompt is the source of truth (custom titles exist). The
/// default `Cron: {id}` session name is a fallback only when `source` is
/// already `"cron"`.
pub fn infer_cron_id(
    source: Option<&str>,
    name: &str,
    first_user_message: Option<&str>,
) -> Option<String> {
    match source {
        None | Some("cron") => {}
        Some(_) => return None,
    }

    if let Some(message) = first_user_message {
        if let Some(id) = cron_id_from_prompt(message) {
            return Some(id);
        }
    }

    if source == Some("cron") {
        return cron_id_from_name(name);
    }
    None
}

pub fn cron_id_from_prompt(message: &str) -> Option<String> {
    let start = message.find(CRON_PROMPT_MARKER)? + CRON_PROMPT_MARKER.len();
    let rest = message.get(start..)?;
    let end = rest.find('`')?;
    let id = rest[..end].trim();
    if id.is_empty() {
        None
    } else {
        Some(id.to_string())
    }
}

pub fn cron_id_from_name(name: &str) -> Option<String> {
    let id = name.trim().strip_prefix(DEFAULT_CRON_NAME_PREFIX)?.trim();
    if id.is_empty() {
        None
    } else {
        Some(id.to_string())
    }
}

/// Fill `cron_id` (and `source`, when the prompt proves it) on older sessions.
/// Returns true when the metadata was changed and should be persisted.
pub fn backfill_cron_metadata(metadata: &mut SessionMetadata) -> bool {
    if metadata
        .cron_id
        .as_deref()
        .is_some_and(|id| !id.trim().is_empty())
    {
        return false;
    }

    let first_prompt = metadata.runs.first().map(|run| run.user_message.as_str());
    let Some(id) = infer_cron_id(metadata.source.as_deref(), &metadata.name, first_prompt) else {
        return false;
    };

    metadata.cron_id = Some(id);
    if metadata.source.as_deref() != Some("cron") {
        metadata.source = Some("cron".to_string());
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chat::types::SessionMetadata;

    fn metadata_with(source: Option<&str>, name: &str, prompt: Option<&str>) -> SessionMetadata {
        let mut metadata =
            SessionMetadata::new("s1".to_string(), "w1".to_string(), name.to_string(), 0);
        metadata.source = source.map(str::to_string);
        if let Some(prompt) = prompt {
            metadata.runs = vec![serde_json::from_value(serde_json::json!({
                "run_id": "r1",
                "user_message_id": "m1",
                "user_message": prompt,
                "started_at": 0,
                "status": "completed",
            }))
            .unwrap()];
        }
        metadata
    }

    #[test]
    fn prompt_wins_over_custom_title() {
        assert_eq!(
            infer_cron_id(
                Some("cron"),
                "Daily digest",
                Some("This prompt was triggered by Jean project cron `daily`.")
            )
            .as_deref(),
            Some("daily")
        );
    }

    #[test]
    fn prompt_accepts_defined_in_suffix() {
        assert_eq!(
            cron_id_from_prompt(
                "This prompt was triggered by Jean project cron `jean-whatsnew` (defined in `.agents/crons.yaml:12`)."
            )
            .as_deref(),
            Some("jean-whatsnew")
        );
    }

    #[test]
    fn name_fallback_only_for_cron_source() {
        assert_eq!(
            infer_cron_id(Some("cron"), "Cron: weekly", None).as_deref(),
            Some("weekly")
        );
        assert_eq!(infer_cron_id(None, "Cron: weekly", None), None);
        assert_eq!(
            infer_cron_id(Some("nightshift"), "Cron: weekly", None),
            None
        );
    }

    #[test]
    fn backfill_sets_cron_id_and_source_from_prompt() {
        let mut metadata = metadata_with(
            None,
            "Daily digest",
            Some("This prompt was triggered by Jean project cron `daily`."),
        );
        assert!(backfill_cron_metadata(&mut metadata));
        assert_eq!(metadata.cron_id.as_deref(), Some("daily"));
        assert_eq!(metadata.source.as_deref(), Some("cron"));
        assert!(!backfill_cron_metadata(&mut metadata));
    }

    #[test]
    fn backfill_uses_default_name_when_prompt_is_missing() {
        let mut metadata = metadata_with(Some("cron"), "Cron: weekly", None);
        assert!(backfill_cron_metadata(&mut metadata));
        assert_eq!(metadata.cron_id.as_deref(), Some("weekly"));
    }

    #[test]
    fn backfill_skips_unrelated_sessions() {
        let mut metadata = metadata_with(None, "Session 1", Some("hello"));
        assert!(!backfill_cron_metadata(&mut metadata));
        assert_eq!(metadata.cron_id, None);
    }
}
