import type { ReactNode } from 'react'

/** Visible assistant prose block. The last one in a turn is the jump target
 * for Cmd+Opt+\ (final text after tool calls). See xx-chat-message-navigation.md. */
export function AssistantTextPart({ children }: { children: ReactNode }) {
  return <div data-assistant-text-part="">{children}</div>
}
