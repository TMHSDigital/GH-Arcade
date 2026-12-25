import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/**
 * phone.html, the one page that may reach the phone pairing service (shared/phone-host.ts). A game opens
 * it in a sandboxed frame when a player asks for it (shared/phone-link.ts), so the service's code runs in
 * an origin of its own, away from the game, the page and everything the arcade has saved. All other
 * pages keep the policy in build/game-pages.ts, which lets none of this in.
 */

/** The page's name, in the root of the site. */
export const PHONE_PAGE = 'phone.html';

/** The page: one script and a policy that allows that script and the service, and nothing else. */
export function phoneHtml(host: string): string {
  // A checkout with Windows line endings would not match the hash, as the browser reads them as plain ones.
  const script = readFileSync(new URL('./phone-frame.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const hash = createHash('sha256').update(`\n${script}`).digest('base64');
  const { origin, host: domain } = new URL(host);
  const policy = [
    "default-src 'none'",
    `script-src 'sha256-${hash}' ${origin}`,
    `connect-src ${origin} wss://${domain}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Phone controller</title>
<script data-host="${origin}">
${script}</script>
`;
}

/** Vite plugin: adds phone.html to the build and the dev server, or nothing at all without a host. */
export function phonePage(host: string | null): Plugin {
  return {
    name: 'gh-arcade:phone-page',
    configureServer({ config, middlewares }) {
      if (!host) return;
      middlewares.use(config.base + PHONE_PAGE, (_req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end(phoneHtml(host));
      });
    },
    generateBundle() {
      if (host) this.emitFile({ type: 'asset', fileName: PHONE_PAGE, source: phoneHtml(host) });
    },
  };
}
