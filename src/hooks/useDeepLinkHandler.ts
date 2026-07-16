import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import { invoke } from '@/lib/transport'
import { isNativeApp } from '@/lib/environment'
import { logger } from '@/lib/logger'
import { useChatStore } from '@/store/chat-store'
import { useProjectsStore } from '@/store/projects-store'
import { useUIStore } from '@/store/ui-store'
import { useCreateSession } from '@/services/chat'
import { persistEnqueue } from '@/services/chat'
import { usePreferences } from '@/services/preferences'
import type { Backend, ExecutionMode, QueuedMessage } from '@/types/chat'

/**
 * [strajk-fork] Deep links (`jean:///` URL scheme). See xx-deep-links.md.
 *
 * Handles `jean:///` URLs opened from outside the app (terminal, scripts, other
 * apps). Two commands, Things.app-style (command in the path, args in the query):
 *
 *   jean:///show?session=<id>
 *   jean:///show?worktreeId=<id>            (or ?project=…&worktree=…)
 *   jean:///add?project=<name>&prompt=<text>&draft=true&backend=…&model=…&worktree=…&executionMode=…
 *
 * The Rust side (deep-link plugin → deep_links::handle_deep_link_urls) both
 * buffers the URL and emits `deep-link-received`, mirroring the folder-open
 * handler: a deep link that cold-starts the app fires before this listener
 * mounts, so we drain the buffer once on mount AND listen for live opens. A
 * single open is delivered through exactly one of these (the buffer is drained
 * before the listener registers), so no dedupe is needed.
 *
 * Native-only: macOS can't register custom schemes at runtime, so deep links
 * only reach a bundled/installed app; there is nothing to receive in web access.
 */

const EXECUTION_MODES: ExecutionMode[] = ['plan', 'build', 'yolo']

// Backends a deep link is allowed to request. Kept permissive but validated so a
// malformed `backend=` param can't smuggle an arbitrary string into a session.
const BACKENDS: Backend[] = [
  'claude',
  'codex',
  'opencode',
  'cursor',
  'pi',
  'commandcode',
  'grok',
]

/** Where a session lives, as returned by the `resolve_session_location` command. */
interface SessionLocation {
  sessionId: string
  worktreeId: string
  worktreePath: string
  projectId: string
  projectName: string
}

/** Resolved `add` target, as returned by the `resolve_deep_link_target` command. */
interface DeepLinkTarget {
  projectId: string
  projectName: string
  worktreeId: string
  worktreePath: string
}

/**
 * Navigate to a session given its resolved location. Mirrors
 * `navigateToSession` in session-utils (kept separate because deep links work
 * from resolved IDs, not a full SessionListItem). Cross-project navigation
 * remounts the view, so it uses the Zustand "auto-open" intent that survives the
 * remount; same-project uses the `open-session-modal` event. See the "UI Race
 * Conditions" note in CLAUDE.local.md for why this split matters.
 */
function navigateToResolvedSession(params: {
  projectId: string
  worktreeId: string
  worktreePath: string
  sessionId: string
}): void {
  const { projectId, worktreeId, worktreePath, sessionId } = params
  const { selectedProjectId, selectProject } = useProjectsStore.getState()
  const { setActiveSession, clearActiveWorktree, setLastOpenedForProject } =
    useChatStore.getState()

  const crossProject = selectedProjectId !== projectId
  if (crossProject) selectProject(projectId)

  clearActiveWorktree()
  setActiveSession(worktreeId, sessionId)
  setLastOpenedForProject(projectId, worktreeId, sessionId)

  if (crossProject) {
    useUIStore.getState().markWorktreeForAutoOpenSession(worktreeId, sessionId)
  } else {
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('open-session-modal', {
          detail: { sessionId, worktreeId, worktreePath },
        })
      )
    }, 50)
  }
}

/**
 * Show a worktree — the deep-link equivalent of clicking it in the sidebar:
 * select the project + worktree, drop to ProjectCanvasView, and open its session
 * modal. Mirrors WorktreeItem's click handler: prefer an already-active session
 * for the worktree, otherwise let ProjectCanvasView's auto-open effect fall back
 * to the first session (queue the intent WITHOUT a session id). Using the intent
 * (not an event) makes this work whether the target project is already showing
 * or has to mount — the queued intent survives the remount.
 */
function navigateToWorktree(params: {
  projectId: string
  worktreeId: string
}): void {
  const { projectId, worktreeId } = params
  const { selectProject, selectWorktree } = useProjectsStore.getState()
  selectProject(projectId)
  selectWorktree(worktreeId)
  // Clear active worktree so MainWindowContent renders ProjectCanvasView, which
  // hosts the session modal — matching what clicking a worktree does.
  useChatStore.getState().clearActiveWorktree()
  // undefined = open the worktree's first session (auto-open fallback).
  const activeSessionId =
    useChatStore.getState().activeSessionIds[worktreeId]
  useUIStore
    .getState()
    .markWorktreeForAutoOpenSession(worktreeId, activeSessionId)
}

export function useDeepLinkHandler(): void {
  const createSession = useCreateSession()
  const { data: preferences } = usePreferences()

  // The effect runs once on mount, but preferences load asynchronously and a
  // deep link can fire before they resolve (cold start). A ref keeps the latest
  // value readable inside the one-shot handlers without re-subscribing.
  const preferencesRef = useRef(preferences)
  preferencesRef.current = preferences

  useEffect(() => {
    if (!isNativeApp()) return

    let disposed = false
    let unlisten: (() => void) | undefined

    // show?session=<id> — open a specific session.
    const handleShowSession = async (sessionId: string) => {
      try {
        const loc = await invoke<SessionLocation>('resolve_session_location', {
          sessionId,
        })
        navigateToResolvedSession({
          projectId: loc.projectId,
          worktreeId: loc.worktreeId,
          worktreePath: loc.worktreePath,
          sessionId: loc.sessionId,
        })
      } catch (error) {
        logger.warn('Deep link show session failed', { error, sessionId })
        toast.error('Could not open session', { description: String(error) })
      }
    }

    // show?worktreeId=<id> (or ?project=…&worktree=…) — open a worktree, same as
    // clicking it. Reuses resolve_deep_link_target to turn names/ids into the
    // concrete project+worktree.
    const handleShowWorktree = async (params: URLSearchParams) => {
      const project = params.get('project')?.trim() || undefined
      const projectId = params.get('projectId')?.trim() || undefined
      const worktree = params.get('worktree')?.trim() || undefined
      const worktreeId = params.get('worktreeId')?.trim() || undefined
      try {
        const target = await invoke<DeepLinkTarget>(
          'resolve_deep_link_target',
          { project, projectId, worktree, worktreeId }
        )
        navigateToWorktree({
          projectId: target.projectId,
          worktreeId: target.worktreeId,
        })
      } catch (error) {
        logger.warn('Deep link show worktree failed', { error, worktreeId })
        toast.error('Could not open worktree', { description: String(error) })
      }
    }

    const handleShow = (params: URLSearchParams) => {
      const sessionId = params.get('session')?.trim()
      if (sessionId) return handleShowSession(sessionId)
      if (
        params.get('worktreeId') ||
        params.get('worktree') ||
        params.get('projectId') ||
        params.get('project')
      ) {
        return handleShowWorktree(params)
      }
      toast.error('Deep link: show requires a session or worktree')
    }

    const handleAdd = async (params: URLSearchParams) => {
      const project = params.get('project')?.trim() || undefined
      const projectId = params.get('projectId')?.trim() || undefined
      const worktree = params.get('worktree')?.trim() || undefined
      const worktreeId = params.get('worktreeId')?.trim() || undefined
      const prompt = params.get('prompt') ?? undefined
      // `draft=true` pre-fills the input without sending; anything else sends.
      const draft = params.get('draft') === 'true'

      const requestedBackend = params.get('backend')?.trim() as
        | Backend
        | undefined
      const backend =
        requestedBackend && BACKENDS.includes(requestedBackend)
          ? requestedBackend
          : undefined

      const requestedMode = params.get('executionMode')?.trim() as
        | ExecutionMode
        | undefined
      const model = params.get('model')?.trim() || undefined

      if (!project && !projectId) {
        toast.error('Deep link: add requires a project')
        return
      }

      try {
        const target = await invoke<DeepLinkTarget>(
          'resolve_deep_link_target',
          { project, projectId, worktree, worktreeId }
        )

        const session = await createSession.mutateAsync({
          worktreeId: target.worktreeId,
          worktreePath: target.worktreePath,
          backend,
        })

        // The global queue processor (App-level) looks up a session's worktree
        // path from this map before sending, so register it before enqueuing.
        useChatStore
          .getState()
          .registerWorktreePath(target.worktreeId, target.worktreePath)

        navigateToResolvedSession({
          projectId: target.projectId,
          worktreeId: target.worktreeId,
          worktreePath: target.worktreePath,
          sessionId: session.id,
        })

        if (!prompt) return

        if (draft) {
          // Pre-fill only — ChatWindow reads inputDrafts[sessionId] on mount.
          useChatStore.getState().setInputDraft(session.id, prompt)
          return
        }

        // Auto-send: enqueue a message with snapshots pulled from preferences
        // (falling back to sane defaults). The global queue processor drains it.
        const prefs = preferencesRef.current
        const executionMode: ExecutionMode =
          requestedMode && EXECUTION_MODES.includes(requestedMode)
            ? requestedMode
            : (prefs?.default_execution_mode ?? 'build')

        const message: QueuedMessage = {
          id: crypto.randomUUID(),
          message: prompt,
          pendingImages: [],
          pendingFiles: [],
          pendingSkills: [],
          pendingTextFiles: [],
          model: model ?? prefs?.selected_model ?? 'sonnet',
          provider: null,
          executionMode,
          thinkingLevel: prefs?.thinking_level ?? 'off',
          effortLevel: prefs?.default_effort_level,
          backend: backend ?? prefs?.default_backend,
          queuedAt: Date.now(),
        }

        useChatStore.getState().enqueueMessage(session.id, message)
        persistEnqueue(
          target.worktreeId,
          target.worktreePath,
          session.id,
          message
        )
      } catch (error) {
        logger.warn('Deep link add failed', { error, project, projectId })
        toast.error('Could not create session', {
          description: String(error),
        })
      }
    }

    const handleUrl = (raw: string) => {
      let url: URL
      try {
        url = new URL(raw)
      } catch {
        logger.warn('Deep link: unparseable URL', { raw })
        return
      }
      if (url.protocol !== 'jean:') return
      // `jean:///show?…` → pathname "/show"; strip the leading slash.
      const command = url.pathname.replace(/^\/+/, '').toLowerCase()
      if (command === 'show') void handleShow(url.searchParams)
      else if (command === 'add') void handleAdd(url.searchParams)
      else {
        logger.warn('Deep link: unknown command', { command, raw })
        toast.error(`Unknown deep link command: ${command || '(none)'}`)
      }
    }

    const setup = async () => {
      try {
        const pending = await invoke<string[]>('take_pending_deep_links')
        if (!disposed) pending.forEach(handleUrl)
      } catch {
        // Command unavailable (non-macOS / web) — nothing to drain.
      }

      const un = await listen<string[]>('deep-link-received', event => {
        event.payload.forEach(handleUrl)
      })
      if (disposed) un()
      else unlisten = un
    }

    void setup()

    return () => {
      disposed = true
      unlisten?.()
    }
    // Run once on mount. mutateAsync is stable; preferences are read lazily
    // inside the async handlers via the closed-over value, which is acceptable
    // for a one-shot deep-link action (a stale default is harmless).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
