import { isCommonWord } from "./redaction-stopwords.js";

// An uncached name needs at least two capitalized words. Allow a middle
// initial and particles between them, but never join separate lines or IDs.
const WORD = /(?<![\p{L}\p{M}\p{N}_@])\p{Lu}[\p{L}\p{M}]*(?:['’‐‑-][\p{L}\p{M}]+)*(?![\p{L}\p{M}\p{N}_@])/gu;
const JOIN = /^ +(?:(?:\p{Lu}\.|da|de|del|der|di|dos|du|la|van|von) +){0,2}$/u;
// Some common admin words are also frequent given names or surnames.
const COMMON_NAMES = new Set(["mark", "grant", "green", "white", "black", "west"]);
const PERSON_CUES = new Set([
  "about", "account", "add", "admin", "and", "are", "ask", "by", "can", "check", "compare", "contact",
  "could", "did", "does", "employee", "find", "for", "from", "guest", "has", "include", "including",
  "investigate", "is", "list", "manager", "me", "name", "named", "on", "or", "owner", "remove", "review",
  "show", "to", "up", "user", "users", "verify", "versus", "vs", "was", "with", "would",
]);
const NON_NAMES = new Set([
  ...PERSON_CUES,
  "audit", "disable", "do", "enable", "explain", "get", "have", "how", "look", "my", "no", "please",
  "read", "reset", "run", "summarize", "tell", "what", "when", "where", "which", "who", "why",
  // Additional admin and product vocabulary beyond the shared stopwords.
  "administrator", "application", "applications", "authentication", "authenticator", "business",
  "capable", "chrome", "code", "defaults", "desk", "enterprise", "help", "inventory", "logs", "method", "methods",
  "portal", "principal", "principals", "privileged", "project", "registration", "report", "reports",
  "script", "sign", "start", "temporary", "vault", "wipe", "adobe", "apple", "claude", "google", "github",
  "ollama", "splashtop", "release", "fusion", "audio",
]);

function nameWord(word: string): boolean {
  // Avoid acronyms and identifiers like Get-MgUser, but allow McDonald and MacLeod.
  if (word.length > 64 || !/\p{Ll}/u.test(word) || /\p{Ll}\p{Lu}/u.test(word.replace(/^Ma?c/, ""))) return false;
  const lower = word.toLowerCase();
  return COMMON_NAMES.has(lower) || (!isCommonWord(lower) && !NON_NAMES.has(lower));
}

// Most unlabelled title case in admin text is a product or feature. Look for
// a question about someone, a subject or possessive, or a standalone full name.
const AFTER = /^(?:[’']s\b| +(?:can|cannot|could|did|does|failed|has|is|logged|needs|reported|requested|sign|signed|was|will|would)\b)/i;

function personContext(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 32), start);
  const after = text.slice(end, end + 32);
  const cue = /\b([a-z]+)[: ]+$/i.exec(before)?.[1];
  return (cue && PERSON_CUES.has(cue.toLowerCase())) || AFTER.test(after) ||
    (/(?:^|[|:;,("'“]) *$/.test(before) && /^ *(?:$|[|:;,.?!()"'”–—-]|(?:and|or)\b)/.test(after));
}

/** A conservative prose fallback. Never infer a first name or surname on its own. */
export function* personNames(text: string): Iterable<string> {
  let start = 0;
  let end = 0;
  let words = 0;
  for (const match of text.matchAll(WORD)) {
    const word = match[0].replace(/['’]s$/, "");
    if (!nameWord(word)) continue;
    if (!words || !JOIN.test(text.slice(end, match.index))) {
      if (words >= 2 && words <= 4 && personContext(text, start, end)) yield text.slice(start, end);
      start = match.index;
      words = 0;
    }
    words++;
    end = match.index + word.length;
  }
  if (words >= 2 && words <= 4 && personContext(text, start, end)) yield text.slice(start, end);
}
