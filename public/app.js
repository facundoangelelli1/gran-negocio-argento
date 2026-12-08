'use strict';
/* Gran Negocio Argento — cliente del navegador */
const { BOARD, GROUPS, GROUP_TILES, TOKENS, RAIL_RENT } = window.GN;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('es-AR');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TOKEN = Object.fromEntries(TOKENS.map(t => [t.id, t]));
const REACTIONS = ['😂', '🧉', '😡', '🙏', '👏', '🔥', '😭', '🤑'];
const GROUP_ORDER = Object.keys(GROUPS);
const LIGHT_GROUPS = new Set(['amarillo', 'celeste']);

const st = {
  room: null, secret: null, es: null, S: null, offset: 0,
  sound: localStorage.getItem('gna_sound') !== 'off',
  built: false, tileEls: [], tokEls: new Map(), tokChain: new Map(), animating: new Set(),
  seen: null, cash: {}, spin: 0, modal: null, tradeDraft: null, shownTrades: new Set(),
  dl: { at: 0, total: 1 }, actKey: '', endShownFor: -1, lastTurn: null, cardT: null, aucSeq: 0, aucBid: -1,
  homeToken: localStorage.getItem('gna_token') || 'mate',
};
const serverNow = () => Date.now() + st.offset;
const S = () => st.S;
const meP = () => (st.S && st.S.players.find(p => p.id === st.S.me)) || null;
const pById = id => (st.S && st.S.players.find(p => p.id === id)) || null;
const tokIcon = p => (TOKEN[p.token] || TOKENS[0]).icon;
const avatar = (p, extra = '') => `<span class="av ${extra}" style="--c:${p.color}">${tokIcon(p)}</span>`;
const tileColor = t => t.group ? GROUPS[t.group].color : t.type === 'rail' ? '#4a4a4a' : t.type === 'util' ? '#7b8ea3' : '#999';

/* ================= sonido ================= */
let actx = null, noiseBuf = null;
function ac() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.1, when = 0, slideTo = null) {
  if (!st.sound) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + when;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, freq, when = 0) {
  if (!st.sound) return;
  const a = ac(); if (!a) return;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + when;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(a.destination); s.start(t); s.stop(t + dur + 0.02);
}
const SFX = {
  dice() { for (let k = 0; k < 7; k++) noise(0.06, 0.35, 1800 + Math.random() * 1500, k * 0.09 + Math.random() * 0.03); noise(0.12, 0.4, 900, 0.75); },
  step() { tone(520 + Math.random() * 60, 0.06, 'triangle', 0.06); },
  coin() { tone(1320, 0.09, 'square', 0.05); tone(1760, 0.25, 'square', 0.05, 0.08); },
  pay() { tone(420, 0.18, 'triangle', 0.09, 0, 260); },
  card() { noise(0.35, 0.18, 3000); tone(880, 0.12, 'sine', 0.06, 0.25); },
  jail() { for (let k = 0; k < 3; k++) { tone(620, 0.22, 'sawtooth', 0.05, k * 0.44, 900); tone(900, 0.22, 'sawtooth', 0.05, k * 0.44 + 0.22, 620); } },
  turn() { tone(660, 0.12, 'sine', 0.12); tone(990, 0.22, 'sine', 0.12, 0.12); },
  stamp() { noise(0.15, 0.5, 300); tone(140, 0.2, 'sine', 0.2); },
  bid() { noise(0.05, 0.5, 600); tone(300, 0.08, 'square', 0.05); },
  build() { tone(500, 0.08, 'triangle', 0.1); tone(750, 0.12, 'triangle', 0.1, 0.07); },
  win() { [523, 659, 784, 1046, 784, 1046].forEach((f, k) => tone(f, 0.28, 'triangle', 0.12, k * 0.15)); },
  err() { tone(160, 0.2, 'square', 0.05); },
  pop() { tone(880, 0.07, 'sine', 0.08, 0, 1400); },
};

/* ================= utilidades visuales ================= */
function sunSVG() {
  let rays = '';
  for (let k = 0; k < 32; k++) {
    const a = k * 360 / 32;
    rays += k % 2 === 0
      ? `<path d="M47 28 L50 2 L53 28 Z" fill="#f6b40e" transform="rotate(${a} 50 50)"/>`
      : `<path d="M50 29 Q46 22 50 16 Q54 10 50 5" stroke="#f6b40e" stroke-width="2.6" fill="none" stroke-linecap="round" transform="rotate(${a} 50 50)"/>`;
  }
  return `<svg viewBox="0 0 100 100" width="100%" height="100%">${rays}
    <circle cx="50" cy="50" r="21" fill="#f6b40e" stroke="#c98a00" stroke-width="1.5"/>
    <path d="M40 45 q3 -3 6 0 M54 45 q3 -3 6 0" stroke="#8a5a00" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <circle cx="43" cy="47" r="1.6" fill="#8a5a00"/><circle cx="57" cy="47" r="1.6" fill="#8a5a00"/>
    <path d="M50 48 q-2 5 0 6" stroke="#8a5a00" stroke-width="1.4" fill="none"/>
    <path d="M43 58 q7 5 14 0" stroke="#8a5a00" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`;
}
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3100);
}
function confetti(n = 140) {
  const box = $('#confetti');
  const colors = ['#74acdf', '#ffffff', '#f6b40e', '#a9d3f5', '#ffd75e'];
  for (let k = 0; k < n; k++) {
    const i = document.createElement('i');
    i.style.left = Math.random() * 100 + 'vw';
    i.style.background = colors[k % colors.length];
    i.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    i.style.animationDelay = Math.random() * 1.2 + 's';
    i.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(i);
    setTimeout(() => i.remove(), 6500);
  }
}
function show(id) {
  for (const s of $$('.screen')) s.classList.toggle('active', s.id === id);
}

/* ================= conexión ================= */
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: 'Error de conexión' }));
  if (!r.ok) throw new Error(d.error || 'Error');
  return d;
}
async function act(type, extra = {}) {
  ac();
  try { await api('/api/act', { room: st.room, secret: st.secret, type, ...extra }); return true; }
  catch (e) { toast(e.message, 'err'); SFX.err(); return false; }
}
function saveSession() { localStorage.setItem('gna_session', JSON.stringify({ room: st.room, secret: st.secret })); }
function clearSession() { localStorage.removeItem('gna_session'); st.room = st.secret = null; }

function connect() {
  if (st.es) st.es.close();
  const q = new URLSearchParams({ room: st.room, secret: st.secret || '' });
  const es = new EventSource('/api/stream?' + q);
  st.es = es;
  es.onopen = () => $('#conn').classList.add('hidden');
  es.onerror = () => $('#conn').classList.remove('hidden');
  es.addEventListener('gone', () => {
    es.close(); clearSession(); history.replaceState(null, '', '/');
    show('home'); toast('Esa sala ya no existe', 'err'); initHome();
  });
  es.onmessage = ev => { $('#conn').classList.add('hidden'); onState(JSON.parse(ev.data)); };
  history.replaceState(null, '', '/sala/' + st.room);
}

/* ================= inicio ================= */
const nameInput = $('#nameInput');
nameInput.value = localStorage.getItem('gna_name') || '';
function myName() {
  const n = nameInput.value.trim();
  if (!n) { $('#homeErr').textContent = 'Poné tu nombre primero'; nameInput.focus(); return null; }
  localStorage.setItem('gna_name', n); return n;
}
function renderTokenPick(el, sel, taken, onPick) {
  el.innerHTML = TOKENS.map(t => `<button data-t="${t.id}" class="${t.id === sel ? 'sel' : ''} ${taken.has(t.id) && t.id !== sel ? 'taken' : ''}" title="${t.name}">${t.icon}</button>`).join('');
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || b.classList.contains('taken')) return;
    SFX.pop(); onPick(b.dataset.t);
  };
}
function renderHomeTokens() {
  renderTokenPick($('#homeTokens'), st.homeToken, new Set(), t => { st.homeToken = t; localStorage.setItem('gna_token', t); renderHomeTokens(); });
}
$('#createBtn').onclick = async () => {
  const name = myName(); if (!name) return;
  try {
    const d = await api('/api/create', { name, token: st.homeToken });
    st.room = d.room; st.secret = d.secret; saveSession(); connect();
  } catch (e) { $('#homeErr').textContent = e.message; }
};
async function join(code) {
  const name = myName(); if (!name) return;
  code = String(code || '').trim().toUpperCase();
  if (code.length !== 5) { $('#homeErr').textContent = 'El código tiene 5 letras'; return; }
  try {
    const d = await api('/api/join', { room: code, name, token: st.homeToken });
    st.room = d.room; st.secret = d.secret;
    if (d.spectator) toast('La partida ya empezó: vas a mirar desde la tribuna 👀');
    else saveSession();
    connect();
  } catch (e) { $('#homeErr').textContent = e.message; }
}
$('#joinBtn').onclick = () => join($('#codeInput').value);
$('#codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') join($('#codeInput').value); });
$('#createInsteadBtn').onclick = () => { $('#joinBox').classList.add('hidden'); $('#createBox').classList.remove('hidden'); $('#inviteBanner').classList.add('hidden'); history.replaceState(null, '', '/'); };

const RULES_HTML = `
<h4>🎯 Objetivo</h4>
<p>Ser el último que queda en pie: comprá empresas, cobrá alquiler y hacé quebrar a los demás. Si eligen partida con tiempo, gana el que tenga más patrimonio al final.</p>
<h4>🎲 Tu turno</h4>
<ul>
<li>Tirás dos dados y avanzás. Si sacás <b>dobles</b>, volvés a tirar. Tres dobles seguidos: ¡calabozo!</li>
<li>Cada vez que pasás por la <b>Salida</b> cobrás $200 de sueldo.</li>
</ul>
<h4>🏢 Empresas</h4>
<ul>
<li>Si caés en una empresa sin dueño, podés comprarla. Si no la querés, <b>se remata</b> y cualquiera puede ofertar.</li>
<li>Si tiene dueño, le pagás alquiler. Con todo el grupo de color el alquiler base se duplica.</li>
<li>Con el grupo completo podés construir <b>casas</b> (parejo, de a una por empresa) y después un <b>hotel</b>. El banco tiene 32 casas y 12 hoteles.</li>
<li>Transportes: cuantos más tengas, más cobrás ($25, $50, $100, $200). Servicios (Edesur y AySA): 4 veces los dados, o 10 si tenés los dos.</li>
<li>Podés <b>hipotecar</b> para conseguir plata (te dan la mitad). Levantarla cuesta lo mismo + 10%. Las hipotecadas no cobran alquiler.</li>
</ul>
<h4>🚔 Calabozo</h4>
<ul><li>Para salir: pagá $50, usá una carta de "salís gratis" o intentá sacar dobles (3 intentos; al tercero fallido pagás $50 y salís). Preso igual cobrás alquileres.</li></ul>
<h4>🍀 Cartas</h4>
<ul><li><b>¡Qué Suerte!</b> y <b>Ronda de Mate</b> traen premios, multas y viajes por el tablero.</li></ul>
<h4>🥩 Asado del Domingo</h4>
<ul><li>Es descanso. Con la regla del <b>pozo</b> (opcional), los impuestos y multas van a la parrilla y el que cae se lleva todo.</li></ul>
<h4>🤝 Tratos y quiebra</h4>
<ul>
<li>Podés negociar con cualquiera en cualquier momento: empresas, plata y cartas de salir del calabozo.</li>
<li>Si tenés que pagar y no te alcanza, vendé casas, hipotecá o negociá. Si no llegás, quebrás: tus bienes pasan a quien le debías.</li>
</ul>`;
$('#rulesBody').innerHTML = RULES_HTML;

function initHome() {
  renderHomeTokens();
  $('#heroSun').innerHTML = sunSVG();
  const m = location.pathname.match(/\/sala\/([A-Za-z0-9]{5})/) || location.search.match(/[?&]sala=([A-Za-z0-9]{5})/);
  const code = m ? m[1].toUpperCase() : null;
  if (code) {
    $('#inviteCode').textContent = code;
    $('#inviteBanner').classList.remove('hidden');
    $('#joinBox').classList.remove('hidden');
    $('#createBox').classList.add('hidden');
    $('#joinInviteBtn').onclick = () => join(code);
  }
  return code;
}

/* ================= sala de espera ================= */
const shareUrl = () => `${location.origin}/sala/${st.room}`;
$('#shareBtn').onclick = async () => {
  const url = shareUrl();
  if (navigator.share) { try { await navigator.share({ title: 'Gran Negocio Argento', text: '¡Vení a jugar al Gran Negocio Argento conmigo! 🧉', url }); return; } catch { /* cancelado */ } }
  try { await navigator.clipboard.writeText(url); toast('¡Link copiado! Pegáselo a tus amigos', 'gold'); } catch { toast(url); }
};
$('#startBtn').onclick = () => act('start');
$('#leaveLobbyBtn').onclick = async () => { await act('leave'); if (st.es) st.es.close(); clearSession(); history.replaceState(null, '', '/'); show('home'); initHome(); };

const SETTINGS = [
  { key: 'pot', label: 'Pozo en el Asado', desc: 'Impuestos y multas van a la parrilla', opts: [[true, 'Sí'], [false, 'No']] },
  { key: 'cash', label: 'Plata inicial', desc: '', opts: [[1000, '$1.000'], [1500, '$1.500'], [2000, '$2.000']] },
  { key: 'turnTime', label: 'Tiempo por jugada', desc: 'Si se pasa, se juega solo', opts: [[0, 'Libre'], [60, '60s'], [90, '90s'], [120, '2m']] },
  { key: 'limit', label: 'Duración', desc: 'Con tiempo, gana el más rico', opts: [[0, '∞'], [30, '30m'], [45, '45m'], [60, '1h'], [90, '1h30']] },
];
function renderLobby() {
  const s = S();
  const me = meP();
  const isHost = s.hostId === s.me;
  $('#lobbyCode').textContent = s.code;
  $('#linkBox').textContent = shareUrl();
  $('#lobbyCount').textContent = `(${s.players.length}/8)`;
  $('#lobbyPlayers').innerHTML = s.players.map(p => `<div class="lp">${avatar(p)}<span class="n">${esc(p.name)}${p.id === s.me ? ' <span class="tag2">(vos)</span>' : ''}</span>
    ${p.id === s.hostId ? '<span title="Anfitrión">👑</span>' : ''}${p.online ? '' : '<span class="tag2">desconectado</span>'}</div>`).join('');
  if (me) renderTokenPick($('#lobbyTokens'), me.token, new Set(s.players.map(p => p.token)), t => act('token', { token: t }));
  else $('#lobbyTokens').innerHTML = '<span class="hint">Estás mirando</span>';
  $('#hostNote').textContent = isHost ? '(las elegís vos)' : '(las elige el anfitrión)';
  $('#settings').innerHTML = SETTINGS.map(o => `<div class="setRow"><div><div class="sl">${o.label}</div>${o.desc ? `<div class="sd">${o.desc}</div>` : ''}</div>
    <div class="seg ${isHost ? '' : 'locked'}" data-k="${o.key}">${o.opts.map(([v, l]) => `<button data-v='${JSON.stringify(v)}' class="${s.settings[o.key] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`).join('');
  $('#settings').onclick = e => {
    const b = e.target.closest('button'); if (!b || !isHost) return;
    const k = b.parentElement.dataset.k;
    act('settings', { settings: { [k]: JSON.parse(b.dataset.v) } });
  };
  const sb = $('#startBtn');
  sb.classList.toggle('hidden', !isHost);
  sb.disabled = s.players.length < 2;
  const host = pById(s.hostId);
  $('#startHint').textContent = isHost
    ? (s.players.length < 2 ? 'Hacen falta al menos 2 jugadores. ¡Compartí el link!' : '¡Todo listo! Cuando estén todos, arrancá.')
    : `Esperando que ${host ? host.name : 'el anfitrión'} arranque la partida…`;
}

/* ================= tablero ================= */
function tileGrid(i) {
  if (i <= 10) return { r: 11, c: 11 - i, side: i === 0 || i === 10 ? 'corner' : 's-bottom' };
  if (i < 20) return { r: 21 - i, c: 1, side: 's-left' };
  if (i <= 30) return { r: 1, c: i - 19, side: i === 20 || i === 30 ? 'corner' : 's-top' };
  return { r: i - 29, c: 11, side: 's-right' };
}
function dieFaces() {
  const pips = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const place = { 1: 'translateZ(calc(var(--ds) / 2))', 6: 'rotateY(180deg) translateZ(calc(var(--ds) / 2))', 3: 'rotateY(90deg) translateZ(calc(var(--ds) / 2))', 4: 'rotateY(-90deg) translateZ(calc(var(--ds) / 2))', 2: 'rotateX(90deg) translateZ(calc(var(--ds) / 2))', 5: 'rotateX(-90deg) translateZ(calc(var(--ds) / 2))' };
  return [1, 2, 3, 4, 5, 6].map(v => `<div class="f ${v === 1 ? 'one' : ''}" style="transform:${place[v]}">${Array.from({ length: 9 }, (_, k) => pips[v].includes(k) ? '<i></i>' : '<span></span>').join('')}</div>`).join('');
}
const DIE_ROT = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] };
function setDie(el, v, spins) {
  const [x, y] = DIE_ROT[v] || [0, 0];
  el.style.transform = `rotateX(${x + 360 * spins}deg) rotateY(${y + 720 * spins}deg)`;
}

function buildBoard() {
  const board = $('#board');
  st.tileEls = BOARD.map(t => {
    const g = tileGrid(t.i);
    const el = document.createElement('div');
    el.className = `tile ${g.side} ${t.type}${g.side === 'corner' ? ' ' + t.type : ''}${t.short.length > 9 ? ' long' : ''}`;
    el.style.gridRow = g.r; el.style.gridColumn = g.c;
    el.dataset.i = t.i;
    const band = t.group ? `<div class="band" style="background:${GROUPS[t.group].color}"></div>` : '';
    const price = t.price ? `<span class="pr">${money(t.price)}</span>` : t.amount ? `<span class="pr">${money(t.amount)}</span>` : '';
    el.innerHTML = `${band}<div class="tb"><span class="ic">${t.icon}</span><span class="nm">${esc(t.short)}</span>${price}</div><div class="own"></div>`;
    el.title = t.name;
    el.onclick = () => openDeed(t.i);
    board.insertBefore(el, $('#center'));
    return el;
  });
  $('#die0').innerHTML = dieFaces(); $('#die1').innerHTML = dieFaces();
  $('#cSun').innerHTML = sunSVG(); $('#miniSun').innerHTML = sunSVG();
  $('#reactRow').innerHTML = REACTIONS.map(e => `<button data-e="${e}">${e}</button>`).join('');
  $('#reactRow').onclick = e => { const b = e.target.closest('button'); if (b && S().me) act('react', { e: b.dataset.e }); };
  st.built = true;
  new ResizeObserver(() => placeTokens(true)).observe(board);
}

function tileCenter(i) {
  const el = st.tileEls[i];
  return { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2, w: el.offsetWidth, h: el.offsetHeight };
}
function tokenSpot(p, i, idx, count) {
  const c = tileCenter(i);
  let x = c.x, y = c.y;
  if (i === 10) { // calabozo: presos adentro, visitas en el borde
    if (p.jail) { x += c.w * 0.18; y -= c.h * 0.18; } else { x -= c.w * 0.22; y += c.h * 0.22; }
  }
  if (count > 1) {
    const r = Math.min(c.w, c.h) * 0.24;
    const a = (idx / count) * Math.PI * 2 - Math.PI / 2;
    x += Math.cos(a) * r; y += Math.sin(a) * r;
  }
  return { x, y };
}
function tokenEl(p) {
  let el = st.tokEls.get(p.id);
  if (!el) {
    el = document.createElement('div');
    el.className = 'token';
    el.innerHTML = `<div class="tk">${tokIcon(p)}</div>`;
    $('#tokens').appendChild(el);
    st.tokEls.set(p.id, el);
  }
  el.style.setProperty('--c', p.color);
  el.querySelector('.tk').textContent = tokIcon(p);
  return el;
}
function setTok(el, x, y, ms) {
  el.style.transition = ms ? `transform ${ms}ms ease-out` : 'none';
  el.style.transform = `translate(${x}px, ${y}px)`;
  el.dataset.x = x; el.dataset.y = y;
}
function placeTokens(instant = false) {
  const s = S(); if (!s || s.phase === 'lobby' || !st.built) return;
  for (const [id, el] of st.tokEls) if (!s.players.some(p => p.id === id)) { el.remove(); st.tokEls.delete(id); }
  const groups = {};
  for (const p of s.players) if (!p.bankrupt) (groups[p.pos] = groups[p.pos] || []).push(p);
  for (const p of s.players) {
    const el = tokenEl(p);
    el.classList.toggle('gone', p.bankrupt);
    el.classList.toggle('turn', s.turnId === p.id && s.phase === 'play');
    el.classList.toggle('jailed', !!p.jail);
    if (p.bankrupt || st.animating.has(p.id)) continue;
    const list = groups[p.pos] || [p];
    const { x, y } = tokenSpot(p, p.pos, list.indexOf(p), list.length);
    setTok(el, x, y, instant ? 0 : 300);
  }
}
function animateMove(m) {
  const prev = st.tokChain.get(m.pid) || Promise.resolve();
  const at = Date.now();
  const run = prev.then(async () => {
    const p = pById(m.pid); if (!p) return;
    const el = tokenEl(p);
    st.animating.add(m.pid);
    const wait = m.delay - (Date.now() - at);
    if (wait > 0) await sleep(wait);
    if (m.jump) {
      SFX.jail();
      el.classList.remove('jump'); void el.offsetWidth; el.classList.add('jump');
      const c = tileCenter(10);
      setTok(el, c.x + c.w * 0.18, c.y - c.h * 0.18, 1100);
      await sleep(1200);
      el.classList.remove('jump');
    } else {
      const ms = m.ms || 210;
      el.style.setProperty('--hop', ms + 'ms');
      for (const pos of m.path) {
        const c = tileCenter(pos);
        setTok(el, c.x, c.y, ms * 0.9);
        el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
        SFX.step();
        await sleep(ms);
      }
      el.classList.remove('hop');
      const last = m.path[m.path.length - 1];
      if (last !== undefined) { const t = st.tileEls[last]; t.classList.remove('land'); void t.offsetWidth; t.classList.add('land'); }
    }
    st.animating.delete(m.pid);
    placeTokens();
  }).catch(() => st.animating.delete(m.pid));
  st.tokChain.set(m.pid, run);
}

function fxAt(x, y, html, cls) {
  const el = document.createElement('div');
  el.className = cls; el.innerHTML = html;
  el.style.left = x + 'px'; el.style.top = y + 'px';
  $('#fx').appendChild(el);
  setTimeout(() => el.remove(), 2300);
}
function tokXY(pid) {
  const el = st.tokEls.get(pid);
  if (!el || el.classList.contains('gone')) { const c = $('#board'); return { x: c.offsetWidth / 2, y: c.offsetHeight / 2 }; }
  return { x: +el.dataset.x || 0, y: (+el.dataset.y || 0) - 10 };
}

function rollDice(d) {
  const row = $('#diceRow');
  st.spin += 2;
  setDie($('#die0'), d.a, st.spin); setDie($('#die1'), d.b, st.spin + 1);
  row.classList.remove('bounce', 'dbl'); void row.offsetWidth; row.classList.add('bounce');
  if (d.a === d.b) setTimeout(() => row.classList.add('dbl'), 1000);
  SFX.dice();
}

function showCard(c) {
  const box = $('#cardShow');
  const p = pById(c.pid);
  const chance = c.deck === 'chance';
  box.innerHTML = `<div class="cardWrap"><div class="bigCard ${c.deck}">
    <div class="face back"><span>${chance ? '🍀' : '🧉'}</span>${chance ? '¡Qué Suerte!' : 'Ronda de Mate'}</div>
    <div class="face front"><div class="ct">${chance ? '🍀 ¡Qué Suerte!' : '🧉 Ronda de Mate'}</div><div>${esc(c.text)}</div>${p ? `<div class="who">Le tocó a ${esc(p.name)}</div>` : ''}</div></div></div>`;
  box.classList.remove('hidden');
  SFX.card();
  clearTimeout(st.cardT);
  st.cardT = setTimeout(() => box.classList.add('hidden'), 3100);
}

/* ================= estado ================= */
function onState(s) {
  const prev = st.S;
  st.S = s;
  st.offset = s.now - Date.now();
  if (s.phase === 'lobby') {
    show('lobby'); renderLobby();
    $('#endScreen').classList.add('hidden'); closeModal(); $('#auctionBox').classList.add('hidden');
    st.seen = null;
    return;
  }
  show('game');
  if (!st.built) buildBoard();
  const fresh = !st.seen || !prev || prev.game !== s.game;
  if (fresh) {
    st.seen = {
      dice: s.dice.seq, move: s.lastMove && s.lastMove.seq, card: s.card && s.card.seq,
      buy: s.lastBuy && s.lastBuy.seq, react: s.react && s.react.seq,
    };
    st.cash = Object.fromEntries(s.players.map(p => [p.id, p.cash]));
    st.houses = Object.fromEntries(Object.entries(s.props).map(([i, x]) => [i, x.houses]));
    setDie($('#die0'), s.dice.a, 0); setDie($('#die1'), s.dice.b, 0);
    st.lastTurn = s.turnId;
    for (const t of s.trades) st.shownTrades.add(t.id);
    placeTokens(true);
  } else {
    triggers(s, prev);
  }
  render();
}

function triggers(s, prev) {
  const seen = st.seen;
  if (s.dice.seq !== seen.dice) { seen.dice = s.dice.seq; rollDice(s.dice); }
  if (s.lastMove && s.lastMove.seq !== seen.move) { seen.move = s.lastMove.seq; animateMove(s.lastMove); }
  if (s.card && s.card.seq !== seen.card) { seen.card = s.card.seq; showCard(s.card); }
  if (s.lastBuy && s.lastBuy.seq !== seen.buy) {
    seen.buy = s.lastBuy.seq;
    const c = tileCenter(s.lastBuy.pos);
    fxAt(c.x, c.y, s.lastBuy.auction ? '¡REMATADO!' : '¡VENDIDO!', 'stamp');
    const t = st.tileEls[s.lastBuy.pos]; t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
    SFX.stamp();
  }
  if (s.react && s.react.seq !== seen.react) {
    seen.react = s.react.seq;
    const { x, y } = tokXY(s.react.pid);
    fxAt(x, y, s.react.e, 'float emo');
    const row = $(`.prow[data-id="${s.react.pid}"]`);
    if (row) { const f = document.createElement('div'); f.className = 'float emo rfloat'; f.textContent = s.react.e; row.appendChild(f); setTimeout(() => f.remove(), 2300); }
  }
  // plata que entra y sale
  for (const p of s.players) {
    const before = st.cash[p.id];
    if (before !== undefined && before !== p.cash) {
      const d = p.cash - before;
      const { x, y } = tokXY(p.id);
      fxAt(x, y - 14, (d > 0 ? '+' : '−') + money(Math.abs(d)), 'float ' + (d > 0 ? 'plus' : 'minus'));
      if (p.id === s.me) d > 0 ? SFX.coin() : SFX.pay();
      bumpCash(p.id, before, p.cash);
    }
    st.cash[p.id] = p.cash;
  }
  // construcciones nuevas
  for (const [i, x] of Object.entries(s.props)) {
    if ((st.houses[i] || 0) < x.houses) SFX.build();
    st.houses[i] = x.houses;
  }
  // cambio de turno
  if (s.turnId !== st.lastTurn) {
    st.lastTurn = s.turnId;
    if (s.turnId && s.turnId === s.me) { toast('¡Te toca! 🎲', 'gold'); SFX.turn(); if (navigator.vibrate) navigator.vibrate(80); }
  }
  // tratos nuevos que me llegan
  for (const t of s.trades) {
    if (t.to === s.me && !st.shownTrades.has(t.id)) {
      st.shownTrades.add(t.id);
      SFX.turn(); toast(`📨 ${pById(t.from).name} te propone un trato`, 'gold');
      if (!st.modal || st.modal.kind === 'deed') openTradeView(t.id);
    }
  }
  if (prev.phase === 'play' && s.phase === 'over') SFX.win();
}

function bumpCash(pid, from, to) {
  const el = $(`.prow[data-id="${pid}"] .cash`);
  if (!el) return;
  el.classList.remove('up', 'down'); el.classList.add(to > from ? 'up' : 'down');
  const t0 = performance.now(), dur = 700, mark = String(t0);
  el.dataset.anim = mark;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur);
    el.textContent = money(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (el.dataset.anim !== mark) return;
    if (k < 1) requestAnimationFrame(step);
    else { delete el.dataset.anim; el.textContent = money((pById(pid) || { cash: to }).cash); setTimeout(() => el.classList.remove('up', 'down'), 600); }
  };
  requestAnimationFrame(step);
}

/* ================= render ================= */
function render() {
  const s = S();
  $('#tbCode').textContent = s.code;
  renderTiles();
  placeTokens();
  renderCenter();
  renderPlayers();
  renderTabs();
  renderAuction();
  renderEnd();
  syncModal();
}

function renderTiles() {
  const s = S();
  for (const t of BOARD) {
    const x = s.props[t.i]; if (!x) continue;
    const el = st.tileEls[t.i];
    const owner = x.owner && pById(x.owner);
    el.classList.toggle('owned', !!owner);
    el.classList.toggle('mort', !!x.mortgaged);
    if (owner) el.style.setProperty('--oc', owner.color);
    const band = el.querySelector('.band');
    if (band) {
      const key = String(x.houses);
      if (band.dataset.h !== key) {
        band.dataset.h = key;
        band.innerHTML = x.houses === 5 ? '<i class="hotel"></i>' : '<i class="house"></i>'.repeat(x.houses);
      }
    }
  }
}

function renderCenter() {
  const s = S();
  const me = meP();
  const cur = pById(s.turnId);
  const mine = cur && cur.id === s.me;
  const turnEl = $('#cTurn');
  turnEl.innerHTML = cur ? `${avatar(cur)}<span>${mine ? '¡Te toca!' : 'Turno de ' + esc(cur.name)}</span>` : '';
  turnEl.classList.toggle('mine', !!mine);

  let msg = '', btns = '';
  const pend = s.pending && BOARD[s.pending.pos];
  switch (s.step) {
    case 'roll':
      if (mine && me.jail) {
        msg = `🚔 Estás en el calabozo (intento ${me.jail} de 3). Sacá dobles, pagá o usá tu carta.`;
        btns = `<button class="btn gold pulse" data-a="roll">🎲 Probar dobles</button><button class="btn" data-a="jailpay">Pagar $50</button>${me.jailCards ? '<button class="btn green" data-a="jailcard">Usar carta</button>' : ''}`;
      } else if (mine) {
        msg = s.ti.again ? '¡Sacaste dobles! Tirá de nuevo 🎉' : 'Tirá los dados. También podés construir o negociar.';
        btns = `<button class="btn gold pulse" data-a="roll">🎲 Tirar dados</button>`;
      } else msg = cur ? `${esc(cur.name)} está por tirar…` : '';
      break;
    case 'anim': msg = cur ? `Mueve ${esc(cur.name)}…` : ''; break;
    case 'buy':
      if (mine) {
        msg = `Caíste en <b>${esc(pend.name)}</b>. ¿La comprás?`;
        btns = `<button class="btn green pulse" data-a="buy" ${me.cash < pend.price ? 'disabled' : ''}>Comprar ${money(pend.price)}</button><button class="btn ghost" data-a="decline">🔨 Rematar</button>`;
      } else msg = `${esc(cur.name)} está pensando si compra <b>${esc(pend.name)}</b> 🤔`;
      break;
    case 'auction': msg = '🔨 ¡Remate en curso!'; break;
    case 'end':
      if (mine) { msg = 'Podés construir, hipotecar o negociar antes de pasar.'; btns = `<button class="btn gold" data-a="end">✅ Terminar turno</button>`; }
      else msg = `${esc(cur.name)} está haciendo negocios…`;
      break;
    case 'debt': {
      const d = s.debt, who = pById(d.from);
      const to = d.to && d.to !== 'pot' ? pById(d.to) : null;
      if (d.from === s.me) {
        msg = `😰 Debés <b>${money(d.amount)}</b>${to ? ' a ' + esc(to.name) : ' al banco'} (${esc(d.reason)}). Vendé casas, hipotecá o negociá en "Mis empresas".`;
        btns = `<button class="btn green ${me.cash >= d.amount ? 'pulse' : ''}" data-a="pay" ${me.cash < d.amount ? 'disabled' : ''}>Pagar ${money(d.amount)}</button><button class="btn red" data-a="bankrupt">💥 Quebrar</button>`;
      } else msg = `${esc(who.name)} tiene que juntar ${money(d.amount)} para pagar ${to ? 'a ' + esc(to.name) : 'al banco'}…`;
      break;
    }
  }
  if (!s.me) btns = '';
  const key = msg + '|' + btns + '|' + (me ? me.cash : '');
  if (key !== st.actKey) {
    st.actKey = key;
    $('#cMsg').innerHTML = msg;
    $('#cActions').innerHTML = btns;
  }
  const pot = $('#cPot');
  pot.classList.toggle('hidden', !s.settings.pot);
  pot.textContent = `🥩 Pozo del asado: ${money(s.pot)}`;
  if (s.deadline !== st.dl.at) { st.dl.at = s.deadline; st.dl.total = Math.max(1000, s.deadline - serverNow()); }
}
$('#cActions').onclick = async e => {
  const b = e.target.closest('button[data-a]'); if (!b || b.disabled) return;
  const a = b.dataset.a;
  if (a === 'bankrupt' && !confirm('¿Seguro que querés declararte en quiebra? Perdés todo y quedás afuera.')) return;
  b.disabled = true;
  await act(a);
  b.disabled = false;
};

setInterval(() => {
  const s = S(); if (!s || s.phase !== 'play') return;
  const tm = $('#turnTimer');
  const left = s.deadline - serverNow();
  if (s.deadline && left > 0 && s.step !== 'auction') {
    tm.classList.remove('hidden');
    tm.firstElementChild.style.transform = `scaleX(${Math.max(0, left / st.dl.total)})`;
  } else tm.classList.add('hidden');
  if (s.auction) {
    const bar = $('#aucTimer');
    if (st.aucEnd !== s.auction.endsAt) { st.aucEnd = s.auction.endsAt; st.aucTotal = Math.max(1000, s.auction.endsAt - serverNow()); }
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (s.auction.endsAt - serverNow()) / st.aucTotal))})`;
  }
  const clock = $('#tbClock');
  if (s.endsAt) {
    const ms = Math.max(0, s.endsAt - serverNow());
    clock.classList.remove('hidden');
    clock.textContent = ms ? `⏳ ${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}` : '⏳ última ronda';
  } else clock.classList.add('hidden');
}, 200);

function renderPlayers() {
  const s = S();
  const box = $('#players');
  const ids = s.players.map(p => p.id).join(',');
  if (box.dataset.ids !== ids) {
    box.dataset.ids = ids;
    box.innerHTML = s.players.map(p => `<div class="prow" data-id="${p.id}" style="--c:${p.color}"><div class="rm"></div><div class="cash">${money(p.cash)}</div></div>`).join('');
  }
  for (const p of s.players) {
    const row = box.querySelector(`[data-id="${p.id}"]`);
    row.classList.toggle('turn', s.turnId === p.id);
    row.classList.toggle('out', p.bankrupt);
    const owned = BOARD.filter(t => s.props[t.i] && s.props[t.i].owner === p.id);
    const html = `${avatar(p)}<div class="info"><div class="nm2">${esc(p.name)}${p.id === s.me ? ' <small>(vos)</small>' : ''}${p.id === s.hostId ? ' 👑' : ''}${p.jail ? ' 🔒' : ''}${p.jailCards ? ' 🎟️' : ''}${p.online ? '' : ' <span class="off">offline</span>'}${p.bankrupt ? ' 💥' : ''}</div>
      <div class="meta">${p.bankrupt ? 'En quiebra' : `Patrimonio ${money(p.worth)}`}</div>
      <div class="dots">${owned.map(t => `<i style="--g:${tileColor(t)}" class="${s.props[t.i].mortgaged ? 'm' : ''}" title="${esc(t.name)}"></i>`).join('')}</div></div>`;
    const rm = row.querySelector('.rm');
    if (rm.dataset.h !== html) { rm.dataset.h = html; rm.innerHTML = html; }
    const cash = row.querySelector('.cash');
    if (!cash.dataset.anim) cash.textContent = money(p.cash);
  }
}

/* ---------- pestañas ---------- */
$$('.tab').forEach(b => b.onclick = () => {
  $$('.tab').forEach(x => x.classList.toggle('active', x === b));
  $$('.tabBody').forEach(x => x.classList.toggle('hidden', x.id !== 'tab-' + b.dataset.tab));
});
function renderTabs() {
  const s = S();
  const me = meP();
  // mis empresas
  let html = '';
  if (!me) html = '<div class="empty">Estás mirando la partida 👀</div>';
  else {
    const mine = BOARD.filter(t => s.props[t.i] && s.props[t.i].owner === me.id);
    html = `<div class="mineHead"><span>Efectivo <b>${money(me.cash)}</b></span><span>Patrimonio <b>${money(me.worth)}</b></span></div>`;
    if (!mine.length) html += '<div class="empty">Todavía no tenés empresas.<br>¡Caé en una y comprala!</div>';
    const groups = [...GROUP_ORDER.map(g => ({ key: g, name: GROUPS[g].name, color: GROUPS[g].color, tiles: mine.filter(t => t.group === g) })),
      { key: 'rail', name: 'Transportes', color: '#4a4a4a', tiles: mine.filter(t => t.type === 'rail') },
      { key: 'util', name: 'Servicios', color: '#7b8ea3', tiles: mine.filter(t => t.type === 'util') }];
    for (const g of groups) {
      if (!g.tiles.length) continue;
      const full = GROUP_TILES[g.key] && GROUP_TILES[g.key].length === g.tiles.length;
      html += `<div class="grp"><div class="grpT" style="--g:${g.color}"><i></i>${g.name}${full ? ' <span class="full">✔ grupo completo</span>' : ''}</div>
        ${g.tiles.map(t => { const x = s.props[t.i]; return `<div class="mp ${x.mortgaged ? 'mort' : ''}" style="--g:${g.color}" data-i="${t.i}"><span class="mi">${t.icon}</span><span class="mn">${esc(t.name)}</span>
        <span class="mh">${x.mortgaged ? '<span class="mortTag">hipotecada</span>' : x.houses === 5 ? '🏨' : '🏠'.repeat(x.houses)}</span></div>`; }).join('')}</div>`;
    }
    html += `<p class="hint">Tocá una empresa (acá o en el tablero) para construir, vender o hipotecar.</p>`;
  }
  const tm = $('#tab-mine');
  if (tm.dataset.h !== html) { tm.dataset.h = html; tm.innerHTML = html; }

  // tratos
  let th = '';
  const incoming = s.trades.filter(t => t.to === s.me), outgoing = s.trades.filter(t => t.from === s.me);
  if (me && !me.bankrupt) th += `<button class="btn gold big" data-tr="new">🤝 Proponer un trato</button>`;
  if (incoming.length) th += `<div class="lbl" style="margin-top:10px">Te ofrecen</div>` + incoming.map(t => `<div class="tradeCard"><div class="tt">De ${esc(pById(t.from).name)}</div>${tradeSummary(t, true)}<div class="row2"><button class="btn small" data-tr="view" data-id="${t.id}">Ver</button></div></div>`).join('');
  if (outgoing.length) th += `<div class="lbl" style="margin-top:10px">Esperando respuesta</div>` + outgoing.map(t => `<div class="tradeCard"><div class="tt">Para ${esc(pById(t.to).name)}</div>${tradeSummary(t, false)}<div class="row2"><button class="btn small red" data-tr="cancel" data-id="${t.id}">Cancelar</button></div></div>`).join('');
  if (!incoming.length && !outgoing.length) th += '<div class="empty">Podés cambiar empresas, plata y cartas con cualquiera, en cualquier momento.</div>';
  const tt = $('#tab-trade');
  if (tt.dataset.h !== th) { tt.dataset.h = th; tt.innerHTML = th; }
  const badge = $('#tradeBadge');
  badge.classList.toggle('hidden', !incoming.length); badge.textContent = incoming.length;

  // registro
  const log = $('#log');
  const last = s.log.length ? s.log[s.log.length - 1].seq : 0;
  if (log.dataset.last !== String(last)) {
    log.dataset.last = last;
    log.innerHTML = s.log.slice().reverse().map(l => `<li class="${l.kind}">${esc(l.text)}</li>`).join('');
  }
}
$('#tab-mine').onclick = e => { const m = e.target.closest('.mp'); if (m) openDeed(+m.dataset.i); };
$('#tab-trade').onclick = e => {
  const b = e.target.closest('button[data-tr]'); if (!b) return;
  if (b.dataset.tr === 'new') openTradeComposer();
  if (b.dataset.tr === 'view') openTradeView(+b.dataset.id);
  if (b.dataset.tr === 'cancel') act('tradeCancel', { id: +b.dataset.id });
};

function sideText(side) {
  const parts = side.props.map(i => `${BOARD[i].icon} ${esc(BOARD[i].name)}${S().props[i].mortgaged ? ' <span class="mortTag">hip.</span>' : ''}`);
  if (side.cash) parts.push(`💵 ${money(side.cash)}`);
  if (side.cards) parts.push(`🎟️ ${side.cards} carta${side.cards > 1 ? 's' : ''} de salir del calabozo`);
  return parts.length ? parts.join(', ') : 'nada';
}
function tradeSummary(t, incoming) {
  return incoming
    ? `<div>Te da: ${sideText(t.give)}</div><div>Pide: ${sideText(t.get)}</div>`
    : `<div>Das: ${sideText(t.give)}</div><div>Pedís: ${sideText(t.get)}</div>`;
}

/* ================= modales ================= */
function openModal(kind, data, html, wide = false) {
  st.modal = { kind, ...data };
  const m = $('#modal');
  m.className = 'modal ' + kind + (wide ? ' wide' : '');
  m.innerHTML = `<button class="mClose" data-close>✕</button>` + html;
  $('#modalBack').classList.remove('hidden');
}
function closeModal() {
  st.modal = null;
  $('#modalBack').classList.add('hidden');
  $('#modal').innerHTML = '';
}
$('#modalBack').addEventListener('click', e => {
  if (e.target.id === 'modalBack' || e.target.closest('[data-close]')) {
    if (st.modal && st.modal.kind === 'buy') return; // la compra se decide con botones
    closeModal();
  }
});

function rentRows(t, x, s) {
  if (t.type === 'prop') {
    const full = x && x.owner && GROUP_TILES[t.group].every(i => s.props[i].owner === x.owner);
    const rows = [
      ['Alquiler', t.rent[0], x && !x.houses && !full],
      ['Con el grupo completo', t.rent[0] * 2, x && !x.houses && full],
      ['Con 1 casa 🏠', t.rent[1], x && x.houses === 1], ['Con 2 casas', t.rent[2], x && x.houses === 2],
      ['Con 3 casas', t.rent[3], x && x.houses === 3], ['Con 4 casas', t.rent[4], x && x.houses === 4],
      ['Con hotel 🏨', t.rent[5], x && x.houses === 5],
    ];
    return `<table class="rents">${rows.map(([l, v, c]) => `<tr class="${c && x.owner ? 'cur' : ''}"><td>${l}</td><td>${money(v)}</td></tr>`).join('')}
      <tr><td>Cada casa / hotel cuesta</td><td>${money(GROUPS[t.group].house)}</td></tr><tr><td>Valor de hipoteca</td><td>${money(t.price / 2)}</td></tr></table>`;
  }
  if (t.type === 'rail') {
    const n = x && x.owner ? BOARD.filter(b => b.type === 'rail' && s.props[b.i].owner === x.owner).length : 0;
    return `<table class="rents">${RAIL_RENT.map((v, k) => `<tr class="${n === k + 1 ? 'cur' : ''}"><td>Con ${k + 1} transporte${k ? 's' : ''}</td><td>${money(v)}</td></tr>`).join('')}<tr><td>Valor de hipoteca</td><td>${money(t.price / 2)}</td></tr></table>`;
  }
  if (t.type === 'util') {
    return `<table class="rents"><tr><td>Con 1 servicio</td><td>4 × dados</td></tr><tr><td>Con los 2 servicios</td><td>10 × dados</td></tr><tr><td>Valor de hipoteca</td><td>${money(t.price / 2)}</td></tr></table>`;
  }
  return '';
}
function deedHTML(i, forBuy = false) {
  const s = S(), t = BOARD[i], x = s.props[i];
  const color = tileColor(t);
  const light = t.group && LIGHT_GROUPS.has(t.group);
  const owner = x && x.owner && pById(x.owner);
  const sub = t.group ? GROUPS[t.group].name : t.type === 'rail' ? 'Transporte' : t.type === 'util' ? 'Servicio' : '';
  let body = '';
  if (t.price) {
    body += rentRows(t, x, s);
    body += `<div class="ownerLine">${owner ? `${avatar(owner)} Dueño: ${esc(owner.name)} ${x.mortgaged ? '<span class="mortTag">hipotecada</span>' : ''}` : `🏦 Del banco · precio ${money(t.price)}`}</div>`;
  } else {
    const desc = {
      chance: 'Sacás una carta de ¡Qué Suerte!: premios, multas y viajes.', chest: 'Sacás una carta de la Ronda de Mate.',
      tax: `Pagás ${money(t.amount || 0)}${s.settings.pot ? ' (va al pozo del asado)' : ''}.`,
    }[t.type] || t.desc || '';
    body += `<p>${esc(desc)}</p>`;
    if (t.type === 'park' && s.settings.pot) body += `<p><b>Pozo actual: ${money(s.pot)}</b></p>`;
  }
  // acciones
  const me = meP();
  let btns = '';
  if (forBuy) {
    btns = `<button class="btn green" data-m="buy" ${me.cash < t.price ? 'disabled' : ''}>Comprar ${money(t.price)}</button><button class="btn ghost" data-m="decline">🔨 Rematar</button>`;
    if (me.cash < t.price) body += `<p class="hint">No te alcanza la plata en efectivo (tenés ${money(me.cash)}). Podés hipotecar algo o rematarla.</p>`;
  } else if (me && owner && owner.id === me.id && s.phase === 'play') {
    const g = t.group ? GROUP_TILES[t.group] : [];
    const full = t.group && g.every(k => s.props[k].owner === me.id);
    const hc = t.group ? GROUPS[t.group].house : 0;
    if (t.type === 'prop' && full && x.houses < 5) btns += `<button class="btn green" data-m="build">${x.houses === 4 ? '🏨 Hotel' : '🏠 Casa'} (${money(hc)})</button>`;
    if (x.houses) btns += `<button class="btn ghost" data-m="sell">Vender ${x.houses === 5 ? 'hotel' : 'casa'} (+${money(hc / 2)})</button>`;
    if (!x.mortgaged && !(t.group && g.some(k => s.props[k].houses))) btns += `<button class="btn ghost" data-m="mortgage">🏦 Hipotecar (+${money(t.price / 2)})</button>`;
    if (x.mortgaged) btns += `<button class="btn" data-m="unmortgage">Levantar hipoteca (${money(Math.round(t.price / 2 * 1.1))})</button>`;
    if (t.type === 'prop' && !full) body += `<p class="hint">Conseguí todo el grupo ${esc(GROUPS[t.group].name)} para poder construir.</p>`;
  }
  return `<div class="deed"><div class="deedHead ${light ? 'light' : ''}" style="--g:${color}"><span class="di">${t.icon}</span><div class="dg">${esc(sub)}</div><div class="dt">${esc(t.name)}</div></div>
    <div class="mBody">${body}${btns ? `<div class="mBtns">${btns}</div>` : ''}</div></div>`;
}
function openDeed(i) {
  openModal('deed', { i }, deedHTML(i));
}
$('#modal').addEventListener('click', async e => {
  const b = e.target.closest('button[data-m]'); if (!b || b.disabled || !st.modal) return;
  const a = b.dataset.m, i = st.modal.i;
  if (a === 'buy' || a === 'decline') { closeModal(); await act(a); return; }
  if (['build', 'sell', 'mortgage', 'unmortgage'].includes(a)) { b.disabled = true; await act(a, { pos: i }); return; }
  if (a === 'tradeAccept' || a === 'tradeReject') { const id = st.modal.id; closeModal(); await act('tradeReply', { id, accept: a === 'tradeAccept' }); return; }
  if (a === 'tradeSend') return sendTrade();
  if (a === 'resign') { if (confirm('¿Abandonar la partida? Tus empresas vuelven al banco.')) { closeModal(); act('resign'); } return; }
  if (a === 'home') { closeModal(); if (st.es) st.es.close(); history.replaceState(null, '', '/'); show('home'); initHome(); return; }
  if (a === 'copy') { closeModal(); $('#shareBtn').onclick(); return; }
  if (a === 'rules') { openModal('rules', {}, `<div class="mBody"><h3 class="mTitle">📖 Reglas</h3><div class="rulesBody">${RULES_HTML}</div></div>`); }
});

function syncModal() {
  const s = S(), m = st.modal;
  const buyNow = s.step === 'buy' && s.turnId === s.me && s.pending;
  if (buyNow && !(m && m.kind === 'buy')) {
    if (!m || m.kind === 'deed' || m.kind === 'rules') openModal('buy', { i: s.pending.pos }, deedHTML(s.pending.pos, true));
    return;
  }
  if (!m) return;
  if (m.kind === 'buy' && !buyNow) return closeModal();
  if (m.kind === 'buy') { const h = deedHTML(m.i, true); if (m.h !== h) { m.h = h; $('#modal').innerHTML = `<button class="mClose" data-close>✕</button>` + h; } }
  if (m.kind === 'deed') { const h = deedHTML(m.i); if (m.h !== h) { m.h = h; $('#modal').innerHTML = `<button class="mClose" data-close>✕</button>` + h; } }
  if (m.kind === 'tradeView' && !s.trades.some(t => t.id === m.id)) closeModal();
  if (m.kind === 'trade' && s.phase !== 'play') closeModal();
}

/* ---------- negociación ---------- */
function openTradeView(id) {
  const t = S().trades.find(x => x.id === id); if (!t) return;
  const from = pById(t.from);
  openModal('tradeView', { id }, `<div class="mBody"><h3 class="mTitle">📨 Trato de ${esc(from.name)}</h3>
    <div class="tSum"><div class="side2"><b>Te da:</b> ${sideText(t.give)}</div><div class="side2"><b>A cambio de:</b> ${sideText(t.get)}</div>
    ${[...t.give.props].some(i => S().props[i].mortgaged) ? '<p class="hint">Por las empresas hipotecadas que recibís pagás el 10% de su hipoteca.</p>' : ''}</div>
    <div class="mBtns"><button class="btn green" data-m="tradeAccept">🤝 Aceptar</button><button class="btn red" data-m="tradeReject">Rechazar</button></div></div>`);
}
function openTradeComposer(toId) {
  const s = S();
  const others = s.players.filter(p => p.id !== s.me && !p.bankrupt);
  if (!others.length) return toast('No hay con quién negociar');
  st.tradeDraft = { to: toId || (st.tradeDraft && others.some(o => o.id === st.tradeDraft.to) ? st.tradeDraft.to : others[0].id), give: new Set(), get: new Set(), giveCash: 0, getCash: 0, giveCards: 0, getCards: 0 };
  renderComposer();
}
function renderComposer() {
  const s = S(), d = st.tradeDraft, me = meP(), them = pById(d.to);
  const others = s.players.filter(p => p.id !== s.me && !p.bankrupt);
  const list = (p, set, key) => {
    const owned = BOARD.filter(t => s.props[t.i] && s.props[t.i].owner === p.id);
    if (!owned.length) return '<div class="hint">No tiene empresas</div>';
    return owned.map(t => {
      const blocked = t.group && GROUP_TILES[t.group].some(k => s.props[k].houses);
      return `<div class="tprop ${set.has(t.i) ? 'sel' : ''} ${blocked ? 'dis' : ''}" style="--g:${tileColor(t)}" data-k="${key}" data-i="${t.i}" title="${blocked ? 'Tiene construcciones en el grupo' : ''}">${t.icon} ${esc(t.name)}${s.props[t.i].mortgaged ? ' <span class="mortTag">hip.</span>' : ''}</div>`;
    }).join('');
  };
  const cards = (p, key, v) => p.jailCards ? `<label class="cashL">🎟️ Cartas <input type="number" min="0" max="${p.jailCards}" value="${v}" data-c="${key}"></label>` : '';
  openModal('trade', {}, `<div class="mBody"><h3 class="mTitle">🤝 Proponer un trato</h3>
    <div class="whoPick">${others.map(p => `<button data-to="${p.id}" class="${p.id === d.to ? 'sel' : ''}">${avatar(p)}${esc(p.name)}</button>`).join('')}</div>
    <div class="tradeCols">
      <div class="tcol"><h4>Vos das</h4>${list(me, d.give, 'give')}<label class="cashL">💵 Plata <input type="number" min="0" max="${me.cash}" step="10" value="${d.giveCash}" data-c="giveCash"></label>${cards(me, 'giveCards', d.giveCards)}</div>
      <div class="tcol"><h4>${esc(them.name)} te da</h4>${list(them, d.get, 'get')}<label class="cashL">💵 Plata <input type="number" min="0" max="${them.cash}" step="10" value="${d.getCash}" data-c="getCash"></label>${cards(them, 'getCards', d.getCards)}</div>
    </div>
    <div class="mBtns"><button class="btn gold" data-m="tradeSend">📨 Mandar propuesta</button></div></div>`, true);
}
$('#modal').addEventListener('click', e => {
  if (!st.modal || st.modal.kind !== 'trade') return;
  const who = e.target.closest('[data-to]');
  if (who) { st.tradeDraft.to = who.dataset.to; st.tradeDraft.get = new Set(); st.tradeDraft.getCash = 0; st.tradeDraft.getCards = 0; renderComposer(); return; }
  const tp = e.target.closest('.tprop');
  if (tp && !tp.classList.contains('dis')) {
    const set = st.tradeDraft[tp.dataset.k], i = +tp.dataset.i;
    set.has(i) ? set.delete(i) : set.add(i);
    tp.classList.toggle('sel'); SFX.pop();
  }
});
$('#modal').addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.c;
  if (k && st.tradeDraft) st.tradeDraft[k] = Math.max(0, Math.floor(+e.target.value || 0));
});
async function sendTrade() {
  const d = st.tradeDraft;
  const ok = await act('trade', {
    to: d.to,
    give: { props: [...d.give], cash: d.giveCash, cards: d.giveCards },
    get: { props: [...d.get], cash: d.getCash, cards: d.getCards },
  });
  if (ok) { closeModal(); toast('📨 Propuesta enviada', 'gold'); }
}

/* ---------- remate ---------- */
function renderAuction() {
  const s = S(), a = s.auction, box = $('#auctionBox');
  if (!a) { box.classList.add('hidden'); box.innerHTML = ''; st.aucSeq = 0; return; }
  const t = BOARD[a.pos], me = meP();
  const fresh = st.aucSeq !== a.seq;
  if (fresh) {
    st.aucSeq = a.seq; st.aucBid = -1;
    box.innerHTML = `<div class="auc"><div class="aucHead"><span class="hammer" id="hammer">🔨</span> ¡Remate!</div><div class="aucBody">
      <div class="aucProp" style="--g:${tileColor(t)}"><i></i>${t.icon} ${esc(t.name)}</div>
      <div class="hint">Precio de lista ${money(t.price)}</div>
      <div class="aucBid" id="aucBid"></div><div class="aucWho" id="aucWho"></div>
      <div class="aucBtns" id="aucBtns"></div><div class="aucOut" id="aucOut"></div>
      <div class="aucTimer"><i id="aucTimer"></i></div></div></div>`;
    box.classList.remove('hidden');
    SFX.stamp();
  }
  const bidder = a.bidder && pById(a.bidder);
  if (a.bid !== st.aucBid) {
    const el = $('#aucBid');
    el.textContent = money(a.bid);
    if (st.aucBid >= 0) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); const h = $('#hammer'); h.classList.remove('hit'); void h.offsetWidth; h.classList.add('hit'); SFX.bid(); }
    st.aucBid = a.bid;
  }
  $('#aucWho').innerHTML = bidder ? `Va ganando ${avatar(bidder)} <b>${esc(bidder.name)}</b>` : 'Nadie ofertó todavía';
  const out = a.out.map(id => pById(id)).filter(Boolean);
  $('#aucOut').textContent = out.length ? 'Se bajaron: ' + out.map(p => p.name).join(', ') : '';
  let btns = '';
  if (me && !me.bankrupt) {
    if (a.out.includes(me.id)) btns = '<div class="hint" style="grid-column:1/-1">Te bajaste de este remate</div>';
    else {
      btns = [10, 50, 100].map(n => `<button class="btn ${n === 10 ? 'green' : ''}" data-bid="${a.bid + n}" ${a.bid + n > me.cash ? 'disabled' : ''}>+${n}<br><small>${money(a.bid + n)}</small></button>`).join('');
      btns += a.bidder === me.id ? '<div class="hint" style="grid-column:1/-1">¡Vas ganando! 🙌</div>' : '<button class="btn red" style="grid-column:1/-1" data-bid="pass">Me bajo</button>';
    }
  } else btns = '<div class="hint" style="grid-column:1/-1">Mirando el remate 👀</div>';
  const bb = $('#aucBtns');
  if (bb.dataset.h !== btns) { bb.dataset.h = btns; bb.innerHTML = btns; }
}
$('#auctionBox').addEventListener('click', e => {
  const b = e.target.closest('[data-bid]'); if (!b || b.disabled) return;
  if (b.dataset.bid === 'pass') act('pass'); else act('bid', { amount: +b.dataset.bid });
});

/* ---------- fin ---------- */
function renderEnd() {
  const s = S(), box = $('#endScreen');
  if (s.phase !== 'over') { box.classList.add('hidden'); return; }
  if (st.endShownFor === s.game) return;
  st.endShownFor = s.game;
  const w = pById(s.winner);
  const isHost = s.hostId === s.me;
  box.innerHTML = `<div class="endCard"><div class="trophy">🏆</div><h2>${w ? esc(w.name) : '¿?'} es el magnate argento</h2>
    <p class="hint">${w && w.id === s.me ? '¡Ganaste! Sos el dueño del país 🧉' : '¡Buena partida, che!'}</p>
    <div class="rank">${(s.ranking || []).map((r, k) => { const p = pById(r.id); return p ? `<div style="animation-delay:${k * 0.12}s">${k + 1}. ${avatar(p)} ${esc(p.name)}<span class="w">${p.bankrupt ? '💥 quebró' : money(r.worth)}</span></div>` : ''; }).join('')}</div>
    <div class="mBtns">${isHost ? '<button class="btn gold" id="againBtn">🔁 Revancha</button>' : '<p class="hint">El anfitrión puede armar la revancha</p>'}<button class="btn ghost" id="seeBoardBtn">Ver tablero</button></div></div>`;
  box.classList.remove('hidden');
  confetti();
  closeModal();
  $('#seeBoardBtn').onclick = () => box.classList.add('hidden');
  const ab = $('#againBtn'); if (ab) ab.onclick = () => act('again');
}

/* ---------- menú y sonido ---------- */
function renderSoundBtn() { $('#soundBtn').textContent = st.sound ? '🔊' : '🔇'; }
$('#soundBtn').onclick = () => { st.sound = !st.sound; localStorage.setItem('gna_sound', st.sound ? 'on' : 'off'); renderSoundBtn(); if (st.sound) SFX.turn(); };
renderSoundBtn();
$('#menuBtn').onclick = () => {
  const s = S(), me = meP();
  openModal('menu', {}, `<div class="mBody"><h3 class="mTitle">Menú</h3><div class="menuList">
    <button class="btn ghost" data-m="copy">🔗 Compartir link de la sala (${s.code})</button>
    <button class="btn ghost" data-m="rules">📖 Ver reglas</button>
    ${s.phase === 'over' ? '<button class="btn ghost" data-m="endAgain">🏆 Ver resultados</button>' : ''}
    ${me && !me.bankrupt && s.phase === 'play' ? '<button class="btn red" data-m="resign">🏳️ Abandonar partida</button>' : ''}
    <button class="btn ghost" data-m="home">🏠 Volver al inicio</button></div></div>`);
};
$('#modal').addEventListener('click', e => {
  const b = e.target.closest('[data-m="endAgain"]'); if (!b) return;
  closeModal(); st.endShownFor = -1; renderEnd();
});

/* ================= arranque ================= */
(function boot() {
  const code = initHome();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('gna_session') || 'null'); } catch { /* */ }
  if (saved && saved.room && (!code || code === saved.room)) {
    st.room = saved.room; st.secret = saved.secret;
    connect();
  }
})();
