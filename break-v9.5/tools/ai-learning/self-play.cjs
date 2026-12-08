'use strict';
// Offline, resumable paired games. Writes only local synthetic replay records.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {Match} = require('../../rules/match');
const H = require('../../host-choice');
const AI = require('../../match-ai');
const T = require('../../deck-tools');
const E = require('../../engine');
const Replay = require('../../rules/replay');
const Intent = require('./deck-intent.cjs');

function args(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--decks','--out','--games','--seed','--level','--workers','--start','--end'].includes(argv[i]) || !argv[i + 1]) throw Error('Usage: node self-play.cjs --out RUN [--decks decks.json] [--games EVEN_NUMBER] [--seed N] [--level normal|hard] [--workers N]');
    a[argv[i].slice(2)] = argv[i + 1];
  }
  if (!a.out) throw Error('--out is required');
  a.games = Number(a.games || 200);
  a.seed = Number(a.seed || 20261204);
  a.level = a.level || 'hard';
  a.workers = Number(a.workers || 1);
  a.start = a.start === undefined ? 0 : Number(a.start);
  a.end = a.end === undefined ? a.games : Number(a.end);
  if (!Number.isSafeInteger(a.games) || a.games < 2 || a.games % 2 || !Number.isSafeInteger(a.seed) || a.seed < 0 || a.seed > 0xffffffff || !['normal','hard'].includes(a.level) || !Number.isSafeInteger(a.workers) || a.workers < 1 || a.workers > 16 || !Number.isSafeInteger(a.start) || !Number.isSafeInteger(a.end) || a.start < 0 || a.end > a.games || a.start >= a.end || a.start % 2 || a.end % 2) throw Error('Invalid games, seed, level, workers or range');
  a.decks = path.resolve(a.decks || path.resolve(__dirname,'public-deck-pool.json'));
  a.out = path.resolve(a.out);
  return a;
}
function deckPool(file) {
  const raw = JSON.parse(fs.readFileSync(file,'utf8'));
  const rows = Array.isArray(raw) ? raw : Array.isArray(raw.pool) ? raw.pool : Object.entries(raw).map(([id,row]) => ({id,...row}));
  const seen = new Set(), pool = [];
  for (const row of rows) {
    try {
      const source = row.cardsJSON ? {name:row.name,cards:JSON.parse(row.cardsJSON)} : row;
      const d = T.parseDeck(source,E.DEF,{mode:'strict'});
      const cards = Object.entries(d.cards).flatMap(([code,n]) => Array(n).fill(code));
      const key = JSON.stringify(cards.slice().sort());
      if (!seen.has(key)) {seen.add(key);pool.push({id:String(row.id || pool.length),name:d.name,cards});}
    } catch (error) {console.warn('Skipping invalid strict deck:',row.id || row.name || '?',error.message);}
  }
  if (pool.length < 4) throw Error('At least four distinct valid strict decks are required');
  return pool;
}
function pairAt(pool,index,seed) {
  const pairs = [];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) pairs.push([i,j]);
  // A fixed permutation gives broad pair coverage before a pair repeats.
  let word = (seed ^ Math.imul(Math.floor(index / pairs.length) + 1,0x9e3779b9)) >>> 0;
  const rand = () => {word ^= word << 13;word ^= word >>> 17;word ^= word << 5;return word >>> 0;};
  for (let i = pairs.length - 1; i > 0; i--) {const j = rand() % (i + 1);[pairs[i],pairs[j]] = [pairs[j],pairs[i]];}
  return pairs[index % pairs.length];
}
function frozenBaseline() {
  const source = fs.readFileSync(path.resolve(__dirname,'../../match-ai.js'),'utf8');
  const needle = "require('./ai-learning/active-model.json')";
  if (!source.includes(needle)) throw Error('Cannot freeze active model in baseline source');
  return source.replace(needle,JSON.stringify(require('../../ai-learning/active-model.json')));
}
function writeAtomic(file,content) {const temp=file+'.tmp';fs.writeFileSync(temp,content);fs.renameSync(temp,file);}
function play(pool,pair,seat,seed,level,number) {
  const [left,right] = pair.map(i => pool[i]);
  const decks = seat === 0 ? [left.cards,right.cards] : [right.cards,left.cards];
  const intent = Intent.preflight(decks); // Frozen before play; never supplied to AI.answer.
  const match = new Match({id:'local-self-play-'+number,seed,decks,mode:'strict',openingCoin:true});
  let steps = 0;
  for (; steps < 1500; steps++) {
    const request = match.request(0) || match.request(1);
    if (!request) break;
    const answer = AI.answer(match,request,{level});
    if (!H.validate(request,answer).ok) throw Error('Illegal AI answer at step '+steps+' / '+request.kind);
    match.command({kind:'answer',answer});
  }
  if (match._m.phase !== 'finished') throw Error('Game stalled at step '+steps);
  const id = crypto.createHash('sha256').update(JSON.stringify({pair,seat,seed,number})).digest('hex').slice(0,32);
  const record = Replay.build({seed,decks,mode:'strict',openingCoin:true},match,{id});
  return {id,source:'local-selfplay',record,meta:{pair:pair.map(i=>pool[i].id),seat,seed,steps,winner:match._m.winner,intent}};
}
async function main() {
  const config = args(process.argv.slice(2)),pool = deckPool(config.decks),data = path.join(config.out,'data'),gamesDir = path.join(data,'games');
  fs.mkdirSync(gamesDir,{recursive:true});
  const baseline = frozenBaseline(),baselineSha = crypto.createHash('sha256').update(baseline).digest('hex');
  const rulesFingerprint = require('../../rules/runtime-data.json').fingerprint;
  const intentSha=crypto.createHash('sha256').update(['deck-intent.cjs','../../deck-recognition.js','../../deck-recognition-data.json'].map(file=>fs.readFileSync(path.resolve(__dirname,file))).join('\n')).digest('hex');
  const plan = {format:'break.local-selfplay.v2',seed:config.seed,level:config.level,pool,rulesFingerprint,baselineSha,intentSha};
  const planFile = path.join(data,'self-play-plan.json'),baselineFile = path.join(data,'baseline-ai.js');
  if (fs.existsSync(planFile)) {
    if (fs.readFileSync(planFile,'utf8') !== JSON.stringify(plan)) throw Error('Run configuration or code changed; choose a new --out directory');
    if (fs.readFileSync(baselineFile,'utf8') !== baseline) throw Error('Frozen baseline changed; choose a new --out directory');
  } else {writeAtomic(planFile,JSON.stringify(plan));writeAtomic(baselineFile,baseline);}
  const existing = fs.readdirSync(gamesDir).filter(name => /^\d{6}\.json$/.test(name)).map(name => Number(name.slice(0,6)));
  if (existing.some(index => index >= config.games)) throw Error('This run already contains more games; increase --games or use a new --out');
  if (config.workers > 1 && config.start === 0 && config.end === config.games) {
    const totalPairs = config.games / 2,workers = Math.min(config.workers,totalPairs);
    await Promise.all(Array.from({length:workers},(_,i) => new Promise((resolve,reject) => {
      const start = 2 * Math.floor(i * totalPairs / workers),end = 2 * Math.floor((i + 1) * totalPairs / workers);
      const child = spawn(process.execPath,[__filename,'--out',config.out,'--decks',config.decks,'--games',String(config.games),'--seed',String(config.seed),'--level',config.level,'--workers','1','--start',String(start),'--end',String(end)],{stdio:'inherit'});
      child.once('error',reject);child.once('exit',code => code === 0 ? resolve() : reject(Error('Self-play worker '+i+' exited '+code)));
    })));
  } else {
  let completed = 0,started = Date.now();
  for (let n = config.start; n < config.end; n++) {
    const file = path.join(gamesDir,String(n).padStart(6,'0')+'.json');
    if (!fs.existsSync(file)) {
      const index = Math.floor(n / 2),pair = pairAt(pool,index,config.seed),seat = n % 2;
      const seed = (config.seed + Math.imul(index + 1,104729)) >>> 0;
      const row = play(pool,pair,seat,seed,config.level,n);
      writeAtomic(file,JSON.stringify(row));
    }
    completed++;
    if (completed % 10 === 0 || n + 1 === config.end) console.log(JSON.stringify({range:[config.start,config.end],completed,total:config.end-config.start,elapsedSeconds:Math.round((Date.now()-started)/1000)}));
  }
  if (config.start !== 0 || config.end !== config.games) return;
  }
  console.log('Saved '+config.games+' local self-play games to '+gamesDir);
}
if (require.main === module) main().catch(error => {console.error(error);process.exitCode=1;});
module.exports={args,deckPool,pairAt,frozenBaseline};
