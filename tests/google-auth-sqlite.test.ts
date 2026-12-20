import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { standaloneAuth, GOOGLE_CALLBACK_PATH } from "../lib/google-auth";
import { initStandaloneDatabase } from "../db/standalone-schema";

// Run the actual DDL, bindings, session writes and lookups on fresh SQLite,
// using a narrow D1-compatible adapter. Google responses are simulated.
const sql = new DatabaseSync(":memory:");
class Statement {
  private values: SQLInputValue[] = [];
  constructor(readonly query: string) {}
  bind(...values: SQLInputValue[]) { this.values = values; return this; }
  execute() { sql.prepare(this.query).run(...this.values); return { success: true }; }
  async run() { return this.execute(); }
  async first() { return sql.prepare(this.query).get(...this.values) ?? null; }
}
const db = {
  prepare: (query: string) => new Statement(query),
  async batch(statements: Statement[]) {
    sql.exec("BEGIN");
    try {
      const results = statements.map(statement => statement.execute());
      sql.exec("COMMIT");
      return results;
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    }
  },
} as unknown as D1Database;
const origin = "https://chutixx.example";
const env = { DB: db, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret", GOOGLE_REDIRECT_URI: origin + GOOGLE_CALLBACK_PATH };
const originalFetch = globalThis.fetch;
const originalWarn = console.warn;
function asResponse(value: Request | Response) {
  assert.ok(value instanceof Response);
  return value;
}
async function callback() {
  const started = asResponse(await standaloneAuth(new Request(origin + "/auth/google"), env));
  const state = new URL(started.headers.get("Location")!).searchParams.get("state");
  const cookie = started.headers.getSetCookie()[0].split(";")[0];
  return new Request(origin + GOOGLE_CALLBACK_PATH + "?code=fake-code&state=" + state, { headers: { Cookie: cookie } });
}
let fetchMode: "ok" | "network" | "invalid-client" = "ok";
try {
  // Emulate a Web API implementation that requires the global receiver. The
  // default production path must not detach fetch from its receiver.
  globalThis.fetch = async function(this: typeof globalThis, input, init) {
    assert.equal(this, globalThis);
    if (fetchMode === "network") throw new TypeError("simulated transport failure");
    if (String(input).endsWith("/token")) {
      assert.equal(typeof init?.body, "string");
      assert.equal(new URLSearchParams(String(init?.body)).get("client_secret"), "test-secret");
      if (fetchMode === "invalid-client") return Response.json({error:"invalid_client",error_description:"not for the UI"}, {status:401});
      return Response.json({access_token:"mock-token",token_type:"Bearer"});
    }
    assert.equal(String(input), "https://openidconnect.googleapis.com/v1/userinfo");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer mock-token");
    return Response.json({sub:"123456",email:"test@example.com",email_verified:true,name:"Анна"});
  };
  const completed = asResponse(await standaloneAuth(await callback(), env));
  assert.equal(completed.status, 303);
  const pair = completed.headers.getSetCookie().find(cookie => cookie.startsWith("__Host-chutixx_session="))!.split(";")[0];
  const tables = sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row => row.name);
  assert.deepEqual(tables, ["friends","google_sessions","invites","players","rooms"]);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM google_sessions").get()!.count, 1);
  await initStandaloneDatabase(db);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM google_sessions").get()!.count, 1);
  const signed = await standaloneAuth(new Request(origin + "/api/game",{headers:{Cookie:pair}}),env);
  assert.ok(signed instanceof Request);
  assert.equal(signed.headers.get("oai-authenticated-user-id"),"google:123456");
  assert.equal(decodeURIComponent(signed.headers.get("oai-authenticated-user-full-name")!),"Анна");
  assert.notEqual(sql.prepare("SELECT token_hash FROM google_sessions").get()!.token_hash,pair.split("=")[1]);
  // Reproduce the actual Vinext cache shim after the original transport was
  // installed. The default wrapper still fails; the production adapter must
  // call the captured transport directly with the correct receiver.
  const { ensureFetchPatch } = await import("vinext/shims/fetch-cache");
  const { oauthFetch } = await import("../worker/oauth-fetch");
  ensureFetchPatch();
  await assert.rejects(globalThis.fetch("https://oauth2.googleapis.com/token",{method:"POST"}));
  const frameworkCallback = asResponse(await standaloneAuth(await callback(),env,oauthFetch));
  assert.equal(frameworkCallback.status,303);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM google_sessions").get()!.count,2);
  globalThis.fetch = originalFetch;
  // Restore the simulated native transport for the remaining injected failures
  // by using the production adapter, which retains the captured fake transport.
  console.warn = ()=>{}; // expected injected failures below
  fetchMode = "network";
  const failure = asResponse(await standaloneAuth(await callback(), env,oauthFetch));
  assert.equal(failure.status,503);assert.match(await failure.text(),/AUTH-NETWORK/);
  fetchMode = "invalid-client";
  const rejected = asResponse(await standaloneAuth(await callback(), env,oauthFetch));
  const rejectedBody = await rejected.text();
  assert.equal(rejected.status,401);assert.match(rejectedBody,/AUTH-CLIENT/);assert.doesNotMatch(rejectedBody,/not for the UI/);
  fetchMode = "ok";
  const broken = {prepare(){throw new Error("private database details")}} as unknown as D1Database;
  const dbFailure = asResponse(await standaloneAuth(await callback(),{...env,DB:broken},oauthFetch));
  const dbBody=await dbFailure.text();
  assert.equal(dbFailure.status,503);assert.match(dbBody,/AUTH-DB-SCHEMA/);assert.doesNotMatch(dbBody,/private database details/);
  const sessionBroken = {...db, batch:async()=>{throw new Error("private session details")}} as unknown as D1Database;
  const sessionFailure = asResponse(await standaloneAuth(await callback(),{...env,DB:sessionBroken},oauthFetch));
  assert.equal(sessionFailure.status,503);assert.match(await sessionFailure.text(),/AUTH-DB-SESSION/);
  console.log("Fresh SQLite schema, real SQL session persistence, actual Vinext fetch patch bypass and safe diagnostics passed.");
} finally {
  globalThis.fetch = originalFetch;
  console.warn = originalWarn;
  sql.close();
}
