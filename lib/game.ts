import * as legacy from "./legacy-game";
const ascending=Array.from({length:11},(_,i)=>i+2);
const descending=[...ascending].reverse();
export const TRACKS=[
 {name:"Клубника",emoji:"🍓",color:"#f26c78",light:"#ffe2e5",nums:ascending},
 {name:"Зёрна",emoji:"🌾",color:"#f4be49",light:"#fff1c8",nums:ascending},
 {name:"Травка",emoji:"🌱",color:"#73c66b",light:"#e2f7da",nums:descending},
 {name:"Вода",emoji:"💧",color:"#59b9ed",light:"#ddf3ff",nums:descending}
] as const;
export const MAX_ROUNDS=14, MAX_PLAYERS=6, MAX_PENALTIES=4;
export type Phase="roll"|"white"|"color";
export type Player=legacy.Player&{version?:2,locked?:boolean[],penalties?:number,whiteDone?:boolean,whiteMarked?:boolean,bot?:boolean};
export type Game=Omit<legacy.Game,"players">&{version?:2|3,phase?:Phase,activeIndex?:number,players:Player[],closed?:boolean[],invitee?:string,inviteeName?:string};
export type Move=legacy.Move;
export function player(id:string,name:string,version?:2|3):Player{
 return version?{...legacy.player(id,name),version:2,locked:[false,false,false,false],penalties:0,whiteDone:false,whiteMarked:false}:legacy.player(id,name);
}
// All rendered boards always use the complete 2–12 or 12–2 sequence.
export function tracks(_g:Game){return TRACKS}
/** Upgrade unfinished v1 matches by translating historical cell indices via their actual numbers.
 * Historical completed matches retain their original score calculation. The interrupted old roll
 * is discarded because its simultaneous-turn rules did not have white and color phases. */
export function upgradeLegacyGame(g:Game):Game{
 if(g.version||g.status==="finished")return g;
 const version=g.status==="waiting"?2:3;
 const players:Player[]=g.players.map(p=>{
  const fresh=player(p.id,p.name,version);
  const board=p.board.map((marks,track)=>marks.map(index=>TRACKS[track].nums.indexOf(legacy.TRACKS[track].nums[index])).filter(index=>index>=0));
  return {...fresh,board,locked:board.map(marks=>marks.length>=5&&marks.includes(10))};
 });
 if(g.mode==="solo"&&version===3&&!players.some(p=>p.bot))players.push({...player("bot:"+g.code,"Бот",3),bot:true});
 const closed=Array.from({length:4},(_,track)=>players.some(p=>!!p.locked?.[track]));
 const upgraded:Game={...g,version,players,phase:"roll",activeIndex:0,dice:[],last:"Поле обновлено: все числа от 2 до 12",...(version===3?{closed}:{})};
 if(version===3&&closed.every(Boolean)){upgraded.status="finished";upgraded.last="Все дорожки закрыты";}
 return upgraded;
}
export function makeGame(code:string,id:string,name:string,mode:"solo"|"online",version:2|3=3):Game{
 const players=[player(id,name,version)];
 if(version===3&&mode==="solo")players.push({...player("bot:"+code,"Бот",3),bot:true});
 return {version,code,host:id,mode,status:mode==="solo"?"active":"waiting",round:mode==="solo"?1:0,dice:[],players,last:"",phase:"roll",activeIndex:0,...(version===3?{closed:[false,false,false,false]}:{})};
}
export function isClosed(g:Game,track:number):boolean{return g.version===3&&!!g.closed?.[track]}
function syncClosed(g:Game){
 if(g.version!==3)return;
 g.closed=g.players.reduce((acc,p)=>acc.map((v,i)=>v||!!p.locked?.[i]),g.closed??[false,false,false,false]);
 g.dice=g.dice.map((n,i)=>i>=2&&isClosed(g,i-2)?0:n);
}
export function activePlayer(g:Game){return g.players[g.activeIndex??0]}
export function rowScore(p:Player,track:number):number{
 const b=p.board[track];
 if(p.version!==2)return legacy.scoreTrack(b);
 if(b.length<4)return 0;
 return (b.length+(p.locked?.[track]?1:0))*3+b.filter((v,i)=>i>0&&v===b[i-1]+1).length*2+(b.length>=5?5:0)+(b.length===11?8:0);
}
export function score(p:Player):number{return p.board.reduce((sum,_,i)=>sum+rowScore(p,i),0)-(p.penalties??0)*5}
export const scoreTrack=legacy.scoreTrack;
export function canAct(g:Game,p:Player):boolean{
 if(g.status!=="active")return false;
 if(!g.version)return !p.acted;
 return g.phase==="white"?!p.whiteDone:g.phase==="color"&&activePlayer(g)?.id===p.id&&!p.acted;
}
export function legal(g:Game,p:Player,track:number,index:number):boolean{
 if(!g.version)return legacy.legal(g,p,track,index);
 if(!canAct(g,p)||!Number.isInteger(track)||!Number.isInteger(index)||track<0||track>3||index<0||index>10||p.locked?.[track]||isClosed(g,track))return false;
 const b=p.board[track];if(b.length&&index<=b[b.length-1])return false;
 // A completed personal path can be locked only after at least four earlier flowers.
 if(index===10&&b.length<4)return false;
 const val=TRACKS[track].nums[index];const [a,c,...colors]=g.dice;
 return g.phase==="white"?val===a+c:g.phase==="color"&&(val===a+colors[track]||val===c+colors[track]);
}
export function start(g:Game,id:string):Game{
 if(!g.version)return legacy.start(g,id);
 if(g.host!==id||g.status!=="waiting"||g.players.length<2)throw new Error("Нужно минимум два игрока.");
 return {...g,status:"active",round:1,dice:[],phase:"roll",activeIndex:0,last:""};
}
export function throwDice(g:Game,id:string):Game{
 if(!g.version||g.status!=="active"||g.phase!=="roll"||activePlayer(g)?.id!==id)throw new Error("Ход недоступен.");
 const slots=Array.from({length:6},(_,i)=>i).filter(i=>i<2||!isClosed(g,i-2));
 const values=crypto.getRandomValues(new Uint32Array(slots.length));const dice=Array(6).fill(0);slots.forEach((slot,i)=>dice[slot]=values[i]%6+1);
 return {...g,dice,phase:"white",last:activePlayer(g).name+" бросил кубики"};
}
function nextTurn(g:Game):Game{
 const eligible=g.players.some(p=>(p.penalties??0)<MAX_PENALTIES);
 if(g.round>=MAX_ROUNDS||!eligible||g.closed?.every(Boolean)){g.status="finished";g.last="Партия завершена";return g}
 for(let i=1;i<=g.players.length;i++){
  const index=((g.activeIndex??0)+i)%g.players.length;
  if((g.players[index].penalties??0)<MAX_PENALTIES){g.activeIndex=index;break}
 }
 g.round++;g.dice=[];g.phase="roll";g.last="Следующий бросок";
 g.players.forEach(p=>{p.acted=false;p.whiteDone=false;p.whiteMarked=false});
 return g;
}
export function applyMove(g:Game,id:string,m:Move):Game{
 if(!g.version)return legacy.applyMove(g,id,m);
 const x=structuredClone(g),p=x.players.find(p=>p.id===id);
 if(!p||!canAct(x,p))throw new Error("Ход недоступен.");
 if(m!==null){
  if(!legal(x,p,m.track,m.index))throw new Error("Эта клетка недоступна.");
  p.board[m.track].push(m.index);
  if(m.index===10)p.locked![m.track]=true;
 }
 if(x.phase==="white"){
  p.whiteDone=true;p.whiteMarked=m!==null;
  x.last=m?p.name+" отметил "+TRACKS[m.track].nums[m.index]+" · "+TRACKS[m.track].name:p.name+" пропустил белую сумму";
  if(x.players.every(p=>p.whiteDone)){syncClosed(x);x.phase="color";if(x.closed?.every(Boolean)){x.status="finished";x.last="Все дорожки закрыты"}}
  return x;
 }
 // Only the active player can reach this phase. A pass is charged only if neither phase was marked.
 p.acted=true;
 syncClosed(x);
 if(m===null&&!p.whiteMarked)p.penalties=Math.min(MAX_PENALTIES,(p.penalties??0)+1);
 const next=nextTurn(x);if(next.status==="active"&&p.bot)next.last=m?p.name+" отметил "+TRACKS[m.track].nums[m.index]+" · "+TRACKS[m.track].name:p.name+" пропустил цветную сумму";return next;
}


// The bot has the same permissions and public dice as a human. It prefers
// extending short sequences, reaching the scoring threshold, and closing paths.
export function botCanAct(g:Game):boolean{
 const bot=g.players.find(p=>p.bot);
 if(!bot||g.status!=="active")return false;
 if(g.phase==="roll")return activePlayer(g).id===bot.id;
 if(g.phase==="white")return !bot.whiteDone&&g.players.filter(p=>!p.bot).every(p=>p.whiteDone);
 return canAct(g,bot);
}
export function botChoice(g:Game,p:Player):Move{
 let best:Move=null,bestValue=-Infinity;
 for(let track=0;track<4;track++)for(let index=0;index<11;index++){
  if(!legal(g,p,track,index))continue;
  const last=p.board[track].at(-1)??-1,marks=p.board[track].length,gap=index-last-1;
  let value=9-gap*2.3+(gap===0?4:0)+marks*0.8;
  if(marks===3)value+=5;
  if(marks===4)value+=3;
  if(index===10)value+=7;
  if(index>=8&&marks<3)value-=8;
  value+=(14-g.round<4?1.2:0)*(marks>=3?2:0);
  if(value>bestValue){bestValue=value;best={track,index}}
 }
 return best;
}
export function advanceBot(g:Game):Game{
 if(!botCanAct(g))return g;
 const bot=g.players.find(p=>p.bot)!;
 return g.phase==="roll"?throwDice(g,bot.id):applyMove(g,bot.id,botChoice(g,bot));
}

/** Commit the human white choice and the bot's white choice atomically in a duel.
 * In the human's own turn the returned state is already the distinct color phase,
 * without waiting for a separate browser timer or accidentally advancing the turn. */
export function applyHumanMove(g:Game,id:string,move:Move):Game{
 const next=applyMove(g,id,move);
 if(next.version===3&&next.mode==="solo"&&next.phase==="white"&&botCanAct(next))return advanceBot(next);
 return next;
}
