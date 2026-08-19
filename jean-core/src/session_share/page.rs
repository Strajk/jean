/// Standalone colleague page. No Jean chrome, no composer. Polls the JSON endpoint.
pub fn render_share_page(session_name: &str) -> String {
    let title = html_escape(session_name);
    format!(
        r##"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
  <title>{title} · Jean transcript</title>
  <style>
    :root {{
      color-scheme: dark;
      --bg: #14120f;
      --fg: #f4efe6;
      --muted: #9a9286;
      --user: #2a2620;
      --assistant: transparent;
      --chip: #2f2a24;
      --line: #2c2823;
      --accent: #e8b86d;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font: 15px/1.55 ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--fg);
    }}
    main {{
      max-width: 44rem;
      margin: 0 auto;
      padding: 2rem 1.25rem 4rem;
    }}
    header {{
      border-bottom: 1px solid var(--line);
      padding-bottom: 1rem;
      margin-bottom: 1.5rem;
    }}
    h1 {{
      font-size: 1.15rem;
      font-weight: 600;
      margin: 0 0 0.35rem;
    }}
    .meta {{
      color: var(--muted);
      font-size: 0.82rem;
    }}
    .entry {{ margin: 1.15rem 0; }}
    .who {{
      font-size: 0.72rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 0.35rem;
    }}
    .bubble {{
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }}
    .user .bubble {{
      background: var(--user);
      border-radius: 10px;
      padding: 0.7rem 0.85rem;
    }}
    .tools {{
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      margin: 0.4rem 0 0.55rem;
    }}
    .chip {{
      background: var(--chip);
      color: var(--muted);
      border-radius: 999px;
      padding: 0.15rem 0.55rem;
      font-size: 0.75rem;
    }}
    .chip b {{ color: var(--fg); font-weight: 550; }}
    .banner {{
      color: var(--accent);
      font-size: 0.9rem;
      margin: 1rem 0;
    }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.88em;
    }}
  </style>
</head>
<body>
  <main>
    <header>
      <h1 id="title">{title}</h1>
      <div class="meta" id="meta">Loading transcript…</div>
    </header>
    <div id="banner" class="banner" hidden></div>
    <div id="entries"></div>
  </main>
  <script>
    const token = location.pathname.split('/').filter(Boolean)[1] || '';
    const entriesEl = document.getElementById('entries');
    const metaEl = document.getElementById('meta');
    const bannerEl = document.getElementById('banner');
    const titleEl = document.getElementById('title');
    let lastJson = '';
    let stick = true;

    function escapeHtml(value) {{
      return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
    }}

    function formatTime(ts) {{
      if (!ts) return '';
      const d = new Date(ts > 1e12 ? ts : ts * 1000);
      return d.toLocaleString();
    }}

    function formatExpiry(expiresAt) {{
      if (!expiresAt) return 'until Jean quits';
      const ms = (expiresAt > 1e12 ? expiresAt : expiresAt * 1000) - Date.now();
      if (ms <= 0) return 'expired';
      const mins = Math.round(ms / 60000);
      if (mins < 90) return 'expires in ' + mins + 'm';
      const hours = Math.round(mins / 60);
      if (hours < 40) return 'expires in ' + hours + 'h';
      return 'expires in ' + Math.round(hours / 24) + 'd';
    }}

    function render(data) {{
      titleEl.textContent = data.sessionName || 'Session';
      document.title = (data.sessionName || 'Session') + ' · Jean transcript';
      const bits = [];
      bits.push(data.running ? 'agent working' : 'idle');
      bits.push('updated just now');
      bits.push(formatExpiry(data.expiresAt));
      metaEl.textContent = bits.join(' · ');
      entriesEl.innerHTML = (data.entries || []).map((entry) => {{
        const tools = (entry.tools || []).map((tool) => {{
          const target = tool.target ? ' ' + escapeHtml(tool.target) : '';
          return '<span class="chip"><b>' + escapeHtml(tool.name) + '</b>' + target + '</span>';
        }}).join('');
        return (
          '<article class="entry ' + entry.type + '">' +
            '<div class="who">' + (entry.type === 'user' ? 'You' : 'Assistant') +
              (entry.timestamp ? ' · ' + escapeHtml(formatTime(entry.timestamp)) : '') +
            '</div>' +
            (tools ? '<div class="tools">' + tools + '</div>' : '') +
            (entry.text ? '<div class="bubble">' + escapeHtml(entry.text) + '</div>' : '') +
          '</article>'
        );
      }}).join('') || '<p class="meta">No messages yet.</p>';
      if (stick) window.scrollTo(0, document.body.scrollHeight);
    }}

    function showBanner(text) {{
      bannerEl.hidden = !text;
      bannerEl.textContent = text || '';
    }}

    async function poll() {{
      stick = (window.innerHeight + window.scrollY) >= document.body.scrollHeight - 80;
      try {{
        const res = await fetch('/share/' + encodeURIComponent(token) + '/transcript', {{
          cache: 'no-store',
        }});
        if (res.status === 404) {{
          showBanner('This share link was not found. It may have been revoked.');
          return;
        }}
        if (res.status === 410) {{
          showBanner('This share link has expired.');
          return;
        }}
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const raw = JSON.stringify(data);
        if (raw !== lastJson) {{
          lastJson = raw;
          render(data);
        }}
        showBanner('');
      }} catch (error) {{
        showBanner('Jean is offline. This page will update when the app is running again.');
      }}
    }}

    poll();
    setInterval(poll, 4000);
  </script>
</body>
</html>
"##,
        title = title
    )
}

pub fn render_status_page(title: &str, message: &str) -> String {
    let title = html_escape(title);
    let message = html_escape(message);
    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
  <title>{title}</title>
  <style>
    body {{
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font: 16px/1.5 ui-sans-serif, system-ui, sans-serif;
      background: #14120f;
      color: #f4efe6;
    }}
    main {{ max-width: 28rem; padding: 2rem; }}
    h1 {{ font-size: 1.2rem; margin: 0 0 0.5rem; }}
    p {{ color: #9a9286; margin: 0; }}
  </style>
</head>
<body>
  <main>
    <h1>{title}</h1>
    <p>{message}</p>
  </main>
</body>
</html>"#
    )
}

fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_escapes_title_and_polls_transcript() {
        let html = render_share_page("Fix <parser>");
        assert!(html.contains("Fix &lt;parser&gt;"));
        assert!(html.contains("/transcript"));
        assert!(html.contains("setInterval(poll, 4000)"));
    }
}
