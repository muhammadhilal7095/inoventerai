"use client";
import { Modal } from "./Modal";
import { LogoMark } from "./Logo";

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  const mod = isMac ? "⌘" : "Ctrl";
  const shortcuts: [string, string][] = [
    ["Send message", "Enter"],
    ["New line", "Shift + Enter"],
    ["New chat", `${mod} + Shift + O`],
    ["Search chats", `${mod} + K`],
    ["Toggle sidebar", `${mod} + B`],
    ["Open settings", `${mod} + ,`],
    ["Focus prompt", "/"],
    ["Stop generating", "Esc"],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Help & about">
      <div className="space-y-6 p-5">
        <div className="flex items-center gap-3">
          <LogoMark size={40} />
          <div>
            <p className="font-semibold text-fg">Inoventra AI</p>
            <p className="text-sm text-fg-muted">Your personal AI assistant, powered by OpenAI.</p>
          </div>
        </div>

        <section>
          <h3 className="mb-2 text-sm font-medium text-fg">How to use</h3>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
            <li>Type or paste your question or instructions into the box.</li>
            <li>
              Press <b className="text-fg">Generate</b> (or Enter). The answer streams in live.
            </li>
            <li>Copy the answer, regenerate it, edit your prompt, or keep chatting. The AI remembers the conversation.</li>
            <li>Your chats save automatically. Find them in the sidebar, star the ones you want to keep.</li>
          </ol>
        </section>

        <section className="hidden sm:block">
          <h3 className="mb-2 text-sm font-medium text-fg">Keyboard shortcuts</h3>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {shortcuts.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="text-fg-muted">{label}</dt>
                <dd>
                  <kbd className="rounded-md border border-border bg-bg-subtle px-1.5 py-0.5 font-sans text-xs text-fg">{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-medium text-fg">Privacy & tips</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
            <li>Chat history is stored only in this browser. Clearing site data removes it, so export important chats from Settings → Chat.</li>
            <li>Your prompts are sent to OpenAI to generate answers. Avoid sharing passwords or sensitive personal data.</li>
            <li>AI can make mistakes. Double-check facts, numbers and code before relying on them.</li>
            <li>Install Inoventra AI as an app from your browser menu (&quot;Add to Home Screen&quot; or &quot;Install&quot;). AI answers still need an internet connection.</li>
          </ul>
        </section>
      </div>
    </Modal>
  );
}
