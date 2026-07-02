import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { isNativeApp } from '@/lib/environment'
import { invoke } from '@/lib/transport'
import { useAddProject } from '@/services/projects'

/**
 * Treats a folder dropped on the Jean dock icon / app-switcher tile, or opened
 * via Finder's "Open With → Jean", as an "Add Existing Project" intent.
 *
 * The Rust side (RunEvent::Opened) handles the OS event. Because that event can
 * fire before this listener is mounted on a cold start (the drop is what
 * launched the app), Rust both buffers the paths and emits an event, and we
 * consume both paths here:
 *  - drain `take_pending_open_folders` once on mount (cold start)
 *  - listen for `open-folder-received` while running (app already open)
 *
 * A single drop is delivered through exactly one of these in practice (the
 * buffer is drained before the listener is registered), so no extra dedupe is
 * needed; re-dropping an existing project surfaces the backend's
 * "already exists" toast, which is the correct feedback.
 */
export function useOpenFolderHandler(): void {
  const addProject = useAddProject()

  useEffect(() => {
    if (!isNativeApp()) return

    let disposed = false
    let unlisten: (() => void) | undefined

    const addMany = (paths: string[]) => {
      for (const path of [...new Set(paths)]) {
        if (!path) continue
        // useAddProject already toasts on success and on error (a non-git
        // folder surfaces the backend's "run git init" guidance), so we just
        // fire and swallow the rejection here.
        addProject.mutateAsync({ path }).catch(() => undefined)
      }
    }

    const setup = async () => {
      try {
        const pending = await invoke<string[]>('take_pending_open_folders')
        if (!disposed && pending.length > 0) addMany(pending)
      } catch {
        // Command unavailable (non-macOS / web) — nothing to drain.
      }

      const un = await listen<string[]>('open-folder-received', event => {
        addMany(event.payload)
      })
      if (disposed) un()
      else unlisten = un
    }

    void setup()

    return () => {
      disposed = true
      unlisten?.()
    }
    // Run once on mount: the addProject mutation's mutateAsync is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
