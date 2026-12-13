import { KojoStreamError } from "../lib/api";
import { Lock, Maximize2, Minimize2, Send } from "lucide-react";
import { AlertIcon, ArrowDownIcon, CloseIcon, SparklesIcon } from "../icons";
import KojoMascot from "./KojoMascot";
import { KojoHintCarousel } from "./KojoHintCarousel";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  createGeneralKojoConversation,
  fetchTestKojoConversationId,
  findKojoConversation,
  kojoChatGeneral,
  kojoChatGeneralStream,
  scopeKey,
} from "../lib/api";
import type { KojoMessage, KojoTestRef } from "../lib/types";
import { KojoMessageRow } from "./KojoChat";
import { SlashCommandMenu, type CommandOption } from "./SlashCommandMenu";
import { useChatScroll } from "../lib/useChatScroll";
import "../styles/components/kojo-help-chat.css";

export interface KojoHelpChatProps {
  /** Stable per-context id (e.g. a problem slug or test id) used to look up
   * the backing conversation. Scoped per user via scopeKey() before writing
   * to localStorage. */
  storageKey: string;
  /** Header subtitle, e.g. the problem title or test name. */
  subtitle: string;
  embedded?: boolean;
  onClose?: () => void;
  /** In-test Kojo: reopen the chat the server has for this test. */
  testId?: number;
  /** Ephemeral per-turn grounding (problem statement + code, or the current
   * test question) sent alongside each message but never persisted as a
   * visible chat bubble. */
  buildContext: () => string;
  /** In-test Kojo only: the test + current question, so the backend loads the
   * question itself and applies the in-test tutor rules. */
  buildTestRef?: () => KojoTestRef | null;
  /** Standing instruction/guardrail, e.g. "give hints, never the full answer". */
  customInstruction?: string;
  strictness?: string;
  /** KojoCode interviewer persona (startup | local | bigtech) sent per turn to
   * cap how much Kojo helps. Omit for non-KojoCode uses. */
  interviewerMode?: string;
  provider?: string;
  /** Prefilled composer text shown the first time this thread is opened empty. */
  initialDraft?: string;
  suggestions?: string[];
  /** Optional banner shown under the header (LeetCode's hint-contract notice). */
  contractNote?: string;
  slashCommands?: CommandOption[];
  disabled?: boolean;
  disabledNote?: string;
  emptyTitle?: string;
  emptySub?: string;
}

function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

const DEFAULT_SUGGESTIONS = [
  "Explain what this is really asking",
  "Give me a hint without the full answer",
  "What concept should I review first?",
];

export function KojoHelpChat({
  storageKey,
  subtitle,
  embedded = false,
  onClose,
  testId,
  buildContext,
  buildTestRef,
  customInstruction,
  strictness,
  interviewerMode,
  provider,
  initialDraft,
  suggestions = DEFAULT_SUGGESTIONS,
  contractNote,
  slashCommands,
  disabled = false,
  disabledNote,
  emptyTitle = "Hi, I'm Kojo",
  emptySub = "Ask me anything about this. I'll guide your thinking instead of handing over the answer.",
}: KojoHelpChatProps) {
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<KojoMessage[]>([]);
  const [input, setInputState] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadingThread, setLoadingThread] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadKey = scopeKey(`nosey_kojo_thread_${storageKey}`);
  const draftKey = scopeKey(`nosey_kojo_draft_${storageKey}`);

  // Unsent text survives closing the chat, the page or the browser.
  function setInput(value: string) {
    setInputState(value);
    try {
      if (value) localStorage.setItem(draftKey, value);
      else localStorage.removeItem(draftKey);
    } catch { /* storage full or blocked: the text just is not kept */ }
  }

  // Auto-scroll + "scroll to latest" button state. Watches `loadingThread` so
  // the bottom snaps to once the conversation history finishes loading.
  const { containerRef: messagesRef, endRef: bottomRef, atBottom, scrollToBottom } = useChatScroll({
    deps: [messages, isLoading, loadingThread, conversationId],
  });

  // Resolve (or create) the conversation backing this context. A test's chat is
  // found on the server; otherwise a conversation id pointer in localStorage
  // names it. A new one is created only when neither exists.
  useEffect(() => {
    let cancelled = false;
    async function loadOrCreate() {
      setLoadingThread(true);
      setError(null);
      setConversationId(null);
      setMessages([]);
      const draft = readDraft(draftKey);
      setInputState(draft);
      try {
        const savedId = Number(localStorage.getItem(threadKey) || "");
        const linkedId = testId ? await fetchTestKojoConversationId(testId) : null;
        let existing = linkedId ? await findKojoConversation(linkedId) : null;
        if (!existing && savedId && savedId !== linkedId) existing = await findKojoConversation(savedId);
        const id = existing ? existing.id : (await createGeneralKojoConversation()).id;
        // A superseded load must not repoint the saved chat.
        if (cancelled) return;
        localStorage.setItem(threadKey, String(id));
        setConversationId(id);
        setMessages(existing?.messages ?? []);
        if (!existing?.messages.length && initialDraft && !draft) setInputState(initialDraft);
      } catch {
        if (!cancelled) setError("Kojo couldn't open this chat. Close Kojo and open it again to retry.");
      }
      if (!cancelled) setLoadingThread(false);
    }
    void loadOrCreate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    if (!embedded && !loadingThread) inputRef.current?.focus();
  }, [embedded, loadingThread]);

  // Fit the composer to its text, typed or restored.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (input) el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input, loadingThread]);

  useEffect(() => {
    if (embedded) return;
    document.body.style.overflow = isFullscreen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [embedded, isFullscreen]);

  const showsCommands = !!slashCommands?.length && input.trimStart().startsWith("/");
  const inputDisabled = isLoading || disabled || loadingThread || conversationId == null;

  function selectCommand(command: CommandOption) {
    setInput("");
    void handleSend(command.prompt);
  }

  async function handleSend(text?: string) {
    const messageText = (text ?? input).trim();
    if (!messageText || isLoading || disabled || conversationId == null) return;

    const userMsg: KojoMessage = {
      id: Date.now(),
      role: "user",
      content: messageText,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);
    setError(null);

    const context = buildContext();
    const testRef = buildTestRef?.() ?? null;

    // Streaming assistant bubble. The placeholder is inserted on the first
    // delta so the "thinking" indicator shows until real text arrives.
    const tempId = Date.now() + 1;
    let streamed = "";
    let placed = false;
    const onDelta = (delta: string) => {
      streamed += delta;
      if (!placed) {
        placed = true;
        setIsLoading(false);
        setMessages((prev) => [
          ...prev,
          { id: tempId, role: "assistant", content: streamed, created_at: new Date().toISOString() },
        ]);
      } else {
        setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, content: streamed } : m)));
      }
    };

    try {
      let result;
      try {
        result = await kojoChatGeneralStream(
          conversationId, messageText, onDelta, provider, strictness, customInstruction, undefined, context, interviewerMode,
          testRef,
        );
      } catch (streamErr) {
        // If the stream failed before producing any text, fall back to the
        // non-streamed endpoint so a transient stream issue still answers.
        if (placed || streamErr instanceof KojoStreamError) throw streamErr;
        result = await kojoChatGeneral(
          conversationId, messageText, provider, strictness, customInstruction, context, interviewerMode, testRef,
        );
      }
      const assistantMsg: KojoMessage = {
        id: result.message_id,
        role: "assistant",
        content: result.response,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId && m.id !== userMsg.id),
        { ...userMsg, id: result.message_id - 1 },
        assistantMsg,
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kojo failed to respond. Try again.");
      // Not sent: hand the text back rather than lose it.
      setMessages((prev) => prev.filter((m) => m.id !== tempId && m.id !== userMsg.id));
      setInput(messageText);
    } finally {
      setIsLoading(false);
      inputRef.current?.focus();
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
  }

  return (
    <>
      {!embedded && !isFullscreen && <div className="kojo-backdrop" onClick={onClose} aria-hidden="true" />}
      <div
        className={`kojo-panel kojo-panel--help${isFullscreen ? " kojo-panel--fullscreen" : ""}`}
        role={embedded ? "region" : "dialog"}
        aria-label="Ask Kojo"
      >
        {/* ── Header ── */}
        <div className="kojo-header">
          <div className="kojo-header-left">
            <div className="kojo-avatar">
              <KojoMascot state={isLoading ? "loading" : "idle"} />
            </div>
            <div className="kojo-header-info">
              <span className="kojo-header-name">
                <SparklesIcon size={13} className="kojo-title-icon" />
                Kojo
              </span>
              <span className="kojo-header-sub">{subtitle}</span>
            </div>
          </div>

          {!embedded && <div className="kojo-header-actions">
            <button
              className="kojo-header-btn"
              onClick={() => setIsFullscreen((f) => !f)}
              type="button"
              aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
              title={isFullscreen ? "Exit full screen" : "Full screen"}
            >
              {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            <button className="kojo-header-btn" onClick={onClose} type="button" aria-label="Close Kojo" title="Close">
              <CloseIcon size={18} />
            </button>
          </div>}
        </div>

        {contractNote ? (
          <div className="lc-kojo-contract">
            <p>{contractNote}</p>
          </div>
        ) : null}

        {/* ── Messages ── */}
        <div className="kojo-messages" ref={messagesRef}>
          <div className="kojo-messages-inner">
            {loadingThread ? (
              <div className="kojo-thread-loading" role="status">
                <span className="loader" aria-hidden="true" />
                <span>Opening this chat</span>
              </div>
            ) : messages.length === 0 && !isLoading ? (
              <div className="kojo-empty">
                <div className="kojo-empty-icon">
                  <KojoMascot state="idle" />
                </div>
                <p className="kojo-empty-title">{emptyTitle}</p>
                <p className="kojo-empty-sub">{emptySub}</p>
                <div className="kojo-suggestions">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      className="kojo-suggestion"
                      onClick={() => handleSend(s)}
                      type="button"
                      disabled={disabled}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => <KojoMessageRow key={msg.id} msg={msg} />)
            )}

            {isLoading && (
              <div className="kojo-message kojo-message--assistant">
                <div className="kojo-msg-avatar kojo-msg-avatar--working"><KojoMascot state="loading" /></div>
                <div className="kojo-message-body">
                  <div className="kojo-message-meta">
                    <span className="kojo-message-label">Kojo</span>
                    <span className="kojo-message-time kojo-thinking-label">thinking…</span>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="kojo-error">
                <AlertIcon size={14} />
                <span>{error}</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* ── Input ── */}
        <div className="kojo-input-area">
          <button
            type="button"
            className="kojo-scroll-bottom"
            hidden={atBottom}
            onClick={() => scrollToBottom()}
            aria-label="Scroll to latest message"
            title="Scroll to latest message"
          >
            <ArrowDownIcon size={16} />
          </button>

          {disabled && disabledNote ? (
            <p className="kojo-input-label kojo-input-label--locked">
              <Lock size={11} /> {disabledNote}
            </p>
          ) : null}
          <div className={isFullscreen ? "kojo-input-row" : undefined}>
            <div className="kojo-input-wrap">
              <textarea
                ref={inputRef}
                className="kojo-input"
                rows={1}
                placeholder={slashCommands?.length ? "Ask Kojo anything, or type / for commands" : "Ask Kojo anything…"}
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                disabled={inputDisabled}
              />
              {showsCommands ? (
                <div className="kojo-slash-menu-anchor">
                  <SlashCommandMenu commands={slashCommands!} onSelect={selectCommand} />
                </div>
              ) : null}
              <button
                className="kojo-send"
                onClick={() => handleSend()}
                disabled={!input.trim() || inputDisabled}
                type="button"
                aria-label="Send"
              >
                <Send size={15} />
              </button>
            </div>
          </div>
          <div className="kojo-input-footer">
            <KojoHintCarousel className="kojo-input-hint" hint="Enter · Shift+Enter for new line" />
          </div>
        </div>
      </div>
    </>
  );
}
