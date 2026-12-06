/* 친구·설정 (☰ → 친구 / 설정)
   - 내 친구 코드: 처음 열 때 만들어 이 휴대폰에 저장해요 (id = 친구 코드, key = 나만 아는 비밀 값)
   - 친구 목록은 이 휴대폰에 저장하고, 친구가 있을 때만 30초마다 서버(/api/ping)와 접속 상태·위치를 주고받아요
   - 위치는 ①내가 위치를 허용했고 ②설정에서 "친구에게 내 위치 보이기"가 켜져 있고 ③서로 친구로 추가했을 때만 보여요 */
import { CHARS, getChar, thumb, byId } from './chars.js';

const LS = { me: 'gilchi.me', fr: 'gilchi.friends', set: 'gilchi.set' };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 헷갈리는 0·O·1·I 빼기
const rnd = (n, a) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => a[b % a.length]).join('');

export function me() {
  let m = read(LS.me, null);
  if (!m?.id || !m?.key) { m = { id: rnd(8, ABC), key: rnd(32, '0123456789abcdef') }; write(LS.me, m); }
  return m;
}
export const getSet = () => ({ share: true, fx: true, name: '', ...read(LS.set, {}) });
const setSet = (k, v) => { write(LS.set, { ...read(LS.set, {}), [k]: v }); };
const friends = () => read(LS.fr, []);
const fmtCode = c => c.slice(0, 4) + '-' + c.slice(4);
const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');

/* ---------- 서버와 주고받기 ---------- */
const live = new Map();   // 친구 id → { on, name, ch, mutual, lat, lng, exists }
let server = 'unknown';   // 'ok' | 'down' | 'unknown'
let timer = 0, busy = false;
async function ping(off = false) {
  const fr = friends();
  if (!fr.length) { if (!off) { live.clear(); paintAll(); } return; }
  const m = me(), S = getSet(), c = getChar();
  const fix = typeof gps !== 'undefined' && gps && Date.now() - gpsT < 120000 ? gps : null;   // 실제 GPS 위치만 (미리 걷기·둘러보기 제외)
  const body = { id: m.id, key: m.key, name: S.name || '', ch: c.id, share: !!S.share, friends: fr.map(f => f.id), off };
  if (fix && S.share) { body.lng = +fix[0].toFixed(5); body.lat = +fix[1].toFixed(5); }
  if (off) { navigator.sendBeacon?.('/api/ping', JSON.stringify(body)); return; }
  if (busy) return; busy = true;
  try {
    const r = await fetch('/api/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    live.clear(); for (const f of j.friends || []) live.set(f.id, f);
    server = 'ok';
  } catch (e) { server = 'down'; live.clear(); }
  finally { busy = false; }
  paintAll();
}
export function start() {
  if (timer) return;
  ping();
  timer = setInterval(() => { if (!document.hidden) ping(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) ping(true); else ping(); });
  addEventListener('pagehide', () => ping(true));
  addEventListener('charchange', () => ping());
}

/* ---------- 지도에 친구 표시 (2D 지도와 3D 미니맵은 같은 지도라서 함께 보여요) ---------- */
const marks = new Map();
function paintMap() {
  css();
  const shown = new Set();
  const list = [];
  for (const f of friends()) {
    const L = live.get(f.id);
    if (!L?.on || L.lat == null) continue;
    shown.add(f.id);
    const name = f.alias || L.name || fmtCode(f.id), ll = [L.lng, L.lat];
    list.push({ id: f.id, name, ll, ch: L.ch });
    if (typeof big === 'undefined' || typeof maplibregl === 'undefined') continue;
    let mk = marks.get(f.id);
    if (!mk) {
      const el = document.createElement('div'); el.className = 'frMark';
      mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll).addTo(big); marks.set(f.id, mk);
    }
    mk.getElement().innerHTML = `<img src="${thumb(byId(L.ch).id)}" alt=""><b>${esc(name)}</b>`;
    mk.setLngLat(ll);
  }
  for (const [id, mk] of marks) if (!shown.has(id)) { mk.remove(); marks.delete(id); }
  window.friendsLive = list; window.friendsV = (window.friendsV || 0) + 1;   // 3D 화면이 읽어 가요
}
function paintAll() {
  paintMap();
  const n = friends().filter(f => live.get(f.id)?.on).length;
  const b = document.getElementById('mFrOn'); if (b) { b.textContent = n; b.classList.toggle('show', n > 0); }
  if (sheet?.kind === 'friends') renderFriends();
}

/* ---------- 화면: 아래에서 올라오는 판 ---------- */
const CSS = `
#sh { position: fixed; inset: 0; z-index: 40; background: rgba(15,18,30,.35); display: flex; align-items: flex-end; justify-content: center; font-family: system-ui, 'Malgun Gothic', sans-serif; }
#sh .bx { width: 100%; max-width: 520px; max-height: 82vh; display: flex; flex-direction: column; background: #fff; border-radius: 20px 20px 0 0; box-shadow: 0 -6px 30px rgba(0,0,0,.25); padding-bottom: var(--sb, 0px); animation: shUp .22s ease-out; }
@keyframes shUp { from { transform: translateY(40px); opacity: 0; } }
#sh .hd { display: flex; align-items: center; padding: 16px 18px 8px; }
#sh .hd b { font-size: 19px; color: #202124; }
#sh .hd button { margin-left: auto; width: 36px; height: 36px; border: 0; border-radius: 50%; background: #f1f3f4; font-size: 20px; color: #5f6368; cursor: pointer; }
#sh .bd { overflow-y: auto; padding: 4px 18px 18px; }
#sh .code { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 14px; background: linear-gradient(135deg, #f3efff, #e9f3ff); margin-bottom: 12px; }
#sh .code small { display: block; font-size: 12px; color: #6b6f80; }
#sh .code strong { font: 800 20px/1.2 ui-monospace, Consolas, monospace; letter-spacing: 2px; color: #3b2a8a; }
#sh .code button, #sh .btn { margin-left: auto; height: 36px; padding: 0 14px; border: 0; border-radius: 18px; background: #7b5bc4; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; }
#sh .legend { display: flex; gap: 14px; align-items: center; font-size: 13px; color: #5f6368; margin: 4px 2px 8px; }
#sh .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; vertical-align: middle; margin-right: 5px; box-shadow: 0 0 0 2px #fff; }
#sh .dot.on { background: #22b455; } #sh .dot.off { background: #e5484d; }
#sh .row { display: flex; align-items: center; gap: 12px; padding: 10px 2px; border-top: 1px solid #f1f3f4; }
#sh .av { position: relative; width: 46px; height: 46px; flex: none; border-radius: 50%; background: radial-gradient(circle at 50% 40%, #efeaff, #d9d2f5); }
#sh .av img { width: 100%; height: 100%; object-fit: contain; }
#sh .av .dot { position: absolute; right: 0; bottom: 1px; width: 13px; height: 13px; margin: 0; }
#sh .nm { flex: 1; min-width: 0; }
#sh .nm b { display: block; font-size: 15px; color: #202124; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#sh .nm small { font-size: 12px; color: #6b6f80; }
#sh .ic { width: 36px; height: 36px; border: 0; border-radius: 50%; background: #f1f3f4; color: #3c4043; cursor: pointer; font-size: 16px; }
#sh .ic:disabled { opacity: .35; }
#sh .del { background: #fdecec; color: #c62828; }
#sh .ask { display: flex; gap: 6px; } #sh .ask button { height: 32px; padding: 0 12px; border: 0; border-radius: 16px; font-weight: 700; cursor: pointer; }
#sh .empty { text-align: center; color: #6b6f80; font-size: 14px; padding: 18px 0 8px; line-height: 1.6; }
#sh .add { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; padding: 12px; border-radius: 14px; background: #f8f9fa; }
#sh input[type=text] { height: 42px; padding: 0 12px; border: 1px solid #dadce0; border-radius: 10px; font-size: 15px; }
#sh .note { font-size: 12px; color: #80868b; margin-top: 10px; line-height: 1.5; }
#sh .warn { font-size: 12px; color: #b26a00; background: #fff6e5; border-radius: 10px; padding: 8px 10px; margin: 0 0 10px; line-height: 1.5; }
#sh .opt { display: flex; align-items: center; gap: 12px; padding: 14px 2px; border-top: 1px solid #f1f3f4; }
#sh .opt:first-child { border-top: 0; }
#sh .opt div { flex: 1; } #sh .opt b { display: block; font-size: 15px; color: #202124; } #sh .opt small { font-size: 12px; color: #6b6f80; }
#sh .sw { position: relative; width: 48px; height: 28px; flex: none; border-radius: 14px; background: #c4c7cc; border: 0; cursor: pointer; transition: background .2s; }
#sh .sw::after { content: ''; position: absolute; left: 3px; top: 3px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: left .2s; }
#sh .sw.on { background: #7b5bc4; } #sh .sw.on::after { left: 23px; }
.frMark { display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.frMark img { width: 40px; height: 40px; border-radius: 50%; background: #fff; border: 3px solid #22b455; box-shadow: 0 2px 6px rgba(0,0,0,.3); object-fit: contain; }
.frMark b { margin-top: 2px; padding: 1px 7px; border-radius: 9px; background: #22b455; color: #fff; font: 700 11px system-ui, 'Malgun Gothic', sans-serif; white-space: nowrap; }`;
let sheet = null;
function css() { if (!document.getElementById('shCss')) { const s = document.createElement('style'); s.id = 'shCss'; s.textContent = CSS; document.head.append(s); } }
function openSheet(kind, title) {
  closeSheet(); css();
  const el = document.createElement('div'); el.id = 'sh';
  el.innerHTML = `<div class="bx"><div class="hd"><b>${title}</b><button title="닫기">×</button></div><div class="bd"></div></div>`;
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('.hd button')) closeSheet(); });
  document.body.append(el);
  sheet = { kind, el, bd: el.querySelector('.bd'), ask: null, adding: false };
  return sheet;
}
export function closeSheet() { sheet?.el.remove(); sheet = null; }
const toastMsg = m => window.toast?.(m);

/* ---------- 친구 목록 ---------- */
export function openFriends() {
  me(); openSheet('friends', '친구');
  sheet.bd.addEventListener('click', onFriendClick);
  sheet.bd.addEventListener('submit', onAdd);
  renderFriends();
  start(); ping();
}
function distTxt(L) {
  if (L.lat == null || typeof gps === 'undefined' || !gps) return '';
  const d = dist(gps, [L.lng, L.lat]);
  return d < 1000 ? ` · ${Math.round(d / 10) * 10}m` : ` · ${(d / 1000).toFixed(1)}km`;
}
function renderFriends() {
  if (!sheet) return;
  const m = me(), fr = friends();
  const rows = fr.map(f => {
    const L = live.get(f.id) || {}, on = !!L.on;
    const name = f.alias || L.name || fmtCode(f.id);
    const sub = server !== 'ok' ? '상태를 알 수 없어요'
      : L.exists === false ? '없는 친구 코드예요'
      : !on ? '접속 안 함'
      : !L.mutual ? '접속 중 · 상대도 나를 추가하면 위치가 보여요'
      : L.lat == null ? '접속 중 · 위치 안 보임' : '접속 중' + distTxt(L);
    const del = sheet.ask === f.id
      ? `<div class="ask"><button data-yes="${f.id}" style="background:#e5484d;color:#fff">삭제</button><button data-no="1" style="background:#f1f3f4">취소</button></div>`
      : `<button class="ic" data-go="${f.id}" title="지도에서 보기" ${L.lat == null || !on ? 'disabled' : ''}>📍</button><button class="ic del" data-del="${f.id}" title="삭제">🗑</button>`;
    return `<div class="row"><div class="av"><img src="${thumb(byId(L.ch).id)}" alt=""><i class="dot ${on ? 'on' : 'off'}"></i></div>
      <div class="nm"><b>${esc(name)}</b><small>${esc(sub)}</small></div>${del}</div>`;
  }).join('');
  sheet.bd.innerHTML = `
    <div class="code"><div><small>내 친구 코드</small><strong>${fmtCode(m.id)}</strong></div><button data-copy="1">복사</button></div>
    ${server === 'down' ? '<div class="warn">친구 서버에 연결하지 못했어요. 접속 상태와 위치는 서버가 준비되면 보여요.</div>' : ''}
    <div class="legend"><span><i class="dot on"></i>접속 중</span><span><i class="dot off"></i>접속 안 함</span></div>
    ${rows || '<div class="empty">아직 친구가 없어요.<br>친구의 코드를 받아 추가해 보세요.</div>'}
    ${sheet.adding ? `<form class="add"><input type="text" name="code" placeholder="친구 코드 (예: ABCD-2345)" maxlength="12" autocomplete="off" required>
      <input type="text" name="alias" placeholder="부를 이름 (선택)" maxlength="16" autocomplete="off">
      <div style="display:flex;gap:8px"><button type="button" class="btn" data-cancel="1" style="background:#f1f3f4;color:#3c4043;margin:0">취소</button><button class="btn" style="flex:1;margin:0">추가</button></div></form>`
      : '<button class="btn" data-addopen="1" style="width:100%;height:46px;margin-top:12px;border-radius:12px;font-size:15px">+ 친구 추가</button>'}
    <div class="note">서로 친구로 추가해야 위치가 보여요. 내 위치는 설정에서 끌 수 있어요.</div>`;
  if (sheet.adding) sheet.bd.querySelector('input[name=code]')?.focus();
}
function onFriendClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.copy) { const c = fmtCode(me().id); navigator.clipboard?.writeText(c).then(() => toastMsg('친구 코드를 복사했어요: ' + c), () => toastMsg('친구 코드: ' + c)); return; }
  if (d.addopen) { sheet.adding = true; renderFriends(); return; }
  if (d.cancel) { sheet.adding = false; renderFriends(); return; }
  if (d.del) { sheet.ask = d.del; renderFriends(); return; }
  if (d.no) { sheet.ask = null; renderFriends(); return; }
  if (d.yes) { removeFriend(d.yes); sheet.ask = null; renderFriends(); return; }
  if (d.go) {
    const L = live.get(d.go); if (!L || L.lat == null) return;
    closeSheet();
    if (typeof mode !== 'undefined' && mode === '3d') { toastMsg('작은 지도에 친구가 보여요'); return; }
    big.flyTo({ center: [L.lng, L.lat], zoom: Math.max(big.getZoom(), 16), duration: 900 });
  }
}
function onAdd(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const r = addFriend(f.get('code'), f.get('alias'));
  if (r !== true) return toastMsg(r);
  sheet.adding = false; renderFriends(); toastMsg('친구를 추가했어요');
}
/** 친구 추가 (나중에 QR·링크·근처 친구 등 다른 방법을 붙여도 이 함수만 부르면 돼요). 성공하면 true, 아니면 이유 */
export function addFriend(code, alias = '') {
  const id = cleanCode(code);
  if (!/^[A-Z0-9]{8}$/.test(id)) return '친구 코드는 8글자예요';
  if (id === me().id) return '내 코드는 추가할 수 없어요';
  const fr = friends();
  if (fr.some(f => f.id === id)) return '이미 친구예요';
  if (fr.length >= 100) return '친구는 100명까지 추가할 수 있어요';
  fr.push({ id, alias: String(alias || '').trim().slice(0, 16), t: Date.now() }); write(LS.fr, fr);
  start(); ping();
  return true;
}
export function removeFriend(id) {
  write(LS.fr, friends().filter(f => f.id !== id)); live.delete(id); paintAll(); ping();
  toastMsg('친구를 삭제했어요');
}

/* ---------- 설정 ---------- */
export function openSettings() {
  me(); openSheet('settings', '설정');
  const S = getSet(), c = getChar();
  sheet.bd.innerHTML = `
    <div class="opt"><div><b>내 이름</b><small>친구 목록에 보이는 이름</small></div><input type="text" id="setName" maxlength="12" placeholder="이름" value="${esc(S.name)}" style="width:130px"></div>
    <div class="opt"><div><b>친구에게 내 위치 보이기</b><small>서로 친구인 사람에게만, 접속 중일 때만 보여요</small></div><button class="sw ${S.share ? 'on' : ''}" data-k="share"></button></div>
    <div class="opt"><div><b>비·눈 내리는 효과</b><small>3D 화면에서 날씨에 맞춰 비·눈을 그려요</small></div><button class="sw ${S.fx ? 'on' : ''}" data-k="fx"></button></div>
    <div class="opt"><div><b>내 캐릭터</b><small>${esc(c.name)}</small></div><button class="btn" data-char="1">바꾸기</button></div>
    <div class="opt"><div><b>내 친구 코드</b><small>${fmtCode(me().id)}</small></div><button class="btn" data-fr="1">친구</button></div>`;
  sheet.bd.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) {
      const k = b.dataset.k, v = !getSet()[k]; setSet(k, v); b.classList.toggle('on', v);
      if (k === 'fx') window.startFx?.();
      if (k === 'share') { ping(); toastMsg(v ? '친구에게 내 위치를 보여 줘요' : '이제 친구에게 내 위치가 안 보여요'); }
    }
    if (b.dataset.char) { closeSheet(); import('./charpick.js').then(m => m.openPicker()); }
    if (b.dataset.fr) openFriends();
  });
  const nm = sheet.bd.querySelector('#setName');
  nm.addEventListener('change', () => { setSet('name', nm.value.trim().slice(0, 12)); ping(); toastMsg('이름을 저장했어요'); });
}
