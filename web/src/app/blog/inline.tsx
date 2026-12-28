import { Lexer, type Token } from "marked";
import type { ReactNode } from "react";

import { SITE_URL } from "~/lib/site-urls";
import { siteRoutes } from "../site-routes";

const knownPaths = new Set<string>(siteRoutes.map(([path]) => path));
const endpoints = new Set(["graph.microsoft.com", "mcp.svc.cloud.microsoft", "localhost"]);

function safeHref(value: string, fromCode = false) {
  if (/\s|\\/.test(value) || value.startsWith("//")) return;
  if (/^(?:https?:\/\/|\/)/i.test(value) === false) return;
  const url = URL.parse(value, SITE_URL);
  if (url === null || url.username || url.password) return;

  if (url.hostname === "www.openadminos.com" || url.hostname === "openadminos.com") {
    if (url.pathname.startsWith("//")) return;
    if (fromCode && knownPaths.has(url.pathname) === false) return;
    return url.pathname + url.search + url.hash;
  }
  if (fromCode && endpoints.has(url.hostname)) return;
  return url.href;
}

export function renderInline(text: string, sourceList = false): ReactNode {
  // Render a small subset as React nodes. All other syntax stays plain text.
  function render(tokens: Token[], linkCode: boolean): ReactNode {
    return tokens.map((token, index) => {
      switch (token.type) {
        case "strong":
          if (token.tokens === undefined) return token.raw;
          return <strong key={index}>{render(token.tokens, linkCode)}</strong>;
        case "link": {
          if (token.tokens === undefined) return token.raw;
          const href = safeHref(token.href);
          return href ? (
            <a key={index} href={href} className="text-link">
              {render(token.tokens, false)}
            </a>
          ) : token.raw;
        }
        case "codespan": {
          const href = linkCode && safeHref(token.text, true);
          return href ? (
            <a key={index} href={href} className="text-link">{token.text}</a>
          ) : (
            <code
              key={index}
              className="rounded border border-brand-line-strong bg-brand-raised px-1 py-0.5 font-mono text-[0.9em] text-brand-ink/76"
            >
              {token.text}
            </code>
          );
        }
        default:
          return token.raw;
      }
    });
  }

  return render(Lexer.lexInline(text, { gfm: false }), sourceList);
}
