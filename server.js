'use strict';
// Gran Negocio Argento — servidor de salas sin dependencias (Node >= 18).
// Sirve /public y guarda cada partida en memoria. Los navegadores reciben el estado
// por Server-Sent Events y mandan sus acciones por POST.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const G = require('./public/data.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 8;
const DICE_MS = 1100;          // animación de los dados
const STEP_MS = 210;           // lo que tarda una ficha en avanzar una casilla
const FAST_MS = 110;           // ídem cuando la mueve una carta
const LAND_MS = 350;           // pausa al caer
const CARD_MS = 3200;          // tiempo para leer una carta
const JUMP_MS = 1300;          // viaje al calabozo
const AUCTION_START_MS = 15000;
const AUCTION_BID_MS = 8000;
const OFFLINE_MS = 20000;      // tiempo que se le da a alguien desconectado
const REACTIONS = ['😂', '🧉', '😡', '🙏', '👏', '🔥', '😭', '🤑'];

const { BOARD, GROUPS, GROUP_TILES, RAIL_RENT, CHANCE, CHEST, TOKENS, COLORS } = G;
const TOKEN = Object.fromEntries(TOKENS.map(t => [t.id, t]));

const rooms = new Map();
const rid = n => crypto.randomBytes(n).toString('hex');
const rint = n => crypto.randomInt(n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const money = n => '$' + Math.round(n).toLocaleString('es-AR');
const isInt = (n, min = 0, max = 1e7) => Number.isInteger(n) && n >= min && n <= max;

function newCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[rint(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Jugador';

// ---------- salas ----------
function createRoom() {
  const room = {
    code: newCode(), players: [], hostId: null, phase: 'lobby', game: 0,
    settings: { pot: true, turnTime: 0, limit: 0, cash: G.START_CASH },
    turn: 0, step: null, ti: {}, dice: { a: 1, b: 1, seq: 0 }, lastMove: null, moveSeq: 0,
    props: {}, bankHouses: 32, bankHotels: 12, pot: 0, decks: {},
    card: null, cardSeq: 0, pending: null, auction: null, auctionSeq: 0, debt: null, resume: null,
    trades: [], tradeSeq: 0, lastBuy: null, buySeq: 0, react: null, reactSeq: 0,
    winner: null, ranking: null, endsAt: 0, deadline: 0, timer: null,
    log: [], logSeq: 0, clients: new Set(), lastActive: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function addPlayer(room, name, token) {
  const taken = new Set(room.players.map(p => p.token));
  const free = TOKENS.map(t => t.id).filter(id => !taken.has(id));
  const usedColors = new Set(room.players.map(p => p.color));
  const p = {
    id: rid(4), secret: rid(16), name: cleanName(name),
    token: free.includes(token) ? token : free[0],
    color: COLORS.find(c => !usedColors.has(c)),
    online: false, cash: 0, pos: 0, jail: 0, jailCards: [], bankrupt: false, lastReact: 0,
  };
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  log(room, `${tk(p)} ${p.name} se sumó a la mesa`, 'join');
  return p;
}

const tk = p => (TOKEN[p.token] || TOKENS[0]).icon;
const pl = (room, id) => room.players.find(p => p.id === id) || null;
const cur = room => room.players[room.turn];
const alive = room => room.players.filter(p => !p.bankrupt);

function log(room, text, kind = 'info') {
  room.log.push({ seq: ++room.logSeq, text, kind });
  if (room.log.length > 200) room.log.shift();
}

function worth(room, p) {
  let w = p.cash;
  for (const [i, s] of Object.entries(room.props)) {
    if (s.owner !== p.id) continue;
    const t = BOARD[i];
    w += s.mortgaged ? t.price / 2 : t.price;
    if (s.houses) w += s.houses * GROUPS[t.group].house;
  }
  return w;
}

function view(room, pid) {
  const p = cur(room);
  return {
    code: room.code, phase: room.phase, settings: room.settings, hostId: room.hostId, game: room.game,
    me: pid, now: Date.now(), deadline: room.deadline, endsAt: room.endsAt,
    turnId: room.phase === 'play' && p ? p.id : null, step: room.step,
    ti: { again: !!room.ti.again, doubles: room.ti.doubles || 0, rolled: !!room.ti.rolled },
    dice: room.dice, lastMove: room.lastMove, card: room.card, pending: room.pending,
    auction: room.auction && { ...room.auction },
    debt: room.debt, pot: room.pot, bankHouses: room.bankHouses, bankHotels: room.bankHotels,
    players: room.players.map(q => ({
      id: q.id, name: q.name, token: q.token, color: q.color, online: q.online, cash: q.cash, pos: q.pos,
      jail: q.jail, jailCards: q.jailCards.length, bankrupt: q.bankrupt,
      worth: room.phase === 'lobby' ? 0 : worth(room, q),
    })),
    props: room.props,
    trades: room.trades.filter(t => t.from === pid || t.to === pid),
    lastBuy: room.lastBuy, react: room.react,
    winner: room.winner, ranking: room.ranking,
    log: room.log.slice(-90),
  };
}

function broadcast(room) {
  const cache = new Map();
  for (const c of room.clients) {
    if (!cache.has(c.pid)) cache.set(c.pid, `data: ${JSON.stringify(view(room, c.pid))}\n\n`);
    try { c.res.write(cache.get(c.pid)); } catch { /* conexión cerrada */ }
  }
}

function schedule(room, ms, fn) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    room.timer = null;
    try { fn(); } catch (e) { console.error(e); }
    broadcast(room);
  }, Math.max(0, ms));
}

function animThen(room, ms, fn) {
  room.step = 'anim';
  room.deadline = 0;
  schedule(room, ms, fn);
}

// ¿quién tiene que decidir ahora?
function actor(room) {
  if (room.phase !== 'play') return null;
  if (room.step === 'debt' && room.debt) return pl(room, room.debt.from);
  if (['roll', 'buy', 'end'].includes(room.step)) return cur(room);
  return null;
}

// plazo para decidir: el tiempo por turno elegido, o poco si el jugador está desconectado
function armTimer(room) {
  if (room.phase !== 'play' || room.step === 'anim' || room.step === 'auction') return;
  const a = actor(room);
  if (!a) { room.deadline = 0; return; }
  let ms = room.settings.turnTime ? room.settings.turnTime * 1000 : 0;
  if (!a.online) ms = ms ? Math.min(ms, OFFLINE_MS) : OFFLINE_MS;
  if (!ms) { room.deadline = 0; clearTimeout(room.timer); room.timer = null; return; }
  room.deadline = Date.now() + ms;
  schedule(room, ms, () => autoplay(room));
}

function autoplay(room) {
  const a = actor(room);
  if (!a) return;
  log(room, `⏰ Se le acabó el tiempo a ${a.name}`, 'skip');
  switch (room.step) {
    case 'roll': return roll(room, a);
    case 'buy': return startAuction(room, room.pending.pos);
    case 'end': return endTurn(room);
    case 'debt':
      autoRaise(room, a, room.debt.amount);
      if (a.cash >= room.debt.amount) return payDebt(room);
      return bankrupt(room, a);
  }
}

// ---------- partida ----------
function startGame(room) {
  room.game++;
  shuffle(room.players);
  for (const p of room.players) Object.assign(p, { cash: room.settings.cash, pos: 0, jail: 0, jailCards: [], bankrupt: false });
  room.props = {};
  BOARD.forEach(t => { if (t.price) room.props[t.i] = { owner: null, houses: 0, mortgaged: false }; });
  room.bankHouses = 32; room.bankHotels = 12; room.pot = 0;
  room.decks = { chance: shuffle([...CHANCE.keys()]), chest: shuffle([...CHEST.keys()]) };
  Object.assign(room, { trades: [], debt: null, resume: null, auction: null, card: null, pending: null, winner: null, ranking: null, lastBuy: null, lastMove: null });
  room.endsAt = room.settings.limit ? Date.now() + room.settings.limit * 60000 : 0;
  room.phase = 'play';
  room.turn = 0;
  log(room, `🎲 ¡Arrancó la partida! Cada uno empieza con ${money(room.settings.cash)}.`, 'big');
  beginTurn(room);
}

function beginTurn(room) {
  room.step = 'roll';
  room.ti = { doubles: 0, again: false, rolled: false, total: 7 };
  room.pending = null;
  armTimer(room);
}

function endTurn(room) {
  if (room.phase !== 'play') return;
  room.pending = null;
  if (room.endsAt && Date.now() >= room.endsAt) {
    log(room, '⌛ ¡Se terminó el tiempo de la partida!', 'big');
    return finish(room);
  }
  const n = room.players.length;
  for (let k = 1; k <= n; k++) {
    const idx = (room.turn + k) % n;
    if (!room.players[idx].bankrupt) { room.turn = idx; break; }
  }
  beginTurn(room);
}

function finish(room) {
  room.phase = 'over';
  room.step = null;
  room.deadline = 0;
  clearTimeout(room.timer); room.timer = null;
  const ranked = alive(room).sort((a, b) => worth(room, b) - worth(room, a))
    .concat(room.players.filter(p => p.bankrupt).sort((a, b) => (b.outAt || 0) - (a.outAt || 0)));
  room.ranking = ranked.map(p => ({ id: p.id, worth: p.bankrupt ? 0 : worth(room, p) }));
  room.winner = ranked[0] ? ranked[0].id : null;
  const w = pl(room, room.winner);
  if (w) log(room, `🏆 ¡${tk(w)} ${w.name} es el magnate de la Argentina!`, 'win');
}

function checkWinner(room) {
  if (room.phase === 'play' && alive(room).length <= 1) { finish(room); return true; }
  return false;
}

function roll(room, p) {
  const a = rint(6) + 1, b = rint(6) + 1, total = a + b, dbl = a === b;
  room.dice = { a, b, seq: room.dice.seq + 1, pid: p.id };
  room.ti.rolled = true;
  room.ti.total = total;
  log(room, `${tk(p)} ${p.name} sacó ${a} + ${b}${dbl ? ' — ¡dobles!' : ''}`, 'dice');

  if (p.jail) {
    room.ti.again = false;
    if (dbl) {
      p.jail = 0;
      log(room, `🔓 ${p.name} sacó dobles y sale del calabozo`, 'good');
      return walk(room, p, total, DICE_MS);
    }
    if (p.jail >= 3) {
      p.jail = 0;
      log(room, `🔓 Tercer intento fallido: ${p.name} paga la fianza de ${money(G.BAIL)} y sale`, 'info');
      return payThen(room, p, 'pot', G.BAIL, 'la fianza', () => walk(room, p, total, room.step === 'debt' ? 0 : DICE_MS));
    }
    p.jail++;
    log(room, `🔒 ${p.name} sigue en el calabozo`, 'info');
    return animThen(room, DICE_MS, () => afterLanding(room));
  }

  if (dbl) {
    room.ti.doubles++;
    if (room.ti.doubles >= 3) {
      log(room, `🚨 ¡Tres dobles seguidos! ${p.name} va preso por sospechoso`, 'bad');
      return animThen(room, DICE_MS, () => sendToJail(room, p));
    }
    room.ti.again = true;
  } else room.ti.again = false;
  walk(room, p, total, DICE_MS);
}

// mueve n casillas (negativo = para atrás) con animación y después resuelve la casilla
function walk(room, p, n, delay = 0, opts = {}) {
  const from = p.pos, dir = n >= 0 ? 1 : -1, path = [];
  for (let k = 1; k <= Math.abs(n); k++) path.push(((from + dir * k) % 40 + 40) % 40);
  const dest = path.length ? path[path.length - 1] : from;
  const passedGo = dir > 0 && from + n >= 40;
  p.pos = dest;
  const ms = opts.fast ? FAST_MS : STEP_MS;
  room.lastMove = { seq: ++room.moveSeq, pid: p.id, from, path, delay, ms, jump: false };
  animThen(room, delay + path.length * ms + LAND_MS, () => {
    if (passedGo) {
      p.cash += G.SALARY;
      log(room, `🏁 ${p.name} pasó por la Salida y cobró ${money(G.SALARY)} de sueldo`, 'good');
    }
    land(room, p, opts);
  });
}

function goTo(room, p, dest, opts = {}) {
  walk(room, p, (dest - p.pos + 40) % 40 || 40, 0, { ...opts, fast: true });
}

function sendToJail(room, p) {
  const from = p.pos;
  p.pos = G.JAIL;
  p.jail = 1;
  room.ti.again = false;
  room.lastMove = { seq: ++room.moveSeq, pid: p.id, from, path: [G.JAIL], delay: 0, jump: true };
  log(room, `🚔 ¡${p.name} va al calabozo!`, 'bad');
  animThen(room, JUMP_MS, () => afterLanding(room));
}

function ownsAll(room, ownerId, group) {
  return GROUP_TILES[group].every(i => room.props[i].owner === ownerId);
}

function rentFor(room, i, opts = {}) {
  const t = BOARD[i], s = room.props[i];
  if (!s.owner || s.mortgaged) return 0;
  if (t.type === 'prop') {
    if (s.houses) return t.rent[s.houses];
    return t.rent[0] * (ownsAll(room, s.owner, t.group) ? 2 : 1);
  }
  if (t.type === 'rail') {
    const n = BOARD.filter(x => x.type === 'rail' && room.props[x.i].owner === s.owner).length;
    return RAIL_RENT[n - 1] * (opts.rail2 ? 2 : 1);
  }
  if (t.type === 'util') {
    const n = BOARD.filter(x => x.type === 'util' && room.props[x.i].owner === s.owner).length;
    return (opts.util10 || n === 2 ? 10 : 4) * (room.ti.total || 7);
  }
  return 0;
}

function land(room, p, opts = {}) {
  const t = BOARD[p.pos];
  switch (t.type) {
    case 'prop': case 'rail': case 'util': {
      const s = room.props[t.i];
      if (!s.owner) {
        room.step = 'buy';
        room.pending = { pos: t.i };
        return armTimer(room);
      }
      if (s.owner === p.id) return afterLanding(room);
      const owner = pl(room, s.owner);
      if (s.mortgaged) {
        log(room, `${t.icon} ${t.name} está hipotecada: ${p.name} no paga alquiler`, 'info');
        return afterLanding(room);
      }
      const rent = rentFor(room, t.i, opts);
      log(room, `💸 ${p.name} le paga ${money(rent)} de alquiler a ${owner.name} por ${t.name}`, 'pay');
      return payThen(room, p, owner, rent, `alquiler de ${t.name}`, () => afterLanding(room));
    }
    case 'tax':
      log(room, `${t.icon} ${p.name} paga ${money(t.amount)} de ${t.name}`, 'pay');
      return payThen(room, p, 'pot', t.amount, t.name, () => afterLanding(room));
    case 'chance': case 'chest':
      return drawCard(room, p, t.type);
    case 'gojail':
      return sendToJail(room, p);
    case 'park':
      if (room.settings.pot && room.pot > 0) {
        log(room, `🥩 ¡${p.name} cayó en el asado y se lleva el pozo de ${money(room.pot)}!`, 'good');
        p.cash += room.pot;
        room.pot = 0;
      }
      return afterLanding(room);
    default:
      return afterLanding(room);
  }
}

function afterLanding(room) {
  if (room.phase !== 'play') return;
  const p = cur(room);
  room.pending = null;
  if (p.bankrupt) return endTurn(room);
  room.step = room.ti.again && !p.jail ? 'roll' : 'end';
  armTimer(room);
}

// cobra; si no alcanza el efectivo, abre una deuda que hay que saldar o quebrar
function transfer(room, from, to, amt) {
  from.cash -= amt;
  if (to === 'pot') { if (room.settings.pot) room.pot += amt; }
  else if (to) to.cash += amt;
}

function payThen(room, from, to, amount, reason, next) {
  if (amount <= 0) return next();
  if (from.cash >= amount) { transfer(room, from, to, amount); return next(); }
  room.debt = { from: from.id, to: to && to.id ? to.id : to === 'pot' ? 'pot' : null, amount, reason };
  room.resume = next;
  room.step = 'debt';
  log(room, `😰 ${from.name} no tiene ${money(amount)} en efectivo: tiene que vender, hipotecar o declararse en quiebra`, 'bad');
  armTimer(room);
}

function payDebt(room) {
  const d = room.debt;
  const from = pl(room, d.from);
  const to = d.to === 'pot' ? 'pot' : d.to ? pl(room, d.to) : null;
  transfer(room, from, to, d.amount);
  log(room, `✅ ${from.name} pagó su deuda de ${money(d.amount)}`, 'good');
  room.debt = null;
  const next = room.resume; room.resume = null;
  next();
}

// vende casas e hipoteca lo necesario (para jugadores desconectados o sin tiempo)
function autoRaise(room, p, need) {
  const mine = () => Object.keys(room.props).map(Number).filter(i => room.props[i].owner === p.id);
  let guard = 200;
  while (p.cash < need && guard-- > 0) {
    const built = mine().filter(i => room.props[i].houses > 0);
    if (built.length) {
      const i = built.sort((a, b) => room.props[b].houses - room.props[a].houses)[0];
      if (sellHouse(room, p, i, true)) continue;
      // si no hay casas en el banco para desarmar un hotel, se vende entero
      const s = room.props[i], h = GROUPS[BOARD[i].group].house;
      p.cash += (s.houses * h) / 2; if (s.houses === 5) room.bankHotels++; else room.bankHouses += s.houses; s.houses = 0;
      continue;
    }
    const free = mine().filter(i => !room.props[i].mortgaged);
    if (!free.length) break;
    mortgage(room, p, free[0], true);
  }
}

function bankrupt(room, p) {
  const d = room.debt && room.debt.from === p.id ? room.debt : null;
  const creditor = d && d.to && d.to !== 'pot' ? pl(room, d.to) : null;
  // las construcciones vuelven al banco a mitad de precio
  for (const [i, s] of Object.entries(room.props)) {
    if (s.owner !== p.id || !s.houses) continue;
    p.cash += (s.houses * GROUPS[BOARD[i].group].house) / 2;
    if (s.houses === 5) room.bankHotels++; else room.bankHouses += s.houses;
    s.houses = 0;
  }
  for (const s of Object.values(room.props)) {
    if (s.owner !== p.id) continue;
    if (creditor) s.owner = creditor.id;
    else { s.owner = null; s.mortgaged = false; }
  }
  if (creditor) {
    creditor.cash += p.cash;
    creditor.jailCards.push(...p.jailCards);
    log(room, `💥 ${tk(p)} ${p.name} quebró. ${creditor.name} se queda con todo lo que tenía`, 'bad');
  } else {
    for (const deck of p.jailCards) room.decks[deck].push((deck === 'chance' ? CHANCE : CHEST).findIndex(c => c.act === 'jailcard'));
    log(room, `💥 ${tk(p)} ${p.name} quebró. Sus empresas vuelven al banco`, 'bad');
  }
  p.cash = 0; p.jailCards = []; p.jail = 0; p.bankrupt = true; p.outAt = Date.now();
  room.trades = room.trades.filter(t => t.from !== p.id && t.to !== p.id);
  const wasDebtor = !!d;
  if (wasDebtor) { room.debt = null; }
  if (checkWinner(room)) return;
  if (p === cur(room)) { room.resume = null; return endTurn(room); }
  if (wasDebtor) { const next = room.resume; room.resume = null; return next(); }
}

function drawCard(room, p, deck) {
  const list = deck === 'chance' ? CHANCE : CHEST;
  const idx = room.decks[deck].shift();
  const c = list[idx];
  if (c.act === 'jailcard') p.jailCards.push(deck); else room.decks[deck].push(idx);
  room.card = { seq: ++room.cardSeq, deck, text: c.text, pid: p.id };
  log(room, `${deck === 'chance' ? '🍀' : '🧉'} ${p.name}: “${c.text}”`, 'card');
  animThen(room, CARD_MS, () => applyCard(room, p, c));
}

function applyCard(room, p, c) {
  switch (c.act) {
    case 'money':
      if (c.amt > 0) { p.cash += c.amt; return afterLanding(room); }
      return payThen(room, p, 'pot', -c.amt, 'la carta', () => afterLanding(room));
    case 'goto': return goTo(room, p, c.pos);
    case 'back': return walk(room, p, -c.n);
    case 'jail': return sendToJail(room, p);
    case 'jailcard': return afterLanding(room);
    case 'repairs': {
      let total = 0;
      for (const s of Object.values(room.props)) {
        if (s.owner !== p.id) continue;
        total += s.houses === 5 ? c.hotel : s.houses * c.house;
      }
      if (total) log(room, `🔧 ${p.name} paga ${money(total)} de arreglos`, 'pay');
      return payThen(room, p, 'pot', total, 'arreglos', () => afterLanding(room));
    }
    case 'nearest': {
      let k = p.pos;
      do { k = (k + 1) % 40; } while (BOARD[k].type !== c.kind);
      return goTo(room, p, k, c.kind === 'rail' ? { rail2: true } : { util10: true });
    }
    case 'each': {
      const others = alive(room).filter(q => q !== p);
      const chain = i => {
        if (i >= others.length || p.bankrupt) return afterLanding(room);
        const q = others[i];
        if (q.bankrupt) return chain(i + 1);
        return c.amt < 0
          ? payThen(room, p, q, -c.amt, 'la carta', () => chain(i + 1))
          : payThen(room, q, p, c.amt, 'el regalo de cumple', () => chain(i + 1));
      };
      return chain(0);
    }
  }
  afterLanding(room);
}

// ---------- subastas ----------
function startAuction(room, pos) {
  room.pending = null;
  room.step = 'auction';
  const ms = AUCTION_START_MS;
  room.auction = { seq: ++room.auctionSeq, pos, bid: 0, bidder: null, out: [], endsAt: Date.now() + ms };
  room.deadline = room.auction.endsAt;
  log(room, `🔨 ¡Se remata ${BOARD[pos].name}! Todos pueden ofertar`, 'big');
  schedule(room, ms, () => closeAuction(room));
}

function auctionDone(room) {
  const a = room.auction;
  const left = alive(room).filter(q => q.online && !a.out.includes(q.id) && q.id !== a.bidder);
  return left.length === 0;
}

function closeAuction(room) {
  const a = room.auction;
  if (!a) return;
  const t = BOARD[a.pos];
  const w = a.bidder && pl(room, a.bidder);
  if (w && !w.bankrupt && w.cash >= a.bid) {
    w.cash -= a.bid;
    room.props[a.pos].owner = w.id;
    room.lastBuy = { seq: ++room.buySeq, pos: a.pos, pid: w.id, price: a.bid, auction: true };
    log(room, `🔨 ¡Vendido! ${w.name} se queda con ${t.name} por ${money(a.bid)}`, 'good');
  } else {
    log(room, `🔨 Nadie ofertó por ${t.name}: sigue siendo del banco`, 'info');
  }
  room.auction = null;
  room.deadline = 0;
  afterLanding(room);
}

// ---------- construcciones e hipotecas ----------
function groupOf(i) { return GROUP_TILES[BOARD[i].group] || []; }

function buildHouse(room, p, i) {
  const t = BOARD[i], s = room.props[i];
  if (!t || t.type !== 'prop' || !s || s.owner !== p.id) return 'Esa empresa no es tuya';
  if (!ownsAll(room, p.id, t.group)) return 'Necesitás tener todo el grupo de color para construir';
  const g = groupOf(i);
  if (g.some(k => room.props[k].mortgaged)) return 'No podés construir si alguna del grupo está hipotecada';
  if (s.houses >= 5) return 'Ya tiene hotel';
  if (s.houses > Math.min(...g.map(k => room.props[k].houses))) return 'Hay que construir parejo: primero subí las otras del grupo';
  const cost = GROUPS[t.group].house;
  if (p.cash < cost) return `Te faltan ${money(cost - p.cash)}`;
  if (s.houses < 4) {
    if (room.bankHouses <= 0) return 'El banco se quedó sin casas';
    room.bankHouses--;
  } else {
    if (room.bankHotels <= 0) return 'El banco se quedó sin hoteles';
    room.bankHotels--; room.bankHouses += 4;
  }
  p.cash -= cost;
  s.houses++;
  log(room, `${s.houses === 5 ? '🏨' : '🏠'} ${p.name} construyó ${s.houses === 5 ? 'un hotel' : 'una casa'} en ${t.name}`, 'build');
  return null;
}

function sellHouse(room, p, i, quiet = false) {
  const t = BOARD[i], s = room.props[i];
  if (!t || !s || s.owner !== p.id || !s.houses) return quiet ? false : 'No hay construcciones para vender';
  const g = groupOf(i);
  if (s.houses < Math.max(...g.map(k => room.props[k].houses))) return quiet ? false : 'Hay que vender parejo: primero bajá las otras del grupo';
  if (s.houses === 5) {
    if (room.bankHouses < 4) return quiet ? false : 'El banco no tiene 4 casas para cambiarte el hotel';
    room.bankHotels++; room.bankHouses -= 4;
  } else room.bankHouses++;
  s.houses--;
  const back = GROUPS[t.group].house / 2;
  p.cash += back;
  log(room, `🏚️ ${p.name} vendió una construcción de ${t.name} (+${money(back)})`, 'info');
  return quiet ? true : null;
}

function mortgage(room, p, i, quiet = false) {
  const t = BOARD[i], s = room.props[i];
  if (!t || !s || s.owner !== p.id) return 'Esa empresa no es tuya';
  if (s.mortgaged) return 'Ya está hipotecada';
  if (t.group && groupOf(i).some(k => room.props[k].houses)) return 'Primero vendé las construcciones del grupo';
  s.mortgaged = true;
  p.cash += t.price / 2;
  log(room, `🏦 ${p.name} hipotecó ${t.name} (+${money(t.price / 2)})`, 'info');
  return null;
}

function unmortgage(room, p, i) {
  const t = BOARD[i], s = room.props[i];
  if (!t || !s || s.owner !== p.id) return 'Esa empresa no es tuya';
  if (!s.mortgaged) return 'No está hipotecada';
  const cost = Math.round(t.price / 2 * 1.1);
  if (p.cash < cost) return `Necesitás ${money(cost)}`;
  p.cash -= cost;
  s.mortgaged = false;
  log(room, `🏦 ${p.name} levantó la hipoteca de ${t.name} (−${money(cost)})`, 'info');
  return null;
}

// ---------- negociaciones ----------
function cleanSide(x) {
  x = x || {};
  const props = [...new Set(Array.isArray(x.props) ? x.props.map(Number) : [])].filter(i => isInt(i, 0, 39)).slice(0, 28);
  return { props, cash: isInt(Number(x.cash)) ? Number(x.cash) : 0, cards: isInt(Number(x.cards), 0, 2) ? Number(x.cards) : 0 };
}

function checkSide(room, p, side) {
  for (const i of side.props) {
    const s = room.props[i];
    if (!s || s.owner !== p.id) return `${p.name} ya no tiene ${BOARD[i].name}`;
    if (BOARD[i].group && groupOf(i).some(k => room.props[k].houses)) return `${BOARD[i].name} tiene construcciones en su grupo: hay que venderlas antes`;
  }
  if (side.cash > p.cash) return `${p.name} no tiene ${money(side.cash)}`;
  if (side.cards > p.jailCards.length) return `${p.name} no tiene esas cartas`;
  return null;
}

function feeFor(room, side) {
  return side.props.reduce((s, i) => s + (room.props[i].mortgaged ? Math.round(BOARD[i].price / 2 * 0.1) : 0), 0);
}

function doTrade(room, t) {
  const a = pl(room, t.from), b = pl(room, t.to);
  if (!a || !b || a.bankrupt || b.bankrupt) return 'Ese trato ya no vale';
  const e = checkSide(room, a, t.give) || checkSide(room, b, t.get);
  if (e) return e;
  const feeB = feeFor(room, t.give), feeA = feeFor(room, t.get);
  if (b.cash - t.get.cash + t.give.cash < feeB) return `${b.name} no llega a pagar el 10% de las hipotecas`;
  if (a.cash - t.give.cash + t.get.cash < feeA) return `${a.name} no llega a pagar el 10% de las hipotecas`;
  a.cash += t.get.cash - t.give.cash - feeA;
  b.cash += t.give.cash - t.get.cash - feeB;
  for (const i of t.give.props) room.props[i].owner = b.id;
  for (const i of t.get.props) room.props[i].owner = a.id;
  for (let k = 0; k < t.give.cards; k++) b.jailCards.push(a.jailCards.pop());
  for (let k = 0; k < t.get.cards; k++) a.jailCards.push(b.jailCards.pop());
  log(room, `🤝 ¡Trato cerrado entre ${a.name} y ${b.name}!`, 'good');
  return null;
}

// ---------- acciones ----------
function act(room, p, b) {
  const type = String(b.type || '');
  const playing = room.phase === 'play';
  const isCur = playing && cur(room) === p;

  if (type === 'react') {
    if (!REACTIONS.includes(b.e) || Date.now() - p.lastReact < 900) return null;
    p.lastReact = Date.now();
    room.react = { seq: ++room.reactSeq, pid: p.id, e: b.e };
    broadcast(room);
    return null;
  }

  // ----- sala de espera -----
  if (room.phase === 'lobby' || room.phase === 'over') {
    switch (type) {
      case 'token': {
        if (room.phase !== 'lobby') return 'La partida ya terminó';
        if (!TOKEN[b.token]) return 'Esa ficha no existe';
        if (room.players.some(q => q !== p && q.token === b.token)) return 'Esa ficha ya la eligió otro';
        p.token = b.token; break;
      }
      case 'settings': {
        if (p.id !== room.hostId) return 'Solo quien creó la sala cambia las reglas';
        const s = b.settings || {};
        if (typeof s.pot === 'boolean') room.settings.pot = s.pot;
        if ([0, 60, 90, 120].includes(s.turnTime)) room.settings.turnTime = s.turnTime;
        if ([0, 30, 45, 60, 90].includes(s.limit)) room.settings.limit = s.limit;
        if ([1000, 1500, 2000].includes(s.cash)) room.settings.cash = s.cash;
        break;
      }
      case 'start':
        if (p.id !== room.hostId) return 'Solo quien creó la sala puede arrancar';
        if (room.phase !== 'lobby') return 'Ya terminó';
        if (room.players.length < 2) return 'Hacen falta al menos 2 jugadores';
        startGame(room); break;
      case 'again':
        if (room.phase !== 'over') return 'La partida sigue';
        if (p.id !== room.hostId) return 'Solo quien creó la sala puede empezar otra';
        room.phase = 'lobby'; room.step = null; room.winner = null; room.ranking = null;
        room.players = room.players.filter(q => q.online);
        if (!room.players.some(q => q.id === room.hostId) && room.players[0]) room.hostId = room.players[0].id;
        log(room, '🔁 ¡Revancha! Volvemos a la sala de espera', 'big');
        break;
      case 'leave':
        if (room.phase !== 'lobby') return null;
        room.players = room.players.filter(q => q !== p);
        log(room, `👋 ${p.name} se fue`, 'info');
        if (room.hostId === p.id) room.hostId = room.players[0] ? room.players[0].id : null;
        break;
      default: return 'La partida no empezó';
    }
    broadcast(room);
    return null;
  }

  if (p.bankrupt) return 'Quebraste: ahora mirás desde la tribuna';
  let err = null;
  switch (type) {
    case 'roll':
      if (!isCur || room.step !== 'roll') return 'No es momento de tirar';
      roll(room, p); break;
    case 'jailpay':
      if (!isCur || room.step !== 'roll' || !p.jail) return 'No estás preso';
      if (p.cash < G.BAIL) return `Te faltan ${money(G.BAIL - p.cash)}`;
      transfer(room, p, 'pot', G.BAIL); p.jail = 0;
      log(room, `🔓 ${p.name} pagó la fianza de ${money(G.BAIL)} y quedó libre`, 'good');
      armTimer(room); break;
    case 'jailcard': {
      if (!isCur || room.step !== 'roll' || !p.jail) return 'No estás preso';
      if (!p.jailCards.length) return 'No tenés esa carta';
      const deck = p.jailCards.pop();
      room.decks[deck].push((deck === 'chance' ? CHANCE : CHEST).findIndex(c => c.act === 'jailcard'));
      p.jail = 0;
      log(room, `🔓 ${p.name} usó su carta y salió del calabozo`, 'good');
      armTimer(room); break;
    }
    case 'buy': {
      if (!isCur || room.step !== 'buy') return 'No hay nada para comprar';
      const t = BOARD[room.pending.pos];
      if (p.cash < t.price) return `Te faltan ${money(t.price - p.cash)}`;
      p.cash -= t.price;
      room.props[t.i].owner = p.id;
      room.lastBuy = { seq: ++room.buySeq, pos: t.i, pid: p.id, price: t.price };
      log(room, `🛍️ ${p.name} compró ${t.name} por ${money(t.price)}`, 'good');
      afterLanding(room); break;
    }
    case 'decline':
      if (!isCur || room.step !== 'buy') return 'No hay nada para rematar';
      startAuction(room, room.pending.pos); break;
    case 'bid': {
      const a = room.auction;
      if (room.step !== 'auction' || !a) return 'No hay remate';
      if (a.out.includes(p.id)) return 'Ya te bajaste del remate';
      const amt = Number(b.amount);
      if (!isInt(amt, 1)) return 'Monto inválido';
      if (amt <= a.bid) return `Tenés que ofrecer más de ${money(a.bid)}`;
      if (amt > p.cash) return 'No tenés tanta plata';
      a.bid = amt; a.bidder = p.id;
      a.endsAt = Math.max(a.endsAt, Date.now() + AUCTION_BID_MS);
      room.deadline = a.endsAt;
      clearTimeout(room.timer);
      if (auctionDone(room)) closeAuction(room);
      else schedule(room, a.endsAt - Date.now(), () => closeAuction(room));
      break;
    }
    case 'pass': {
      const a = room.auction;
      if (room.step !== 'auction' || !a) return 'No hay remate';
      if (a.bidder === p.id) return 'Vas ganando, no te podés bajar';
      if (!a.out.includes(p.id)) a.out.push(p.id);
      if (auctionDone(room)) { clearTimeout(room.timer); closeAuction(room); }
      break;
    }
    case 'end':
      if (!isCur || room.step !== 'end') return 'Todavía no podés terminar el turno';
      endTurn(room); break;
    case 'pay':
      if (room.step !== 'debt' || !room.debt || room.debt.from !== p.id) return 'No tenés deudas';
      if (p.cash < room.debt.amount) return `Te faltan ${money(room.debt.amount - p.cash)}`;
      payDebt(room); break;
    case 'bankrupt':
      if (room.step !== 'debt' || !room.debt || room.debt.from !== p.id) return 'Solo podés quebrar si tenés una deuda que no podés pagar';
      bankrupt(room, p); break;
    case 'resign':
      if (room.step === 'anim' || room.step === 'auction') return 'Esperá un segundo';
      log(room, `🏳️ ${p.name} abandonó la partida`, 'bad');
      if (room.debt && room.debt.from === p.id) { bankrupt(room, p); break; }
      if (p === cur(room)) { room.debt = null; room.resume = null; bankrupt(room, p); break; }
      if (room.debt && room.debt.to === p.id) room.debt.to = null;
      bankrupt(room, p);
      if (room.phase === 'play') armTimer(room);
      break;
    case 'build': err = buildHouse(room, p, Number(b.pos)); break;
    case 'sell': err = sellHouse(room, p, Number(b.pos)); break;
    case 'mortgage': err = mortgage(room, p, Number(b.pos)); break;
    case 'unmortgage': err = unmortgage(room, p, Number(b.pos)); break;
    case 'trade': {
      const q = pl(room, b.to);
      if (!q || q === p || q.bankrupt) return 'Elegí con quién negociar';
      const t = { id: ++room.tradeSeq, from: p.id, to: q.id, give: cleanSide(b.give), get: cleanSide(b.get) };
      if (!t.give.props.length && !t.give.cash && !t.give.cards && !t.get.props.length && !t.get.cash && !t.get.cards) return 'El trato está vacío';
      err = checkSide(room, p, t.give) || checkSide(room, q, t.get);
      if (err) return err;
      room.trades = room.trades.filter(x => !(x.from === p.id && x.to === q.id));
      room.trades.push(t);
      log(room, `📨 ${p.name} le propuso un trato a ${q.name}`, 'info');
      break;
    }
    case 'tradeReply': {
      const t = room.trades.find(x => x.id === Number(b.id));
      if (!t || t.to !== p.id) return 'Ese trato ya no existe';
      room.trades = room.trades.filter(x => x !== t);
      if (!b.accept) { log(room, `🙅 ${p.name} rechazó el trato de ${pl(room, t.from).name}`, 'info'); break; }
      err = doTrade(room, t);
      break;
    }
    case 'tradeCancel':
      room.trades = room.trades.filter(x => !(x.id === Number(b.id) && x.from === p.id)); break;
    default: return 'Acción desconocida';
  }
  if (!err) broadcast(room);
  return err;
}

// ---------- HTTP ----------
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 10000) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function onPlayerOffline(room, p) {
  p.online = false;
  if (room.hostId === p.id) {
    const other = room.players.find(x => x.online);
    if (other) room.hostId = other.id;
  }
  if (room.phase !== 'play') return;
  if (room.step === 'auction' && room.auction && auctionDone(room)) { clearTimeout(room.timer); closeAuction(room); return; }
  if (actor(room) === p) armTimer(room);
}

function stream(req, res, url) {
  const room = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  if (!room) { res.write('event: gone\ndata: {}\n\n'); res.end(); return; }
  const secret = url.searchParams.get('secret');
  const p = secret ? room.players.find(x => x.secret === secret) : null;
  const client = { res, pid: p ? p.id : null };
  room.clients.add(client);
  room.lastActive = Date.now();
  if (p) {
    const wasOffline = !p.online;
    p.online = true;
    if (!room.players.some(x => x.id === room.hostId && x.online)) room.hostId = p.id;
    if (wasOffline && actor(room) === p) armTimer(room);
  }
  broadcast(room);

  req.on('close', () => {
    room.clients.delete(client);
    room.lastActive = Date.now();
    if (!client.pid) return;
    const q = room.players.find(x => x.id === client.pid);
    if (!q || [...room.clients].some(c => c.pid === q.id)) return;
    // pequeña gracia: si recarga la página vuelve enseguida
    setTimeout(() => {
      if ([...room.clients].some(c => c.pid === q.id)) return;
      onPlayerOffline(room, q);
      broadcast(room);
    }, 3000);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(pathname, res) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { rel = '/'; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) {
      // cualquier ruta desconocida muestra el juego (así /sala/XXXXX funciona)
      fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); res.end('No encontrado'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(html);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/stream') return stream(req, res, url);
  if (req.method === 'GET' && p === '/health') return json(res, 200, { ok: true, rooms: rooms.size });
  if (req.method === 'POST' && p.startsWith('/api/')) {
    let b;
    try { b = await readJson(req); } catch { return json(res, 400, { error: 'Pedido inválido' }); }
    if (p === '/api/create') {
      const room = createRoom();
      const pl = addPlayer(room, b.name, b.token);
      return json(res, 200, { room: room.code, secret: pl.secret });
    }
    const room = rooms.get(String(b.room || '').toUpperCase());
    if (!room) return json(res, 404, { error: 'Esa sala no existe o ya cerró' });
    room.lastActive = Date.now();
    if (p === '/api/join') {
      if (room.phase !== 'lobby') return json(res, 200, { room: room.code, secret: null, spectator: true });
      if (room.players.length >= MAX_PLAYERS) return json(res, 409, { error: `La sala está llena (máximo ${MAX_PLAYERS})` });
      const pl = addPlayer(room, b.name, b.token);
      broadcast(room);
      return json(res, 200, { room: room.code, secret: pl.secret });
    }
    if (p === '/api/act') {
      const pl = room.players.find(x => x.secret === b.secret);
      if (!pl) return json(res, 403, { error: 'No sos parte de esta partida' });
      let err;
      try { err = act(room, pl, b); } catch (e) { console.error(e); err = 'Algo salió mal'; }
      return json(res, err ? 409 : 200, err ? { error: err } : { ok: true });
    }
    return json(res, 404, { error: 'No encontrado' });
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(p, res);
  res.writeHead(405); res.end();
});

// latido para que proxies y celulares no corten la conexión; limpieza de salas abandonadas
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const c of room.clients) { try { c.res.write(': ping\n\n'); } catch { /* */ } }
    if (room.clients.size === 0 && now - room.lastActive > 45 * 60 * 1000) {
      clearTimeout(room.timer); rooms.delete(code);
    }
  }
}, 20000).unref();

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n🧉 Gran Negocio Argento listo en http://localhost:${PORT}`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) {
        if (a.family === 'IPv4' && !a.internal) console.log(`   En tu red local: http://${a.address}:${PORT}`);
      }
    }
    console.log('');
  });
}

module.exports = { server, rooms, _internals: { roll, act, startGame, land, worth, rentFor } };
