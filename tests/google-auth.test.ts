import assert from "node:assert/strict";
import {standaloneAuth,safeAuthReturn,GOOGLE_CALLBACK_PATH} from "../lib/google-auth";

// Mock D1 and Google's two server-to-server endpoints; no real OAuth credentials.
const sessions=new Map<string, {user_id:string,email:string,full_name:string|null,expires_at:number}>();
let created=0;
class Statement {
 args:any[]=[];constructor(readonly sql:string){}
 bind(...args:any[]){this.args=args;return this;}
 async first(){const row=sessions.get(this.args[0]);return row&&row.expires_at>this.args[1]?row:null;}
 async run(){if(this.sql.startsWith("CREATE "))created++;else if(this.sql.startsWith("INSERT INTO google_sessions")){const [hash,user_id,email,full_name,expires_at]=this.args;sessions.set(hash,{user_id,email,full_name,expires_at});}else if(this.sql.includes("WHERE token_hash="))sessions.delete(this.args[0]);else if(this.sql.includes("WHERE expires_at<=")){for(const [key,row] of sessions)if(row.expires_at<=this.args[0])sessions.delete(key);}return {success:true};}
}
const db={prepare:(sql:string)=>new Statement(sql),batch:async(stmts:Statement[])=>Promise.all(stmts.map(s=>s.run()))} as unknown as D1Database;
const origin="https://chutixx.example";
const env={DB:db,GOOGLE_CLIENT_ID:"test-client",GOOGLE_CLIENT_SECRET:"test-secret",GOOGLE_REDIRECT_URI:origin+GOOGLE_CALLBACK_PATH};
function response(x:Request|Response):Response{assert.ok(x instanceof Response);return x;}
function request(x:Request|Response):Request{assert.ok(x instanceof Request);return x;}
const forged=new Request(origin+"/api/game",{headers:{"oai-authenticated-user-id":"victim","oai-authenticated-user-email":"victim@example.com"}});
assert.equal(request(await standaloneAuth(forged,{})).headers.get("oai-authenticated-user-id"),null); // fail closed with missing setup
assert.equal(request(await standaloneAuth(forged,env)).headers.get("oai-authenticated-user-email"),null);
assert.equal(response(await standaloneAuth(new Request(origin+"/auth/google"),{})).status,503);
assert.equal(response(await standaloneAuth(new Request("https://wrong.example/auth/google"),env)).status,503);
assert.equal(safeAuthReturn("//attacker.example"),"/");assert.equal(safeAuthReturn("/\\attacker.example"),"/");assert.equal(safeAuthReturn("/auth/logout"),"/");
const begun=response(await standaloneAuth(new Request(origin+"/auth/google?return_to=%2F%3Fmatch%3DABCD"),env));
assert.equal(begun.status,303);const google=new URL(begun.headers.get("Location")!);assert.equal(google.origin,"https://accounts.google.com");assert.equal(google.searchParams.get("scope"),"openid email profile");assert.equal(google.searchParams.get("code_challenge_method"),"S256");assert.ok(!google.toString().includes("test-secret"));
const oauthCookie=begun.headers.getSetCookie()[0];assert.match(oauthCookie,/HttpOnly; Secure; SameSite=Lax/);const oauthPair=oauthCookie.split(";")[0];
let calls=0;
const googleMock=async(input:RequestInfo|URL,init?:RequestInit)=>{calls++;if(String(input).endsWith("/token")){const params=new URLSearchParams(String(init?.body));assert.equal(params.get("client_secret"),"test-secret");assert.equal(params.get("redirect_uri"),env.GOOGLE_REDIRECT_URI);assert.ok(params.get("code_verifier"));return Response.json({access_token:"mock-token",token_type:"Bearer"});}assert.equal(String(input),"https://openidconnect.googleapis.com/v1/userinfo");assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer mock-token");return Response.json({sub:"123456",email:"anna@example.com",email_verified:true,name:"Анна"});};
const callbackUrl=origin+GOOGLE_CALLBACK_PATH+"?code=fake-code&state="+google.searchParams.get("state");
assert.equal(response(await standaloneAuth(new Request(callbackUrl),env,googleMock as typeof fetch)).status,400);assert.equal(calls,0);
const done=response(await standaloneAuth(new Request(callbackUrl,{headers:{Cookie:oauthPair}}),env,googleMock as typeof fetch));assert.equal(done.status,303);assert.equal(done.headers.get("Location"),"/?match=ABCD");assert.equal(sessions.size,1);assert.equal(created,7);
const sessionPair=done.headers.getSetCookie().find(s=>s.startsWith("__Host-chutixx_session="))!.split(";")[0];assert.ok(!sessions.has(sessionPair.split("=")[1])); // only hashes are persisted
const signed=request(await standaloneAuth(new Request(origin+"/api/game",{headers:{Cookie:sessionPair,"oai-authenticated-user-id":"forged"}}),env));assert.equal(signed.headers.get("oai-authenticated-user-id"),"google:123456");assert.equal(decodeURIComponent(signed.headers.get("oai-authenticated-user-full-name")!),"Анна");
const originalExpiry=[...sessions.values()][0].expires_at;[...sessions.values()][0].expires_at=Date.now()-1;assert.equal(request(await standaloneAuth(new Request(origin+"/api/game",{headers:{Cookie:sessionPair}}),env)).headers.get("oai-authenticated-user-id"),null);[...sessions.values()][0].expires_at=originalExpiry;
const out=response(await standaloneAuth(new Request(origin+"/auth/logout",{headers:{Cookie:sessionPair}}),env));assert.equal(out.status,303);assert.equal(sessions.size,0);assert.equal(request(await standaloneAuth(new Request(origin+"/api/game",{headers:{Cookie:sessionPair}}),env)).headers.get("oai-authenticated-user-id"),null);
console.log("Google OAuth, PKCE/state, session expiry/revocation and forged-header rejection passed.");
