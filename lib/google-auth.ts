import {initStandaloneDatabase} from "../db/standalone-schema";

/** OAuth is intentionally handled at the standalone Worker boundary, before Vinext.
 * Client-supplied platform identity headers are always removed, including when OAuth
 * is not configured. Only a validated D1 session may populate these internal headers. */
const OAUTH_COOKIE="__Host-chutixx_oauth", SESSION_COOKIE="__Host-chutixx_session";
const AUTH_TTL=600, SESSION_TTL=30*24*60*60;
export const GOOGLE_CALLBACK_PATH="/auth/google/callback";
type AuthEnv = Pick<Cloudflare.Env,"DB"|"GOOGLE_CLIENT_ID"|"GOOGLE_CLIENT_SECRET"|"GOOGLE_REDIRECT_URI">;
type Session = {user_id:string,email:string,full_name:string|null};
type OAuthState = {state:string,verifier:string,returnTo:string,expiresAt:number};
const safeHeaders={"Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer", "X-Content-Type-Options":"nosniff"};
const encoder=new TextEncoder();

function base64url(bytes:Uint8Array):string {
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
function randomToken(){return base64url(crypto.getRandomValues(new Uint8Array(32)))}
async function hashToken(token:string){return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(token))))}
function isToken(v:unknown):v is string{return typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v)}
function readCookie(request:Request,name:string):string|null{
 const occurrences=(request.headers.get("Cookie")??"").split(";").map(v=>v.trim()).filter(v=>v.startsWith(name+"="));
 return occurrences.length===1?occurrences[0].slice(name.length+1):null;
}
function cookie(name:string,value:string,seconds:number){return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;}
function redirect(location:string,cookies:string[]=[]){const headers=new Headers({...safeHeaders,Location:location});for(const value of cookies)headers.append("Set-Cookie",value);return new Response(null,{status:303,headers});}
function errorResponse(message:string,status=400,clearOAuth=false){
 const headers=new Headers({...safeHeaders,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
 if(clearOAuth)headers.append("Set-Cookie",cookie(OAUTH_COOKIE,"",0));
 // Only application-owned static messages are passed here, never provider/user text.
 return new Response(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chutixx</title><h1>Chutixx 🐥</h1><p>${message}</p><p><a href="/">Вернуться к игре</a></p></html>`,{status,headers});
}
export function safeAuthReturn(value:string|null){
 if(!value?.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/";
 try{const url=new URL(value,"https://chutixx.invalid");if(url.origin!=="https://chutixx.invalid"||url.pathname.startsWith("/auth/")||url.pathname==="/signin-with-chatgpt"||url.pathname==="/signout-with-chatgpt")return "/";return url.pathname+url.search+url.hash;}catch{return "/";}
}
function configured(request:Request,env:AuthEnv){
 if(!env.DB||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_REDIRECT_URI)return null;
 try{const redirectUri=new URL(env.GOOGLE_REDIRECT_URI);if(redirectUri.protocol!=="https:"||redirectUri.pathname!==GOOGLE_CALLBACK_PATH||redirectUri.search||redirectUri.hash||redirectUri.username||redirectUri.password||redirectUri.origin!==new URL(request.url).origin)return null;
 return {db:env.DB,clientId:env.GOOGLE_CLIENT_ID,clientSecret:env.GOOGLE_CLIENT_SECRET,redirectUri:redirectUri.toString()};}catch{return null;}
}
function prefetch(request:Request){return request.headers.has("next-router-prefetch")||[request.headers.get("purpose"),request.headers.get("sec-purpose")].some(s=>s?.toLowerCase().includes("prefetch"));}
function parseOAuthState(request:Request):OAuthState|null {
 try{const value=readCookie(request,OAUTH_COOKIE);if(!value)return null;const parsed=JSON.parse(decodeURIComponent(value)) as OAuthState;if(!isToken(parsed.state)||!isToken(parsed.verifier)||typeof parsed.returnTo!=="string"||!Number.isFinite(parsed.expiresAt)||parsed.expiresAt<Date.now())return null;return parsed;}catch{return null;}
}
async function findSession(request:Request,db?:D1Database):Promise<Session|null>{
 const token=readCookie(request,SESSION_COOKIE);if(!db||!isToken(token))return null;
 try{return await db.prepare("SELECT user_id,email,full_name FROM google_sessions WHERE token_hash=? AND expires_at>?").bind(await hashToken(token),Date.now()).first<Session>();}catch{return null;}
}
/** Return an auth response or a sanitized request with trusted internal identity. */
// Keep the Worker global receiver attached when invoking the Web Fetch API.
const workerFetch:typeof fetch=(input,init)=>globalThis.fetch(input,init);
export async function standaloneAuth(request:Request,env:AuthEnv,fetcher:typeof fetch=workerFetch):Promise<Request|Response>{
 const url=new URL(request.url),path=url.pathname;
 const login=path==="/auth/google"||path==="/signin-with-chatgpt";
 const logout=path==="/auth/logout"||path==="/signout-with-chatgpt";
 const callback=path===GOOGLE_CALLBACK_PATH;
 if(login||logout||callback){
  if(request.method!=="GET")return new Response(null,{status:405,headers:{...safeHeaders,Allow:"GET"}});
  if(prefetch(request))return new Response(null,{status:204,headers:safeHeaders});
  if(logout){
   if(request.headers.get("sec-fetch-site")==="cross-site")return errorResponse("Откройте игру, чтобы выйти из аккаунта.",403);
   const token=readCookie(request,SESSION_COOKIE);
   if(env.DB&&isToken(token)){try{await env.DB.prepare("DELETE FROM google_sessions WHERE token_hash=?").bind(await hashToken(token)).run()}catch{return errorResponse("Не удалось завершить сессию. Попробуйте ещё раз.",503)}}
   return redirect(safeAuthReturn(url.searchParams.get("return_to")),[cookie(SESSION_COOKIE,"",0),cookie(OAUTH_COOKIE,"",0)]);
  }
  const conf=configured(request,env);
  if(!conf)return errorResponse("Вход через Google ещё настраивается. Попробуйте позже.",503,true);
  if(login){
   const state=randomToken(),verifier=randomToken();const saved:OAuthState={state,verifier,returnTo:safeAuthReturn(url.searchParams.get("return_to")),expiresAt:Date.now()+AUTH_TTL*1000};
   const google=new URL("https://accounts.google.com/o/oauth2/v2/auth");
   google.search=new URLSearchParams({client_id:conf.clientId,redirect_uri:conf.redirectUri,response_type:"code",scope:"openid email profile",state,code_challenge:await hashToken(verifier),code_challenge_method:"S256"}).toString();
   return redirect(google.toString(),[cookie(OAUTH_COOKIE,encodeURIComponent(JSON.stringify(saved)),AUTH_TTL)]);
  }
  const saved=parseOAuthState(request),code=url.searchParams.get("code");
  if(!saved||saved.state!==url.searchParams.get("state")||!code||code.length>4096||url.searchParams.has("error"))return errorResponse("Вход отменён или время подтверждения истекло. Начните вход снова.",400,true);
  let stage:"google-token"|"google-profile"|"database-schema"|"database-session"="google-token";
  try{
   const tokenResponse=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code,client_id:conf.clientId,client_secret:conf.clientSecret,redirect_uri:conf.redirectUri,code_verifier:saved.verifier}).toString(),redirect:"error"});
   if(!tokenResponse.ok){
    // Only inspect known provider error codes; never display or log raw responses.
    const failure=await tokenResponse.json().catch(()=>null) as {error?:unknown}|null;
    if(failure?.error==="invalid_client")return errorResponse("Google отклонил данные приложения. Проверьте Client Secret в Cloudflare (AUTH-CLIENT).",401,true);
    return errorResponse("Google не подтвердил вход. Начните вход снова (AUTH-TOKEN).",401,true);
   }
   const token=await tokenResponse.json() as {access_token?:string,token_type?:string};
   if(typeof token.access_token!=="string"||!token.access_token||token.token_type?.toLowerCase()!=="bearer")return errorResponse("Google не подтвердил вход. Попробуйте снова.",401,true);
   // The access token was delivered directly by Google's token endpoint for our
   // verified authorization code; retrieve the identity from Google's HTTPS userinfo endpoint.
   stage="google-profile";
   const profileResponse=await fetcher("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:`Bearer ${token.access_token}`},redirect:"error"});
   if(!profileResponse.ok)return errorResponse("Не удалось получить профиль Google.",401,true);
   const profile=await profileResponse.json() as {sub?:unknown,email?:unknown,email_verified?:unknown,name?:unknown};
   if(typeof profile.sub!=="string"||!/^[-_a-zA-Z0-9]{1,256}$/.test(profile.sub)||typeof profile.email!=="string"||!/^\S+@\S+$/.test(profile.email)||!/^[\x21-\x7e]{1,254}$/.test(profile.email)||profile.email_verified!==true)return errorResponse("Для игры нужен подтверждённый Google-аккаунт.",403,true);
   const name=typeof profile.name==="string"?profile.name.trim().slice(0,100):null;
   stage="database-schema";
   await initStandaloneDatabase(conf.db);
   stage="database-session";
   const session=randomToken(),old=readCookie(request,SESSION_COOKIE),now=Date.now();
   const statements=[conf.db.prepare("DELETE FROM google_sessions WHERE expires_at<=?").bind(now)];
   if(isToken(old))statements.push(conf.db.prepare("DELETE FROM google_sessions WHERE token_hash=?").bind(await hashToken(old)));
   statements.push(conf.db.prepare("INSERT INTO google_sessions(token_hash,user_id,email,full_name,expires_at) VALUES (?,?,?,?,?)").bind(await hashToken(session),"google:"+profile.sub,profile.email,name,now+SESSION_TTL*1000));
   const results=await conf.db.batch(statements);
   if(results.some(result=>!result.success))throw new Error("Session write failed");
   return redirect(safeAuthReturn(saved.returnTo),[cookie(OAUTH_COOKIE,"",0),cookie(SESSION_COOKIE,session,SESSION_TTL)]);
  }catch{
   // Do not log the exception itself: provider responses and D1 errors can contain
   // sensitive request or identity data. These fixed stage codes are safe to share.
   console.warn("Chutixx OAuth error:",stage);
   const messages={
    "google-token":"Не удалось связаться с Google для завершения входа (AUTH-NETWORK).",
    "google-profile":"Не удалось получить профиль Google (AUTH-PROFILE).",
    "database-schema":"Не удалось подготовить таблицы базы данных (AUTH-DB-SCHEMA).",
    "database-session":"Не удалось сохранить сессию в базе данных (AUTH-DB-SESSION).",
   };
   return errorResponse(messages[stage],503,true);
  }
 }
 // Mandatory boundary: never pass any incoming ChatGPT identity headers through.
 const headers=new Headers(request.headers);for(const key of Array.from(headers.keys()))if(key.toLowerCase().startsWith("oai-authenticated-user-"))headers.delete(key);
 const session=await findSession(request,env.DB);
 if(session){headers.set("oai-authenticated-user-id",session.user_id);headers.set("oai-authenticated-user-email",session.email);if(session.full_name){headers.set("oai-authenticated-user-full-name",encodeURIComponent(session.full_name));headers.set("oai-authenticated-user-full-name-encoding","percent-encoded-utf-8");}}
 return new Request(request,{headers});
}
