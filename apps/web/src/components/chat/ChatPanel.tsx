import { cn, IconButton } from "@helloji/ui";
import { Check, CheckCheck, CircleAlert, SendHorizontal, Smile } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { retry, say, setTyping, useChat, type Message } from "../../stores/chat";
import { useSession } from "../../stores/session";
import { useT } from "../../utils/i18n";

const EMOJI = [..."😀😂🥹😊😍😘😎🤔🤗😴😭😡😱🥳🤯🙄😅🙃😇🤩👋👍👎👏🙏💪🤝✌🤞👌❤🧡💛💚💙💜🔥✨🎉🎂🎵🎮📚🎬⚽🏏🏀✈🌍🌧☀🌙🌊🌸🌲🐶🐱🐼🦋🍕🍜🍛🍔🍎☕🍵🍰"];

function Row({ m }: { m: Message }) {
  const [shown, setShown] = useState(!m.flagged);
  return (
    <li className={cn("flex max-w-[85%] flex-col gap-1", m.mine ? "items-end self-end" : "items-start self-start")}>
      {shown ? <p className={cn("whitespace-pre-wrap break-words rounded-xl px-4 py-2 [overflow-wrap:anywhere]", m.mine ? "rounded-br-[5px] bg-brand text-white" : "rounded-bl-[5px] bg-raised")}>{m.text}</p>
        : <button type="button" onClick={() => setShown(true)} className="rounded-xl border border-warn px-4 py-2 text-left text-sm">This message may be unpleasant. Show it</button>}
      <span className="flex items-center gap-1 px-1 text-xs text-soft">
        <time dateTime={new Date(m.at).toISOString()}>{new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
        {m.mine && (m.state === "failed" ? (
          m.error?.startsWith("Your message wasn't sent") ? <span className="text-bad">{m.error}</span> : <button type="button" onClick={() => retry(m)} className="flex items-center gap-1 text-bad underline"><CircleAlert className="size-3.5" />Not sent. Try again</button>
        ) : m.state === "sending" ? <span>Sending</span> : m.state === "sent" ? <Check className="size-3.5" aria-label="Sent" /> : <CheckCheck className={cn("size-3.5", m.state === "read" && "text-accent-text")} aria-label={m.state === "read" ? "Read" : "Delivered"} />)}
      </span>
    </li>
  );
}
export function ChatPanel({ className }: { className?: string }) {
  const { messages, partnerTyping, match, phase } = useChat(), max = useSession((s) => s.config?.maxMessageLength ?? 1000), interests = useSession((s) => s.interests), t = useT();
  const [text, setText] = useState(""), [emoji, setEmoji] = useState(false);
  const list = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), pinned = useRef(true);
  const open = phase === "connected" || (phase === "connecting" && match?.mode !== "text" && !!match);
  useLayoutEffect(() => { if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [messages, partnerTyping]);
  useEffect(() => { setText(""); setEmoji(false); if (match?.mode === "text" && matchMedia("(pointer: fine)").matches) input.current?.focus(); }, [match?.matchId, match?.mode]);
  const submit = () => { const v = text.trim(); if (!v || !open) return; pinned.current = true; say(v); setText(""); setEmoji(false); input.current?.focus(); };
  const shared = match?.partner.sharedInterests.map((s) => interests.find((i) => i.slug === s)?.label ?? s) ?? [];
  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div ref={list} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }} className="min-h-0 grow overflow-y-auto px-4 py-4" role="log" aria-label="Messages" tabIndex={0}>
        {match && (
          <div className="mb-5 text-sm text-soft">
            <p>{shared.length ? `You both like ${new Intl.ListFormat("en").format(shared)}.` : "You're talking to someone new."} Say hello.</p>
            {match.icebreaker && <button type="button" disabled={!open} onClick={() => { setText(match.icebreaker!); input.current?.focus(); }} className="mt-3 rounded-lg border border-dashed border-line px-4 py-3 text-left text-ink hover:bg-raised"><span className="block text-xs text-soft">Not sure what to say? Ask this</span>{match.icebreaker}</button>}
          </div>
        )}
        <ul className="flex flex-col gap-2.5">{messages.map((m) => <Row key={m.id} m={m} />)}</ul>
        {partnerTyping && <p className="mt-3 text-sm text-soft">{match?.partner.alias} is typing…</p>}
      </div>
      {emoji && <div className="pop grid max-h-40 grid-cols-8 gap-1 overflow-y-auto border-t border-line p-2">{EMOJI.map((e, i) => <button key={i} type="button" className="grid h-10 place-items-center rounded-sm text-xl hover:bg-raised" onClick={() => { setText((v) => v + e); input.current?.focus(); }}>{e}</button>)}</div>}
      <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <IconButton label="Emoji" pressed={emoji} variant="ghost" onClick={() => setEmoji((v) => !v)} disabled={!open}><Smile /></IconButton>
        <textarea ref={input} rows={1} value={text} disabled={!open} maxLength={max} aria-label={t("Write a message")} placeholder={t("Write a message")}
          onChange={(e) => { setText(e.target.value); setTyping(!!e.target.value); }} onBlur={() => setTyping(false)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          className="field-sizing-content max-h-32 min-h-11 grow resize-none rounded-md border border-line bg-bg px-3.5 py-2.5 leading-snug placeholder:text-soft disabled:opacity-60" />
        <IconButton label={t("Send")} type="submit" variant="primary" disabled={!open || !text.trim()}><SendHorizontal /></IconButton>
      </form>
    </div>
  );
}
