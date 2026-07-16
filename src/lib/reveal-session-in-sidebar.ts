// [STRAJK FORK] Reveal active session in sidebar.
// See .strajk/customizations/xx-reveal-active-session-in-sidebar.md
//
// Scrolls the projects sidebar to a session row and briefly flashes it. The row
// is only mounted once its worktree is expanded, and expansion is a React state
// update (not synchronous), so we poll a few animation frames for the row to
// appear before scrolling instead of assuming it already exists.

const FLASH_CLASS = 'sidebar-reveal-flash'
const FLASH_DURATION_MS = 1800
// ~500ms at 60fps — comfortably covers folder/project/worktree expansion +
// the session-list render, without hanging around if the row never appears
// (e.g. the session was archived out from under us).
const MAX_ATTEMPTS = 30

export function revealSessionInSidebar(sessionId: string): void {
  let attempts = 0

  const tick = () => {
    const el = document.querySelector<HTMLElement>(
      `[data-sidebar-session-id="${CSS.escape(sessionId)}"]`
    )

    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      // Replay the flash even if a previous reveal left the class attached:
      // remove it, force a reflow, then re-add so the animation restarts.
      el.classList.remove(FLASH_CLASS)
      void el.offsetWidth
      el.classList.add(FLASH_CLASS)
      window.setTimeout(
        () => el.classList.remove(FLASH_CLASS),
        FLASH_DURATION_MS
      )
      return
    }

    if (attempts++ < MAX_ATTEMPTS) {
      requestAnimationFrame(tick)
    }
  }

  requestAnimationFrame(tick)
}
