// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { KojoHelpChat } from "./KojoHelpChat";

vi.mock("../lib/api");
vi.mock("./KojoChat", () => ({
  KojoMessageRow: ({ msg }: { msg: { content: string } }) => <p>{msg.content}</p>,
}));

const chat = { id: 7, folder_id: null, created_at: "", cleared_at: null, messages: [
  { id: 1, role: "assistant" as const, content: "Earlier hint", created_at: "" },
] };

const composer = () => (screen.getByRole("textbox") as HTMLTextAreaElement).value;

function open() {
  return render(<KojoHelpChat embedded testId={3} storageKey="test:3" subtitle="Part b" buildContext={() => ""} />);
}

describe("KojoHelpChat in a test", () => {
  beforeEach(() => {
    const store = new Map<string, string>(); // This jsdom setup exposes no localStorage.
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    vi.mocked(api.scopeKey).mockImplementation((key) => key);
    vi.mocked(api.fetchTestKojoConversationId).mockResolvedValue(7);
    vi.mocked(api.findKojoConversation).mockResolvedValue(chat);
    Element.prototype.scrollIntoView = () => {};
    Element.prototype.scrollTo = () => {}; // jsdom has neither
  });
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  it("reopens the test's chat even with nothing saved on this device", async () => {
    open();
    expect(await screen.findByText("Earlier hint")).toBeTruthy();
    expect(api.createGeneralKojoConversation).not.toHaveBeenCalled();
  });

  it("does not replace a chat it could not load", async () => {
    localStorage.setItem("nosey_kojo_thread_test:3", "7");
    vi.mocked(api.findKojoConversation).mockRejectedValue(new Error("offline"));
    open();
    expect(await screen.findByText(/couldn't open this chat/)).toBeTruthy();
    expect(api.createGeneralKojoConversation).not.toHaveBeenCalled();
    expect(localStorage.getItem("nosey_kojo_thread_test:3")).toBe("7");
  });

  it("keeps unsent text across closing and reopening", async () => {
    open();
    await screen.findByText("Earlier hint");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "half a thought" } });
    cleanup();
    open();
    await waitFor(() => expect(composer()).toBe("half a thought"));
  });

  it("puts the text back when sending fails", async () => {
    vi.mocked(api.kojoChatGeneralStream).mockRejectedValue(new Error("down"));
    vi.mocked(api.kojoChatGeneral).mockRejectedValue(new Error("down"));
    open();
    await screen.findByText("Earlier hint");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "why 8xy?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("down");
    expect(composer()).toBe("why 8xy?");
    expect(localStorage.getItem("nosey_kojo_draft_test:3")).toBe("why 8xy?");
  });
});
