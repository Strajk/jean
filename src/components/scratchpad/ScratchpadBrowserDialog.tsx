// [STRAJK FORK] Global view of every session and project scratchpad.
// See .strajk/customizations/xx-scratchpad.md.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Folder, Loader2, StickyNote } from 'lucide-react'
import { useAllSessions } from '@/services/chat'
import { useProjects } from '@/services/projects'
import {
  useScratchpadContent,
  useScratchpadList,
} from '@/services/scratchpads'
import { useUIStore } from '@/store/ui-store'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ProjectAvatar } from '@/components/ui/project-avatar'
import { Button } from '@/components/ui/button'
import { formatRelativeTime, type SessionListItem } from '@/lib/session-utils'
import { isNativeApp } from '@/lib/environment'
import { cn } from '@/lib/utils'
import type { Project } from '@/types/projects'
import {
  buildScratchpadRows,
  openScratchpadFromBrowser,
  partitionScratchpadRows,
  scratchpadRowKey,
  type ScratchpadBrowserRow,
} from './scratchpad-browser-utils'

export function ScratchpadBrowserDialog(): React.ReactElement {
  const open = useUIStore(state => state.scratchpadBrowserOpen)
  const setOpen = useUIStore(state => state.setScratchpadBrowserOpen)

  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState('')

  const { data: pads = [], isFetching } = useScratchpadList(open)
  const { data: allSessions } = useAllSessions(open)
  const { data: projects = [] } = useProjects()

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>()
    for (const project of projects) map.set(project.id, project)
    return map
  }, [projects])

  const sessionMap = useMemo(() => {
    const map = new Map<string, SessionListItem>()
    if (!allSessions?.entries) return map
    for (const entry of allSessions.entries) {
      for (const session of entry.sessions) {
        map.set(session.id, {
          session,
          projectId: entry.project_id,
          projectName: entry.project_name,
          worktreeId: entry.worktree_id,
          worktreeName: entry.worktree_name,
          worktreePath: entry.worktree_path,
        })
      }
    }
    return map
  }, [allSessions])

  const rows = useMemo(
    () => buildScratchpadRows(pads, sessionMap, projectMap),
    [pads, sessionMap, projectMap]
  )
  const grouped = useMemo(() => partitionScratchpadRows(rows), [rows])
  const rowByKey = useMemo(() => {
    const map = new Map<string, ScratchpadBrowserRow>()
    for (const row of rows) {
      map.set(scratchpadRowKey(row.scope, row.scopeId), row)
    }
    return map
  }, [rows])

  const selectedRow = selectedKey ? (rowByKey.get(selectedKey) ?? null) : null
  const { data: fullContent, isFetching: contentLoading } = useScratchpadContent(
    selectedRow?.scope ?? null,
    selectedRow?.scopeId ?? null,
    open && selectedRow !== null
  )

  useEffect(() => {
    if (!open) {
      setSearch('')
      setSelectedKey('')
      return
    }
    if (selectedKey && rowByKey.has(selectedKey)) return
    const first = grouped.sessions[0] ?? grouped.projects[0]
    setSelectedKey(first ? scratchpadRowKey(first.scope, first.scopeId) : '')
  }, [open, grouped, rowByKey, selectedKey])

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next)
      if (!next) {
        setSearch('')
        setSelectedKey('')
      }
    },
    [setOpen]
  )

  const handleOpenRow = useCallback((row: ScratchpadBrowserRow) => {
    openScratchpadFromBrowser(row)
    setSearch('')
    setSelectedKey('')
  }, [])

  const previewText = fullContent ?? selectedRow?.preview ?? ''

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex h-[min(72vh,760px)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl [&>[data-slot=dialog-close]]:top-2.5"
        aria-describedby={undefined}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Scratchpads</DialogTitle>
          <DialogDescription>
            Browse notes from every session and project
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <Command
            value={selectedKey}
            onValueChange={setSelectedKey}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              if (!selectedRow) return
              event.preventDefault()
              handleOpenRow(selectedRow)
            }}
            className="min-h-0 border-b sm:w-[42%] sm:border-r sm:border-b-0"
          >
            <CommandInput
              placeholder="Search scratchpads…"
              value={search}
              onValueChange={setSearch}
            />
            <CommandList className="max-h-none min-h-0 flex-1">
              {isFetching && rows.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Loading scratchpads…
                </div>
              ) : (
                <CommandEmpty>No scratchpads match that search.</CommandEmpty>
              )}
              {grouped.sessions.length > 0 && (
                <CommandGroup heading="Sessions">
                  {grouped.sessions.map(row => (
                    <ScratchpadBrowserItem
                      key={scratchpadRowKey(row.scope, row.scopeId)}
                      row={row}
                      onHighlight={key => setSelectedKey(key)}
                      onOpen={handleOpenRow}
                    />
                  ))}
                </CommandGroup>
              )}
              {grouped.projects.length > 0 && (
                <CommandGroup heading="Projects">
                  {grouped.projects.map(row => (
                    <ScratchpadBrowserItem
                      key={scratchpadRowKey(row.scope, row.scopeId)}
                      row={row}
                      onHighlight={key => setSelectedKey(key)}
                      onOpen={handleOpenRow}
                    />
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {selectedRow ? (
              <>
                <div className="flex items-start gap-2 border-b px-4 py-3">
                  <span className="mt-0.5 shrink-0">
                    {selectedRow.scope === 'project' ? (
                      <Folder className="size-4 text-muted-foreground" />
                    ) : (
                      <ProjectAvatar
                        project={selectedRow.project ?? undefined}
                        size={16}
                      />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {selectedRow.title}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {selectedRow.subtitle}
                      {selectedRow.orphaned ? ' · no longer in Jean' : ''}
                      {selectedRow.modifiedAt > 0
                        ? ` · ${formatRelativeTime(selectedRow.modifiedAt)}`
                        : ''}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleOpenRow(selectedRow)}
                  >
                    Open
                  </Button>
                </div>
                <div className="relative min-h-0 flex-1">
                  {contentLoading && !fullContent && (
                    <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" />
                    </div>
                  )}
                  <pre className="h-full overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-sm leading-relaxed">
                    {previewText}
                  </pre>
                </div>
                <footer className="border-t px-4 py-2 text-[11px] text-muted-foreground">
                  Enter opens the pad
                  {selectedRow.scope === 'session' && !selectedRow.orphaned
                    ? ' and jumps to that session'
                    : ''}
                  {isNativeApp() ? ' · Shift+Cmd+Opt+J toggles this list' : ''}
                </footer>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
                <StickyNote className="size-5" />
                {rows.length === 0 && !isFetching
                  ? 'No scratchpads yet. Open a session and press Cmd+J to start one.'
                  : 'Select a scratchpad to preview it.'}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ScratchpadBrowserItem({
  row,
  onHighlight,
  onOpen,
}: {
  row: ScratchpadBrowserRow
  onHighlight: (key: string) => void
  onOpen: (row: ScratchpadBrowserRow) => void
}) {
  const key = scratchpadRowKey(row.scope, row.scopeId)
  return (
    <CommandItem
      value={key}
      keywords={[row.title, row.subtitle, row.preview, row.scope]}
      onSelect={() => onHighlight(key)}
      onDoubleClick={() => onOpen(row)}
      className="items-start gap-2 py-2"
    >
      <span className="mt-0.5 shrink-0">
        {row.scope === 'project' ? (
          <Folder className="size-4 text-muted-foreground" />
        ) : (
          <ProjectAvatar project={row.project ?? undefined} size={16} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{row.title}</span>
          {row.modifiedAt > 0 && (
            <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {formatRelativeTime(row.modifiedAt)}
            </span>
          )}
        </span>
        <span
          className={cn(
            'line-clamp-2 text-xs text-muted-foreground',
            row.orphaned && 'italic'
          )}
        >
          {row.preview}
        </span>
      </span>
    </CommandItem>
  )
}
