import type { AdminPermission, AdminRole, MatchmakingSettings, ReportReason } from "@helloji/shared-types";

export const APP_NAME = "HelloJi";
export const TAGLINE = "One Hello. Endless Possibilities.";
export const POLICY_VERSION = "2026-12-1";
export const MINIMUM_AGE = 18;
export const CSRF_HEADER = "x-helloji-client";

export const DEFAULT_INTERESTS = [
  ["technology", "Technology"], ["music", "Music"], ["gaming", "Gaming"], ["poetry", "Poetry"], ["travel", "Travel"],
  ["movies", "Movies"], ["fitness", "Fitness"], ["coding", "Coding"], ["art", "Art"], ["sports", "Sports"],
  ["books", "Books"], ["food", "Food"], ["photography", "Photography"], ["languages", "Languages"], ["science", "Science"],
] as const;

export const LANGUAGES: Record<string, string> = {
  en: "English", hi: "हिन्दी", es: "Español", fr: "Français", de: "Deutsch", pt: "Português", ar: "العربية", bn: "বাংলা",
  ru: "Русский", ja: "日本語", ko: "한국어", zh: "中文", ur: "اردو", pa: "ਪੰਜਾਬੀ", ta: "தமிழ்", te: "తెలుగు", mr: "मराठी",
  gu: "ગુજરાતી", tr: "Türkçe", it: "Italiano", nl: "Nederlands", pl: "Polski", id: "Bahasa Indonesia", vi: "Tiếng Việt",
  th: "ไทย", sw: "Kiswahili", fa: "فارسی", uk: "Українська",
};

/** ISO 3166-1 alpha-2. Names come from Intl.DisplayNames in the browser. */
export const COUNTRIES = (
  "AE AF AL AM AO AR AT AU AZ BA BD BE BF BG BH BJ BO BR BT BW BY CA CD CH CI CL CM CN CO CR CU CY CZ DE DK DO DZ EC EE EG ES ET FI FJ FR " +
  "GB GE GH GR GT HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KR KW KZ LA LB LK LT LU LV LY MA MD MG MK ML MM MN MT MU MV MW MX " +
  "MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PS PT PY QA RO RS RU RW SA SD SE SG SI SK SN SO SV SY TH TN TR TT TW TZ UA UG US UY UZ " +
  "VE VN YE ZA ZM ZW"
).split(" ");

export const REPORT_REASONS: Record<ReportReason, string> = {
  harassment: "Harassment or bullying",
  sexual_content: "Nudity or sexual content",
  suspected_minor: "Someone who may be under 18",
  hate_speech: "Hate speech",
  threats: "Threatening behaviour",
  spam: "Spam or scam",
  other: "Something else",
};

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  SUPER_ADMIN: ["analytics:read", "reports:read", "reports:evidence", "reports:act", "bans:permanent", "appeals:decide", "settings:write", "admins:manage", "audit:read"],
  ADMIN: ["analytics:read", "reports:read", "reports:evidence", "reports:act", "bans:permanent", "appeals:decide", "settings:write", "audit:read"],
  MODERATOR: ["analytics:read", "reports:read", "reports:evidence", "reports:act"],
  ANALYST: ["analytics:read"],
};

export const DEFAULT_MATCHMAKING: MatchmakingSettings = {
  weightInterests: 0.4,
  weightLanguage: 0.25,
  weightCountry: 0.15,
  weightWait: 0.2,
  relaxAfterMs: 12_000,
  matchTimeoutMs: 30_000,
};

export const ICEBREAKERS: Record<string, string[]> = {
  technology: ["What piece of technology would you miss most if it vanished tomorrow?", "What did you build or fix recently that you're proud of?"],
  music: ["Which song could you listen to for the rest of your life?", "What was the last concert you went to, or the one you wish you had?"],
  gaming: ["Which game world would you actually want to live in?", "What game did you lose the most hours to?"],
  poetry: ["Is there a line of poetry you know by heart?", "What's the most beautiful word in your language?"],
  travel: ["What place surprised you most when you got there?", "Mountains, sea or a city you've never heard of?"],
  movies: ["What film do you make everyone watch?", "Which film ending would you change?"],
  fitness: ["What gets you moving on a day you don't feel like it?", "What sport would you start if time weren't an issue?"],
  coding: ["What was the first program you ever wrote?", "Tabs or spaces, and how strongly do you feel about it?"],
  art: ["Whose art would you hang in your home?", "What did you love drawing as a kid?"],
  sports: ["What match do you still talk about?", "Which sport is underrated?"],
  books: ["Which book did you finish and immediately want to restart?", "Paper or screen?"],
  food: ["What dish would you cook for someone visiting your country?", "What food did you hate as a kid and love now?"],
  photography: ["What's the last photo you took that you really liked?", "Sunrise or streets at night?"],
  languages: ["What's a word in your language that has no English translation?", "Which language would you learn overnight?"],
  science: ["Which unanswered question do you want solved in your lifetime?", "Space or deep sea?"],
  _any: [
    "How do people say hello where you live?",
    "What's something small that made your day better?",
    "What's a local tradition you think everyone should try?",
    "What are you looking forward to this month?",
    "If we were at your favourite café, what would you order for me?",
  ],
};

/** Aliases shown to strangers, so nobody needs a real name. */
export const ALIAS_ADJECTIVES = ["Amber", "Brave", "Calm", "Curious", "Daring", "Gentle", "Golden", "Happy", "Kind", "Lively", "Lucky", "Merry", "Mellow", "Quiet", "Sunny", "Swift", "Warm", "Witty"];
export const ALIAS_NOUNS = ["Comet", "Falcon", "Fern", "Harbor", "Kite", "Lantern", "Lotus", "Maple", "Otter", "Panda", "Pebble", "Robin", "River", "Sparrow", "Tiger", "Willow"];
