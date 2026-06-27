import { useUIStore } from '@/store/ui-store'
import { FileDiffModal } from './FileDiffModal'

/**
 * Single, app-root-mounted host for the file diff modal driven by ui-store
 * `fileDiffTarget`. This lets deeply-nested markdown file references open a
 * git diff (Option/Alt+click) without each one mounting its own modal or
 * prop-drilling the worktree path. Mounted once per window root (main +
 * detached session window) so it works in every React tree that renders chat.
 */
export function GlobalFileDiffModal() {
  const target = useUIStore(state => state.fileDiffTarget)
  const closeFileDiff = useUIStore(state => state.closeFileDiff)

  return (
    <FileDiffModal
      filePath={target?.filePath ?? null}
      worktreePath={target?.worktreePath ?? ''}
      onClose={closeFileDiff}
    />
  )
}
