/**
 * Playtest bot: drives the game headlessly for 300 simulated seconds and
 * reports what happened. Feed it to the screenshot harness:
 *
 *   node tools/serve.mjs &            # serves dist/ on :4173
 *   node tools/shot.mjs "?auto=1" bot.png 1200 750 1400 "$(cat tools/bot.js)"
 *
 * It fights, kites, reloads, dashes, collects loot and walks to the door.
 */
(()=>{
const g=window.__game; const I=g.input;
I.usingTouch=true; I.touchFiring=true;
g.newRun(20240401,true); g.state='playing';
let deaths=0,bossKills=0,maxRoom=1,frames=0,reloadHeld=false;
const dt=1/60; const t0=Date.now();
for(let i=0;i<60*300;i++){
  frames++;
  const p=g.player;
  // pick nearest live enemy
  let best=null,bd=1e18;
  for(const e of g.enemies){ if(!e.alive)continue; const d=(e.x-p.x)**2+(e.y-p.y)**2; if(d<bd){bd=d;best=e;} }
  if(best){
    const a=Math.atan2(best.y-p.y,best.x-p.x);
    const d=Math.sqrt(bd);
    I.touchAimX=Math.cos(a); I.touchAimY=Math.sin(a);
    const want = best.isBoss?190:230;
    const push = d<want-40?-1:d>want+40?1:0;
    const orbit = Math.sin(i/90)*0.7;
    I.stickX=Math.cos(a)*push + Math.cos(a+Math.PI/2)*orbit;
    I.stickY=Math.sin(a)*push + Math.sin(a+Math.PI/2)*orbit;
    if(d<80 && i%53===0){ I.press('ShiftLeft'); }
    if(d<52 && i%29===0){ I.press('KeyF'); }
  } else if (g.pickups.length) {
    let nk=null,nd=1e18; for(const k of g.pickups){const d=(k.x-p.x)**2+(k.y-p.y)**2; if(d<nd){nd=d;nk=k;}}
    const a=Math.atan2(nk.y-p.y,nk.x-p.x);
    I.touchAimX=Math.cos(a); I.touchAimY=Math.sin(a);
    I.stickX=Math.cos(a); I.stickY=Math.sin(a);
  } else if (g.exit) {
    const a=Math.atan2(g.exit.y-p.y, g.exit.x-p.x);
    I.touchAimX=Math.cos(a); I.touchAimY=Math.sin(a);
    I.stickX=Math.cos(a); I.stickY=Math.sin(a);
  } else { I.stickX=0; I.stickY=0; I.touchAimX=1; I.touchAimY=0; }
  const ws=p.weapons[p.slot];
  if(ws.mag===0){ if(!reloadHeld){ I.press('KeyR'); reloadHeld=true; } }
  else if(reloadHeld){ I.release('KeyR'); reloadHeld=false; }
  if(g.state==='playing') g.updatePlaying(dt);
  else if(g.state==='gameover'){ deaths++; g.newRun((Math.random()*1e9)>>>0,true); g.state='playing'; I.usingTouch=true; I.touchFiring=true; }
  I.endFrame();
  maxRoom=Math.max(maxRoom,g.roomIndex+1);
  for(const e of g.enemies) if(e.isBoss && !e.alive) bossKills=1;
}
const secs=(Date.now()-t0)/1000;
return JSON.stringify({kit:g.kit,weapons:g.player.weapons.map(w=>w.def.id+"["+w.mods.join(",")+"]"),simSec:300,wallSec:+secs.toFixed(1),rooms:g.roomsCleared,kills:g.kills,deaths,bossKills,maxRoom,score:g.score,bestCombo:g.bestCombo,state:g.state,room:g.roomIndex+1,roomName:g.room.name,hp:Math.round(g.player.hp),maxHp:g.player.maxHp,enemies:g.enemies.length,errors:(window.__errors||[]).slice(0,4)});
})()
