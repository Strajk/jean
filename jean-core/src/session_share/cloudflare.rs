use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

/// Hostnames in ~/.cloudflared/config.yml that already proxy this Jean port.
pub fn detect_cloudflare_base_url(jean_port: u16) -> Option<String> {
    let path = cloudflared_config_path()?;
    let raw = fs::read_to_string(path).ok()?;
    pick_jean_hostname(&raw, jean_port)
}

pub fn cloudflared_config_path() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    let path = home.join(".cloudflared").join("config.yml");
    path.is_file().then_some(path)
}

#[derive(Debug, Deserialize)]
struct CloudflaredConfig {
    #[serde(default)]
    ingress: Vec<CloudflaredIngress>,
}

#[derive(Debug, Deserialize)]
struct CloudflaredIngress {
    hostname: Option<String>,
    service: Option<String>,
}

pub fn pick_jean_hostname(yaml: &str, jean_port: u16) -> Option<String> {
    let config: CloudflaredConfig = serde_yaml::from_str(yaml).ok()?;
    let mut matches: Vec<String> = config
        .ingress
        .into_iter()
        .filter_map(|rule| {
            let hostname = rule.hostname?.trim().to_string();
            let service = rule.service.unwrap_or_default();
            service_targets_port(&service, jean_port).then_some(hostname)
        })
        .filter(|host| !host.is_empty())
        .collect();

    if matches.is_empty() {
        return None;
    }

    matches.sort_by_key(|host| {
        let lower = host.to_ascii_lowercase();
        // Prefer share.* — jean.* was NXDOMAIN-cached by some ISPs
        // right after we created the record.
        if lower.starts_with("share.") {
            0
        } else if lower.starts_with("jean.") || lower.contains("jean-share") {
            1
        } else if lower.contains("jean") {
            2
        } else {
            3
        }
    });

    Some(format!("https://{}", matches[0].trim_end_matches('/')))
}

fn service_targets_port(service: &str, port: u16) -> bool {
    let service = service.trim().to_ascii_lowercase();
    let port = format!(":{port}");
    const HOSTS: &[&str] = &[
        "http://127.0.0.1",
        "http://localhost",
        "http://[::1]",
        "https://127.0.0.1",
        "https://localhost",
    ];
    HOSTS.iter().any(|host| {
        service == format!("{host}{port}") || service.starts_with(&format!("{host}{port}/"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"
tunnel: magi-tunnel
ingress:
  - hostname: magi.strajk.me
    service: http://localhost:3742
  - hostname: jean.strajk.me
    service: http://127.0.0.1:3458
  - hostname: extra.strajk.me
    service: http://127.0.0.1:3458
  - service: http_status:404
"#;

    #[test]
    fn prefers_jean_hostname_on_matching_port() {
        assert_eq!(
            pick_jean_hostname(SAMPLE, 3458).as_deref(),
            Some("https://jean.strajk.me")
        );
    }

    #[test]
    fn prefers_share_hostname_over_jean() {
        let yaml = r#"
ingress:
  - hostname: jean.strajk.me
    service: http://127.0.0.1:3458
  - hostname: share.strajk.me
    service: http://127.0.0.1:3458
"#;
        assert_eq!(
            pick_jean_hostname(yaml, 3458).as_deref(),
            Some("https://share.strajk.me")
        );
    }

    #[test]
    fn ignores_other_ports() {
        assert_eq!(pick_jean_hostname(SAMPLE, 3456), None);
    }
}
