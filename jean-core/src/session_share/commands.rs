use serde::Serialize;
use tauri::AppHandle;

use super::ingress::{detect_ingress, resolve_ingress, IngressKind};
use super::storage::{
    build_share, get_share_for_session, list_shares, put_share, revoke_session, ShareTtl,
    StoredShare,
};

/// camelCase command/API payload for the share dialog.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionShareInfo {
    pub token: String,
    pub session_id: String,
    pub session_name: String,
    pub url: String,
    pub created_at: u64,
    pub expires_at: Option<u64>,
    pub ttl: ShareTtl,
    pub ingress: IngressKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

pub async fn create_session_share(
    app: AppHandle,
    session_id: String,
    ttl: String,
    cloudflare_base_url: Option<String>,
) -> Result<SessionShareInfo, String> {
    let ttl = ShareTtl::parse(&ttl)?;
    let session_name = session_display_name(&app, &session_id)?;
    ensure_http_server(&app).await?;
    let ingress = resolve_ingress(&app, cloudflare_base_url).await;
    let stored = put_share(&app, build_share(&session_id, &session_name, ttl))?;
    Ok(to_info(
        &stored,
        &ingress.base_url,
        ingress.kind,
        ingress.warning,
    ))
}

pub async fn get_session_share(
    app: AppHandle,
    session_id: String,
) -> Result<Option<SessionShareInfo>, String> {
    let Some(stored) = get_share_for_session(&app, &session_id)? else {
        return Ok(None);
    };
    let ingress = detect_ingress(&app).await;
    Ok(Some(to_info(
        &stored,
        &ingress.base_url,
        ingress.kind,
        ingress.warning,
    )))
}

pub async fn revoke_session_share(app: AppHandle, session_id: String) -> Result<bool, String> {
    revoke_session(&app, &session_id)
}

pub async fn list_session_shares(app: AppHandle) -> Result<Vec<SessionShareInfo>, String> {
    let ingress = detect_ingress(&app).await;
    Ok(list_shares(&app)?
        .into_iter()
        .map(|share| {
            to_info(
                &share,
                &ingress.base_url,
                ingress.kind,
                ingress.warning.clone(),
            )
        })
        .collect())
}

pub async fn has_active_shares(app: AppHandle) -> bool {
    super::storage::has_live_shares(&app)
}

pub async fn restore_share_ingress(app: AppHandle) -> Result<(), String> {
    if !has_active_shares(app.clone()).await {
        return Ok(());
    }
    match crate::start_http_server(app.clone(), None).await {
        Ok(_) => {}
        Err(error) if error.contains("already running") => {}
        Err(error) => return Err(error),
    }
    super::ingress::ensure_funnel_if_possible(&app).await;
    Ok(())
}

async fn ensure_http_server(app: &AppHandle) -> Result<(), String> {
    match crate::start_http_server(app.clone(), None).await {
        Ok(_) => Ok(()),
        Err(error) if error.contains("already running") => Ok(()),
        Err(error) => Err(error),
    }
}

fn session_display_name(app: &AppHandle, session_id: &str) -> Result<String, String> {
    match crate::chat::storage::load_metadata(app, session_id)? {
        Some(meta) if !meta.name.trim().is_empty() => Ok(meta.name),
        Some(_) => Ok("Session".to_string()),
        None => Err(format!("Session not found: {session_id}")),
    }
}

fn to_info(
    share: &StoredShare,
    base_url: &str,
    ingress: IngressKind,
    warning: Option<String>,
) -> SessionShareInfo {
    SessionShareInfo {
        token: share.token.clone(),
        session_id: share.session_id.clone(),
        session_name: share.session_name.clone(),
        url: format!("{}/share/{}", base_url.trim_end_matches('/'), share.token),
        created_at: share.created_at,
        expires_at: share.expires_at,
        ttl: share.ttl,
        ingress,
        warning,
    }
}
