// [strajk-fork] Native-only shortcuts encyclopedia. See
// xx-keyboard-cheatsheet.md.
import { useEffect, useMemo, useState } from 'react'
import { isNativeApp } from '@/lib/environment'
import { useUIStore } from '@/store/ui-store'
import { usePreferences } from '@/services/preferences'
import { DEFAULT_KEYBINDINGS, formatShortcutDisplay } from '@/types/keybindings'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { DISMISS_TRANSIENT_UI_EVENT } from '@/lib/dismiss-transient-ui'
import {
  buildCheatsheetRows,
  filterCheatsheetRows,
  groupCheatsheetRows,
} from './keyboard-cheatsheet'

export function KeyboardCheatsheetOverlay() {
  const open = useUIStore(state => state.keyboardCheatsheetOpen)
  const setOpen = useUIStore(state => state.setKeyboardCheatsheetOpen)
  const openPreferencesPane = useUIStore(state => state.openPreferencesPane)
  const { data: preferences } = usePreferences()
  const [query, setQuery] = useState('')

  const keybindings = preferences?.keybindings ?? DEFAULT_KEYBINDINGS
  const customizeShortcut = formatShortcutDisplay(
    keybindings.open_preferences || DEFAULT_KEYBINDINGS.open_preferences,
    { compact: true }
  )

  const groups = useMemo(() => {
    const rows = filterCheatsheetRows(buildCheatsheetRows(keybindings), query)
    return groupCheatsheetRows(rows)
  }, [keybindings, query])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    const handler = () => setOpen(false)
    window.addEventListener(DISMISS_TRANSIENT_UI_EVENT, handler)
    return () => window.removeEventListener(DISMISS_TRANSIENT_UI_EVENT, handler)
  }, [setOpen])

  if (!isNativeApp()) return null

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next)
      }}
    >
      <DialogContent
        className="flex max-h-[min(92vh,62rem)] w-[min(86rem,calc(100%-2rem))] flex-col gap-4 overflow-hidden p-6 sm:max-w-[86rem]"
        aria-describedby={undefined}
      >
        <div className="flex items-center gap-4 pr-8">
          <div className="min-w-0 shrink-0">
            <DialogTitle className="text-lg">Keyboard shortcuts</DialogTitle>
            <DialogDescription className="text-xs">
              Lookup card. Rebind in Settings.
            </DialogDescription>
          </div>
          <Input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Filter shortcuts…"
            aria-label="Filter shortcuts"
            className="h-8 min-w-0 flex-1 text-sm"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {groups.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No matching shortcuts
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
              {groups.map(group => (
                <section key={group.id} className="min-w-0">
                  <div className="mb-3 flex items-baseline justify-between gap-2 border-b border-border pb-1.5">
                    <h2 className="text-sm font-semibold tracking-tight">
                      {group.title}
                    </h2>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {group.rows.length}
                    </span>
                  </div>
                  {group.sections.map(section => {
                    const showSectionTitle = group.sections.length > 1
                    return (
                      <div key={section.id} className="mb-4 last:mb-0">
                        {showSectionTitle ? (
                          <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                            {section.title}
                          </h3>
                        ) : null}
                        <ul>
                          {section.rows.map(row => (
                            <li
                              key={row.action}
                              className="flex items-center justify-between gap-3 py-0.5"
                            >
                              <span className="min-w-0 truncate text-[13px]">
                                {row.label}
                              </span>
                              <Kbd className="h-4 min-w-0 shrink-0 px-1 text-[10px] font-normal leading-none">
                                {row.shortcutDisplay}
                              </Kbd>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            Unbound actions show a dash.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              setOpen(false)
              openPreferencesPane('keybindings')
            }}
          >
            Customize in Settings
            {customizeShortcut ? (
              <Kbd className="h-4 min-w-0 px-1 text-[10px] font-normal leading-none">
                {customizeShortcut}
              </Kbd>
            ) : null}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
