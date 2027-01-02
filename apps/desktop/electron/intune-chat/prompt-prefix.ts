// The provider boundary can redact a complete JSON record, but cutting it in
// half turns all its fields into plain text. Omit the unfinished object or
// array, including its envelope, so context-dependent fields stay protected.
export function promptPrefix(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit);
  let start = -1;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < prefix.length; i++) {
    const char = prefix[i];
    if (quoted) {
      if (char === "\\") i++;
      else if (char === '"') quoted = false;
    } else if (!depth && char === '"' && /^(?:\s|\\[rnt])*(?:\\"(?:\s|\\\\[rnt])*)?[\[{][^"]*\\"/.test(prefix.slice(i + 1))) {
      // The admin may have copied a JSON-encoded string containing a report.
      // Keep its outer quotes together, including any escaped inner quotes.
      quoted = true;
      start = i;
    } else if (char === "{" || char === "[") {
      if (!depth) {
        if (!/^\s*(?:["{\[\d-]|true\b|false\b|null\b)/.test(prefix.slice(i + 1))) continue;
        start = i;
      }
      depth++;
    } else if (depth && char === '"') quoted = true;
    else if (depth && (char === "}" || char === "]")) depth--;
  }
  return depth || quoted ? prefix.slice(0, start) : prefix;
}
