import {env} from "cloudflare:workers";
import {getChatGPTUser} from "../../chatgpt-auth";
import {applyHumanMove, makeGame, start, player, score, throwDice, botCanAct, advanceBot, upgradeLegacyGame, MAX_PLAYERS, type Game} from "../../../lib/game";
export const dynamic="force-dynamic";
type User={id:string,name:string,handle:string};
type Room={code:string,host:string,state:string,revision:number,updated:number};
const json=(x:unknown,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store"}});
class ApiError extends Error{constructor(message:string,public status=400){super(message)}}
function db(){if(!env.DB)throw new Error("Хранилище недоступно");return env.DB}
const now=()=>Date.now();
async function identity(){
 const auth=await getChatGPTUser();if(!auth)throw new ApiError("Войдите в аккаунт.",401);
 const d=db();let me=await d.prepare("SELECT id,name,handle FROM players WHERE id=?").bind(auth.userId).first<User>();
 if(!me){
 const name=(auth.fullName||auth.email.split("@")[0]||"Игрок").trim().slice(0,36)||"Игрок";
 const handle="DG-"+crypto.randomUUID().slice(0,8).toUpperCase();
 await d.prepare("INSERT OR IGNORE INTO players (id,name,handle,created) VALUES (?,?,?,?)").bind(auth.userId,name,handle,now()).run();
 me=await d.prepare("SELECT id,name,handle FROM players WHERE id=?").bind(auth.userId).first<User>();
 }
 if(!me)throw new Error("Не удалось создать профиль");
 return me;
}
const member=(g:Game,id:string)=>g.players.some(p=>p.id===id&&!p.bot);
function cleanCode(v:unknown){return String(v||"").trim().toUpperCase().slice(0,12)}
async function room(code:unknown){
 const r=await db().prepare("SELECT * FROM rooms WHERE code=?").bind(cleanCode(code)).first<Room>();
 if(!r)throw new ApiError("Партия не найдена.",404);
 return {r,g:upgradeLegacyGame(JSON.parse(r.state) as Game)};
}
async function save(r:Room,g:Game){
 const q=await db().prepare("UPDATE rooms SET state=?,revision=revision+1,updated=? WHERE code=? AND revision=?").bind(JSON.stringify(g),now(),r.code,r.revision).run();
 if(!q.meta.changes)throw new ApiError("Партия только что обновилась. Повторите действие.",409);
 return {game:g,revision:r.revision+1};
}
async function dashboard(me:User){
 const d=db();
 const [fs,rs,ins]=await Promise.all([
 d.prepare("SELECT p.id,p.name,p.handle FROM friends f JOIN players p ON p.id=f.friend WHERE f.owner=? ORDER BY p.name").bind(me.id).all<User>(),
 d.prepare("SELECT code,state,updated FROM rooms WHERE EXISTS (SELECT 1 FROM json_each(rooms.state,'$.players') AS p WHERE json_extract(p.value,'$.id')=?) ORDER BY updated DESC").bind(me.id).all<{code:string,state:string,updated:number}>(),
 d.prepare("SELECT i.room,p.name AS sender,i.created FROM invites i JOIN players p ON p.id=i.sender JOIN rooms r ON r.code=i.room WHERE i.recipient=? AND json_extract(r.state,'$.status')='waiting' ORDER BY i.created DESC").bind(me.id).all<{room:string,sender:string,created:number}>()
 ]);
 let played=0,wins=0,total=0,best=0,solo=0,online=0,botWins=0,botPlayed=0;const recent:any[]=[];const active:any[]=[];
 for(const r of rs.results){
  const g=upgradeLegacyGame(JSON.parse(r.state) as Game);const p=g.players.find(p=>p.id===me.id);if(!p)continue;
  if(g.status==="finished"){
   const points=score(p),withBot=g.players.some(p=>p.bot),won=(g.mode==="online"||withBot)&&points===Math.max(...g.players.map(score));
   played++;total+=points;best=played===1?points:Math.max(best,points);if(g.mode==="solo"){solo++;if(withBot){botPlayed++;if(won)botWins++}}else {online++;if(won)wins++}
   if(recent.length<12)recent.push({code:g.code,mode:g.mode,score:points,won,withBot,updated:r.updated,players:g.players.length});
  }else if(active.length<12) active.push({code:g.code,status:g.status,mode:g.mode,round:g.round,players:g.players.length,withBot:g.players.some(p=>p.bot),opponent:g.players.find(p=>p.id!==me.id)?.name||g.inviteeName,host:g.players.find(p=>p.id===g.host)?.name||"Игрок"});
 }
 return {me,friends:fs.results,invites:ins.results,active,recent,stats:{played,wins,online,solo,botWins,botPlayed,best,average:played?Math.round(total/played):0}};
}
async function error(e:unknown){
 if(e instanceof ApiError)return json({error:e.message},e.status);
 console.error("chutik",e instanceof Error?e.message:"unknown error");
 return json({error:"Не удалось выполнить действие. Попробуйте ещё раз."},500);
}
export async function GET(req:Request){
 try{
  const u=await identity(),url=new URL(req.url),game=url.searchParams.get("room");
  if(game){const {g,r}=await room(game);if(!member(g,u.id))throw new ApiError("Вы не участвуете в этой партии.",403);return json({game:g,revision:r.revision})}
  if(url.searchParams.has("search")){
   const q=(url.searchParams.get("search")||"").trim().slice(0,64);
   const escaped=q.replace(/[\\%_]/g,m=>"\\"+m);
   const people=await db().prepare("SELECT p.id,p.name,p.handle, EXISTS (SELECT 1 FROM friends f WHERE f.owner=? AND f.friend=p.id) AS added FROM players p WHERE p.id<>? AND (p.name LIKE ? ESCAPE '\\' COLLATE NOCASE OR p.handle LIKE ? ESCAPE '\\' COLLATE NOCASE) ORDER BY p.name LIMIT 60").bind(u.id,u.id,"%"+escaped+"%","%"+escaped+"%").all();
   return json({people:people.results});
  }
  return json(await dashboard(u));
 }catch(e){return error(e)}
}
export async function POST(req:Request){
 try{
  const origin=req.headers.get("origin");if(origin&&origin!==new URL(req.url).origin)throw new ApiError("Недопустимый источник запроса.",403);
  if(!req.headers.get("content-type")?.includes("application/json"))throw new ApiError("Требуется JSON.");
  const me=await identity(),d=db(),body=await req.json() as Record<string,any>;
  const action=body.action;
  if(action==="rename"){
   const name=String(body.name||"").trim();if(name.length<2||name.length>36)throw new ApiError("Имя должно содержать от 2 до 36 символов.");
   await d.prepare("UPDATE players SET name=? WHERE id=?").bind(name,me.id).run();return json({ok:true});
  }
  if(action==="addFriend"||action==="removeFriend"){
   const id=String(body.id||"");if(id===me.id)throw new ApiError("Нельзя добавить себя.");
   if(action==="addFriend"){
    if(!await d.prepare("SELECT id FROM players WHERE id=?").bind(id).first())throw new ApiError("Игрок не найден.",404);
    await d.prepare("INSERT OR IGNORE INTO friends (owner,friend,created) VALUES (?,?,?)").bind(me.id,id,now()).run();
   }else await d.prepare("DELETE FROM friends WHERE owner=? AND friend=?").bind(me.id,id).run();
   return json({ok:true});
  }
  if(action==="create"){
   if(body.mode!=="solo")throw new ApiError("Выберите друга, чтобы пригласить его на игру.");
   const code=crypto.randomUUID().replace(/-/g,"").slice(0,8).toUpperCase();
   const g=makeGame(code,me.id,me.name,"solo");
   await d.prepare("INSERT INTO rooms (code,host,state,revision,updated) VALUES (?,?,?,0,?)").bind(code,me.id,JSON.stringify(g),now()).run();
   return json({game:g,revision:0});
  }
  if(action==="challenge"){
   const id=String(body.id||"");
   const friend=await d.prepare("SELECT p.id,p.name FROM friends f JOIN players p ON p.id=f.friend WHERE f.owner=? AND f.friend=?").bind(me.id,id).first<{id:string,name:string}>();
   if(!friend||id===me.id)throw new ApiError("Сначала добавьте игрока в друзья.");
   const code=crypto.randomUUID().replace(/-/g,"").slice(0,8).toUpperCase();
   const g=makeGame(code,me.id,me.name,"online");g.invitee=friend.id;g.inviteeName=friend.name;
   await d.batch([d.prepare("INSERT INTO rooms (code,host,state,revision,updated) VALUES (?,?,?,0,?)").bind(code,me.id,JSON.stringify(g),now()),d.prepare("INSERT INTO invites (room,sender,recipient,created) VALUES (?,?,?,?)").bind(code,me.id,id,now())]);
   return json({game:g,revision:0});
  }
  if(action==="dismiss"){
   const code=cleanCode(body.code);
   const invite=await d.prepare("SELECT recipient FROM invites WHERE room=? AND recipient=?").bind(code,me.id).first();
   if(invite){
    const result=await d.prepare("DELETE FROM rooms WHERE code=? AND json_extract(state,'$.status')='waiting' AND json_extract(state,'$.invitee')=?").bind(code,me.id).run();
    await d.prepare("DELETE FROM invites WHERE room=? AND recipient=?").bind(code,me.id).run();
   }
   return json({ok:true});
  }
  const {g,r}=await room(body.code);
  if(action==="join"){
   if(member(g,me.id))return json({game:g,revision:r.revision});
   if(g.status!=="waiting"||g.mode!=="online")throw new ApiError("Партия уже началась.");
   if(g.version===3&&g.invitee!==me.id)throw new ApiError("У вас нет приглашения на эту партию.",403);
   if(g.players.length>=MAX_PLAYERS)throw new ApiError("Нет свободных мест.");
   g.players.push(player(me.id,me.name,g.version));
   const result=await save(r,g.version===3?start(g,g.host):g);
   await d.prepare("DELETE FROM invites WHERE room=? AND recipient=?").bind(g.code,me.id).run();
   return json(result);
  }
  if(!member(g,me.id))throw new ApiError("Вы не участвуете в этой партии.",403);
  if(action==="invite"){
   if(g.version===3)throw new ApiError("В этой партии уже выбран соперник.");
   if(g.status!=="waiting")throw new ApiError("Приглашать можно только до начала партии.");
   const target=String(body.id||"");if(member(g,target))throw new ApiError("Игрок уже в комнате.");
   if(!await d.prepare("SELECT friend FROM friends WHERE owner=? AND friend=?").bind(me.id,target).first())throw new ApiError("Сначала добавьте игрока в друзья.");
   await d.prepare("INSERT OR REPLACE INTO invites (room,sender,recipient,created) VALUES (?,?,?,?)").bind(g.code,me.id,target,now()).run();return json({ok:true});
  }
  if(action==="start") return json(await save(r,start(g,me.id)));
  if(action==="roll"){
   if(Number(body.round)!==g.round)throw new ApiError("Раунд уже изменился.",409);
   return json(await save(r,throwDice(g,me.id)));
  }
  if(action==="botStep"){
   if(g.version!==3||g.mode!=="solo"||!botCanAct(g)||Number(body.revision)!==r.revision)return json({game:g,revision:r.revision});
   return json(await save(r,advanceBot(g)));
  }
  if(action==="move"){
   if(g.version&&body.phase!==g.phase)throw new ApiError("Этап хода уже изменился.",409);
   if(Number(body.round)!==g.round)throw new ApiError("Раунд уже изменился.",409);
   const m=body.move===null?null:{track:Number(body.move?.track),index:Number(body.move?.index)};
   return json(await save(r,applyHumanMove(g,me.id,m)));
  }
  if(action==="leave"){
   if(g.status==="finished")throw new ApiError("Партия завершена.");
   if(g.status==="active")throw new ApiError("Активную партию можно продолжить позже; в лобби можно вернуться без выхода.");
   g.players=g.players.filter(p=>p.id!==me.id);
   if(!g.players.length){
    const result=await d.prepare("DELETE FROM rooms WHERE code=? AND revision=?").bind(g.code,r.revision).run();
    if(!result.meta.changes)throw new ApiError("Комната изменилась. Повторите.",409);
   }else{if(g.host===me.id)g.host=g.players[0].id;await save(r,g)}
   return json({ok:true});
  }
  throw new ApiError("Неизвестное действие.");
 }catch(e){if(e instanceof Error&&["Ход недоступен.","Эта клетка недоступна.","Нужно минимум два игрока."].includes(e.message))return json({error:e.message},400);return error(e)}
}
