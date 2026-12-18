import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {PlayScreen} from "../app/dashboard";
import {makeGame,upgradeLegacyGame,type Game} from "../lib/game";
import * as legacy from "../lib/legacy-game";
const asc=[2,3,4,5,6,7,8,9,10,11,12],desc=[...asc].reverse();
function checkBoard(game:Game){
 const html=renderToStaticMarkup(createElement(PlayScreen,{game,current:game.players[0],selected:null,setSelected:()=>{},busy:false,error:"",clearError:()=>{},onAction:()=>{},onBack:()=>{},rules:false,setRules:()=>{}}));
 const lanes=[...html.matchAll(/<section class="cg-lane [^"]*"[^>]*>([\s\S]*?)<\/section>/g)];
 assert.equal(lanes.length,4);
 lanes.forEach((lane,i)=>{
  const cells=[...lane[1].matchAll(/<button[^>]*aria-label="[^"\d]+(\d+) [^"]*"[^>]*>(\d+)<\/button>/g)];
  assert.equal(cells.length,11,`Lane ${i} has eleven visible numbers`);
  assert.deepEqual(cells.map(c=>Number(c[2])),i<2?asc:desc);
  assert.equal((lane[1].match(/class="cg-cell cg-lock /g)||[]).length,1);
  assert.match(lane[1],/aria-label="Замок">🔒<\/span><\/div>$/);
 });
}
checkBoard(makeGame("UI3","a","Anna","solo",3));
checkBoard(makeGame("UI2","a","Anna","solo",2));
checkBoard(upgradeLegacyGame(legacy.makeGame("UI1","a","Anna","solo")));
console.log("Rendered board: 11 visible numbers in order + final lock, in all game versions.");
