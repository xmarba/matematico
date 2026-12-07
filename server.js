'use strict';
// Matematico – třídní hra pro učitele (plátno) a studenty (mobily).
// Spuštění:  node server.js      (Node.js 18 nebo novější, žádné další balíčky)

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { scoreGrid } = require('./scoring');

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 120;
const TEACHER_KEY = (process.env.TEACHER_KEY || crypto.randomBytes(4).toString('hex')).trim();
// Na Renderu se veřejná adresa doplní sama (RENDER_EXTERNAL_URL).
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, 'public');
const NUMBERS = 25;

// ---------------------------------------------------------------- stav hry
const players = new Map(); // id -> player
const game = {
  round: 0,
  phase: 'lobby', // lobby | playing | finished
  deck: [],
  drawn: [],
  participants: new Set(),
  top: [],
};

function newId() { return crypto.randomBytes(6).toString('hex'); }

function shuffledDeck() {
  const deck = [];
  for (let n = 1; n <= 13; n++) for (let k = 0; k < 4; k++) deck.push(n);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function filled(p) { return p.grid.reduce((s, v) => s + (v === null ? 0 : 1), 0); }
function hasPlacedCurrent(p) { return filled(p) >= game.drawn.length; }
function participantList() { return [...game.participants].map(id => players.get(id)).filter(Boolean); }

function placedCount() {
  if (game.phase !== 'playing' || game.drawn.length === 0) return 0;
  return participantList().filter(hasPlacedCurrent).length;
}
function allPlaced() {
  const list = participantList();
  return game.phase === 'playing' && game.drawn.length > 0 && list.length > 0 && list.every(hasPlacedCurrent);
}

/** Hráčům, kteří nestihli umístit aktuální číslo, ho dosadí do první volné buňky. */
function autoPlaceMissing() {
  const n = game.drawn[game.drawn.length - 1];
  for (const p of participantList()) {
    if (!hasPlacedCurrent(p)) {
      const idx = p.grid.indexOf(null);
      if (idx >= 0) { p.grid[idx] = n; p.lastCell = idx; p.autoPlaced++; }
    }
  }
}

function startRound() {
  game.round++;
  game.phase = 'playing';
  game.deck = shuffledDeck();
  game.drawn = [];
  game.top = [];
  game.participants = new Set();
  for (const p of players.values()) {
    resetPlayerBoard(p);
    if (p.ready) game.participants.add(p.id);
  }
  drawNext();
}

function resetPlayerBoard(p) {
  p.grid = Array(NUMBERS).fill(null);
  p.lastCell = null;
  p.score = null;
  p.items = [];
  p.rank = null;
  p.autoPlaced = 0;
}

function drawNext() {
  if (game.drawn.length > 0) autoPlaceMissing();
  game.drawn.push(game.deck[game.drawn.length]);
}

function finishRound() {
  if (game.drawn.length > 0) autoPlaceMissing();
  game.phase = 'finished';
  const list = participantList();
  for (const p of list) {
    const s = scoreGrid(p.grid);
    p.score = s.total;
    p.items = s.items;
  }
  list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'cs'));
  let rank = 0, prev = null;
  list.forEach((p, i) => {
    if (p.score !== prev) { rank = i + 1; prev = p.score; }
    p.rank = rank;
  });
  game.top = list.filter(p => p.rank <= 3).map(p => ({ name: p.name, score: p.score, rank: p.rank }));
  // Hráči, kteří chtějí hrát dál, potvrdí účast tlačítkem „Hrát další kolo“.
  for (const p of players.values()) p.ready = false;
}

function backToLobby() {
  game.phase = 'lobby';
  game.drawn = [];
  game.deck = [];
  game.top = [];
  game.participants = new Set();
  for (const p of players.values()) resetPlayerBoard(p);
}

// ---------------------------------------------------------------- stav pro klienty
function publicState() {
  return {
    round: game.round,
    phase: game.phase,
    drawn: game.drawn,
    current: game.drawn.length ? game.drawn[game.drawn.length - 1] : null,
    drawnCount: game.drawn.length,
    total: NUMBERS,
    participants: game.participants.size,
    placed: placedCount(),
    allPlaced: allPlaced(),
    players: players.size,
    ready: [...players.values()].filter(p => p.ready).length,
    top: game.top,
  };
}

function teacherState() {
  const list = [...players.values()].map(p => ({
    id: p.id,
    name: p.name,
    ready: p.ready,
    participant: game.participants.has(p.id),
    placed: game.phase === 'playing' && game.participants.has(p.id) ? hasPlacedCurrent(p) : null,
    online: p.streams.size > 0,
    score: p.score,
  }));
  return { ...publicState(), role: 'teacher', list, joinUrls: joinUrls(), maxPlayers: MAX_PLAYERS };
}

function playerState(p) {
  const participant = game.participants.has(p.id);
  return {
    ...publicState(),
    role: 'player',
    me: {
      name: p.name,
      ready: p.ready,
      participant,
      grid: p.grid,
      lastCell: p.lastCell,
      placedCurrent: participant && game.phase === 'playing' ? hasPlacedCurrent(p) : null,
      score: p.score,
      items: p.items,
      rank: p.rank,
      autoPlaced: p.autoPlaced,
    },
  };
}

// ---------------------------------------------------------------- SSE
const teacherStreams = new Set();

function sseOpen(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
}
function sseSend(res, data, event) {
  res.write((event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(data)}\n\n`);
}

let broadcastTimer = null;
function broadcast() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const t = teacherState();
    for (const res of teacherStreams) sseSend(res, t);
    for (const p of players.values()) {
      if (p.streams.size === 0) continue;
      const s = playerState(p);
      for (const res of p.streams) sseSend(res, s);
    }
  }, 80);
}

setInterval(() => {
  for (const res of teacherStreams) res.write(': ping\n\n');
  for (const p of players.values()) for (const res of p.streams) res.write(': ping\n\n');
}, 20000);

// ---------------------------------------------------------------- pomocné HTTP
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 4096) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nenalezeno'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
    }
  }
  // Typické adresy školních sítí dopředu.
  const score = ip => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  out.sort((a, b) => score(a.address) - score(b.address));
  return out;
}

function joinUrls() {
  if (PUBLIC_URL) return [{ label: 'veřejná adresa', url: PUBLIC_URL + '/' }];
  return lanAddresses().map(a => ({
    label: a.name,
    url: `http://${a.address}${PORT === 80 ? '' : ':' + PORT}/`,
  }));
}

function isTeacher(req, url) {
  const key = req.headers['x-teacher-key'] || url.searchParams.get('klic');
  return typeof key === 'string' && key.length === TEACHER_KEY.length &&
    crypto.timingSafeEqual(Buffer.from(key), Buffer.from(TEACHER_KEY));
}

function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function findPlayer(body) {
  const p = players.get(String(body.id || ''));
  if (!p || p.secret !== body.secret) return null;
  return p;
}

// ---------------------------------------------------------------- API
async function handleApi(req, res, url) {
  const route = url.pathname;

  // ----- studenti
  if (route === '/api/join') {
    const body = await readJson(req);
    const name = cleanName(body.name);
    if (name.length < 2) return sendJson(res, 400, { error: 'Přezdívka musí mít aspoň 2 znaky.' });
    if (players.size >= MAX_PLAYERS) return sendJson(res, 409, { error: `Hra je plná (${MAX_PLAYERS} hráčů).` });
    const lower = name.toLocaleLowerCase('cs');
    for (const p of players.values()) {
      if (p.name.toLocaleLowerCase('cs') === lower) return sendJson(res, 409, { error: 'Tuto přezdívku už někdo má. Zvol jinou.' });
    }
    const p = { id: newId(), secret: newId() + newId(), name, ready: true, streams: new Set() };
    resetPlayerBoard(p);
    players.set(p.id, p);
    broadcast();
    return sendJson(res, 200, { id: p.id, secret: p.secret, name: p.name });
  }

  if (route === '/api/place') {
    const body = await readJson(req);
    const p = findPlayer(body);
    if (!p) return sendJson(res, 401, { error: 'Neznámý hráč.' });
    if (game.phase !== 'playing' || !game.participants.has(p.id)) return sendJson(res, 409, { error: 'Teď nelze hrát.' });
    const cell = Number(body.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= NUMBERS) return sendJson(res, 400, { error: 'Špatná buňka.' });
    if (hasPlacedCurrent(p)) return sendJson(res, 409, { error: 'Číslo už máš umístěné.' });
    if (p.grid[cell] !== null) return sendJson(res, 409, { error: 'Buňka je obsazená.' });
    p.grid[cell] = game.drawn[game.drawn.length - 1];
    p.lastCell = cell;
    maybeAutoFinish();
    broadcast();
    return sendJson(res, 200, { ok: true });
  }

  if (route === '/api/undo') {
    const body = await readJson(req);
    const p = findPlayer(body);
    if (!p) return sendJson(res, 401, { error: 'Neznámý hráč.' });
    if (game.phase !== 'playing' || !game.participants.has(p.id)) return sendJson(res, 409, { error: 'Teď nelze hrát.' });
    if (!hasPlacedCurrent(p) || p.lastCell === null || filled(p) !== game.drawn.length) {
      return sendJson(res, 409, { error: 'Není co vrátit.' });
    }
    p.grid[p.lastCell] = null;
    p.lastCell = null;
    broadcast();
    return sendJson(res, 200, { ok: true });
  }

  if (route === '/api/ready') {
    const body = await readJson(req);
    const p = findPlayer(body);
    if (!p) return sendJson(res, 401, { error: 'Neznámý hráč.' });
    p.ready = body.ready !== false;
    broadcast();
    return sendJson(res, 200, { ok: true });
  }

  if (route === '/api/leave') {
    const body = await readJson(req);
    const p = findPlayer(body);
    if (p) removePlayer(p, null);
    return sendJson(res, 200, { ok: true });
  }

  // ----- učitel
  if (route.startsWith('/api/teacher/')) {
    if (!isTeacher(req, url)) return sendJson(res, 403, { error: 'Chybí klíč učitele.' });
    const body = await readJson(req);
    const action = route.slice('/api/teacher/'.length);

    if (action === 'start') {
      if (game.phase === 'playing') return sendJson(res, 409, { error: 'Kolo už běží.' });
      const ready = [...players.values()].filter(p => p.ready).length;
      if (ready === 0) return sendJson(res, 409, { error: 'Zatím není připojen žádný hráč, který chce hrát.' });
      startRound();
    } else if (action === 'draw') {
      if (game.phase !== 'playing') return sendJson(res, 409, { error: 'Kolo neběží.' });
      if (game.drawn.length >= NUMBERS) return sendJson(res, 409, { error: 'Všech 25 čísel už bylo vylosováno.' });
      if (!allPlaced() && !body.force) return sendJson(res, 409, { error: 'Ještě nemají všichni umístěno.' });
      drawNext();
    } else if (action === 'finish') {
      if (game.phase !== 'playing') return sendJson(res, 409, { error: 'Kolo neběží.' });
      if (game.drawn.length < NUMBERS) return sendJson(res, 409, { error: 'Ještě nebyla vylosována všechna čísla.' });
      finishRound();
    } else if (action === 'lobby') {
      backToLobby();
    } else if (action === 'kick') {
      const p = players.get(String(body.id || ''));
      if (p) removePlayer(p, 'kicked');
    } else if (action === 'reset') {
      for (const p of [...players.values()]) removePlayer(p, 'kicked');
      game.round = 0;
      backToLobby();
    } else {
      return sendJson(res, 404, { error: 'Neznámá akce.' });
    }
    broadcast();
    return sendJson(res, 200, { ok: true });
  }

  sendJson(res, 404, { error: 'Nenalezeno.' });
}

function removePlayer(p, event) {
  players.delete(p.id);
  game.participants.delete(p.id);
  for (const res of p.streams) {
    if (event) sseSend(res, {}, event);
    res.end();
  }
  p.streams.clear();
  maybeAutoFinish();
  broadcast();
}

/** Po umístění 25. čísla všemi hráči se kolo vyhodnotí samo. */
function maybeAutoFinish() {
  if (game.phase === 'playing' && game.drawn.length === NUMBERS && allPlaced()) finishRound();
}

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/ping') { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); return; }
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Použij POST.' });
      return await handleApi(req, res, url);
    }

    if (url.pathname === '/events/teacher') {
      if (!isTeacher(req, url)) { res.writeHead(403); res.end(); return; }
      sseOpen(res);
      teacherStreams.add(res);
      sseSend(res, teacherState());
      req.on('close', () => teacherStreams.delete(res));
      return;
    }

    if (url.pathname === '/events/player') {
      const p = findPlayer({ id: url.searchParams.get('id'), secret: url.searchParams.get('secret') });
      sseOpen(res);
      if (!p) { sseSend(res, {}, 'unknown'); res.end(); return; }
      p.streams.add(res);
      sseSend(res, playerState(p));
      broadcast(); // učitel uvidí, že je hráč online
      req.on('close', () => { p.streams.delete(res); broadcast(); });
      return;
    }

    if (url.pathname === '/' || url.pathname === '/index.html') return serveStatic(res, 'student.html');
    if (url.pathname === '/ucitel' || url.pathname === '/ucitel/') return serveStatic(res, 'teacher.html');
    if (/^\/[a-z0-9_-]+\.(js|css|svg|png|ico|webmanifest)$/i.test(url.pathname)) return serveStatic(res, url.pathname.slice(1));
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Nenalezeno');
  } catch (err) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Chybný požadavek.' });
    else res.end();
  }
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, () => {
  const teacherUrl = `${PUBLIC_URL || "http://localhost:" + PORT}/ucitel?klic=${TEACHER_KEY}`;
  console.log('');
  console.log('  MATEMATICO běží.');
  console.log('');
  console.log('  Plátno učitele:  ' + teacherUrl);
  console.log('  (tuto adresu nikomu nedávej – obsahuje klíč učitele)');
  console.log('');
  const urls = joinUrls();
  if (urls.length) {
    console.log('  Adresa pro studenty (zobrazí se i jako QR kód):');
    for (const u of urls) console.log(`    ${u.url}   [${u.label}]`);
  } else {
    console.log('  Nenašel jsem síťovou adresu – je počítač připojen k síti?');
  }
  console.log('');
  console.log('  Ukončení: Ctrl+C');
  console.log('');
  if (!process.env.NO_OPEN && !PUBLIC_URL) openBrowser(teacherUrl);
});

function openBrowser(u) {
  const { exec } = require('child_process');
  const cmd = process.platform === 'win32' ? `start "" "${u}"`
    : process.platform === 'darwin' ? `open "${u}"`
    : `xdg-open "${u}"`;
  exec(cmd, () => {});
}
