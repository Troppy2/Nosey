import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import "../styles/components/sd-units.css";
import { flagSystemDesignModule } from "../lib/api";
import { toast } from "../lib/toast";
import type { SystemDesignFlagPart } from "../lib/types";
import { Button } from "./Button";
import { Dropdown, type DropdownOption } from "./Dropdown";
import { TextArea } from "./Field";
import { FormError } from "./FormError";

type Props = {
  conceptId: string;
  title: string;
  /** Parts this module has, offered as "where is it". */
  parts: Array<{ key: SystemDesignFlagPart; label: string }>;
  onClose: () => void;
};

const MAX_NOTE = 2000;

/**
 * "Flag this": the learner reports something that looks wrong in a module.
 * The curriculum is drafted and book-checked rather than reviewed up front, so
 * this is how mistakes get back to be fixed.
 */
export function SdFlagModal({ conceptId, title, parts, onClose }: Props) {
  const [part, setPart] = useState<SystemDesignFlagPart>("general");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Typed text or a request in flight: Escape and the backdrop must not lose it.
  const locked = sending || note.trim().length > 0;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !locked) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, onClose]);

  async function send() {
    if (!note.trim()) {
      setError("Say what looks wrong.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      await flagSystemDesignModule(conceptId, part === "general" ? null : part, note.trim());
      toast.success("Flag sent", "Thanks. It gets checked against the book and fixed.");
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not send that flag.");
      setSending(false);
    }
  }

  const options: DropdownOption<SystemDesignFlagPart>[] = [
    { value: "general", label: "The module as a whole" },
    ...parts.map((item) => ({ value: item.key, label: item.label })),
  ];

  return createPortal(
    <div className="modal-backdrop" onMouseDown={() => (locked ? undefined : onClose())}>
      <div
        className="modal-card sd-flag-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Flag ${title}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2>Flag something in {title}</h2>
        <p className="muted small">A wrong fact, a broken video, a quiz answer that is off.</p>
        <Dropdown label="Where" value={part} options={options} onChange={setPart} />
        <TextArea
          label="What looks wrong"
          rows={5}
          maxLength={MAX_NOTE}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          data-testid="sd-flag-note"
        />
        <FormError message={error} />
        <div className="button-row">
          <Button variant="secondary" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button onClick={() => void send()} disabled={sending} data-testid="sd-flag-send">
            {sending ? "Sending" : "Send flag"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
