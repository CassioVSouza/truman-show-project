// Tools port. Wave 1 ships stubs only: web search (Tavily, Wikipedia), page reader (Jina, direct fetch) and the
// fetch guard arrive in a later wave. Real results will arrive as untrusted text (shown wrapped, never as
// instructions, never filtered).
export interface ToolOutcome {
  ok: boolean;
  text: string;
  source_url?: string;
  bytes: number;
  status?: number;
  error?: string | null;
  /** Structured search results (title + url) for the public search history. Never fed back as instructions. */
  results?: Array<{ title: string; url: string }>;
}

export interface Tools {
  webSearch(query: string): Promise<ToolOutcome>;
  readPage(url: string, from?: number): Promise<ToolOutcome>;
}

const NOTHING = "The terminal gives no answer.";

export {
  guardedFetch,
  validateFetchUrl,
  isBlockedHostname,
  isBlockedIpv4,
  isBlockedIpv6,
  isAllowedContentType,
  FetchGuardError,
  DEFAULT_MAX_BYTES,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_REDIRECTS,
} from "./fetch-guard";
export type { GuardedFetchOptions, GuardedResponse, FetchGuardErrorCode } from "./fetch-guard";
export { createWebTools, htmlToText, extractLinks } from "./web";
export type { WebToolsOptions } from "./web";

/** Honest stub: no network, no content. */
export const stubTools: Tools = {
  async webSearch() {
    return { ok: false, text: NOTHING, bytes: 0 };
  },
  async readPage(url) {
    return { ok: false, text: NOTHING, source_url: url, bytes: 0 };
  },
};
