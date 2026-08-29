import { memo, useCallback, useMemo, useState } from 'react'
import { Copy, GitBranch, Pencil, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useChatStore } from '@/store/chat-store'
import { useForkSessionAtMessage } from '@/services/chat'
import { normalizePath } from '@/lib/path-utils'
import { copyToClipboard } from '@/lib/clipboard'
import { Markdown } from '@/components/ui/markdown'
import { MessageThreadContextMenu } from './message-thread-context-menu'
import { MessageEditOverlay } from './MessageEditOverlay'
import { overlayAfterSave } from '@/lib/message-edit-overlay'
import type {
  Backend,
  ChatMessage,
  Question,
  QuestionAnswer,
  ReviewFinding,
} from '@/types/chat'
import { AskUserQuestion } from './AskUserQuestion'
import { ToolCallInline, TaskCallInline, StackedGroup } from './ToolCallInline'
import {
  buildTimeline,
  findPlanFilePath,
  getIntroTextBeforeDuplicatePlan,
  getPlanTextBlockIndicesToHide,
  isDuplicatePlanTextBlock,
  resolvePlanContent,
} from './tool-call-utils'
import { PlanDisplay } from './PlanFileDisplay'
import { ImageLightbox } from './ImageLightbox'
import { TextFileLightbox } from './TextFileLightbox'
import { FileMentionBadge } from './FileMentionBadge'
import { SkillBadge } from './SkillBadge'
import { ToolCallsDisplay } from './ToolCallsDisplay'
import { ExitPlanModeButton } from './ExitPlanModeButton'
import { EditedFilesDisplay } from './EditedFilesDisplay'
import {
  CheckpointTurnRestoreButton,
  isUserTurnFinished,
  turnHasFileEdits,
} from './CheckpointTurnRestoreButton'
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip'
import { ThinkingBlock } from './ThinkingBlock'
import { SteeredPromptGroup } from './SteeredPromptGroup'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { AssistantTextPart } from './assistant-text-part'
import { logger } from '@/lib/logger'
import {
  formatDuration,
  formatMessageTimestamp,
  messageTimestampMs,
} from './time-utils'
import {
  parseReviewFindings,
  hasReviewFindings,
  stripFindingBlocks,
} from './review-finding-utils'
import { ReviewFindingsList } from './ReviewFindingBlock'
import {
  extractImagePaths,
  extractTextFilePaths,
  extractFileMentionPaths,
  extractDirectoryMentionPaths,
  extractSkillPaths,
  stripAllMarkers,
} from './message-content-utils'
import {
  getAskUserQuestions,
  hasQuestionAnswerOutput,
  normalizeQuestionMultipleField,
} from '@/types/chat'
import { MessageSettingsBadges } from '@/components/chat/MessageSettingsBadges'
import type { ApprovalModelOverride } from './ApprovalModelSubmenu'
import { useUIStore } from '@/store/ui-store'
import { usePreferences } from '@/services/preferences'
import { FollowUps } from './FollowUps'
import {
  extractFollowUpsFromMessage,
  stripFollowUpsFromMessage,
} from './follow-ups-utils'
import { startWordingReview } from '@/store/wording-review-store'

/**
 * [STRAJK FORK] Shared styling for the assistant footer actions (fork, copy).
 * Lifted verbatim from upstream's copy button so both controls read as one
 * set instead of two differently-weighted affordances on separate rows.
 * Hidden until the message is hovered on fine-pointer devices.
 */
const ASSISTANT_FOOTER_BUTTON_CLASS =
  'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] cursor-pointer transition-colors text-muted-foreground/80 hover:bg-muted/50 hover:text-foreground focus-visible:text-foreground disabled:cursor-not-allowed disabled:opacity-50 [@media(pointer:fine)]:text-muted-foreground/0 [@media(pointer:fine)]:group-hover:text-muted-foreground/70'

interface MessageItemProps {
  /** The message to render */
  message: ChatMessage
  /**
   * Stable accessor for the full session message list, used to compute
   * "subsequent edits" lazily when a diff is opened. Passing a stable
   * function (not the array) preserves this row's memoization.
   */
  getMessages?: () => ChatMessage[]
  /** Index of this message in the message list */
  messageIndex: number
  /** Total number of messages (to determine if this is the last message) */
  totalMessages: number
  /** Index of the last plan message (for approve button logic) */
  lastPlanMessageIndex: number
  /** Pre-computed: does a user message follow this one? */
  hasFollowUpMessage: boolean
  /** Session ID for this message */
  sessionId: string
  /** Owning session backend; gates prose-based plan extraction */
  backend?: Backend
  /** Worktree path for resolving file mentions */
  worktreePath: string
  /** Worktree id for checkpoint restore (modal + main window) */
  worktreeId?: string | null
  /** Keyboard shortcut to display on approve button */
  approveShortcut: string
  /** Keyboard shortcut to display on approve yolo button */
  approveShortcutYolo?: string
  /** Keyboard shortcut to display on clear context button */
  approveShortcutClearContext?: string
  /** Keyboard shortcut to display on clear context build button */
  approveShortcutClearContextBuild?: string
  /** Ref to attach to approve button for visibility tracking */
  approveButtonRef?: React.RefObject<HTMLButtonElement | null>
  /** Whether Claude is currently streaming (affects last message rendering) */
  isSending: boolean
  /** Callback when user approves a plan */
  onPlanApproval: (messageId: string) => void
  /** Callback when user approves a plan with yolo mode */
  onPlanApprovalYolo?: (messageId: string) => void
  /** Callback for clear context approval (new session with plan in yolo mode) */
  onClearContextApproval?: (
    messageId: string,
    override?: ApprovalModelOverride
  ) => void
  /** Callback for clear context approval (new session with plan in build mode) */
  onClearContextApprovalBuild?: (
    messageId: string,
    override?: ApprovalModelOverride
  ) => void
  /** Callback for worktree approval (new worktree with plan in build mode) */
  onWorktreeBuildApproval?: (
    messageId: string,
    override?: ApprovalModelOverride
  ) => void
  /** Callback for worktree approval (new worktree with plan in yolo mode) */
  onWorktreeYoloApproval?: (
    messageId: string,
    override?: ApprovalModelOverride
  ) => void
  /** Callback when user answers a question */
  onQuestionAnswer: (
    toolCallId: string,
    answers: QuestionAnswer[],
    questions: Question[]
  ) => void
  /** Callback when user skips a question */
  onQuestionSkip: (toolCallId: string) => void
  /** Callback when user clicks a file path */
  onFileClick: (path: string) => void
  /** Callback when user fixes a finding */
  onFixFinding: (finding: ReviewFinding, suggestion?: string) => Promise<void>
  /** Callback when user fixes all findings */
  onFixAllFindings: (
    findings: { finding: ReviewFinding; suggestion?: string }[]
  ) => Promise<void>
  /** Check if a question has been answered */
  isQuestionAnswered: (sessionId: string, toolCallId: string) => boolean
  /** Get submitted answers for a question */
  getSubmittedAnswers: (
    sessionId: string,
    toolCallId: string
  ) => QuestionAnswer[] | undefined
  /** Check if questions are being skipped for this session */
  areQuestionsSkipped: (sessionId: string) => boolean
  /** Check if a finding has been fixed */
  isFindingFixed: (sessionId: string, key: string) => boolean
  /** Callback to copy a user message back to the input field */
  onCopyToInput?: (message: ChatMessage) => void
  /** Hide approve buttons (e.g. for Codex which has no native approval flow) */
  hideApproveButtons?: boolean
  /** Hide the built-in cancelled marker when a parent compact row renders it externally */
  hideCancelledIndicator?: boolean
  /** Duration of this assistant message in ms (computed from user→assistant timestamp delta) */
  durationMs?: number | null
}

/**
 * Renders a single chat message (user or assistant)
 * Memoized to prevent re-renders when sibling messages change
 */
export const MessageItem = memo(function MessageItem({
  message: messageProp,
  getMessages,
  messageIndex,
  totalMessages,
  lastPlanMessageIndex,
  hasFollowUpMessage,
  sessionId,
  backend,
  worktreePath,
  worktreeId = null,
  approveShortcut,
  approveShortcutYolo,
  approveShortcutClearContext,
  approveShortcutClearContextBuild,
  approveButtonRef,
  isSending,
  onPlanApproval,
  onPlanApprovalYolo,
  onClearContextApproval,
  onClearContextApprovalBuild,
  onWorktreeBuildApproval,
  onWorktreeYoloApproval,
  onQuestionAnswer,
  onQuestionSkip,
  onFileClick,
  onFixFinding,
  onFixAllFindings,
  isQuestionAnswered,
  getSubmittedAnswers,
  areQuestionsSkipped,
  isFindingFixed,
  onCopyToInput,
  hideApproveButtons,
  hideCancelledIndicator,
  durationMs,
}: MessageItemProps) {
  const zenMode = useUIStore(state => state.zenMode)
  const { data: preferences } = usePreferences()
  const invertUserMessages = preferences?.invert_user_messages ?? false
  const [isEditing, setIsEditing] = useState(false)
  // Display-only overlay — original transcript stays the source of truth.
  const editedOverlay = useChatStore(
    state => state.editedMessages?.[sessionId]?.[messageProp.id]
  )

  // [STRAJK FORK] Parse out the `## Follow-ups` bullet list (and the spoken
  // `<notification-recap>` block) so they render as clickable chips / stay
  // hidden instead of leaking as raw markdown. See xx-recap-followups.md.
  const followUps = useMemo(
    () =>
      messageProp.role === 'assistant'
        ? extractFollowUpsFromMessage(messageProp)
        : [],
    [messageProp]
  )
  const message = useMemo(
    () =>
      messageProp.role === 'assistant'
        ? stripFollowUpsFromMessage(messageProp)
        : messageProp,
    [messageProp]
  )

  // Only show Approve button for the last message with ExitPlanMode
  const isLatestPlanRequest = messageIndex === lastPlanMessageIndex

  // Extract image, text file, file mention, and skill paths and clean content for user messages
  const imagePaths =
    message.role === 'user' ? extractImagePaths(message.content) : []
  const textFilePaths =
    message.role === 'user' ? extractTextFilePaths(message.content) : []
  const fileMentionPaths =
    message.role === 'user' ? extractFileMentionPaths(message.content) : []
  const directoryMentionPaths =
    message.role === 'user' ? extractDirectoryMentionPaths(message.content) : []
  const skillPaths =
    message.role === 'user' ? extractSkillPaths(message.content) : []
  const displayContent =
    message.role === 'user' ? stripAllMarkers(message.content) : message.content
  const assistantResponse =
    message.role === 'assistant'
      ? message.content.trim() ||
        (message.content_blocks ?? [])
          .flatMap(block => (block.type === 'text' ? [block.text] : []))
          .join('\n')
          .trim()
      : ''
  const originalProse =
    message.role === 'user'
      ? displayContent
      : assistantResponse || displayContent
  const displayedProse = editedOverlay ?? originalProse
  const isEdited = Boolean(editedOverlay)
  // Show content if it's not empty
  const showContent = displayedProse.trim() || displayContent.trim()

  // Skip tool calls for the last assistant message if we're streaming
  // (the streaming section handles rendering those)
  const isLastMessage = messageIndex === totalMessages - 1
  const skipToolCalls =
    isSending && isLastMessage && message.role === 'assistant'

  // Stable callback for plan approval
  const handlePlanApproval = useCallback(() => {
    onPlanApproval(message.id)
  }, [onPlanApproval, message.id])

  // Stable callback for plan approval with yolo mode
  const handlePlanApprovalYolo = useCallback(() => {
    onPlanApprovalYolo?.(message.id)
  }, [onPlanApprovalYolo, message.id])

  // Stable callback for clear context approval
  const handleClearContextApproval = useCallback(
    (override?: ApprovalModelOverride) => {
      onClearContextApproval?.(message.id, override)
    },
    [onClearContextApproval, message.id]
  )

  // Stable callback for clear context build approval
  const handleClearContextApprovalBuild = useCallback(
    (override?: ApprovalModelOverride) => {
      onClearContextApprovalBuild?.(message.id, override)
    },
    [onClearContextApprovalBuild, message.id]
  )

  // Stable callback for worktree build approval
  const handleWorktreeBuildApproval = useCallback(
    (override?: ApprovalModelOverride) => {
      onWorktreeBuildApproval?.(message.id, override)
    },
    [onWorktreeBuildApproval, message.id]
  )

  // Stable callback for worktree yolo approval
  const handleWorktreeYoloApproval = useCallback(
    (override?: ApprovalModelOverride) => {
      onWorktreeYoloApproval?.(message.id, override)
    },
    [onWorktreeYoloApproval, message.id]
  )

  // Stable callback for checking if finding is fixed
  const handleIsFindingFixed = useCallback(
    (findingKey: string) => isFindingFixed(sessionId, findingKey),
    [isFindingFixed, sessionId]
  )

  // Stable callback for copying message to input
  const handleCopyToInput = useCallback(() => {
    if (editedOverlay) {
      void copyToClipboard(editedOverlay)
        .then(() => toast.success('Copied to clipboard'))
        .catch(() => toast.error('Failed to copy'))
      return
    }
    onCopyToInput?.(message)
  }, [onCopyToInput, message, editedOverlay])

  const handleReviewWording = useCallback(() => {
    const text = stripAllMarkers(message.content).trim()
    if (!text) return
    void startWordingReview({
      sessionId: message.session_id || sessionId,
      messageId: message.id,
      originalText: text,
      workingDir: worktreePath || undefined,
    })
  }, [message.content, message.id, message.session_id, sessionId, worktreePath])

  const userTurnHasFileEdits = useMemo(() => {
    if (message.role !== 'user' || !getMessages) return false
    return turnHasFileEdits(getMessages(), messageIndex)
  }, [message.role, getMessages, messageIndex])

  // Only offer Restore after the agent turn finishes (not mid-stream).
  const showTurnRestore = useMemo(() => {
    if (!userTurnHasFileEdits || !getMessages) return false
    return isUserTurnFinished(getMessages(), messageIndex, isSending)
  }, [userTurnHasFileEdits, getMessages, messageIndex, isSending])

  const handleCopyAssistantResponse = useCallback(() => {
    const text = displayedProse.trim()
    if (!text) return

    void copyToClipboard(text)
      .then(() => toast.success('Response copied to clipboard'))
      .catch(() => toast.error('Failed to copy response'))
  }, [displayedProse])

  const handleCopyOriginal = useCallback(() => {
    const text = originalProse.trim()
    if (!text) return
    void copyToClipboard(text)
      .then(() => toast.success('Original copied to clipboard'))
      .catch(() => toast.error('Failed to copy'))
  }, [originalProse])

  const canEdit = Boolean(originalProse.trim()) && !(isSending && isLastMessage)

  const handleStartEdit = useCallback(() => {
    if (!canEdit) return
    setIsEditing(true)
  }, [canEdit])

  const handleSaveEdit = useCallback(
    (text: string) => {
      const next = overlayAfterSave(originalProse, text)
      const { setEditedMessage, clearEditedMessage } = useChatStore.getState()
      if (next == null) {
        clearEditedMessage(sessionId, message.id)
      } else {
        setEditedMessage(sessionId, message.id, next)
      }
      setIsEditing(false)
    },
    [originalProse, sessionId, message.id]
  )

  const handleCancelEdit = useCallback(() => {
    setIsEditing(false)
  }, [])

  const handleRevertEdit = useCallback(() => {
    useChatStore.getState().clearEditedMessage(sessionId, message.id)
    setIsEditing(false)
  }, [sessionId, message.id])

  const handleCopySteeredText = useCallback(
    (text: string) => {
      onCopyToInput?.({
        id: `${message.id}-steered-copy`,
        session_id: message.session_id,
        role: 'user',
        content: text,
        timestamp: message.timestamp,
        content_blocks: [],
        tool_calls: [],
      })
    },
    [message.id, message.session_id, message.timestamp, onCopyToInput]
  )

  // [STRAJK FORK] Fork-at-message handler.
  // Resolve from the owning session first so this works in modal/canvas views
  // where the globally active worktree may be empty or different.
  const forkMutation = useForkSessionAtMessage()
  const handleForkAtMessage = useCallback(() => {
    const {
      activeWorktreeId,
      activeWorktreePath,
      sessionWorktreeMap,
      worktreePaths,
      setActiveSession,
    } = useChatStore.getState()
    const resolvedWorktreeId = sessionWorktreeMap[sessionId] ?? activeWorktreeId
    const resolvedWorktreePath = resolvedWorktreeId
      ? (worktreePaths[resolvedWorktreeId] ??
        (resolvedWorktreeId === activeWorktreeId ? activeWorktreePath : null) ??
        worktreePath)
      : worktreePath
    logger.info('[fork-at-message] click', {
      sessionId,
      messageId: message.id,
      activeWorktreeId,
      activeWorktreePath,
      resolvedWorktreeId,
      resolvedWorktreePath,
    })
    if (!resolvedWorktreeId || !resolvedWorktreePath) {
      logger.warn('[fork-at-message] no worktree context, aborting')
      toast.error('Failed to fork session', {
        description: 'Could not resolve the worktree for this message.',
      })
      return
    }
    forkMutation.mutate(
      {
        worktreeId: resolvedWorktreeId,
        worktreePath: resolvedWorktreePath,
        sourceSessionId: sessionId,
        messageId: message.id,
      },
      {
        onSuccess: forked => {
          logger.info('[fork-at-message] success', { forkedId: forked.id })
          setActiveSession(resolvedWorktreeId, forked.id)
        },
        onError: err => {
          logger.error('[fork-at-message] error', { err })
        },
      }
    )
  }, [forkMutation, sessionId, message.id, worktreePath])

  // Content for the message box (shared between user and assistant)
  const resolvedPlan = resolvePlanContent({
    toolCalls: message.tool_calls ?? [],
    messageContent: message.content,
    contentBlocks: message.content_blocks,
    backend,
  })
  const hiddenPlanTextBlockIndices = getPlanTextBlockIndicesToHide(
    message.content_blocks,
    resolvedPlan.content
  )
  const fallbackPrePlanText =
    message.role === 'assistant'
      ? getIntroTextBeforeDuplicatePlan(displayContent, resolvedPlan.content)
      : null
  const isDuplicateAssistantPlanContent =
    message.role === 'assistant' &&
    isDuplicatePlanTextBlock(displayContent, resolvedPlan.content)
  const shouldRenderDisplayContent =
    Boolean(showContent) && !isDuplicateAssistantPlanContent
  const durationText =
    message.role === 'assistant' && durationMs != null && durationMs > 0
      ? formatDuration(durationMs)
      : null
  const timestampMs = messageTimestampMs(message.timestamp)
  const timestampText = formatMessageTimestamp(message.timestamp)
  const timestampLabel =
    timestampText && timestampMs != null ? (
      <span
        data-message-timestamp=""
        className="px-0.5 text-[11px] leading-4 text-muted-foreground/40 tabular-nums"
        title={new Date(timestampMs).toLocaleString()}
      >
        {timestampText}
      </span>
    ) : null
  // [STRAJK FORK] The duration now lives in the single assistant footer row
  // together with fork + copy (see below) instead of hanging on its own line
  // under the last text block. Upstream renders `durationBadge` from half a
  // dozen places inside the content paths; keeping the binding and nulling it
  // here leaves every one of those call sites byte-identical for rebases while
  // the footer owns the visible badge.
  const durationBadge = null

  const messageBoxContent = (
    <>
      {/* Show attached images for user messages */}
      {imagePaths.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {imagePaths.map((path, idx) => (
            <ImageLightbox
              key={`${message.id}-img-${idx}`}
              src={path}
              alt={`Attached image ${idx + 1}`}
              thumbnailClassName="h-20 max-w-40 object-contain rounded border border-border/50 cursor-pointer hover:border-primary/50 transition-colors"
            />
          ))}
        </div>
      )}

      {/* Show attached text files for user messages */}
      {textFilePaths.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {textFilePaths.map((path, idx) => (
            <TextFileLightbox key={`${message.id}-txt-${idx}`} path={path} />
          ))}
        </div>
      )}

      {/* Show attached file and directory mentions (@ mentions) for user messages */}
      {(fileMentionPaths.length > 0 || directoryMentionPaths.length > 0) && (
        <div className="flex flex-wrap gap-2 mb-2">
          {directoryMentionPaths.map((path, idx) => (
            <FileMentionBadge
              key={`${message.id}-dir-${idx}`}
              path={path}
              worktreePath={worktreePath}
              isDirectory
            />
          ))}
          {fileMentionPaths.map((path, idx) => (
            <FileMentionBadge
              key={`${message.id}-file-${idx}`}
              path={path}
              worktreePath={worktreePath}
            />
          ))}
        </div>
      )}

      {/* Show attached skills (/ mentions) for user messages */}
      {skillPaths.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {skillPaths.map((path, idx) => {
            // Extract skill name from path (e.g., /Users/.../skills/react/SKILL.md -> react)
            const parts = normalizePath(path).split('/')
            const skillsIdx = parts.findIndex(p => p === 'skills')
            const name =
              skillsIdx >= 0 && parts[skillsIdx + 1]
                ? parts[skillsIdx + 1]
                : path
            return (
              <SkillBadge
                key={`${message.id}-skill-${idx}`}
                skill={{
                  id: `${message.id}-skill-${idx}`,
                  name: name ?? path,
                  path,
                }}
                compact
              />
            )
          })}
        </div>
      )}

      {/* Render content blocks inline if available (new format) */}
      {message.role === 'assistant' &&
      message.content_blocks &&
      message.content_blocks.length > 0 &&
      !skipToolCalls ? (
        <>
          {/* Build timeline preserving order of text and tools */}
          <div className="space-y-4">
            {(() => {
              let timeline
              try {
                timeline = buildTimeline(
                  message.content_blocks,
                  message.tool_calls ?? [],
                  preferences?.group_tool_calls_enabled ?? true
                )
              } catch (e) {
                logger.error('Failed to build timeline for message', {
                  messageId: message.id,
                  error: e,
                })
                return (
                  <div className="text-sm text-muted-foreground italic">
                    <span>[Message could not be rendered]</span>
                    {message.content && (
                      <Markdown
                        streaming={message.cancelled}
                        messageId={message.id}
                        sessionId={sessionId}
                      >
                        {message.content}
                      </Markdown>
                    )}
                  </div>
                )
              }
              // Overlay / editor replaces every text slot with one prose block.
              const replaceProse = isEditing || isEdited
              let proseSlotUsed = false
              const hasRenderedPlanItem = timeline.some(
                item => item.type === 'exitPlanMode'
              )
              const hasRenderedTextItem = timeline.some(
                item => item.type === 'text'
              )
              const fallbackAssistantIntro =
                !hasRenderedTextItem && message.role === 'assistant'
                  ? (fallbackPrePlanText ??
                    (!isDuplicatePlanTextBlock(
                      displayContent,
                      resolvedPlan.content
                    )
                      ? displayContent
                      : null))
                  : null
              const lastVisibleTextKey = [...timeline].reverse().find(item => {
                if (item.type !== 'text') return false
                const textBlockIndex = message.content_blocks?.findIndex(
                  block => block.type === 'text' && block.text === item.text
                )
                if (
                  textBlockIndex !== undefined &&
                  textBlockIndex >= 0 &&
                  hiddenPlanTextBlockIndices.has(textBlockIndex)
                ) {
                  return false
                }
                return !isDuplicatePlanTextBlock(
                  item.text,
                  resolvedPlan.content
                )
              })?.key
              return (
                <>
                  {replaceProse &&
                    !timeline.some(item => item.type === 'text') &&
                    (isEditing ? (
                      <MessageEditOverlay
                        initialText={displayedProse}
                        hasSavedOverlay={isEdited}
                        onSave={handleSaveEdit}
                        onCancel={handleCancelEdit}
                        onRevert={handleRevertEdit}
                      />
                    ) : (
                      <Markdown
                        streaming={message.cancelled ?? false}
                        messageId={message.id}
                        sessionId={sessionId}
                      >
                        {displayedProse}
                      </Markdown>
                    ))}
                  {fallbackAssistantIntro && !replaceProse && (
                    <>
                      <AssistantTextPart>
                        <Markdown
                          streaming={message.cancelled ?? false}
                          messageId={message.id}
                          sessionId={sessionId}
                        >
                          {fallbackAssistantIntro}
                        </Markdown>
                      </AssistantTextPart>
                      {!lastVisibleTextKey && durationBadge}
                    </>
                  )}
                  {timeline.map(item => (
                    <ErrorBoundary
                      key={item.key}
                      fallback={
                        <div className="text-xs text-muted-foreground italic border rounded px-2 py-1">
                          [Failed to render content]
                        </div>
                      }
                    >
                      {(() => {
                        switch (item.type) {
                          case 'thinking':
                            return (
                              <ThinkingBlock
                                thinking={item.thinking}
                                isStreaming={false}
                              />
                            )
                          case 'text': {
                            if (replaceProse) {
                              if (proseSlotUsed) return null
                              proseSlotUsed = true
                              if (isEditing) {
                                return (
                                  <MessageEditOverlay
                                    initialText={displayedProse}
                                    hasSavedOverlay={isEdited}
                                    onSave={handleSaveEdit}
                                    onCancel={handleCancelEdit}
                                    onRevert={handleRevertEdit}
                                  />
                                )
                              }
                              return (
                                <>
                                  <AssistantTextPart>
                                    <Markdown
                                      streaming={message.cancelled ?? false}
                                      messageId={message.id}
                                      sessionId={sessionId}
                                    >
                                      {displayedProse}
                                    </Markdown>
                                  </AssistantTextPart>
                                  {item.key === lastVisibleTextKey &&
                                    durationBadge}
                                </>
                              )
                            }
                            const textBlockIndex =
                              message.content_blocks?.findIndex(
                                block =>
                                  block.type === 'text' &&
                                  block.text === item.text
                              )
                            if (
                              textBlockIndex !== undefined &&
                              textBlockIndex >= 0 &&
                              hiddenPlanTextBlockIndices.has(textBlockIndex)
                            ) {
                              return null
                            }
                            if (
                              isDuplicatePlanTextBlock(
                                item.text,
                                resolvedPlan.content
                              )
                            ) {
                              return null
                            }
                            if (hasReviewFindings(item.text)) {
                              const findings = parseReviewFindings(item.text)
                              const strippedText = stripFindingBlocks(item.text)
                              return (
                                <div data-assistant-text-part="">
                                  <Markdown
                                    streaming={message.cancelled ?? false}
                                    messageId={message.id}
                                    sessionId={sessionId}
                                  >
                                    {strippedText}
                                  </Markdown>
                                  {findings.length > 0 && (
                                    <ReviewFindingsList
                                      findings={findings}
                                      sessionId={sessionId}
                                      onFix={onFixFinding}
                                      onFixAll={onFixAllFindings}
                                      isFixedFn={handleIsFindingFixed}
                                      disabled={isSending}
                                    />
                                  )}
                                  {item.key === lastVisibleTextKey &&
                                    durationBadge}
                                </div>
                              )
                            }
                            return (
                              <>
                                <AssistantTextPart>
                                  <Markdown
                                    streaming={message.cancelled ?? false}
                                    messageId={message.id}
                                    sessionId={sessionId}
                                  >
                                    {item.text}
                                  </Markdown>
                                </AssistantTextPart>
                                {item.key === lastVisibleTextKey &&
                                  durationBadge}
                              </>
                            )
                          }
                          case 'userInput':
                            return (
                              <SteeredPromptGroup
                                texts={item.texts}
                                worktreePath={worktreePath}
                                onCopyText={
                                  onCopyToInput
                                    ? handleCopySteeredText
                                    : undefined
                                }
                              />
                            )
                          case 'task':
                            return (
                              <TaskCallInline
                                taskToolCall={item.taskTool}
                                subToolCalls={item.subTools}
                                allToolCalls={message.tool_calls ?? []}
                                onFileClick={onFileClick}
                                isStreaming={false}
                              />
                            )
                          case 'standalone':
                            return (
                              <ToolCallInline
                                toolCall={item.tool}
                                onFileClick={onFileClick}
                                isStreaming={false}
                              />
                            )
                          case 'stackedGroup':
                            return (
                              <StackedGroup
                                items={item.items}
                                onFileClick={onFileClick}
                                isStreaming={false}
                              />
                            )
                          case 'askUserQuestion': {
                            // Question is answered if: (1) follow-up user message exists (Claude),
                            // (2) ephemeral Zustand state says so, or (3) tool has output (OpenCode —
                            // the tool_result is persisted in the message, surviving reloads)
                            const isAnswered =
                              hasFollowUpMessage ||
                              isQuestionAnswered(
                                message.session_id,
                                item.tool.id
                              ) ||
                              hasQuestionAnswerOutput(item.tool.output)
                            const normalizedQuestions =
                              normalizeQuestionMultipleField(
                                (getAskUserQuestions(item.tool.input) ??
                                  []) as (Question & { multiple?: boolean })[]
                              )
                            return (
                              <AskUserQuestion
                                toolCallId={item.tool.id}
                                questions={normalizedQuestions}
                                introText={item.introText}
                                hasFollowUpMessage={
                                  hasFollowUpMessage ||
                                  hasQuestionAnswerOutput(item.tool.output)
                                }
                                isSkipped={areQuestionsSkipped(
                                  message.session_id
                                )}
                                onSubmit={(toolCallId, answers) =>
                                  onQuestionAnswer(
                                    toolCallId,
                                    answers,
                                    normalizedQuestions
                                  )
                                }
                                onSkip={onQuestionSkip}
                                readOnly={isAnswered}
                                submittedAnswers={
                                  isAnswered
                                    ? getSubmittedAnswers(
                                        message.session_id,
                                        item.tool.id
                                      )
                                    : undefined
                                }
                                toolOutput={item.tool.output ?? undefined}
                              />
                            )
                          }
                          case 'enterPlanMode':
                            return (
                              <ToolCallInline
                                toolCall={item.tool}
                                onFileClick={onFileClick}
                                isStreaming={false}
                              />
                            )
                          case 'exitPlanMode': {
                            const inlinePlan = resolvePlanContent({
                              toolCalls: [item.tool],
                              messageContent: message.content,
                              contentBlocks: message.content_blocks,
                              backend,
                            }).content
                            if (inlinePlan) {
                              return (
                                <PlanDisplay
                                  content={inlinePlan}
                                  defaultCollapsed={
                                    message.plan_approved || hasFollowUpMessage
                                  }
                                />
                              )
                            }
                            const planFilePath = findPlanFilePath(
                              message.tool_calls ?? []
                            )
                            if (!planFilePath) return null
                            return (
                              <PlanDisplay
                                filePath={planFilePath}
                                defaultCollapsed={
                                  message.plan_approved || hasFollowUpMessage
                                }
                              />
                            )
                          }
                          case 'unknown':
                            return (
                              <div className="text-xs text-muted-foreground border rounded px-2 py-1">
                                Unsupported content type: &quot;{item.rawType}
                                &quot; — if you see this, please report it as a
                                bug
                              </div>
                            )
                          default:
                            return null
                        }
                      })()}
                    </ErrorBoundary>
                  ))}
                  {resolvedPlan.content && !hasRenderedPlanItem && (
                    <PlanDisplay
                      content={resolvedPlan.content}
                      defaultCollapsed={
                        message.plan_approved || hasFollowUpMessage
                      }
                    />
                  )}
                </>
              )
            })()}
          </div>
          {/* Show ExitPlanMode button after all content blocks */}
          <ExitPlanModeButton
            toolCalls={message.tool_calls}
            isApproved={message.plan_approved ?? false}
            isLatestPlanRequest={isLatestPlanRequest}
            hasFollowUpMessage={hasFollowUpMessage}
            onPlanApproval={handlePlanApproval}
            onPlanApprovalYolo={handlePlanApprovalYolo}
            onClearContextApproval={handleClearContextApproval}
            onClearContextBuildApproval={handleClearContextApprovalBuild}
            onWorktreeBuildApproval={handleWorktreeBuildApproval}
            onWorktreeYoloApproval={handleWorktreeYoloApproval}
            sessionId={sessionId}
            buttonRef={isLatestPlanRequest ? approveButtonRef : undefined}
            shortcut={approveShortcut}
            shortcutYolo={approveShortcutYolo}
            shortcutClearContext={approveShortcutClearContext}
            shortcutClearContextBuild={approveShortcutClearContextBuild}
            hideApproveButtons={hideApproveButtons}
          />
        </>
      ) : (
        <>
          {message.role === 'assistant' &&
            fallbackPrePlanText &&
            !isEditing &&
            !isEdited && (
              <>
                <AssistantTextPart>
                  <Markdown
                    streaming={message.cancelled ?? false}
                    messageId={message.id}
                    sessionId={sessionId}
                  >
                    {fallbackPrePlanText}
                  </Markdown>
                </AssistantTextPart>
                {durationBadge}
              </>
            )}
          {/* Fallback: Show tool calls first for assistant messages (old format) */}
          {message.role === 'assistant' &&
            (message.tool_calls?.length ?? 0) > 0 &&
            !skipToolCalls && (
              <ToolCallsDisplay
                toolCalls={message.tool_calls}
                sessionId={message.session_id}
                hasFollowUpMessage={hasFollowUpMessage}
                onQuestionAnswer={onQuestionAnswer}
                onQuestionSkip={onQuestionSkip}
                isQuestionAnswered={isQuestionAnswered}
                getSubmittedAnswers={getSubmittedAnswers}
                areQuestionsSkipped={areQuestionsSkipped}
              />
            )}
          {message.role === 'assistant' &&
            resolvedPlan.content &&
            (message.tool_calls?.length ?? 0) > 0 &&
            !skipToolCalls && (
              <PlanDisplay
                content={resolvedPlan.content}
                defaultCollapsed={message.plan_approved || hasFollowUpMessage}
              />
            )}
          {/* Show content after tool calls */}
          {(shouldRenderDisplayContent || isEditing || isEdited) && (
            <div>
              {isEditing ? (
                <MessageEditOverlay
                  initialText={displayedProse}
                  hasSavedOverlay={isEdited}
                  onSave={handleSaveEdit}
                  onCancel={handleCancelEdit}
                  onRevert={handleRevertEdit}
                />
              ) : message.role === 'assistant' &&
                !isEdited &&
                hasReviewFindings(displayContent) ? (
                <>
                  <AssistantTextPart>
                    <Markdown
                      streaming={message.cancelled ?? false}
                      messageId={message.id}
                      sessionId={sessionId}
                    >
                      {stripFindingBlocks(displayContent)}
                    </Markdown>
                  </AssistantTextPart>
                  <ReviewFindingsList
                    findings={parseReviewFindings(displayContent)}
                    sessionId={sessionId}
                    onFix={onFixFinding}
                    onFixAll={onFixAllFindings}
                    isFixedFn={handleIsFindingFixed}
                    disabled={isSending}
                  />
                  {!fallbackPrePlanText && durationBadge}
                </>
              ) : message.role === 'user' ? (
                <Markdown
                  variant="user"
                  breaks
                  messageId={message.id}
                  sessionId={sessionId}
                  className="min-w-0 break-words [overflow-wrap:anywhere]"
                >
                  {displayedProse}
                </Markdown>
              ) : (
                <>
                  <AssistantTextPart>
                    <Markdown
                      streaming={message.cancelled ?? false}
                      messageId={message.id}
                      sessionId={sessionId}
                    >
                      {isEdited ? displayedProse : displayContent}
                    </Markdown>
                  </AssistantTextPart>
                  {!fallbackPrePlanText && durationBadge}
                </>
              )}
            </div>
          )}
          {/* Show ExitPlanMode button after content */}
          {message.role === 'assistant' &&
            (message.tool_calls?.length ?? 0) > 0 &&
            !skipToolCalls && (
              <ExitPlanModeButton
                toolCalls={message.tool_calls}
                isApproved={message.plan_approved ?? false}
                isLatestPlanRequest={isLatestPlanRequest}
                hasFollowUpMessage={hasFollowUpMessage}
                onPlanApproval={handlePlanApproval}
                onPlanApprovalYolo={handlePlanApprovalYolo}
                onClearContextApproval={handleClearContextApproval}
                onClearContextBuildApproval={handleClearContextApprovalBuild}
                onWorktreeBuildApproval={handleWorktreeBuildApproval}
                onWorktreeYoloApproval={handleWorktreeYoloApproval}
                sessionId={sessionId}
                buttonRef={isLatestPlanRequest ? approveButtonRef : undefined}
                shortcut={approveShortcut}
                shortcutYolo={approveShortcutYolo}
                shortcutClearContext={approveShortcutClearContext}
                shortcutClearContextBuild={approveShortcutClearContextBuild}
              />
            )}
        </>
      )}

      {/* Show edited files at the bottom of assistant messages */}
      {message.role === 'assistant' &&
        (message.tool_calls?.length ?? 0) > 0 &&
        !skipToolCalls && (
          <EditedFilesDisplay
            toolCalls={message.tool_calls}
            worktreePath={worktreePath}
            getMessages={getMessages}
            messageIndex={messageIndex}
          />
        )}

      {message.cancelled && !hideCancelledIndicator && (
        <span className="text-xs text-muted-foreground/50 italic">
          (cancelled)
        </span>
      )}

      {/* [STRAJK FORK] Single footer row per assistant response: duration,
          fork, copy. Upstream renders the duration inline after the last text
          block and the copy button on its own right-aligned row below the
          message; adding fork on top of that stacked three near-empty lines
          under every response, so they're merged into one line here.
          Fork lets users branch a session from any past response without
          leaving the message they're reading; it's disabled while the mutation
          is in flight to prevent double-clicks creating two identical forks. */}
      {message.role === 'assistant' &&
        (timestampLabel ||
          durationText ||
          showContent ||
          assistantResponse) && (
          <div className="mt-1 flex min-h-4 items-center gap-1">
            {timestampLabel}
            {durationText && (
              <span className="px-0.5 text-xs leading-4 text-muted-foreground/40 tabular-nums font-mono">
                {durationText}
              </span>
            )}
            {showContent && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Fork session from this message"
                    onClick={handleForkAtMessage}
                    disabled={forkMutation.isPending}
                    className={ASSISTANT_FOOTER_BUTTON_CLASS}
                  >
                    <GitBranch className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Fork session from this message</TooltipContent>
              </Tooltip>
            )}
            {/* Zen mode hides response chrome — upstream gated its own copy row
                on !zenMode, and that gate has to survive the move into this
                unified footer. */}
            {!zenMode && assistantResponse && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Copy response to clipboard"
                    onClick={handleCopyAssistantResponse}
                    className={ASSISTANT_FOOTER_BUTTON_CLASS}
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                    <span>Copy</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>Copy response</TooltipContent>
              </Tooltip>
            )}
            {!zenMode && canEdit && !isEditing && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Edit response"
                    onClick={handleStartEdit}
                    className={ASSISTANT_FOOTER_BUTTON_CLASS}
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                    <span>Edit</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>Edit response (display only)</TooltipContent>
              </Tooltip>
            )}
            {isEdited && !isEditing && (
              <span className="px-0.5 text-[11px] leading-4 text-muted-foreground/50">
                Edited
              </span>
            )}
          </div>
        )}

      {/* [STRAJK FORK] Clickable follow-up suggestions (see xx-recap-followups.md) */}
      {message.role === 'assistant' && followUps.length > 0 && (
        <FollowUps items={followUps} sessionId={message.session_id} />
      )}
    </>
  )

  const messageRow = (
    <div
      className={cn(
        'w-full min-w-0',
        message.role === 'user' && 'flex justify-end'
      )}
    >
      {message.role === 'user' ? (
        <div
          className="group flex max-w-[85%] min-w-0 flex-col items-end gap-1 sm:max-w-[70%]"
          data-message-id={message.id}
          data-message-role={message.role}
        >
          <div
            data-message-bubble=""
            className={cn(
              'border rounded-lg px-3 py-2 min-w-0 max-w-full break-words [overflow-wrap:anywhere]',
              // dark: classes always undo the inversion under dark theme,
              // so light theme is the only state where the swap is visible
              invertUserMessages
                ? 'bg-foreground text-background border-foreground dark:bg-muted/20 dark:text-foreground dark:border-border'
                : 'bg-muted/20 text-foreground border-border'
            )}
          >
            {messageBoxContent}
            {!zenMode && message.model && (
              <div
                className={cn(
                  'mt-1.5',
                  // Badges use text-muted-foreground/50 which is invisible on
                  // the inverted dark fill in light theme — force a light tint
                  // for descendants, then dark: lets them keep original look.
                  invertUserMessages &&
                    '[&_*]:!text-background/60 dark:[&_*]:!text-muted-foreground/50'
                )}
              >
                <MessageSettingsBadges
                  model={message.model}
                  executionMode={message.execution_mode}
                  thinkingLevel={message.thinking_level}
                  effortLevel={message.effort_level}
                  isCursor={message.model.startsWith('cursor/')}
                />
              </div>
            )}
          </div>
          {/* Timestamp + actions under the prompt (restore only after
              finished turns with file edits). Time stays visible in zen;
              the action buttons do not. */}
          {(timestampLabel || !zenMode) && (
            <div className="flex shrink-0 items-center gap-1 pr-0.5">
              {timestampLabel}
              {!zenMode && (
                <>
                  {showTurnRestore && (
                    <CheckpointTurnRestoreButton
                      userMessageId={message.id}
                      worktreeId={worktreeId}
                      hasFileEdits
                      variant="userBubble"
                      className="mt-0"
                    />
                  )}
                  {onCopyToInput && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Copy message to input"
                          onClick={handleCopyToInput}
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] cursor-pointer transition-colors text-muted-foreground/80 hover:bg-muted/50 hover:text-foreground focus-visible:text-foreground [@media(pointer:fine)]:text-muted-foreground/0 [@media(pointer:fine)]:group-hover:text-muted-foreground/70"
                        >
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                          <span>Copy</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Copy to clipboard</TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Review wording"
                        onClick={handleReviewWording}
                        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] cursor-pointer transition-colors text-muted-foreground/80 hover:bg-muted/50 hover:text-foreground focus-visible:text-foreground [@media(pointer:fine)]:text-muted-foreground/0 [@media(pointer:fine)]:group-hover:text-muted-foreground/70"
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>Wording</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Review wording</TooltipContent>
                  </Tooltip>
                  {canEdit && !isEditing && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Edit message"
                          onClick={handleStartEdit}
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] cursor-pointer transition-colors text-muted-foreground/80 hover:bg-muted/50 hover:text-foreground focus-visible:text-foreground [@media(pointer:fine)]:text-muted-foreground/0 [@media(pointer:fine)]:group-hover:text-muted-foreground/70"
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0" />
                          <span>Edit</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        Edit message (display only)
                      </TooltipContent>
                    </Tooltip>
                  )}
                  {isEdited && !isEditing && (
                    <span className="px-0.5 text-[11px] leading-4 text-muted-foreground/50">
                      Edited
                    </span>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          className="group relative text-foreground/90 w-full min-w-0 break-words"
          data-message-id={message.id}
          data-message-role={message.role}
        >
          {/* [STRAJK FORK] Upstream's right-aligned copy row moved into the
              unified assistant footer inside `messageBoxContent`. */}
          {messageBoxContent}
        </div>
      )}
    </div>
  )

  // Custom right-click menu replaces the unusable browser default on the thread.
  if (message.role === 'user') {
    return (
      <MessageThreadContextMenu
        messageText={displayedProse}
        copyMessageLabel="Copy message"
        onCopyMessage={onCopyToInput ? handleCopyToInput : undefined}
        onEditMessage={canEdit && !isEditing ? handleStartEdit : undefined}
        onCopyOriginal={isEdited ? handleCopyOriginal : undefined}
        onReviewWording={zenMode ? undefined : handleReviewWording}
      >
        {messageRow}
      </MessageThreadContextMenu>
    )
  }

  return (
    <MessageThreadContextMenu
      messageText={displayedProse}
      copyMessageLabel="Copy response"
      onCopyMessage={
        displayedProse.trim() ? handleCopyAssistantResponse : undefined
      }
      onEditMessage={canEdit && !isEditing ? handleStartEdit : undefined}
      onCopyOriginal={isEdited ? handleCopyOriginal : undefined}
    >
      {messageRow}
    </MessageThreadContextMenu>
  )
})
