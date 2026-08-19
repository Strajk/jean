use serde_json::Value;
use tauri::AppHandle;

use super::storage::{cloudflare_base_url, set_cloudflare_base_url};
use crate::http_server::server::{get_server_status, get_tailscale_status};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IngressKind {
    Funnel,
    Cloudflare,
    Local,
}

#[derive(Debug, Clone)]
pub struct Ingress {
    pub kind: IngressKind,
    pub base_url: String,
    pub warning: Option<String>,
}

/// Prefer an already-running Cloudflare tunnel. Funnel is optional and must
/// not block share creation — `tailscale funnel --bg` routinely hangs here.
pub async fn resolve_ingress(app: &AppHandle, cloudflare_override: Option<String>) -> Ingress {
    if let Some(url) = normalize_base_url(cloudflare_override.as_deref()) {
        let _ = set_cloudflare_base_url(app, Some(url.clone()));
    }

    let status = get_server_status(app.clone()).await;
    let local_base = local_base_url(&status);
    if let Some(cf) = cloudflare_base_for_port(app, status.port.unwrap_or(3456)) {
        return Ingress {
            kind: IngressKind::Cloudflare,
            base_url: cf,
            warning: None,
        };
    }

    match enable_funnel(status.port.unwrap_or(3456)).await {
        Ok(funnel_base) => Ingress {
            kind: IngressKind::Funnel,
            base_url: funnel_base,
            warning: None,
        },
        Err(funnel_error) => fallback_ingress(app, local_base, Some(funnel_error)),
    }
}

/// Read current pipe without enabling Funnel. Used by get/list.
pub async fn detect_ingress(app: &AppHandle) -> Ingress {
    let status = get_server_status(app.clone()).await;
    let local_base = local_base_url(&status);
    if let Some(cf) = cloudflare_base_for_port(app, status.port.unwrap_or(3456)) {
        return Ingress {
            kind: IngressKind::Cloudflare,
            base_url: cf,
            warning: None,
        };
    }
    match funnel_public_base().await {
        Ok(funnel_base) => Ingress {
            kind: IngressKind::Funnel,
            base_url: funnel_base,
            warning: None,
        },
        Err(_) => fallback_ingress(app, local_base, None),
    }
}

fn cloudflare_base_for_port(app: &AppHandle, port: u16) -> Option<String> {
    if let Some(detected) = super::cloudflare::detect_cloudflare_base_url(port) {
        let _ = set_cloudflare_base_url(app, Some(detected.clone()));
        return Some(detected);
    }
    cloudflare_base_url(app)
}

fn fallback_ingress(app: &AppHandle, local_base: String, funnel_error: Option<String>) -> Ingress {
    if let Some(cf) = cloudflare_base_url(app) {
        Ingress {
            kind: IngressKind::Cloudflare,
            base_url: cf,
            warning: funnel_error.map(|error| {
                format!("Tailscale Funnel failed ({error}). Using the Cloudflare hostname.")
            }),
        }
    } else {
        Ingress {
            kind: IngressKind::Local,
            base_url: local_base,
            warning: Some(match funnel_error {
                Some(error) => format!(
                    "Tailscale Funnel failed ({error}). Paste a Cloudflare tunnel hostname to get a public link."
                ),
                None => {
                    "No public ingress. Paste a Cloudflare tunnel hostname, or share again to retry Funnel."
                        .to_string()
                }
            }),
        }
    }
}

fn local_base_url(status: &crate::http_server::server::ServerStatus) -> String {
    status
        .url
        .clone()
        .unwrap_or_else(|| "http://127.0.0.1:3456".to_string())
        .trim_end_matches('/')
        .to_string()
}

/// Re-assert public ingress after a restart when timed shares are still live.
pub async fn ensure_funnel_if_possible(app: &AppHandle) {
    let status = get_server_status(app.clone()).await;
    if !status.running {
        return;
    }
    if cloudflare_base_for_port(app, status.port.unwrap_or(3456)).is_some() {
        return;
    }
    let _ = enable_funnel(status.port.unwrap_or(3456)).await;
}

async fn enable_funnel(port: u16) -> Result<String, String> {
    let output = run_tailscale(&["funnel", "--bg", "--yes", &port.to_string()], 3).await?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = first_useful_line(&stderr).or_else(|| first_useful_line(&stdout));
        return Err(detail.unwrap_or_else(|| "funnel command failed".to_string()));
    }

    if let Some(url) = extract_https_url(&String::from_utf8_lossy(&output.stdout)) {
        return Ok(url);
    }

    if let Ok(base) = funnel_public_base().await {
        return Ok(base);
    }

    // Funnel command succeeded; MagicDNS hostname is now public.
    let ts = get_tailscale_status().await;
    match ts.hostname {
        Some(host) if ts.running && !host.is_empty() => {
            Ok(format!("https://{}", host.trim_end_matches('.')))
        }
        _ => Err("Funnel enabled but no public hostname was returned".to_string()),
    }
}

async fn funnel_public_base() -> Result<String, String> {
    let output = run_tailscale(&["funnel", "status", "--json"], 2).await?;
    if !output.status.success() {
        return Err("funnel status failed".to_string());
    }
    let value: Value =
        serde_json::from_slice(&output.stdout).map_err(|e| format!("funnel status json: {e}"))?;
    funnel_base_from_status(&value).ok_or_else(|| "Funnel is not enabled".to_string())
}

pub fn funnel_base_from_status(value: &Value) -> Option<String> {
    if let Some(url) = value.get("URL").and_then(Value::as_str) {
        return normalize_base_url(Some(url));
    }

    let allow = value.get("AllowFunnel").and_then(Value::as_object);
    if let Some(map) = allow {
        for (key, allowed) in map {
            if allowed.as_bool() == Some(true) {
                if let Some(host) = key.split(':').next() {
                    if host.contains('.') {
                        return Some(format!("https://{host}"));
                    }
                }
            }
        }
        return None;
    }

    None
}

fn extract_https_url(text: &str) -> Option<String> {
    for token in text.split_whitespace() {
        if let Some(url) = token
            .trim_matches(|c| c == '(' || c == ')' || c == ',' || c == '.')
            .strip_prefix("https://")
        {
            let host = url.split('/').next().unwrap_or(url);
            if host.contains('.') {
                return Some(format!("https://{host}"));
            }
        }
    }
    None
}

fn first_useful_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(240).collect())
}

fn normalize_base_url(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.is_empty() {
        return None;
    }
    let with_scheme = if value.starts_with("http://") || value.starts_with("https://") {
        value.to_string()
    } else {
        format!("https://{value}")
    };
    Some(with_scheme.trim_end_matches('/').to_string())
}

async fn run_tailscale(args: &[&str], timeout_secs: u64) -> Result<std::process::Output, String> {
    let owned: Vec<String> = args.iter().map(|s| (*s).to_string()).collect();
    let result = tokio::time::timeout(
        std::time::Duration::from_secs(timeout_secs),
        tokio::task::spawn_blocking(move || {
            crate::platform::silent_command("tailscale")
                .args(&owned)
                .output()
        }),
    )
    .await
    .map_err(|_| "tailscale timed out".to_string())?
    .map_err(|e| format!("tailscale join error: {e}"))?
    .map_err(|e| format!("failed to run tailscale: {e}"))?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_allow_funnel_hostname() {
        let value = json!({
            "AllowFunnel": {
                "macbook-pro-m5.anaconda-beaver.ts.net:443": true
            }
        });
        assert_eq!(
            funnel_base_from_status(&value).as_deref(),
            Some("https://macbook-pro-m5.anaconda-beaver.ts.net")
        );
    }

    #[test]
    fn serve_without_allow_funnel_is_not_public() {
        let value = json!({
            "Web": {
                "mealie.auto-generated.ts.net:443": {
                    "Handlers": { "/": { "Proxy": "http://127.0.0.1:3456" } }
                }
            }
        });
        assert_eq!(funnel_base_from_status(&value), None);
    }

    #[test]
    fn extracts_https_from_cli_text() {
        let text = "Available on the internet:\nhttps://amelie-workstation.pango-lin.ts.net\n|-- / proxy http://127.0.0.1:3000";
        assert_eq!(
            extract_https_url(text).as_deref(),
            Some("https://amelie-workstation.pango-lin.ts.net")
        );
    }

    #[test]
    fn normalizes_bare_cloudflare_host() {
        assert_eq!(
            normalize_base_url(Some("jean.example.com/")),
            Some("https://jean.example.com".into())
        );
    }
}
