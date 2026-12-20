import { getOriginalFetch } from "vinext/shims/fetch-cache";

/**
 * Vinext patches global fetch during page rendering. Its caching/deduplication
 * shim can invoke the captured native fetch without the receiver expected by
 * Workers. OAuth must also never participate in framework caching.
 * Use Vinext's original transport and retain its global receiver.
 */
export const oauthFetch: typeof fetch = (input, init) =>
  getOriginalFetch().call(globalThis, input, {
    ...init,
    cache: "no-store",
    redirect: "error",
  });
