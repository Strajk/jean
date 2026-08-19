use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use tauri::AppHandle;

use super::filter::{filter_session_messages, SharedTranscript};
use super::page::{render_share_page, render_status_page};
use super::storage::{lookup_by_token, now_secs, StoredShare};

pub fn share_page_response(app: &AppHandle, token: &str) -> Response {
    match lookup_share(app, token) {
        Ok(share) => html_response(StatusCode::OK, render_share_page(&share.session_name)),
        Err(ShareLookup::Expired) => html_response(
            StatusCode::GONE,
            render_status_page("Share expired", "This transcript link is no longer valid."),
        ),
        Err(ShareLookup::NotFound) => html_response(
            StatusCode::NOT_FOUND,
            render_status_page("Share not found", "This link is invalid or was unshared."),
        ),
    }
}

pub fn share_transcript_response(app: &AppHandle, token: &str) -> Response {
    match build_transcript(app, token) {
        Ok(transcript) => {
            let mut response = Json(transcript).into_response();
            no_store(response.headers_mut());
            response
        }
        Err(ShareLookup::Expired) => json_error(StatusCode::GONE, "Share expired"),
        Err(ShareLookup::NotFound) => json_error(StatusCode::NOT_FOUND, "Share not found"),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ShareLookup {
    NotFound,
    Expired,
}

fn lookup_share(app: &AppHandle, token: &str) -> Result<StoredShare, ShareLookup> {
    let share = lookup_by_token(app, token)
        .ok()
        .flatten()
        .ok_or(ShareLookup::NotFound)?;
    if share
        .expires_at
        .is_some_and(|expires_at| expires_at <= now_secs())
    {
        return Err(ShareLookup::Expired);
    }
    Ok(share)
}

fn build_transcript(app: &AppHandle, token: &str) -> Result<SharedTranscript, ShareLookup> {
    let share = lookup_share(app, token)?;
    let messages =
        crate::chat::run_log::load_session_messages(app, &share.session_id).unwrap_or_default();
    let entries = filter_session_messages(&messages);
    let updated_at = entries
        .last()
        .map(|entry| entry.timestamp)
        .unwrap_or(share.created_at);

    Ok(SharedTranscript {
        session_name: share.session_name,
        updated_at,
        expires_at: share.expires_at,
        running: crate::chat::registry::is_process_running(&share.session_id),
        entries,
    })
}

fn html_response(status: StatusCode, body: String) -> Response {
    let mut response = (
        status,
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        body,
    )
        .into_response();
    no_store(response.headers_mut());
    response.headers_mut().insert(
        header::HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("no-referrer"),
    );
    response.headers_mut().insert(
        header::HeaderName::from_static("x-robots-tag"),
        HeaderValue::from_static("noindex, nofollow"),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

fn json_error(status: StatusCode, error: &str) -> Response {
    let mut response = (
        status,
        Json(serde_json::json!({ "ok": false, "error": error })),
    )
        .into_response();
    no_store(response.headers_mut());
    response
}

fn no_store(headers: &mut axum::http::HeaderMap) {
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
}
