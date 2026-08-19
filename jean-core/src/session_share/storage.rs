use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::http_server::auth::{generate_token, validate_token};

/// How long a share stays valid.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ShareTtl {
    #[serde(rename = "1h")]
    OneHour,
    #[serde(rename = "24h")]
    OneDay,
    #[serde(rename = "7d")]
    SevenDays,
    #[serde(rename = "until_quit")]
    UntilQuit,
}

impl ShareTtl {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw {
            "1h" => Ok(Self::OneHour),
            "24h" => Ok(Self::OneDay),
            "7d" => Ok(Self::SevenDays),
            "until_quit" | "untilQuit" => Ok(Self::UntilQuit),
            other => Err(format!(
                "Invalid share TTL '{other}': expected 1h, 24h, 7d, or until_quit"
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::OneHour => "1h",
            Self::OneDay => "24h",
            Self::SevenDays => "7d",
            Self::UntilQuit => "until_quit",
        }
    }

    pub fn duration_secs(self) -> Option<u64> {
        match self {
            Self::OneHour => Some(60 * 60),
            Self::OneDay => Some(60 * 60 * 24),
            Self::SevenDays => Some(60 * 60 * 24 * 7),
            Self::UntilQuit => None,
        }
    }
}

/// One session share. Persisted fields stay snake_case (settings/data).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StoredShare {
    pub token: String,
    pub session_id: String,
    pub session_name: String,
    pub created_at: u64,
    pub expires_at: Option<u64>,
    pub ttl: ShareTtl,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ShareFile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloudflare_base_url: Option<String>,
    #[serde(default)]
    pub shares: HashMap<String, StoredShare>,
}

fn until_quit_shares() -> &'static Mutex<HashMap<String, StoredShare>> {
    static SHARES: OnceLock<Mutex<HashMap<String, StoredShare>>> = OnceLock::new();
    SHARES.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn is_token_shape(token: &str) -> bool {
    let len = token.len();
    (16..=128).contains(&len)
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn mint_token() -> String {
    generate_token()
}

pub fn tokens_match(provided: &str, expected: &str) -> bool {
    validate_token(provided, expected)
}

pub fn share_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data directory: {e}"))?;
    Ok(app_data_dir.join("session-shares.json"))
}

pub fn load_share_file(path: &Path) -> ShareFile {
    let Ok(raw) = fs::read_to_string(path) else {
        return ShareFile::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_share_file(path: &Path, file: &ShareFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create session-share dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(file)
        .map_err(|e| format!("Failed to serialize session shares: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write session shares: {e}"))
}

fn prune_expired(file: &mut ShareFile, now: u64) -> bool {
    let before = file.shares.len();
    file.shares
        .retain(|_, share| share.expires_at.is_none_or(|expires_at| expires_at > now));
    file.shares.len() != before
}

pub fn load_live_file(app: &AppHandle) -> Result<ShareFile, String> {
    let path = share_file_path(app)?;
    let mut file = load_share_file(&path);
    if prune_expired(&mut file, now_secs()) {
        let _ = save_share_file(&path, &file);
    }
    Ok(file)
}

pub fn with_share_file<T>(
    app: &AppHandle,
    f: impl FnOnce(&mut ShareFile) -> Result<T, String>,
) -> Result<T, String> {
    let path = share_file_path(app)?;
    let mut file = load_share_file(&path);
    let now = now_secs();
    let _ = prune_expired(&mut file, now);
    let result = f(&mut file)?;
    let _ = prune_expired(&mut file, now);
    save_share_file(&path, &file)?;
    Ok(result)
}

pub fn put_share(app: &AppHandle, share: StoredShare) -> Result<StoredShare, String> {
    if share.ttl == ShareTtl::UntilQuit {
        let mut guard = until_quit_shares()
            .lock()
            .map_err(|_| "Session share lock poisoned".to_string())?;
        // Timed file share for this session must go away — one share per session.
        let _ = with_share_file(app, |file| {
            file.shares.remove(&share.session_id);
            Ok(())
        });
        guard.insert(share.session_id.clone(), share.clone());
        return Ok(share);
    }

    {
        let mut guard = until_quit_shares()
            .lock()
            .map_err(|_| "Session share lock poisoned".to_string())?;
        guard.remove(&share.session_id);
    }

    with_share_file(app, |file| {
        file.shares.insert(share.session_id.clone(), share.clone());
        Ok(share.clone())
    })
}

pub fn get_share_for_session(
    app: &AppHandle,
    session_id: &str,
) -> Result<Option<StoredShare>, String> {
    if let Some(share) = until_quit_shares()
        .lock()
        .map_err(|_| "Session share lock poisoned".to_string())?
        .get(session_id)
        .cloned()
    {
        return Ok(Some(share));
    }

    let file = load_live_file(app)?;
    Ok(file.shares.get(session_id).cloned())
}

pub fn list_shares(app: &AppHandle) -> Result<Vec<StoredShare>, String> {
    let mut shares: Vec<StoredShare> = until_quit_shares()
        .lock()
        .map_err(|_| "Session share lock poisoned".to_string())?
        .values()
        .cloned()
        .collect();
    shares.extend(load_live_file(app)?.shares.into_values());
    Ok(shares)
}

pub fn has_live_shares(app: &AppHandle) -> bool {
    list_shares(app)
        .map(|shares| !shares.is_empty())
        .unwrap_or(false)
}

pub fn revoke_session(app: &AppHandle, session_id: &str) -> Result<bool, String> {
    let memory_removed = until_quit_shares()
        .lock()
        .map_err(|_| "Session share lock poisoned".to_string())?
        .remove(session_id)
        .is_some();
    let file_removed = with_share_file(app, |file| Ok(file.shares.remove(session_id).is_some()))?;
    Ok(memory_removed || file_removed)
}

pub fn lookup_by_token(app: &AppHandle, token: &str) -> Result<Option<StoredShare>, String> {
    if !is_token_shape(token) {
        return Ok(None);
    }

    let memory = until_quit_shares()
        .lock()
        .map_err(|_| "Session share lock poisoned".to_string())?;
    for share in memory.values() {
        if tokens_match(token, &share.token) {
            return Ok(Some(share.clone()));
        }
    }
    drop(memory);

    let file = load_live_file(app)?;
    Ok(file
        .shares
        .values()
        .find(|share| tokens_match(token, &share.token))
        .cloned())
}

pub fn cloudflare_base_url(app: &AppHandle) -> Option<String> {
    load_live_file(app)
        .ok()
        .and_then(|file| file.cloudflare_base_url)
        .and_then(|url| {
            let trimmed = url.trim().trim_end_matches('/').to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
}

pub fn set_cloudflare_base_url(app: &AppHandle, url: Option<String>) -> Result<(), String> {
    with_share_file(app, |file| {
        file.cloudflare_base_url = url.and_then(|value| {
            let trimmed = value.trim().trim_end_matches('/').to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        });
        Ok(())
    })
}

pub fn build_share(session_id: &str, session_name: &str, ttl: ShareTtl) -> StoredShare {
    let created_at = now_secs();
    StoredShare {
        token: mint_token(),
        session_id: session_id.to_string(),
        session_name: session_name.to_string(),
        created_at,
        expires_at: ttl
            .duration_secs()
            .map(|secs| created_at.saturating_add(secs)),
        ttl,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn ttl_parse_and_duration() {
        assert_eq!(ShareTtl::parse("24h").unwrap(), ShareTtl::OneDay);
        assert_eq!(ShareTtl::parse("untilQuit").unwrap(), ShareTtl::UntilQuit);
        assert!(
            ShareTtl::OneHour.duration_secs().unwrap() < ShareTtl::OneDay.duration_secs().unwrap()
        );
        assert!(ShareTtl::UntilQuit.duration_secs().is_none());
    }

    #[test]
    fn token_shape_rejects_junk() {
        assert!(!is_token_shape("short"));
        assert!(!is_token_shape("../etc/passwd"));
        assert!(is_token_shape(&"a".repeat(32)));
    }

    #[test]
    fn prune_expired_drops_old_shares() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("shares.json");
        let mut file = ShareFile::default();
        file.shares.insert(
            "old".into(),
            StoredShare {
                token: "a".repeat(32),
                session_id: "old".into(),
                session_name: "Old".into(),
                created_at: 1,
                expires_at: Some(2),
                ttl: ShareTtl::OneHour,
            },
        );
        file.shares.insert(
            "live".into(),
            StoredShare {
                token: "b".repeat(32),
                session_id: "live".into(),
                session_name: "Live".into(),
                created_at: 1,
                expires_at: Some(u64::MAX),
                ttl: ShareTtl::OneDay,
            },
        );
        assert!(prune_expired(&mut file, 10));
        assert!(file.shares.contains_key("live"));
        assert!(!file.shares.contains_key("old"));
        save_share_file(&path, &file).unwrap();
        let loaded = load_share_file(&path);
        assert_eq!(loaded.shares.len(), 1);
    }
}
