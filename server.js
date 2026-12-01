// Thương Hải Khởi Hàng (商海起航) - máy chủ trò chơi nhiều người chơi. Không cần cài thêm gói nào.
// Chạy:  node server.js   (mặc định cổng 3000; đặt HOST_PASSWORD để khóa quyền quản trò)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const PORT = process.env.PORT || 3000;
const HOST_PASSWORD = process.env.HOST_PASSWORD || '';
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'));
const ROUNDS = DATA.rounds, Q = DATA.questions;
const BET_MS = 7000, MAX_PLAYERS = 300;
const AVATARS = ['🐼', '🐯', '🦊', '🐲', '🦁', '🐸', '🐧', '🦄', '🐙', '🦉', '🐳', '🦋'];
// Cấp độ công ty theo điểm trung bình của các thành viên (万元)
const LEVELS = [
  { min: 0, name: 'Khởi nghiệp', zh: '初创企业', icon: '🏪' },
  { min: 150, name: 'Công ty nhỏ', zh: '小型公司', icon: '🏢' },
  { min: 320, name: 'Doanh nghiệp lớn', zh: '大型企业', icon: '🏬' },
  { min: 520, name: 'Tập đoàn', zh: '集团', icon: '🏙️' }
];
const PRE_CARDS = ['double', 'shield', 'rush', 'lucky'];
const rooms = new Map();

const rnd = n => crypto.randomInt(n);
const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s,.;:!?'"()\[\]{}，。？！、；：“”‘’（）【】《》·…—\-_]/g, '');
function seeded(seed) { // mulberry32
  let a = parseInt(crypto.createHash('md5').update(seed).digest('hex').slice(0, 8), 16);
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function perm(p, qi, n, tag) { // thứ tự xáo riêng cho từng người chơi -> chống nhìn bài bạn bên cạnh
  const key = qi + ':' + n + ':' + (tag || '');
  if (!p.perm[key]) {
    const r = seeded(p.token + ':' + key), a = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    p.perm[key] = a;
  }
  return p.perm[key];
}
const clip = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const itemsOf = q => q.type === 'mc' ? q.options : q.type === 'order' ? q.items : q.type === 'words' ? q.tokens : q.type === 'match' ? q.pairs : null;
const roundQs = ri => Q.map((q, i) => i).filter(i => Q[i].round === ri);
const needFor = ri => Math.ceil(roundQs(ri).length * 0.6);

function freshState(p) {
  Object.assign(p, { score: 0, correct: 0, streak: 0, combo: 0, time: 0, rok: [0, 0, 0], badges: [], ans: {}, perm: {}, hints: {}, res: null, rank: 0,
    cards: { double: 1, shield: 1, rush: 1, lucky: 1, hint: 1 }, cardNow: null, blur: 0, blurNow: false });
}
function newRoom() {
  let pin; do { pin = String(100000 + rnd(900000)); } while (rooms.has(pin));
  const r = { pin, hostKey: crypto.randomBytes(16).toString('hex'), phase: 'lobby', ri: -1, qi: -1, players: new Map(), clients: new Set(),
    start: 0, deadline: 0, timer: null, dist: null, fastest: null, bonusNames: [], last: Date.now(), pushT: null, cc: null, lv: new Map(), ups: [] };
  rooms.set(pin, r); return r;
}
const ranked = r => [...r.players.values()].sort((a, b) => b.score - a.score || b.correct - a.correct || a.time - b.time);

function lvIdx(avg) { let k = 0; LEVELS.forEach((l, i) => { if (avg >= l.min) k = i; }); return k; }
function compRank(r) {
  if (r.cc) return r.cc;
  const comp = new Map();
  for (const p of ranked(r)) { const c = comp.get(p.company) || { name: p.company, sum: 0, n: 0, members: [] }; c.sum += p.score; c.n++; c.members.push({ name: p.name, emoji: p.emoji, score: p.score }); comp.set(p.company, c); }
  r.cc = [...comp.values()].map(c => {
    const avg = Math.round(c.sum / c.n * 10) / 10, li = lvIdx(avg), nx = LEVELS[li + 1];
    return { name: c.name, avg, sum: c.sum, n: c.n, members: c.members.slice(0, 8), lv: li, icon: LEVELS[li].icon, lvName: LEVELS[li].name, lvZh: LEVELS[li].zh,
      next: nx ? nx.min : null, from: LEVELS[li].min };
  }).sort((a, b) => b.avg - a.avg || b.sum - a.sum);
  return r.cc;
}
function updateLevels(r) { // phát hiện công ty lên cấp
  r.cc = null; r.ups = [];
  for (const c of compRank(r)) { const old = r.lv.has(c.name) ? r.lv.get(c.name) : 0; if (c.lv > old) r.ups.push({ name: c.name, icon: c.icon, lvName: c.lvName, lvZh: c.lvZh }); r.lv.set(c.name, Math.max(old, c.lv)); }
}

function setTimer(r, ms, fn) { clearTimeout(r.timer); r.timer = setTimeout(fn, ms); }
function advance(r) {
  r.last = Date.now();
  if (r.phase === 'lobby') { if (!r.players.size) return; r.ri = 0; r.phase = 'intro'; }
  else if (r.phase === 'intro') startQuestion(r, roundQs(r.ri)[0]);
  else if (r.phase === 'bet') openQuestion(r);
  else if (r.phase === 'question') closeQuestion(r);
  else if (r.phase === 'reveal') {
    const list = roundQs(r.ri), pos = list.indexOf(r.qi);
    if (pos < list.length - 1) startQuestion(r, list[pos + 1]);
    else endRound(r);
  } else if (r.phase === 'roundend') {
    if (r.ri < ROUNDS.length - 1) { r.ri++; r.phase = 'intro'; r.ups = []; } else r.phase = 'final';
  }
  push(r);
}
function startQuestion(r, qi) {
  r.qi = qi; r.dist = null; r.fastest = null; r.ups = [];
  for (const p of r.players.values()) { p.cardNow = null; p.blurNow = false; }
  const anyPre = [...r.players.values()].some(p => PRE_CARDS.some(c => p.cards[c] > 0));
  if (Q[qi].round >= 1 && anyPre) { r.phase = 'bet'; r.start = Date.now(); r.deadline = r.start + BET_MS; setTimer(r, BET_MS, () => { openQuestion(r); push(r); }); }
  else openQuestion(r);
}
function openQuestion(r) {
  const q = Q[r.qi]; r.phase = 'question'; r.start = Date.now(); r.deadline = r.start + q.time * 1000;
  setTimer(r, q.time * 1000 + 600, () => { closeQuestion(r); push(r); });
}
function evaluate(q, qi, p, ans) {
  const pmOf = n => perm(p, qi, n);
  if (q.type === 'mc') { const pm = pmOf(q.options.length), i = parseInt(ans, 10); return Number.isInteger(i) && i >= 0 && i < pm.length && pm[i] === q.answer; }
  if (q.type === 'order') {
    const pm = pmOf(q.items.length);
    if (!Array.isArray(ans) || ans.length !== q.items.length) return false;
    return ans.map(i => pm[parseInt(i, 10)]).every((v, k) => v === q.answer[k]);
  }
  if (q.type === 'words') {
    const pm = pmOf(q.tokens.length);
    if (!Array.isArray(ans) || ans.length !== q.tokens.length || new Set(ans.map(Number)).size !== ans.length) return false;
    const s = norm(ans.map(i => q.tokens[pm[parseInt(i, 10)]]).join(''));
    return q.answers.some(a => norm(a) === s);
  }
  if (q.type === 'match') {
    const pm = pmOf(q.pairs.length);
    if (!Array.isArray(ans) || ans.length !== q.pairs.length) return false;
    return ans.every((d, k) => pm[parseInt(d, 10)] === k);
  }
  if (q.type === 'fill') return Array.isArray(ans) && q.blanks.every((acc, k) => acc.some(a => { const x = norm(ans[k]); return x === norm(a) || x === norm(a) + '的'; }));
  if (q.type === 'translate') { const x = norm(ans); return q.accept.some(a => x.includes(norm(a))); }
  return false;
}
function makeHint(q, qi, p) {
  if (q.type === 'mc') { const pm = perm(p, qi, q.options.length), wrong = pm.map((o, i) => i).filter(i => pm[i] !== q.answer); return { elim: wrong[rnd(wrong.length)], text: 'Đã loại bỏ một đáp án sai!' }; }
  if (q.type === 'fill') return { text: 'Gợi ý: ' + q.blanks.map(b => Array.from(b[0])[0] + '…').join('   ') + ' (chữ đầu tiên của đáp án)' };
  if (q.type === 'translate') return { text: q.hint || ('Từ khóa gợi ý: ' + q.accept[0].slice(0, 3) + '…') };
  if (q.type === 'order') return { text: 'Bước đầu tiên là: ' + q.items[q.answer[0]] };
  if (q.type === 'words') { const a = norm(q.answers[0]), t = q.tokens.find(t => a.startsWith(norm(t))); return { text: 'Câu bắt đầu bằng: ' + t }; }
  if (q.type === 'match') return { text: 'Gợi ý: ' + q.pairs[0][0] + '  ↔  ' + q.pairs[0][1] };
  return { text: '' };
}
function closeQuestion(r) {
  if (r.phase !== 'question') return;
  clearTimeout(r.timer);
  const q = Q[r.qi], rd = ROUNDS[q.round], total = q.time * 1000;
  const eff = a => a.ms * (a.rush ? 0.5 : 1);
  const recs = [...r.players.values()].map(p => ({ p, a: p.ans[r.qi] })).filter(x => x.a && x.a.correct);
  const fast = recs.length ? recs.reduce((m, x) => eff(x.a) < eff(m.a) ? x : m) : null;
  r.dist = {};
  for (const p of r.players.values()) {
    const a = p.ans[r.qi], card = p.cardNow, hinted = !!p.hints[r.qi]; let delta = 0; const bonus = [];
    if (a) { const key = q.type === 'mc' ? String(perm(p, r.qi, q.options.length)[a.raw]) : (a.correct ? 'ok' : 'no'); r.dist[key] = (r.dist[key] || 0) + 1; }
    if (a && a.correct) {
      p.streak++; p.correct++; p.time += a.ms; p.rok[q.round]++;
      delta = rd.base;
      const clean = !p.blurNow && !hinted;
      if (clean) { const s = Math.max(0, Math.round(rd.speed * (1 - eff(a) / total))); if (s) { delta += s; bonus.push('⚡ tốc độ +' + s); } }
      if (clean && eff(a) <= total * 0.4) { p.combo++; if (p.combo >= 2) { const c = Math.min(p.combo, 5) * 2; delta += c; bonus.push('💥 combo x' + p.combo + ' +' + c); } } else p.combo = 0;
      if (p.streak >= 3) { delta += 5; bonus.push('🔥 chuỗi ' + p.streak + ' +5'); }
      if (q.round === 1 && fast && fast.p === p) { delta += 5; bonus.push('⚡ nhanh nhất +5'); }
      if (card === 'double') { delta *= 2; bonus.push('★ 双倍卡 ×2'); }
      if (card === 'lucky') { const l = [10, 10, 15, 15, 20, 25, 30][rnd(7)]; delta += l; bonus.push('🎁 幸运卡 +' + l); }
      if (card === 'rush') bonus.push('⚡ 抢答卡 ưu tiên');
      if (card === 'shield') bonus.push('🛡 保护卡 (chưa cần dùng)');
    } else {
      p.time += total; p.combo = 0;
      let pen = a ? rd.penalty : 0;
      if (card === 'double') pen = 10;
      if (card === 'shield') { if (pen) bonus.push('🛡 保护卡 miễn trừ −' + pen); else bonus.push('🛡 保护卡 giữ chuỗi'); pen = 0; } else p.streak = 0;
      if (card === 'lucky') { delta += 5; bonus.push('🎁 幸运卡 an ủi +5'); }
      if (pen) { delta -= pen; bonus.push(card === 'double' ? '★ 双倍卡 sai −10' : 'sai −' + pen); }
    }
    if (card) p.cards[card] = 0;
    const before = p.score; p.score = Math.max(0, p.score + delta); delta = p.score - before;
    p.res = { ok: !!(a && a.correct), answered: !!a, delta, bonus, card };
  }
  r.fastest = fast ? fast.p.id : null;
  ranked(r).forEach((p, i) => p.rank = i + 1);
  updateLevels(r);
  r.phase = 'reveal';
}
function endRound(r) {
  r.phase = 'roundend'; r.bonusNames = [];
  const need = needFor(r.ri);
  for (const p of r.players.values()) if (p.rok[r.ri] >= need) { p.score += 10; p.badges.push(r.ri); r.bonusNames.push(p.name); }
  ranked(r).forEach((p, i) => p.rank = i + 1);
  updateLevels(r);
}

// ---------- trạng thái gửi cho từng người ----------
function correctText(q) {
  if (q.type === 'mc') return q.options[q.answer];
  if (q.type === 'order') return q.answer.map((i, k) => (k + 1) + '. ' + q.items[i]).join('\n');
  if (q.type === 'fill') return q.blanks.map((b, i) => (q.blanks.length > 1 ? '①②③'[i] + ' ' : '') + b[0]).join('   ');
  if (q.type === 'words') return q.explain.split(' (')[0].replace(/^Trật tự:.*$/, q.answers[0]).trim() || q.answers[0];
  if (q.type === 'match') return q.pairs.map(p => p[0] + '  ↔  ' + p[1]).join('\n');
  return q.display || q.accept[0];
}
function board(r) {
  const rk = ranked(r), comps = compRank(r);
  return {
    top: rk.slice(0, 10).map((p, i) => ({ rank: i + 1, name: p.name, company: p.company, emoji: p.emoji, score: p.score, badges: p.badges.length })),
    companies: comps.slice(0, 8)
  };
}
function view(r, who) { // who = {role:'host'} | {role:'player', p}
  const q = Q[r.qi], base = { pin: r.pin, phase: r.phase, now: Date.now(), n: r.players.size, rounds: ROUNDS.length, total: Q.length, levels: LEVELS.map(l => ({ min: l.min, name: l.name, icon: l.icon })) };
  if (r.ri >= 0) base.round = { i: r.ri, ...ROUNDS[r.ri], qs: roundQs(r.ri).length, need: needFor(r.ri) };
  base.journey = ROUNDS.map((rd, i) => ({ zh: rd.zh, name: rd.name, badge: rd.badge, state: (r.phase === 'final' || i < r.ri || (i === r.ri && r.phase === 'roundend')) ? 'done' : i === r.ri ? 'cur' : 'todo' }));
  if (r.qi >= 0 && ['bet', 'question', 'reveal'].includes(r.phase)) {
    base.qNo = roundQs(q.round).indexOf(r.qi) + 1; base.qType = q.type; base.deadline = r.deadline; base.time = q.time;
    base.answered = [...r.players.values()].filter(p => p.ans[r.qi]).length;
    if (r.phase !== 'bet') {
      base.q = q.q;
      const host = who.role === 'host', p = who.p;
      if (q.options) base.options = host ? q.options : perm(p, r.qi, q.options.length).map(i => q.options[i]);
      if (q.items) base.items = host ? q.items : perm(p, r.qi, q.items.length).map(i => q.items[i]);
      if (q.tokens) base.items = host ? q.tokens : perm(p, r.qi, q.tokens.length).map(i => q.tokens[i]);
      if (q.pairs) { base.lefts = q.pairs.map(x => x[0]); base.rights = host ? q.pairs.map(x => x[1]) : perm(p, r.qi, q.pairs.length).map(i => q.pairs[i][1]); }
      if (q.type === 'fill') base.blanks = q.blanks.length;
    } else base.q = null;
    if (r.phase === 'reveal') {
      base.correct = correctText(q); base.explain = q.explain; base.fastest = r.fastest;
      if (q.type === 'mc') {
        const pm = who.role === 'player' ? perm(who.p, r.qi, q.options.length) : [...q.options.keys()];
        base.dist = pm.map(i => (r.dist || {})[String(i)] || 0); base.correctIdx = pm.indexOf(q.answer);
      } else base.dist = { ok: (r.dist || {}).ok || 0, no: (r.dist || {}).no || 0 };
      base.board = board(r); base.ups = r.ups;
    }
  }
  if (r.phase === 'roundend' || r.phase === 'final') { base.board = board(r); base.bonusNames = r.bonusNames; base.ups = r.ups; }
  if (who.role === 'host') {
    base.players = ranked(r).map(p => ({ id: p.id, name: p.name, company: p.company, emoji: p.emoji, score: p.score, on: p.conn > 0, blur: p.blur, card: p.cardNow, answered: !!p.ans[r.qi] }));
  } else {
    const p = who.p, comps = compRank(r), ci = comps.findIndex(c => c.name === p.company), c = comps[ci] || {};
    base.me = { name: p.name, company: p.company, emoji: p.emoji, score: p.score, rank: ranked(r).indexOf(p) + 1, cards: p.cards, cardNow: p.cardNow, streak: p.streak, combo: p.combo,
      badges: p.badges, answered: !!p.ans[r.qi], hint: p.hints[r.qi] || null,
      comp: { rank: ci + 1, of: comps.length, avg: c.avg, lv: c.lv, icon: c.icon, lvName: c.lvName, lvZh: c.lvZh, next: c.next, from: c.from, n: c.n },
      levelUp: r.ups.find(u => u.name === p.company) || null };
    if (r.phase === 'reveal') base.me.res = p.res;
    if (r.phase === 'final') { base.me.correct = p.correct; base.me.compRank = ci + 1; base.me.compTotal = comps.length; }
  }
  return base;
}
function push(r, delay) {
  if (delay) { if (r.pushT) return; r.pushT = setTimeout(() => { r.pushT = null; push(r); }, delay); return; }
  for (const c of r.clients) {
    try {
      const who = c.role === 'host' ? { role: 'host' } : { role: 'player', p: c.p };
      c.res.write('event: state\ndata: ' + JSON.stringify(view(r, who)) + '\n\n');
    } catch (e) { r.clients.delete(c); }
  }
}

// ---------- HTTP ----------
function body(req) {
  return new Promise(res => { let s = ''; req.on('data', d => { s += d; if (s.length > 20000) req.destroy(); }); req.on('end', () => { try { res(JSON.parse(s || '{}')); } catch (e) { res({}); } }); });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const getPlayer = (r, token) => [...r.players.values()].find(p => p.token === token);

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/host' || u.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }
    if (u.pathname === '/api/info') return send(res, 200, { needPassword: !!HOST_PASSWORD, avatars: AVATARS, ips: Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address), port: PORT });
    if (u.pathname === '/api/stream') {
      const r = rooms.get(u.searchParams.get('pin')); if (!r) return send(res, 404, { error: 'Không tìm thấy phòng' });
      const c = { res, role: u.searchParams.get('role') === 'host' ? 'host' : 'player' };
      if (c.role === 'host') { if (u.searchParams.get('key') !== r.hostKey) return send(res, 403, { error: 'Sai khóa quản trò' }); }
      else { c.p = getPlayer(r, u.searchParams.get('token')); if (!c.p) return send(res, 403, { error: 'Bạn đã bị mời ra khỏi phòng hoặc phiên không hợp lệ' }); c.p.conn++; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n'); r.clients.add(c);
      const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch (e) {} }, 15000);
      req.on('close', () => { clearInterval(ka); r.clients.delete(c); if (c.p) { c.p.conn--; push(r, 400); } });
      res.write('event: state\ndata: ' + JSON.stringify(view(r, c.role === 'host' ? { role: 'host' } : { role: 'player', p: c.p })) + '\n\n');
      if (c.p) push(r, 300);
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/export') {
      const r = rooms.get(u.searchParams.get('pin'));
      if (!r || u.searchParams.get('key') !== r.hostKey) { res.writeHead(403); return res.end('forbidden'); }
      const rows = [['Hạng', 'Tên', 'Công ty', 'Cấp độ công ty', 'Điểm (万元)', 'Số câu đúng', 'Lần rời tab', 'Huy hiệu']];
      const lvOf = Object.fromEntries(compRank(r).map(c => [c.name, c.lvName]));
      ranked(r).forEach((p, i) => rows.push([i + 1, p.name, p.company, lvOf[p.company] || '', p.score, p.correct, p.blur, p.badges.map(b => ROUNDS[b].badge.zh).join(' + ')]));
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="thuong-hai-khoi-hang.csv"' });
      return res.end('﻿' + rows.map(x => x.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n'));
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    const b = await body(req);
    if (u.pathname === '/api/create') {
      if (HOST_PASSWORD && b.password !== HOST_PASSWORD) return send(res, 403, { error: 'Sai mật khẩu quản trò' });
      if (rooms.size > 200) return send(res, 503, { error: 'Máy chủ đang quá tải' });
      const r = newRoom(); return send(res, 200, { pin: r.pin, key: r.hostKey });
    }
    const r = rooms.get(String(b.pin || '')); if (!r) return send(res, 404, { error: 'Không tìm thấy phòng. Kiểm tra lại mã PIN.' });
    r.last = Date.now();
    if (u.pathname === '/api/join') {
      const name = clip(b.name, 20), company = clip(b.company, 24) || name;
      if (name.length < 2) return send(res, 400, { error: 'Tên cần ít nhất 2 ký tự' });
      if (r.players.size >= MAX_PLAYERS) return send(res, 400, { error: 'Phòng đã đầy' });
      if ([...r.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) return send(res, 400, { error: 'Tên này đã có người dùng, hãy chọn tên khác' });
      const id = crypto.randomBytes(4).toString('hex');
      const p = { id, token: crypto.randomBytes(16).toString('hex'), name, company, emoji: AVATARS.includes(b.avatar) ? b.avatar : AVATARS[rnd(AVATARS.length)], conn: 0 };
      freshState(p); r.players.set(id, p); r.cc = null; push(r, 200);
      return send(res, 200, { token: p.token });
    }
    if (u.pathname === '/api/host') {
      if (b.key !== r.hostKey) return send(res, 403, { error: 'Sai khóa quản trò' });
      if (b.action === 'next') advance(r);
      else if (b.action === 'kick') { const p = r.players.get(b.id); if (p) { r.players.delete(b.id); r.cc = null; for (const c of [...r.clients]) if (c.p === p) { try { c.res.end(); } catch (e) {} r.clients.delete(c); } push(r); } }
      else if (b.action === 'reset') { clearTimeout(r.timer); r.phase = 'lobby'; r.ri = -1; r.qi = -1; r.bonusNames = []; r.ups = []; r.lv = new Map(); r.cc = null;
        for (const p of r.players.values()) freshState(p); push(r); }
      return send(res, 200, { ok: true });
    }
    const p = getPlayer(r, b.token); if (!p) return send(res, 403, { error: 'Phiên không hợp lệ' });
    if (u.pathname === '/api/answer') {
      if (r.phase !== 'question') return send(res, 409, { error: 'Chưa mở câu hỏi' });
      const now = Date.now(); if (now > r.deadline + 400) return send(res, 409, { error: 'Hết giờ' });
      if (p.ans[r.qi]) return send(res, 409, { error: 'Bạn đã trả lời câu này rồi' });
      const q = Q[r.qi]; let raw = b.ans;
      if (typeof raw === 'string') raw = raw.slice(0, 300); if (Array.isArray(raw)) raw = raw.slice(0, 12).map(x => typeof x === 'string' ? x.slice(0, 100) : x);
      p.ans[r.qi] = { raw: q.type === 'mc' ? parseInt(raw, 10) : raw, ms: Math.min(now - r.start, q.time * 1000), correct: evaluate(q, r.qi, p, raw), rush: p.cardNow === 'rush' };
      if ([...r.players.values()].every(x => x.ans[r.qi])) { clearTimeout(r.timer); setTimer(r, 900, () => { closeQuestion(r); push(r); }); }
      push(r, 300); return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/card') {
      if (r.phase !== 'bet') return send(res, 409, { error: 'Chỉ được chọn thẻ trong giai đoạn đặt cược' });
      if (b.card === null || b.card === '' || b.card === undefined) { p.cardNow = null; push(r, 200); return send(res, 200, { ok: true }); }
      if (!PRE_CARDS.includes(b.card)) return send(res, 400, { error: 'Thẻ không hợp lệ' });
      if (!p.cards[b.card]) return send(res, 409, { error: 'Bạn đã dùng thẻ này rồi' });
      p.cardNow = b.card; push(r, 200); return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/hint') {
      if (r.phase !== 'question') return send(res, 409, { error: 'Chỉ dùng được khi đang trả lời' });
      if (p.ans[r.qi]) return send(res, 409, { error: 'Bạn đã trả lời rồi' });
      if (p.hints[r.qi] || !p.cards.hint) return send(res, 409, { error: 'Bạn đã dùng thẻ gợi ý rồi' });
      p.cards.hint = 0; p.hints[r.qi] = makeHint(Q[r.qi], r.qi, p); push(r, 100); return send(res, 200, { ok: true });
    }
    if (u.pathname === '/api/blur') { if (r.phase === 'question' && !p.ans[r.qi]) { p.blur++; p.blurNow = true; push(r, 500); } return send(res, 200, { ok: true }); }
    send(res, 404, { error: 'not found' });
  } catch (e) { console.error(e); try { send(res, 500, { error: 'Lỗi máy chủ' }); } catch (_) {} }
});
setInterval(() => { for (const [k, r] of rooms) if (Date.now() - r.last > 6 * 3600e3) { clearTimeout(r.timer); rooms.delete(k); } }, 600e3);
server.listen(PORT, () => {
  console.log('Trò chơi đang chạy: http://localhost:' + PORT + '  (quản trò mở /host)');
  Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).forEach(i => console.log('Cùng WiFi, sinh viên vào: http://' + i.address + ':' + PORT));
});
