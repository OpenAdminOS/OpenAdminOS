import { isCommonWord } from "./redaction-stopwords.js";
import { canonicalEgressText } from "./canonical-egress.js";

// Keep UTF-8 percent escapes together one code point at a time. A delimiter
// such as %20 immediately before a name also affects its word boundary.
const ENCODED_UNIT = /[ \t\r\n\f\v\u0085\u2028\u2029]+|%[\da-f]{2}(?:%[89ab][\da-f]){0,3}|&#(?:x[\da-f]{1,6}|\d{1,7});?|&[a-z]+;|\\(?:u\{[\da-f]{1,6}\}|u[\da-f]{4}|x[\da-f]{2})|.\p{M}+|[^\x20-\x7e]/giu;

// Only form-encoded query values use "+" as a word separator. This changes
// no offsets, and the original URL survives outside the actual name span.
export function nameQueryText(text: string): string {
  return text.includes("+") ? text.replace(/[?&][\w.%-]+=[^&#\s"'<>]*/g, value => value.replaceAll("+", " ")) : text;
}

/** Learn from individual cells, adjacent pairs and longer names. The same
 * cell can hold a full name or just a compound given name or surname.
 * Only the learning pass sees these alternatives. */
export function nameRows(text: string): string {
  const rows = text.replace(/[\r\n\u0085\u2028\u2029]+|\\[rn]|\t+(?=\d)/g, "|");
  if (!rows.includes("\t")) return rows;
  return rows.replace(/[^|]+/g, row => {
    if (!row.includes("\t")) return row;
    const cells = row.split(/\t+/);
    const parts = cells.map((cell, i) => {
      const decoded = canonicalEgressText(cell).trim();
      const words = decoded.split(/[ "]+/);
      // The first and last cells may include surrounding JSON.
      const field = i === 0 ? decoded.split('"').at(-1)! : decoded.split('"')[0]!;
      return { full: [...personNames(decoded)].length > 0, field: field.trim().toLowerCase(), first: words[0], last: words.at(-1) };
    });
    // User exports often have Display Name beside First and Last (in
    // either order). Don't consume the first half of a repeated name.
    const boundary = new Set<number>();
    for (let i = 0; i + 2 < parts.length; i++) {
      const a = parts[i]!, b = parts[i + 1]!, c = parts[i + 2]!;
      if (a.full && (a.field === b.field + " " + c.field || a.field === c.field + " " + b.field)) boundary.add(i + 1);
      if (c.full && (c.field === a.field + " " + b.field || c.field === b.field + " " + a.field)) boundary.add(i + 2);
    }
    const views = new Set<string>();
    // Keep unambiguous pairs in order, including two full names side by side.
    for (let i = 0; i < cells.length; i++) {
      const left = parts[i]!, right = parts[i + 1];
      if (right && !boundary.has(i + 1) && left.full && right.full) {
        views.add(cells[i]!);
        views.add(cells[++i]!);
      } else if (right && !boundary.has(i + 1) && nameEdge(left.last) && nameEdge(right.first)) {
        views.add(cells[i] + "\t" + cells[i + 1]);
        i++;
      } else {
        views.add(cells[i]!);
      }
    }
    let start = 0;
    for (let i = 1; i <= cells.length; i++) {
      const left = parts[i - 1]!, right = parts[i];
      if (right && !boundary.has(i) && !(left.full && right.full) && nameEdge(left.last) && nameEdge(right.first)) continue;
      // An ID, email or department ends a run. Keep both long names and
      // pairs within it so an extra column cannot hide the last surname.
      if (i - start > 2) {
        views.add(cells.slice(start, i).join("\t"));
        for (let j = start; j + 1 < i; j++) views.add(cells[j] + "\t" + cells[j + 1]);
      }
      start = i;
    }
    for (const cell of cells) views.add(cell);
    return [...views].join("|");
  });
}

/** Project a matched name back to its original spelling. Never decode a
 * whole prompt in place: the URL, punctuation and JSON around it must survive. */
export function decodedNameText(text: string) {
  if (!/[^\x20-\x7e]|[%&\\+]|  /.test(text)) return;
  const source = nameQueryText(text);
  let decoded = source;
  let offsets: number[] | undefined;
  // Compose offsets for nested escapes. Validate each candidate locally:
  // unrelated text may normalize across units (e.g. decomposed Hangul).
  for (let pass = 0; pass < 8; pass++) {
    const next = decodeNameUnits(decoded);
    if (next.decoded === decoded) break;
    const previous = offsets;
    offsets = previous ? next.offsets.map(index => previous[index]!) : next.offsets;
    decoded = next.decoded;
  }
  if (!offsets && source === text) return;
  return {
    decoded,
    span(index: number, name: string) {
      const start = offsets?.[index] ?? index;
      const end = offsets?.[index + name.length] ?? index + name.length;
      const value = canonicalEgressText(source.slice(start, end)).replace(/ +/g, " ");
      if (value === name) return { start, end };
    },
  };
}

function decodeNameUnits(text: string) {
  const offsets: number[] = [];
  let cursor = 0;
  const decoded = text.replace(ENCODED_UNIT, (unit, index: number) => {
    const value = /^[ \t\r\n\f\v\u0085\u2028\u2029]/.test(unit) ? " " : canonicalEgressText(unit);
    if (value === unit) return unit;
    while (cursor < index) offsets.push(cursor++);
    for (let i = 0; i < value.length; i++) offsets.push(index);
    cursor = index + unit.length;
    return value;
  });
  while (cursor <= text.length) offsets.push(cursor++);
  return { decoded, offsets };
}

// An uncached name needs at least two capitalized words. Allow a middle
// initial and particles between them, but never join separate lines or IDs.
const WORD = /(?<![\p{L}\p{M}\p{N}_@])\p{Lu}[\p{L}\p{M}]*(?:['’‐‑-][\p{L}\p{M}]+)*(?![\p{L}\p{M}\p{N}_@])/gu;
const NAME_PART = /\p{Lu}\.|da|de|del|der|di|dos|du|la|van|von/u;
const JOIN = new RegExp("^ +(?:(?:" + NAME_PART.source + ") +){0,2}$", "u");
const EDGE_PART = new RegExp("^(?:" + NAME_PART.source + ")$", "u");
const EDGE_WORD = new RegExp("^" + WORD.source + "$", "u");

function nameEdge(token: string | undefined): boolean {
  return !!token && (EDGE_PART.test(token) || (EDGE_WORD.test(token) && nameWord(token)));
}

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
