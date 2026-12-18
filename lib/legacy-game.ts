export const TRACKS = [
 {name:"Пионы",emoji:"🌷",color:"#e7768d",light:"#fae5eb",nums:[2,3,4,5,7,9,11,12]},
 {name:"Солнце",emoji:"🌼",color:"#e8ae48",light:"#fff0cb",nums:[2,4,5,6,7,8,10,12]},
 {name:"Листья",emoji:"🌿",color:"#60a888",light:"#dcefe5",nums:[12,10,9,8,6,5,3,2]},
 {name:"Лаванда",emoji:"🪻",color:"#8b82cc",light:"#ebe7fa",nums:[12,11,9,8,7,5,4,2]}
] as const;
export const MAX_ROUNDS=14;
export const MAX_PLAYERS=6;
export type Player={id:string,name:string,board:number[][],acted:boolean};
export type Game={code:string,host:string,mode:"solo"|"online",status:"waiting"|"active"|"finished",round:number,dice:number[],players:Player[],last:string};
export type Move={track:number,index:number}|null;
export function player(id:string,name:string):Player{return {id,name,board:[[],[],[],[]],acted:false}}
export function roll():number[]{return Array.from(crypto.getRandomValues(new Uint32Array(6)),v=>v%6+1)}
export function makeGame(code:string,id:string,name:string,mode:"solo"|"online"):Game{return {code,host:id,mode,status:mode==="solo"?"active":"waiting",round:mode==="solo"?1:0,dice:mode==="solo"?roll():[],players:[player(id,name)],last:""}}
export function scoreTrack(marks:number[]):number{return marks.length*3+marks.filter((v,i)=>i>0&&v===marks[i-1]+1).length*2+(marks.length>=5?5:0)+(marks.length===8?8:0)}
export function score(p:Player):number{return p.board.reduce((s,b)=>s+scoreTrack(b),0)}
export function legal(g:Game,p:Player,track:number,index:number):boolean{
 if(g.status!=="active"||p.acted||!Number.isInteger(track)||!Number.isInteger(index)||track<0||track>3||index<0||index>7)return false;
 const val=TRACKS[track].nums[index]; const b=p.board[track];
 if(b.length&&index<=b[b.length-1])return false;
 const [a,c,...colors]=g.dice;
 return val===a+c||val===a+colors[track]||val===c+colors[track];
}
export function start(g:Game,id:string):Game{
 if(g.host!==id||g.status!=="waiting"||g.players.length<2)throw new Error("Нужно минимум два игрока.");
 return {...g,status:"active",round:1,dice:roll(),last:""};
}
export function applyMove(g:Game,id:string,m:Move):Game{
 const x=structuredClone(g); const p=x.players.find(p=>p.id===id);
 if(!p||p.acted||x.status!=="active")throw new Error("Ход недоступен.");
 if(m!==null){if(!legal(x,p,m.track,m.index))throw new Error("Эта клетка недоступна.");p.board[m.track].push(m.index)}
 p.acted=true;
 x.last=m? p.name+" посадил цветок":p.name+" пропустил ход";
 if(x.players.every(p=>p.acted)){if(x.round===MAX_ROUNDS){x.status="finished";x.last="Партия завершена"}else{x.round++;x.dice=roll();x.players.forEach(p=>p.acted=false);x.last="Новый бросок"}}
 return x;
}
