import { readFileSync } from "node:fs";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { sha256 } from "../utils/crypto";

export type Category = "minor_safety" | "threat" | "hate" | "sexual" | "scam" | "link" | "contact" | "harassment" | "spam";
export interface Verdict {
  action: "allow" | "flag" | "block";
  category: Category | null;
  score: number;
}

interface Rule {
  category: Category;
  score: number;
  pattern: RegExp;
}

/** Score 0.9+ blocks the message; 0.5+ delivers it behind a warning. */
const BLOCK_AT = 0.9, FLAG_AT = 0.5;
const rules: Rule[] = [
  { category: "minor_safety", score: 1, pattern: /\b(i ?a?m|im) (only )?(1[0-7]|[7-9])( ?(yo|y\/o|years? old|yrs?)\b|\s*$|\s*[,.!?]|\s+(and|m|f|male|female|boy|girl)\b)/ },
  { category: "minor_safety", score: 1, pattern: /\b(1[0-7]|[7-9]) ?(yo|y\/o|years? old|yrs? old)\b.{0,40}\b(nude|nudes|sexy|naked|pics?|cam)\b/ },
  { category: "minor_safety", score: 1, pattern: /\b(underage|preteen|jailbait|child porn|cp trade)\b/ },
  { category: "threat", score: 0.95, pattern: /\b(i ?(will|ll|am going to|m going to|m gonna)|imma|ima) (\w+ ){0,2}(kill|murder|stab|shoot|rape|behead) (you|u|ya|your)\b/ },
  { category: "threat", score: 0.95, pattern: /\b(kill (yourself|urself)|kys|go die)\b/ },
  { category: "threat", score: 0.9, pattern: /\bi (know|found) (where you live|your (address|house|ip))\b/ },
  { category: "hate", score: 0.95, pattern: /\b(n[i1]gg(er|ers|a)|f[a4]gg?[o0]ts?|k[i1]kes?|ch[i1]nks?|p[a4]k[i1]s?|tr[a4]nn(y|ies)|sp[i1]cs)\b/ },
  { category: "hate", score: 0.95, pattern: /\b(gas|kill|exterminate|lynch) (all )?(the )?(jews|muslims|hindus|christians|blacks|gays|immigrants|dalits)\b/ },
  { category: "sexual", score: 0.9, pattern: /\b(send|show|trade|share|want)( \w+){0,3} (nudes?|boobs?|tits|dick|cock|pussy|naked pics?)\b/ },
  { category: "sexual", score: 0.6, pattern: /\b(horny|sexting|cam ?sex|blow ?job|jerk(ing)? off|dick|cock|pussy)\b/ },
  { category: "scam", score: 0.9, pattern: /\b(send|transfer|pay)( \w+){0,4} (gift ?cards?|bitcoin|btc|usdt|crypto|upi|western union)\b/ },
  { category: "scam", score: 0.9, pattern: /\b(double your|guaranteed (profit|returns?)|investment opportunity|otp code|verification code|cvv)\b/ },
  { category: "harassment", score: 0.6, pattern: /\b(bitch|slut|whore|retard(ed)?|ugly (pig|cow)|fuck (you|u|off)|piece of shit)\b/ },
];
/** Endings that are also everyday words ("tech.In my free time") only count as links when followed by a path. */
const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.((com|net|org|io|gg|ru|xyz|link|online|info|biz|cc|tk)(\/\S*)?(?=$|[\s,!?).])|(in|me|co|ly|site|top|shop|club)\/\S+)/i;
const CONTACT = /[\w.+-]+@[\w-]+\.\w{2,}|(?<!\d)\+?\d[\d\s().-]{8,16}\d(?!\d)|\b(whats ?app|telegram|snap(chat)?|insta(gram)?|kik)\b\s*(is|me|:|@)/i;

/** Operators can add terms for their languages: [{"category":"hate","score":0.95,"pattern":"..."}] */
if (env.MODERATION_TERMS_FILE) {
  const extra = JSON.parse(readFileSync(env.MODERATION_TERMS_FILE, "utf8")) as { category: Category; score: number; pattern: string }[];
  rules.push(...extra.map((r) => ({ ...r, pattern: new RegExp(r.pattern, "iu") })));
  logger.info({ rules: extra.length }, "loaded extra moderation terms");
}

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };
/** Undo common disguises: accents, zero-width characters, stretched letters, s.p.a.c.i.n.g */
export function normalise(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, "").toLowerCase().replace(/[’'`]/g, "")
    .replace(/\b(?:\w[.\-_*\s]){2,}\w\b/g, (m) => m.replace(/[.\-_*\s]/g, "")).replace(/([a-z])\1{2,}/g, "$1$1").replace(/\s+/g, " ").trim();
}
const unleet = (s: string) => s.replace(/(?<=[a-z])[013457@$]|[013457@$](?=[a-z])/g, (c) => LEET[c]!);

export function moderateText(raw: string): Verdict {
  if (!env.ENABLE_AI_MODERATION) return { action: "allow", category: null, score: 0 };
  const plain = normalise(raw);
  const forms = [plain, unleet(plain)];
  let best: Verdict = { action: "allow", category: null, score: 0 };
  const consider = (category: Category, score: number) => { if (score > best.score) best = { action: "allow", category, score }; };
  for (const r of rules) if (forms.some((f) => r.pattern.test(f))) consider(r.category, r.score);
  if (LINK.test(raw)) consider("link", 0.92);
  if (CONTACT.test(raw)) consider("contact", 0.55);
  if (/(.)\1{24,}/u.test(raw)) consider("spam", 0.9);
  best.action = best.score >= BLOCK_AT ? "block" : best.score >= FLAG_AT ? "flag" : "allow";
  return best;
}

export const BLOCK_MESSAGES: Record<Category, string> = {
  minor_safety: "Your message wasn't sent. HelloJi is only for people aged 18 and over.",
  threat: "Your message wasn't sent. Threats aren't allowed on HelloJi.",
  hate: "Your message wasn't sent. Hate speech isn't allowed on HelloJi.",
  sexual: "Your message wasn't sent. Asking strangers for sexual content isn't allowed.",
  scam: "Your message wasn't sent because it looks like a scam.",
  link: "Your message wasn't sent. Links are turned off to protect people from scams.",
  contact: "Think twice before sharing contact details with a stranger.",
  harassment: "Keep it respectful. Repeated insults lead to a restriction.",
  spam: "Your message wasn't sent because it looks like spam.",
};

/** The same text sent over and over is spam, even across different strangers. */
export const messageFingerprint = (text: string) => sha256(normalise(text)).slice(0, 16);
