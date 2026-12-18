import assert from "node:assert/strict";
import {makeGame,player,start,throwDice,applyMove,legal,score,rowScore,TRACKS,activePlayer,MAX_ROUNDS} from "../lib/game";
let game=makeGame("TEST","a","Anna","online",2);game.players.push(player("b","Leva",2));
game=start(game,"a");assert.equal(game.phase,"roll");assert.throws(()=>throwDice(game,"b"));
game=throwDice(game,"a");game.dice=[2,3,1,4,5,6];assert.equal(game.phase,"white");
// White is 5; other sums cannot be selected yet.
assert.equal(legal(game,game.players[0],0,3),true);
assert.equal(legal(game,game.players[0],0,1),false);
game=applyMove(game,"a",{track:0,index:3});assert.equal(game.phase,"white");
assert.throws(()=>applyMove(game,"a",null));
game=applyMove(game,"b",{track:1,index:3});assert.equal(game.phase,"color");
assert.equal(legal(game,game.players[1],1,4),false);assert.throws(()=>applyMove(game,"b",null));
// Red sum is 3 or 4, yellow is 6 or 7.
assert.equal(legal(game,game.players[0],1,4),true);assert.equal(legal(game,game.players[0],0,4),false);
game=applyMove(game,"a",{track:1,index:4});assert.equal(game.round,2);assert.equal(activePlayer(game).id,"b");assert.equal(game.players[0].penalties,0);
assert.deepEqual(game.players[0].board,[[3],[4],[],[]]);
assert.equal(TRACKS[0].nums.length,11);assert.equal(TRACKS[2].nums[10],2);
// Both skipped: only the active player receives a penalty.
game=throwDice(game,"b");game=applyMove(game,"a",null);game=applyMove(game,"b",null);game=applyMove(game,"b",null);
assert.equal(game.players[0].penalties,0);assert.equal(game.players[1].penalties,1);
// Personal lock counts a bonus mark and leaves the other player's row open.
game=throwDice(game,"a");game.dice=[6,6,6,2,2,2];game.players[0].board[0]=[0,1,3,5];
assert.equal(legal(game,game.players[0],0,10),true);assert.equal(legal(game,game.players[1],0,10),false);
game=applyMove(game,"a",{track:0,index:10});assert.equal(game.players[0].locked?.[0],true);assert.equal(game.players[1].locked?.[0],false);
assert.equal(rowScore(game.players[0],0),25); // 6 marks x 3, one adjacent pair, bonus 5.
game=applyMove(game,"b",null);game=applyMove(game,"a",null);assert.equal(game.players[0].penalties,0);
let solo=makeGame("SOLO","a","Anna","solo",2);
for(let i=0;i<4;i++){solo=throwDice(solo,"a");solo=applyMove(solo,"a",null);solo=applyMove(solo,"a",null)}
assert.equal(solo.status,"finished");assert.equal(score(solo.players[0]),-20);
let fixed=makeGame("FIX","a","Anna","solo",2);fixed.round=MAX_ROUNDS;fixed=throwDice(fixed,"a");fixed=applyMove(fixed,"a",null);fixed=applyMove(fixed,"a",null);assert.equal(fixed.status,"finished");
console.log("Flow, permissions, locks, points, penalties and game end passed.");

import {botCanAct,advanceBot,isClosed,botChoice} from "../lib/game";
let duel=makeGame("BOT","a","Anna","solo");
assert.equal(duel.players.length,2);assert.equal(duel.players[1].bot,true);
duel=throwDice(duel,"a");duel.dice=[6,6,6,3,2,1];duel.players[0].board[0]=[0,1,2,3];
duel=applyMove(duel,"a",{track:0,index:10});assert.equal(botCanAct(duel),true);
duel=advanceBot(duel);assert.equal(duel.phase,"color");assert.equal(isClosed(duel,0),true);assert.equal(duel.dice[2],0);assert.equal(legal(duel,duel.players[0],0,1),false);
duel=applyMove(duel,"a",null);assert.equal(activePlayer(duel).bot,true);assert.equal(botCanAct(duel),true);
duel=advanceBot(duel);assert.equal(duel.dice[2],0);assert.equal(duel.phase,"white");assert.equal(isClosed(duel,0),true);assert.equal(botCanAct(duel),false);
// A full bot game cannot stall on an automated phase.
let sim=makeGame("SIM","a","Anna","solo");let steps=0;
while(sim.status==="active"&&steps++<150){
 if(botCanAct(sim)){sim=advanceBot(sim);continue}
 if(sim.phase==="roll"){assert.equal(activePlayer(sim).id,"a");sim=throwDice(sim,"a")}
 else {assert.equal(sim.players[0].whiteDone&&sim.phase==="white",false);sim=applyMove(sim,"a",botChoice(sim,sim.players[0]))}
}
assert.equal(sim.status,"finished");assert.ok(steps<150);
console.log("Bot game, automatic turns, permanent dice removal passed.");

import {chutikGrowth,CHUTIK_GROWTH_TARGET} from "../lib/chutik";
assert.equal(chutikGrowth([[],[],[],[]]).stage,0);
assert.equal(chutikGrowth([[0,1],[2,3],[],[]]).stage,1);
assert.equal(chutikGrowth([[0,1,2,3,4],[0,1,2,3],[],[]]).stage,2);
assert.equal(chutikGrowth([Array.from({length:11},(_,i)=>i),[0,1,2,3],[],[]]).progress,1);
assert.equal(chutikGrowth([Array(CHUTIK_GROWTH_TARGET+1).fill(0),[],[],[]]).scale,1);
assert.equal(chutikGrowth([[0,1],[],[],[]]).portions,2);
console.log("Chutik growth stages and portions passed.");

import * as legacy from "../lib/legacy-game";
import {tracks,upgradeLegacyGame} from "../lib/game";
const fullAscending=[2,3,4,5,6,7,8,9,10,11,12];
const fullDescending=[...fullAscending].reverse();
for(const game of [makeGame("FULL3","a","Anna","solo",3),makeGame("FULL2","a","Anna","solo",2),legacy.makeGame("OLD","a","Anna","solo")]){
 assert.deepEqual(tracks(game).map(t=>t.nums),[fullAscending,fullAscending,fullDescending,fullDescending]);
 assert.ok(tracks(game).every(t=>t.nums.length+1===12));
}
const old=legacy.makeGame("MIGRATE","a","Anna","solo");
old.players[0].board=[[0,3,5],[0,2,7],[1,4],[0,3,7]];
const migrated=upgradeLegacyGame(old);
assert.equal(migrated.version,3);assert.equal(migrated.phase,"roll");assert.equal(migrated.players.length,2);assert.equal(migrated.players[1].bot,true);
for(let i=0;i<4;i++)assert.deepEqual(migrated.players[0].board[i].map(j=>tracks(migrated)[i].nums[j]),old.players[0].board[i].map(j=>legacy.TRACKS[i].nums[j]));
assert.equal(migrated.players[0].locked?.[1],false); // legacy last number reached but lock threshold not met
const finishedLegacy={...old,status:"finished" as const};assert.equal(upgradeLegacyGame(finishedLegacy),finishedLegacy);
const waitingLegacy=legacy.makeGame("WAITING","a","Anna","online");assert.equal(upgradeLegacyGame(waitingLegacy).version,2);
console.log("Full 11-number tracks + lock and saved-board migration passed.");

import {applyHumanMove,canAct} from "../lib/game";
let humanTurn=throwDice(makeGame("2STEPS","a","Anna","solo"),"a");
humanTurn.dice=[2,3,1,4,5,6];
assert.equal(legal(humanTurn,humanTurn.players[0],0,3),true); // white 5
humanTurn=applyHumanMove(humanTurn,"a",{track:0,index:3});
assert.equal(humanTurn.phase,"color");assert.equal(activePlayer(humanTurn).id,"a");
assert.equal(canAct(humanTurn,humanTurn.players[0]),true);assert.equal(canAct(humanTurn,humanTurn.players[1]),false);
assert.equal(legal(humanTurn,humanTurn.players[0],1,4),true); // white 2 + yellow 4 = 6
humanTurn=applyHumanMove(humanTurn,"a",{track:1,index:4});
assert.deepEqual(humanTurn.players[0].board,[[3],[4],[],[]]);assert.equal(humanTurn.players[0].penalties,0);
assert.equal(activePlayer(humanTurn).bot,true);
humanTurn=advanceBot(humanTurn);humanTurn.dice=[2,3,1,4,5,6];
assert.equal(humanTurn.phase,"white");assert.equal(legal(humanTurn,humanTurn.players[0],2,7),true); // passive white 5
humanTurn=applyHumanMove(humanTurn,"a",{track:2,index:7});
assert.equal(humanTurn.phase,"color");assert.equal(canAct(humanTurn,humanTurn.players[0]),false);assert.equal(canAct(humanTurn,humanTurn.players[1]),true);
assert.throws(()=>applyHumanMove(humanTurn,"a",null));assert.equal(humanTurn.players[0].penalties,0);
humanTurn=advanceBot(humanTurn);assert.equal(activePlayer(humanTurn).id,"a");
let skipWhite=throwDice(makeGame("SKIPWHITE","a","Anna","solo"),"a");skipWhite.dice=[2,3,1,4,5,6];
skipWhite=applyHumanMove(skipWhite,"a",null);assert.equal(skipWhite.phase,"color");assert.equal(skipWhite.players[0].penalties,0);
skipWhite=applyHumanMove(skipWhite,"a",{track:1,index:4});assert.equal(skipWhite.players[0].penalties,0);
console.log("Bot duel: active human gets two independent phases; passive human gets exactly one.");
