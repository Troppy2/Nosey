import { Layers, MessageSquare } from "lucide-react";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, SparklesIcon } from "../icons";
import KojoMascot from "./KojoMascot";
import { ReactNode, useEffect, useRef, useState } from "react";
import { generateFlashcards, kojoChatStream } from "../lib/api";
import { cardCountFor, selectionCardPrompt } from "../lib/selectionCards";
import { toast } from "../lib/toast";
import { useNavigate } from "react-router-dom";
import { Spinner } from "./Loaders";
import { MarkdownContent } from "./MarkdownContent";
import { useSettings } from "../lib/useSettings";

type Position = { x: number; y: number };

type Props = {
  folderId: number;
  folderName: string;
  children: ReactNode;
  /** When provided, "Ask Kojo" inserts into the parent's chat input instead of opening a panel. */
  onAskKojo?: (text: string) => void;
};

type Mode = "toolbar" | "explain";

const TEXT_TRUNCATE_LEN = 120;
const PANEL_WIDTH = 480;
const TOOLBAR_MIN_WIDTH = 240;

export function SelectionKojoAssistant({ folderId, folderName, children, onAskKojo }: Props) {
  const { generationProvider } = useSettings();
  const scopeRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isOpenRef = useRef(false);
  const modeRef = useRef<Mode>("toolbar");
  const suppressDismissRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDragging = useRef(false);
  const dragOffset = useRef<Position>({ x: 0, y: 0 });

  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [mode, setMode] = useState<Mode>("toolbar");
  const [response, setResponse] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNumber, setRetryNumber] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [textExpanded, setTextExpanded] = useState(false);
  // Cards Kojo made from this selection (null until made), and whether it is making them.
  const [cardsMade, setCardsMade] = useState<number | null>(null);
  const [makingCards, setMakingCards] = useState(false);
  const navigate = useNavigate();
  const [flashcardError, setFlashcardError] = useState<string | null>(null);

  isOpenRef.current = isOpen;
  modeRef.current = mode;

  useEffect(() => {
    function handleMouseUp(event: MouseEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (isOpenRef.current) return;

      window.setTimeout(() => {
        const selection = window.getSelection();
        const text = selection?.toString().trim() ?? "";
        if (!selection || selection.isCollapsed || !text) return;

        const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        const scope = scopeRef.current;
        if (!range || !scope) return;

        const commonAncestor = range.commonAncestorContainer;
        const anchorNode =
          commonAncestor.nodeType === Node.TEXT_NODE
            ? commonAncestor.parentElement
            : (commonAncestor as Element);
        if (!anchorNode || !scope.contains(anchorNode)) return;

        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) return;

        const toolbarW = Math.min(PANEL_WIDTH, window.innerWidth - 32);
        const rawX = rect.left + rect.width / 2 - TOOLBAR_MIN_WIDTH / 2;
        const x = Math.max(16, Math.min(rawX, window.innerWidth - TOOLBAR_MIN_WIDTH - 16));
        const aboveY = rect.top - 50;
        const belowY = rect.bottom + 10;
        const y = aboveY > 60 ? aboveY : belowY;

        void toolbarW; // suppress unused

        setSelectedText(text);
        setPosition({ x, y: Math.max(16, y) });
        setResponse(null);
        setError(null);
        setCardsMade(null);
        setFlashcardError(null);
        setTextExpanded(false);
        setMode("toolbar");
        setIsOpen(true);
      }, 0);
    }

    function handleSelectionChange() {
      if (!isOpenRef.current || modeRef.current !== "toolbar") return;
      if (suppressDismissRef.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
        setDismissing(true);
        dismissTimerRef.current = setTimeout(() => {
          dismissTimerRef.current = null;
          setDismissing(false);
          setIsOpen(false);
          setSelectedText(null);
          setPosition(null);
          setResponse(null);
          setError(null);
          setTextExpanded(false);
          setCardsMade(null);
          setFlashcardError(null);
          setMode("toolbar");
          isDragging.current = false;
        }, 180);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("keyup", handleEscape);
    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("keyup", handleEscape);
    };
  }, []);

  // Request lifetime follows the selection and explicit retries, not token
  // updates. Closing/back/unmount aborts the request and ignores late events.
  useEffect(() => {
    if (mode !== "explain" || !selectedText) {
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    let timedOut = false;
    let active = true;
    const started = Date.now();
    setResponse(null);
    setError(null);
    setIsLoading(true);
    setElapsedSeconds(0);
    const ticker = window.setInterval(() => setElapsedSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    const deadline = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
      setResponse(null);
      setError("Kojo took too long to reply. Try again.");
      setIsLoading(false);
      window.clearInterval(ticker);
    }, 60000);

    async function explainSelection() {
      const prompt = [
        "You are Kojo, a study companion.",
        "Explain the selected text in simple terms and describe what the question is asking.",
        "Do not give the direct answer.",
        "Focus on reasoning, context, and how to approach it.",
        "Use clear, concise language and include math formatting if present.",
        "",
        `Folder: ${folderName}`,
        `Selected text:\n${selectedText}`,
      ].join("\n");
      let streamed = "";
      const onDelta = (delta: string) => {
        if (!active || controller.signal.aborted) return;
        streamed += delta;
        setResponse(streamed);
      };
      try {
        const result = await kojoChatStream(
          folderId, prompt, onDelta, generationProvider, undefined, undefined, undefined, controller.signal,
        );
        if (!active || controller.signal.aborted) return;
        if (!result.response.trim()) throw new Error("Kojo returned an empty explanation. Try again.");
        setResponse(result.response);
      } catch (err) {
        if (!active || (controller.signal.aborted && !timedOut)) return;
        setResponse(null);
        setError(timedOut ? "Kojo took too long to reply. Try again."
          : err instanceof Error ? err.message : "Kojo could not explain this selection.");
      } finally {
        window.clearTimeout(deadline);
        window.clearInterval(ticker);
        if (active && !controller.signal.aborted) setIsLoading(false);
      }
    }
    void explainSelection();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(deadline);
      window.clearInterval(ticker);
    };
  }, [mode, folderId, folderName, selectedText, retryNumber, generationProvider]);

  function close() {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setDismissing(false);
    setIsOpen(false);
    setSelectedText(null);
    setPosition(null);
    setResponse(null);
    setError(null);
    setTextExpanded(false);
    setCardsMade(null);
    setFlashcardError(null);
    setMode("toolbar");
    isDragging.current = false;
  }

  function handleAskKojo() {
    if (!selectedText) return;
    if (onAskKojo) {
      onAskKojo(selectedText);
      close();
      return;
    }
    // Expand panel width for full explain mode
    if (position) {
      const panelW = Math.min(PANEL_WIDTH, window.innerWidth - 32);
      const rawX = position.x + TOOLBAR_MIN_WIDTH / 2 - panelW / 2;
      const x = Math.max(16, Math.min(rawX, window.innerWidth - panelW - 16));
      const panelH = Math.min(560, window.innerHeight - 48);
      const y = Math.max(16, Math.min(position.y, window.innerHeight - panelH - 16));
      setPosition((p) => p ? { x, y } : p);
    }
    setMode("explain");
  }

  // Kojo writes real cards (question and answer) from the highlighted passage and saves
  // them to this folder. It used to save the raw text with a placeholder back.
  async function handleMakeFlashcard() {
    if (!selectedText || !folderId || makingCards) return;
    setCardsMade(null);
    setFlashcardError(null);
    setMakingCards(true);
    try {
      const cards = await generateFlashcards(folderId, {
        prompt: selectionCardPrompt(selectedText),
        count: cardCountFor(selectedText),
        provider: generationProvider,
        enableFallback: false,
      });
      if (!cards.length) throw new Error("Kojo couldn't find anything to quiz here. Try selecting a bit more.");
      setCardsMade(cards.length);
      toast.success(cards.length === 1 ? "Kojo made a card" : `Kojo made ${cards.length} cards`, `Saved to ${folderName || "this folder"}`, {
        label: "Open",
        onClick: () => navigate(`/flashcards/${folderId}`),
      });
      setTimeout(close, 1600);
    } catch (err) {
      setFlashcardError(err instanceof Error ? err.message : "Kojo couldn't make cards from this. Try again.");
    } finally {
      setMakingCards(false);
    }
  }

  function handleDragStart(event: React.MouseEvent) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragOffset.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    isDragging.current = true;

    function onMove(e: MouseEvent) {
      if (!isDragging.current || !panelRef.current) return;
      const panelW = panelRef.current.offsetWidth;
      const panelH = panelRef.current.offsetHeight;
      const x = Math.max(0, Math.min(e.clientX - dragOffset.current.x, window.innerWidth - panelW));
      const y = Math.max(0, Math.min(e.clientY - dragOffset.current.y, window.innerHeight - panelH));
      setPosition({ x, y });
    }

    function onUp() {
      isDragging.current = false;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    }

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  const needsTruncation = !!selectedText && selectedText.length > TEXT_TRUNCATE_LEN;
  const displayText =
    needsTruncation && !textExpanded ? selectedText!.slice(0, TEXT_TRUNCATE_LEN) + "…" : selectedText;

  if (!isOpen || !selectedText) {
    return <div ref={scopeRef} className="selection-kojo-scope">{children}</div>;
  }

  // ── Compact action toolbar ──────────────────────────────────────────────────
  if (mode === "toolbar") {
    return (
      <div ref={scopeRef} className="selection-kojo-scope">
        {children}
        <div
          className={`sel-kojo-toolbar${dismissing ? " sel-kojo-toolbar--dismissing" : ""}`}
          style={position ? { left: `${position.x}px`, top: `${position.y}px` } : undefined}
          role="toolbar"
          aria-label="Selection actions"
          onMouseDown={() => {
            suppressDismissRef.current = true;
            setTimeout(() => { suppressDismissRef.current = false; }, 300);
          }}
        >
          <button className="sel-kojo-btn sel-kojo-btn--primary" type="button" onClick={handleAskKojo}>
            <SparklesIcon size={12} />
            Ask Kojo
          </button>
          <div className="sel-kojo-toolbar-sep" />
          <button
            className={`sel-kojo-btn${cardsMade ? " sel-kojo-btn--done" : ""}`}
            type="button"
            onClick={() => void handleMakeFlashcard()}
            disabled={cardsMade != null || makingCards}
          >
            {makingCards ? <Spinner size="xs" label="Making cards" /> : <Layers size={13} />}
            {makingCards ? "Making cards" : cardsMade ? `Made ${cardsMade}` : "Flashcards"}
          </button>
          {flashcardError && (
            <span className="sel-kojo-error">{flashcardError}</span>
          )}
          <div className="sel-kojo-toolbar-sep" />
          <button className="sel-kojo-btn sel-kojo-btn--close" type="button" onClick={close} aria-label="Close">
            <CloseIcon size={12} />
          </button>
        </div>
      </div>
    );
  }

  // ── Full explanation panel ──────────────────────────────────────────────────
  return (
    <div ref={scopeRef} className="selection-kojo-scope">
      {children}

      <div
        ref={panelRef}
        className="selection-kojo-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Kojo explanation"
        style={position ? { left: `${position.x}px`, top: `${position.y}px` } : undefined}
      >
        {/* Drag handle header */}
        <div className="selection-kojo-header kojo-header" onMouseDown={handleDragStart}>
          <div className="kojo-header-left">
            <div className="kojo-avatar">
              <KojoMascot state={isLoading ? "loading" : "idle"} />
            </div>
            <div className="kojo-header-info">
              <span className="kojo-header-name">
                <SparklesIcon size={13} className="kojo-title-icon" />
                Kojo
              </span>
              <span className="kojo-header-sub">{folderName}</span>
            </div>
          </div>

          <div className="kojo-header-actions">
            <button
              className="kojo-header-btn"
              type="button"
              onClick={() => { setMode("toolbar"); setResponse(null); setError(null); }}
              aria-label="Back to actions"
              title="Back"
            >
              <MessageSquare size={16} />
            </button>
            <button className="kojo-header-btn" type="button" onClick={close} aria-label="Close">
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        {/* Unified body */}
        <div className="selection-kojo-body">
          {/* Selected text section */}
          <div className="selection-kojo-quote">
            <span className="eyebrow">Selected text</span>
            <p className="selection-kojo-quote-text">{displayText}</p>
            {needsTruncation && (
              <button
                className="selection-kojo-see-more"
                type="button"
                onClick={() => setTextExpanded((v) => !v)}
              >
                {textExpanded ? (
                  <><ChevronUpIcon size={13} /> Show less</>
                ) : (
                  <><ChevronDownIcon size={13} /> See more</>
                )}
              </button>
            )}
          </div>

          {/* Explanation section */}
          <div className="selection-kojo-explanation">
            {error ? (
              <div role="alert">
                <p className="kojo-error">{error}</p>
                <button type="button" className="sel-kojo-footer-btn" onClick={() => setRetryNumber((n) => n + 1)}>
                  Try again
                </button>
              </div>
            ) : response ? (
              <MarkdownContent content={response} />
            ) : isLoading ? (
              <div>
                <p role="status" aria-live="polite" className="muted small">
                  {elapsedSeconds < 10 ? "Preparing your explanation..." : "Still working on your explanation..."}
                  <span aria-hidden="true"> {elapsedSeconds}s</span>
                </p>
                <div className="sel-kojo-skeleton" aria-hidden="true">
                  <div className="sel-kojo-skeleton-line" style={{ width: "88%" }} />
                  <div className="sel-kojo-skeleton-line" style={{ width: "76%" }} />
                  <div className="sel-kojo-skeleton-line" style={{ width: "92%" }} />
                  <div className="sel-kojo-skeleton-line" style={{ width: "60%" }} />
                </div>
              </div>
            ) : null}
            {isLoading && (
              <button type="button" className="sel-kojo-footer-btn" onClick={close}>Cancel</button>
            )}
          </div>
        </div>

        {/* Panel footer */}
        <div className="selection-kojo-footer">
          <button
            className={`sel-kojo-footer-btn${cardsMade ? " sel-kojo-footer-btn--done" : ""}`}
            type="button"
            onClick={() => void handleMakeFlashcard()}
            disabled={cardsMade != null || makingCards || isLoading}
          >
            {makingCards ? <Spinner size="xs" label="Making cards" /> : <Layers size={13} />}
            {makingCards
              ? "Kojo is making cards"
              : cardsMade
                ? `Kojo made ${cardsMade} ${cardsMade === 1 ? "card" : "cards"}`
                : "Make flashcards"}
          </button>
          {flashcardError && <span className="sel-kojo-footer-error">{flashcardError}</span>}
        </div>
      </div>
    </div>
  );
}
