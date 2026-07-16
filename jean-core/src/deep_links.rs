//! [strajk-fork] Deep links (`jean:///` URL scheme) — data-resolution half.
//!
//! See `.strajk/customizations/xx-deep-links.md` for intent. The native URL-scheme
//! registration + buffering lives in the Tauri shell (`src-tauri/src/deep_links.rs`);
//! this half resolves a session id / project+worktree to concrete locations and is
//! reachable through the normal `dispatch_command` path (works in native and web).

use serde::Serialize;
use tauri::AppHandle;

/// Where a session lives: which worktree + project own it. Returned to the
/// frontend so `jean:///show?session=<id>` can navigate to it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLocation {
    pub session_id: String,
    pub worktree_id: String,
    pub worktree_path: String,
    pub project_id: String,
    pub project_name: String,
}

/// Resolve a Jean session ID to its owning worktree + project. Reads the
/// session's metadata (which records its `worktree_id`) then looks up the
/// worktree/project rows. `camelCase` output matches the frontend convention
/// for command data (Pattern B in CLAUDE.md).
pub async fn resolve_session_location(
    app: AppHandle,
    session_id: String,
) -> Result<SessionLocation, String> {
    log::trace!("Resolving deep-link session location for {session_id}");
    let meta = crate::chat::storage::load_metadata(&app, &session_id)?
        .ok_or_else(|| format!("Session not found: {session_id}"))?;
    let data = crate::projects::storage::load_projects_data(&app)?;
    let worktree = data
        .find_worktree(&meta.worktree_id)
        .ok_or_else(|| format!("Worktree not found for session: {session_id}"))?;
    let project = data
        .find_project(&worktree.project_id)
        .ok_or_else(|| format!("Project not found for session: {session_id}"))?;
    Ok(SessionLocation {
        session_id,
        worktree_id: worktree.id.clone(),
        worktree_path: worktree.path.clone(),
        project_id: project.id.clone(),
        project_name: project.name.clone(),
    })
}

/// Resolved target for a `jean:///add` deep link: the concrete worktree in a
/// concrete project to create the new session in.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeepLinkTarget {
    pub project_id: String,
    pub project_name: String,
    pub worktree_id: String,
    pub worktree_path: String,
}

/// Resolve a `jean:///add` target from a project name/ID and optional worktree
/// name/ID. Project matches by ID first (exact), else by name
/// (case-insensitive), skipping folder rows which aren't real projects. Worktree
/// matches by ID, then name, else falls back to the project's base session (or
/// any worktree if no base exists) so a bare `?project=<name>` still lands
/// somewhere sensible.
pub async fn resolve_deep_link_target(
    app: AppHandle,
    project: Option<String>,
    project_id: Option<String>,
    worktree: Option<String>,
    worktree_id: Option<String>,
) -> Result<DeepLinkTarget, String> {
    log::trace!("Resolving deep-link target project={project:?} project_id={project_id:?} worktree_id={worktree_id:?}");
    let data = crate::projects::storage::load_projects_data(&app)?;

    // A worktree id is globally unique, so resolve straight from it and derive
    // the project — this lets `?worktreeId=<id>` work without a project param
    // (used by the worktree "show" deep link).
    if let Some(id) = worktree_id.as_deref().filter(|s| !s.is_empty()) {
        let wt = data
            .find_worktree(id)
            .ok_or_else(|| format!("Worktree not found by id: {id}"))?;
        let proj = data
            .find_project(&wt.project_id)
            .ok_or_else(|| format!("Project not found for worktree: {id}"))?;
        return Ok(DeepLinkTarget {
            project_id: proj.id.clone(),
            project_name: proj.name.clone(),
            worktree_id: wt.id.clone(),
            worktree_path: wt.path.clone(),
        });
    }

    let proj = if let Some(id) = project_id.as_deref().filter(|s| !s.is_empty()) {
        data.find_project(id)
            .filter(|p| !p.is_folder)
            .ok_or_else(|| format!("Project not found by id: {id}"))?
    } else if let Some(name) = project.as_deref().filter(|s| !s.is_empty()) {
        data.projects
            .iter()
            .find(|p| !p.is_folder && p.name.eq_ignore_ascii_case(name))
            .ok_or_else(|| format!("Project not found by name: {name}"))?
    } else {
        return Err("Deep link 'add' requires a project or projectId".to_string());
    };

    // worktree_id was already handled above (returns early); here we only match
    // by name, else fall back to the project's base session.
    let wt = if let Some(name) = worktree.as_deref().filter(|s| !s.is_empty()) {
        data.worktrees_for_project(&proj.id)
            .into_iter()
            .find(|w| w.name.eq_ignore_ascii_case(name))
            .ok_or_else(|| format!("Worktree not found by name: {name}"))?
    } else {
        data.find_base_session(&proj.id)
            .or_else(|| data.worktrees_for_project(&proj.id).into_iter().next())
            .ok_or_else(|| format!("No worktree available for project: {}", proj.name))?
    };

    Ok(DeepLinkTarget {
        project_id: proj.id.clone(),
        project_name: proj.name.clone(),
        worktree_id: wt.id.clone(),
        worktree_path: wt.path.clone(),
    })
}
