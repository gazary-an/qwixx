declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GOOGLE_REDIRECT_URI?: string;
    BUCKET?: R2Bucket;
  }
}

/** Inlined at build time, not controllable by visitors or request headers. */
declare const __CHUTIXX_STANDALONE__: boolean;
