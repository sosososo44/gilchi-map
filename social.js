/* 친구·설정 (☰ → 친구 / 설정)
   - 내 친구 코드: 처음 열 때 만들어 이 휴대폰에 저장해요 (id = 친구 코드, key = 나만 아는 비밀 값)
   - 친구 목록은 이 휴대폰에 저장하고, 친구가 있을 때만 30초마다 서버(/api/ping)와 접속 상태·위치를 주고받아요
   - 위치는 ①내가 위치를 허용했고 ②설정에서 "친구에게 내 위치 보이기"가 켜져 있고 ③서로 친구로 추가했을 때만 보여요
   - 친구 추가 3가지: ①초대 링크(카톡 등으로 보내기) ②QR(만나서 카메라로 찍기) ③친구 코드 입력
     · 링크·QR에는 내 초대 값(iv)이 들어 있어서, 친구가 그걸로 추가하면 내 휴대폰이 바로 수락해요
     · 코드로 추가하면 상대에게 "친구 요청"이 가고, 상대가 수락해야 친구가 돼요 */
import { CHARS, getChar, thumb, byId } from './chars.js';

const LS = { me: 'gilchi.me', fr: 'gilchi.friends', set: 'gilchi.set', block: 'gilchi.block', shared: 'gilchi.shared' };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 헷갈리는 0·O·1·I 빼기
const rnd = (n, a) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => a[b % a.length]).join('');

export function me() {
  let m = read(LS.me, null);
  if (!m?.id || !m?.key) { m = { id: rnd(8, ABC), key: rnd(32, '0123456789abcdef') }; write(LS.me, m); }
  // 초대 링크용 값: 하루마다 새로 만들어요 (옛 링크·QR이 퍼져도 하루가 지나면 자동 수락이 안 되고, 내가 직접 수락해야 해요)
  if (!m.iv || !(Date.now() - (m.ivt || 0) < 864e5)) { m.iv = rnd(8, ABC); m.ivt = Date.now(); write(LS.me, m); }
  return m;
}
export const getSet = () => { const s = { share: false, fx: true, name: '', ...read(LS.set, {}) }; if (!s.shareOk) s.share = false; return s; };   // 위치 공유는 동의하고 켠 사람만 (처음엔 꺼짐, 예전에 켰어도 동의 전이면 꺼짐)
const setSet = (k, v) => { write(LS.set, { ...read(LS.set, {}), [k]: v }); };
const friends = () => read(LS.fr, []);
const fmtCode = c => c.slice(0, 4) + '-' + c.slice(4);
const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
// 사칭하기 쉬운 이름은 쓰지 않아요 (서버도 같은 규칙으로 지워요)
const FAKE = /카카오|kakao|고객\s*센터|관리자|운영자|운영팀|경찰|검찰|법원|은행|국세청|길칮|공식|admin|support|official/i;
const safeName = s => { const n = String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, 12); return FAKE.test(n) ? '' : n; };
function newInvite() { const m = me(); m.iv = rnd(8, ABC); m.ivt = Date.now(); write(LS.me, m); qrSvg = ''; qrFor = ''; }
/* 사람 확인 (Cloudflare Turnstile): 서버가 원할 때만, 대부분은 아무것도 누르지 않아도 지나가요 */
function humanCheck(site) {
  return new Promise((ok, no) => {
    const go = () => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:60';
      document.body.append(box);
      const done = f => v => { clearTimeout(tm); try { window.turnstile.remove(w); } catch { } box.remove(); f(v); };
      const tm = setTimeout(done(no), 60000);
      const w = window.turnstile.render(box, { sitekey: site, appearance: 'interaction-only', callback: done(ok), 'error-callback': done(no), language: 'ko' });
    };
    if (window.turnstile) return go();
    const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = go; s.onerror = () => no(new Error('turnstile')); document.head.append(s);
  });
}
/* 내 위치를 지금 받는 친구 알림 (위치정보법: 위치를 남에게 줄 때마다 알려 줘야 해요) */
let seeMe = [];
function gotSeeMe(list) {
  const fr = friends(), nm = id => { const f = fr.find(x => x.id === id), L = live.get(id); return f?.alias || L?.name || f?.hint || fmtCode(id); };
  const fresh = list.filter(id => !seeMe.includes(id));
  seeMe = list;
  if (fresh.length) toastMsg(`📍 ${fresh.map(nm).join(', ')}님에게 지금 내 위치가 보이고 있어요 (끄기: ☰ → 설정)`);
  window.seeMeNames = list.map(nm);
}

/* ---------- 서버와 주고받기 ---------- */
const live = new Map();   // 친구 id → { on, name, ch, mutual, lat, lng, exists }
let reqs = [];            // 받은 친구 요청 [{ id, name, ch }]
const seenReq = new Set();
let server = 'unknown';   // 'ok' | 'down' | 'unknown'
let timer = 0, busy = false;
async function ping(off = false) {
  const fr = friends();
  const m = me(), S = getSet(), c = getChar();
  const fix = typeof gps !== 'undefined' && gps && Date.now() - gpsT < 120000 ? gps : null;   // 실제 GPS 위치만 (미리 걷기·둘러보기 제외)
  const body = { id: m.id, key: m.key, name: S.name || '', ch: c.id, share: !!S.share, friends: fr.map(f => f.id), off,
    iv: m.iv, fi: Object.fromEntries(fr.filter(f => f.inv).map(f => [f.id, f.inv])) };
  if (fix && S.share) { body.lng = +fix[0].toFixed(5); body.lat = +fix[1].toFixed(5); }
  if (!wantsServer()) body.light = true;   // 친구 없고 코드도 준 적 없으면 서버에 저장하지 않고 받은 요청만 봐요
  if (off) { if (!body.light) navigator.sendBeacon?.('/api/ping', JSON.stringify(body)); return; }
  if (busy) return; busy = true;
  try {
    const post = () => fetch('/api/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let r = await post();
    if (r.status === 403) {   // 새 코드를 만들 때 사람 확인 (서버에 Turnstile 키가 있을 때만)
      const e = await r.clone().json().catch(() => ({}));
      if (e.error === 'need-human' && e.site) { body.ts = await humanCheck(e.site); r = await post(); }
    }
    if (r.status === 429) { const e = await r.json().catch(() => ({})); if (e.error === 'full') toastMsg('오늘은 새 친구 코드가 너무 많이 만들어졌어요. 내일 다시 해 주세요'); throw new Error(429); }
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    live.clear(); for (const f of j.friends || []) live.set(f.id, f);
    server = 'ok';
    gotReqs(j.req || []);
    gotSeeMe(j.seeMe || []);
  } catch (e) { server = 'down'; live.clear(); }
  finally { busy = false; }
  paintAll();
}
function gotReqs(list) {
  const block = read(LS.block, []), mine = new Set(friends().map(f => f.id));
  reqs = [];
  for (const q of list) {
    if (mine.has(q.id) || block.includes(q.id)) continue;
    if (q.auto) {   // 내 초대 링크·QR로 들어온 친구: 바로 수락
      addFriend(q.id, '', '', true, q.name);
      newInvite();   // 초대 링크는 한 사람만 바로 친구가 돼요 → 같은 링크를 받은 다른 사람은 내가 수락해야 해요
      toastMsg(`${q.name || fmtCode(q.id)}님이 초대 링크로 친구가 됐어요. 모르는 사람이면 ☰ → 친구에서 삭제하세요`);
      continue;
    }
    reqs.push(q); if (!timer) setTimeout(start, 0);
    if (!seenReq.has(q.id)) { seenReq.add(q.id); toastMsg(`${q.name || fmtCode(q.id)}님이 친구 요청을 보냈어요 (☰ → 친구)`); }
  }
}
/** 친구가 있거나, 내 코드·링크·QR을 남에게 준 적이 있으면 서버와 주고받기 시작 */
export const wantsServer = () => friends().length > 0 || !!read(LS.shared, false);
const markShared = () => { if (!read(LS.shared, false)) write(LS.shared, true); start(); };
/** 앱을 열 때: 친구가 있거나 코드를 준 적 있으면 계속 주고받고, 아니면 받은 요청만 한 번 확인 (다시 앱으로 돌아올 때도) */
export function boot() {
  if (wantsServer()) return start();
  me(); ping();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !timer) ping(); });
}
export function start() {
  if (timer) return;
  ping();
  const loop = () => { timer = setTimeout(() => { if (!document.hidden) ping(); loop(); }, getSet().share && typeof gps !== 'undefined' && gps ? 30000 : 60000); };   // 위치를 보낼 땐 30초, 아니면 60초마다
  loop();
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
    const name = f.alias || L.name || f.hint || fmtCode(f.id), ll = [L.lng, L.lat];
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
  const q = document.getElementById('mFrReq'); if (q) { q.textContent = reqs.length; q.classList.toggle('show', reqs.length > 0); }
  document.getElementById('bMenu')?.classList.toggle('req', reqs.length > 0);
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
#sh .ways { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
#sh .ways button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 4px 10px; border: 1px solid #e3e6ea; border-radius: 14px; background: #fff; color: #202124; font-size: 13px; font-weight: 700; cursor: pointer; }
#sh .ways button i { font-style: normal; font-size: 22px; line-height: 1; }
#sh .ways button.on { border-color: #43b0f2; background: #eef8ff; }
#sh .reqs { margin-bottom: 12px; padding: 4px 12px; border-radius: 14px; background: #fff7e8; }
#sh .reqs h4 { margin: 8px 0 2px; font-size: 13px; color: #9a5b00; }
#sh .reqs .row:first-of-type { border-top: 0; }
#sh .qr { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px; border-radius: 14px; background: #f8f9fa; margin-bottom: 12px; text-align: center; font-size: 13px; color: #5f6368; }
#sh .qr .img { width: 220px; height: 220px; padding: 10px; background: #fff; border-radius: 12px; box-shadow: 0 2px 10px rgba(0,0,0,.08); }
#sh .qr .img svg { width: 100%; height: 100%; display: block; }
#sh .inv { text-align: center; padding: 6px 0 4px; }
#sh .inv .av { width: 96px; height: 96px; margin: 0 auto 10px; }
#sh .inv p { font-size: 16px; color: #202124; line-height: 1.5; margin: 0 0 16px; }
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
  sheet = { kind, el, bd: el.querySelector('.bd'), ask: null, adding: false, qr: false };
  return sheet;
}
export function closeSheet() { sheet?.el.remove(); sheet = null; }
const toastMsg = m => window.toast?.(m);

/* ---------- 친구 목록 ---------- */
export function openFriends() {
  me(); openSheet('friends', '친구'); markShared();   // 친구 화면을 열면 내 코드를 받을 수 있게 서버에 올려요
  sheet.bd.addEventListener('click', onFriendClick);
  sheet.bd.addEventListener('submit', onAdd);
  renderFriends();
  ping();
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
    const name = f.alias || L.name || f.hint || fmtCode(f.id);
    const sub = server !== 'ok' ? '상태를 알 수 없어요'
      : L.exists === false ? '아직 없는 코드예요 · 상대가 앱에서 친구 화면을 열면 요청이 가요'
      : !L.mutual ? '요청 보냄 · 상대가 수락하면 친구가 돼요'
      : !on ? '접속 안 함'
      : L.lat == null ? '접속 중 · 위치 안 보임' : '접속 중' + distTxt(L) + (seeMe.includes(f.id) ? ' · 내 위치도 보는 중' : '');
    const del = sheet.ask === f.id
      ? `<div class="ask"><button data-yes="${f.id}" style="background:#e5484d;color:#fff">삭제</button><button data-no="1" style="background:#f1f3f4">취소</button></div>`
      : `<button class="ic" data-go="${f.id}" title="지도에서 보기" ${L.lat == null || !on ? 'disabled' : ''}>📍</button><button class="ic del" data-del="${f.id}" title="삭제">🗑</button>`;
    return `<div class="row"><div class="av"><img src="${thumb(byId(L.ch).id)}" alt=""><i class="dot ${on ? 'on' : 'off'}"></i></div>
      <div class="nm"><b>${esc(name)}</b><small>${esc(sub)}</small></div>${del}</div>`;
  }).join('');
  const keep = sheet.adding && sheet.bd.querySelector('form.add') ? [...new FormData(sheet.bd.querySelector('form.add'))] : null;   // 30초마다 새로 그려도 입력한 글자는 남기기
  const foc = document.activeElement?.name;
  const rq = reqs.map(q => `<div class="row"><div class="av"><img src="${thumb(byId(q.ch).id)}" alt=""></div>
      <div class="nm"><b>${esc(q.name || fmtCode(q.id))}</b><small>${esc(fmtCode(q.id))}</small></div>
      <div class="ask"><button data-acc="${q.id}" style="background:#22b455;color:#fff">수락</button><button data-rej="${q.id}" style="background:#f1f3f4">거절</button></div></div>`).join('');
  sheet.bd.innerHTML = `
    <div class="code"><div><small>내 친구 코드</small><strong>${fmtCode(m.id)}</strong></div><button data-copy="1">복사</button></div>
    <div class="ways"><button data-link="1"><i>🔗</i>초대 링크</button><button data-qr="1" class="${sheet.qr ? 'on' : ''}"><i>▦</i>QR 보여주기</button><button data-addopen="1" class="${sheet.adding ? 'on' : ''}"><i>⌨</i>코드 입력</button></div>
    ${sheet.qr ? `<div class="qr"><div class="img">${qrSvg || '<div style="padding-top:90px">만드는 중…</div>'}</div>친구가 휴대폰 카메라로 비추면 바로 친구가 돼요${getSet().name ? '' : '<br><small>설정에서 내 이름을 정하면 친구에게 이름이 보여요</small>'}</div>` : ''}
    ${sheet.adding ? `<form class="add"><input type="text" name="code" placeholder="친구 코드 (예: ABCD-2345)" maxlength="12" autocomplete="off" required>
      <input type="text" name="alias" placeholder="부를 이름 (선택)" maxlength="16" autocomplete="off">
      <div style="display:flex;gap:8px"><button type="button" class="btn" data-cancel="1" style="background:#f1f3f4;color:#3c4043;margin:0">취소</button><button class="btn" style="flex:1;margin:0">요청 보내기</button></div></form>` : ''}
    ${rq ? `<div class="reqs"><h4>받은 친구 요청</h4>${rq}<div class="note" style="margin:4px 0 8px">이름은 보낸 사람이 마음대로 정할 수 있어요. 모르는 사람이면 거절하세요.</div></div>` : ''}
    ${server === 'down' ? '<div class="warn">친구 서버에 연결하지 못했어요. 접속 상태와 위치는 서버가 준비되면 보여요.</div>' : ''}
    <div class="legend"><span><i class="dot on"></i>접속 중</span><span><i class="dot off"></i>접속 안 함</span></div>
    ${rows || '<div class="empty">아직 친구가 없어요.<br>초대 링크를 보내거나 QR을 보여 주세요.</div>'}
    <div class="note">초대 링크·QR은 처음 들어온 한 사람만 바로 친구가 되고(그다음 사람은 내가 수락해야 해요), 하루가 지나면 자동 수락이 꺼져요. 코드로 추가하면 상대가 수락해야 해요. 내 위치는 서로 친구이고 둘 다 위치 공유를 켰을 때만 보여요.</div>`;
  if (keep) { const f = sheet.bd.querySelector('form.add'); for (const [k, v] of keep) if (f?.[k]) f[k].value = v; if (foc && f?.[foc]) f[foc].focus(); }
  if (sheet.adding && !sheet.typed) { sheet.typed = true; sheet.bd.querySelector('input[name=code]')?.focus(); }
}
function onFriendClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.copy) { const c = fmtCode(me().id); markShared(); navigator.clipboard?.writeText(c).then(() => toastMsg('친구 코드를 복사했어요: ' + c), () => toastMsg('친구 코드: ' + c)); return; }
  if (d.link) { shareInvite(); return; }
  if (d.qr) { sheet.qr = !sheet.qr; sheet.adding = false; if (sheet.qr) { markShared(); makeQr(); } renderFriends(); return; }
  if (d.addopen) { sheet.adding = !sheet.adding; sheet.qr = false; sheet.typed = false; renderFriends(); return; }
  if (d.cancel) { sheet.adding = false; renderFriends(); return; }
  if (d.acc) { const q = reqs.find(x => x.id === d.acc); addFriend(d.acc, '', '', false, q?.name || ''); reqs = reqs.filter(x => x.id !== d.acc); paintAll(); toastMsg('친구가 됐어요!'); return; }
  if (d.rej) { write(LS.block, [...read(LS.block, []), d.rej].slice(-200)); reqs = reqs.filter(x => x.id !== d.rej); paintAll(); toastMsg('요청을 거절했어요'); return; }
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
  sheet.adding = false; renderFriends(); toastMsg('친구 요청을 보냈어요. 상대가 수락하면 친구가 돼요');
}

/* ---------- 초대 링크·QR ---------- */
export function inviteUrl() {
  const m = me(), n = getSet().name;
  return `${location.origin}/clean3d?f=${m.id}&i=${m.iv}${n ? '&n=' + encodeURIComponent(n) : ''}`;
}
async function shareInvite() {
  markShared();
  const url = inviteUrl(), n = getSet().name;
  const text = `${n ? n + '님이' : '친구가'} 길칮에서 친구 초대를 보냈어요! 링크를 눌러 친구가 되어 주세요`;
  try { if (navigator.share) { await navigator.share({ title: '길칮 친구 초대', text, url }); return; } }
  catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + '\n' + url); toastMsg('초대 링크를 복사했어요. 카톡에 붙여 넣어 보내 주세요'); }
  catch { prompt('이 링크를 복사해서 보내 주세요', url); }
}
let qrSvg = '', qrFor = '';
function loadQrLib() {
  if (window.qrcode) return Promise.resolve();
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js'; s.integrity = 'sha384-lQXOAyZwHXE55JFyrOMB7nY2Wv+m5ZWNtJcHrd1rceRQXAYNLak8ukN5TjBTcIwz'; s.crossOrigin = 'anonymous';   // integrity: 받은 파일이 바뀌었으면(변조) 실행 안 해요
    s.onload = ok; s.onerror = no; document.head.append(s); });
}
async function makeQr() {
  const url = inviteUrl(); if (qrFor === url && qrSvg) return;
  try {
    await loadQrLib();
    const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    qrSvg = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); qrFor = url;
  } catch { qrSvg = '<div style="padding-top:80px">QR을 못 만들었어요.<br>인터넷 연결을 확인해 주세요</div>'; }
  if (sheet?.kind === 'friends') renderFriends();
}
/** 초대 링크로 들어왔을 때 (clean3d?f=코드&i=초대값&n=이름) */
export function handleInvite(p) {
  const id = cleanCode(p.get('f') || ''), inv = cleanCode(p.get('i') || ''), name = safeName(p.get('n'));   // 링크에 든 이름은 아무나 바꿀 수 있어서 사칭 이름은 빼요
  if (!/^[A-Z0-9]{8}$/.test(id)) return;
  if (id === me().id) { toastMsg('내 초대 링크예요. 친구에게 보내 주세요'); return; }
  const fr = friends(), had = fr.find(f => f.id === id);
  if (had) { if (inv && had.inv !== inv) { had.inv = inv; write(LS.fr, fr); start(); ping(); } toastMsg(`${had.alias || name || fmtCode(id)}님과 이미 친구예요`); return; }
  openSheet('invite', '친구 초대');
  sheet.bd.innerHTML = `<div class="inv"><div class="av"><img src="${thumb(getChar().id)}" alt="" style="opacity:.9"></div>
    <p><b>${esc(name || fmtCode(id))}</b>님이<br>길칮 친구 초대를 보냈어요!<br><small style="color:#6b6f80">코드 ${fmtCode(id)} · 아는 사람인지 확인해 주세요</small></p>
    <button class="btn" data-yes="1" style="width:100%;height:48px;margin:0 0 8px;border-radius:12px;font-size:16px">친구 되기</button>
    <button class="btn" data-no="1" style="width:100%;height:42px;margin:0;border-radius:12px;background:#f1f3f4;color:#3c4043">나중에</button>
    <div class="note">친구가 되면 서로 접속 중인지 보이고, 둘 다 허락하면 지도에서 위치도 보여요.</div></div>`;
  sheet.bd.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.yes) {
      const r = addFriend(id, '', inv, false, name);
      closeSheet(); toastMsg(r === true ? `${name || fmtCode(id)}님과 친구가 됐어요!` : r);
    } else closeSheet();
  });
}
/** 친구 추가 (나중에 QR·링크·근처 친구 등 다른 방법을 붙여도 이 함수만 부르면 돼요). 성공하면 true, 아니면 이유 */
export function addFriend(code, alias = '', inv = '', quiet = false, hint = '') {
  const id = cleanCode(code);
  if (!/^[A-Z0-9]{8}$/.test(id)) return '친구 코드는 8글자예요';
  if (id === me().id) return '내 코드는 추가할 수 없어요';
  const fr = friends();
  if (fr.some(f => f.id === id)) return '이미 친구예요';
  if (fr.length >= 100) return '친구는 100명까지 추가할 수 있어요';
  const f = { id, alias: String(alias || '').trim().slice(0, 16), t: Date.now() };
  if (safeName(hint)) f.hint = safeName(hint);   // 상대가 정한 이름 (서로 친구가 되기 전에 보여 줄 이름)
  if (/^[A-Z0-9]{8}$/.test(inv)) f.inv = inv;
  fr.push(f); write(LS.fr, fr);
  start(); if (!quiet) ping(); else setTimeout(ping, 500);
  return true;
}
export function removeFriend(id) {
  write(LS.fr, friends().filter(f => f.id !== id)); live.delete(id); paintAll(); ping();
  toastMsg('친구를 삭제했어요');
}

/* ---------- 설정 ---------- */
export function openSettings() {
  me(); openSheet('settings', '설정');
  const S = getSet(), c = getChar(), who = (window.seeMeNames || []).join(', ');
  sheet.bd.innerHTML = `
    <div class="opt"><div><b>내 이름</b><small>친구 목록에 보이는 이름</small></div><input type="text" id="setName" maxlength="12" placeholder="이름" value="${esc(S.name)}" style="width:130px"></div>
    <div class="opt"><div><b>친구에게 내 위치 보이기</b><small>${S.share && who ? '지금 보는 친구: ' + esc(who) : '서로 친구이고 둘 다 켰을 때만, 접속 중일 때만 보여요'}</small></div><button class="sw ${S.share ? 'on' : ''}" data-k="share"></button></div>
    <div class="opt"><div><b>비·눈 내리는 효과</b><small>3D 화면에서 날씨에 맞춰 비·눈을 그려요</small></div><button class="sw ${S.fx ? 'on' : ''}" data-k="fx"></button></div>
    <div class="opt"><div><b>내 캐릭터</b><small>${esc(c.name)}</small></div><button class="btn" data-char="1">바꾸기</button></div>
    <div class="opt"><div><b>내 친구 코드</b><small>${fmtCode(me().id)}</small></div><button class="btn" data-fr="1">친구</button></div>
    <div class="opt"><div><b>개인정보 처리방침</b><small>무엇을 어디에 얼마나 남기는지</small></div><a class="btn" href="/privacy" target="_blank" style="text-decoration:none;line-height:36px">보기</a></div>
    <div class="opt" id="delRow"><div><b>내 정보 모두 지우기</b><small>서버의 내 코드·이름·친구 관계와 이 휴대폰의 친구·검색 기록·지도 저장을 지워요</small></div><button class="btn" data-del="1" style="background:#e5484d">지우기</button></div>`;
  sheet.bd.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) {
      const k = b.dataset.k, v = !getSet()[k];
      if (k === 'share' && v && !read(LS.set, {}).shareOk) { askShare(); return; }   // 처음 켤 땐 동의부터
      setSet(k, v); b.classList.toggle('on', v);
      if (k === 'fx') window.startFx?.();
      if (k === 'share') { ping(); toastMsg(v ? '친구에게 내 위치를 보여 줘요' : '이제 친구에게 내 위치가 안 보여요'); }
    }
    if (b.dataset.char) { closeSheet(); import('./charpick.js').then(m => m.openPicker()); }
    if (b.dataset.fr) openFriends();
    if (b.dataset.del) {
      sheet.bd.querySelector('#delRow').innerHTML = `<div><b>정말 지울까요?</b><small>친구 목록이 사라지고 되돌릴 수 없어요. 새 친구 코드가 만들어져요.</small></div>
        <div class="ask"><button data-delyes="1" style="background:#e5484d;color:#fff">지우기</button><button data-delno="1" style="background:#f1f3f4">취소</button></div>`;
    }
    if (b.dataset.delno) openSettings();
    if (b.dataset.delyes) wipeMe();
  });
  const nm = sheet.bd.querySelector('#setName');
  nm.addEventListener('change', () => {
    const v = nm.value.trim().slice(0, 12);
    if (v && !safeName(v)) { nm.value = S.name; return toastMsg('사칭으로 보일 수 있는 이름은 쓸 수 없어요'); }
    setSet('name', v); ping(); toastMsg('이름을 저장했어요');
  });
}
/* 위치 공유 동의 (위치정보법: 누구에게·무엇을·얼마나 주는지 알리고 따로 동의받아요, 만 14세 미만은 못 켜요) */
function askShare() {
  openSheet('consent', '내 위치를 친구에게 보여 줄까요?');
  sheet.bd.innerHTML = `
    <div class="opt"><div><b>누구에게</b><small>서로 친구로 추가한 사람 중, 그 사람도 위치 공유를 켜고 앱을 쓰고 있을 때만</small></div></div>
    <div class="opt"><div><b>무엇을</b><small>지금 내 위치 한 곳 (휴대폰 GPS, 약 1m 단위)</small></div></div>
    <div class="opt"><div><b>왜</b><small>친구와 서로 어디쯤 있는지 지도에서 보려고</small></div></div>
    <div class="opt"><div><b>얼마나 남기나요</b><small>서버에는 마지막 위치 하나만 있어요. 앱을 닫거나 공유를 끄면 바로, 신호가 10분 없으면 지워요. 누가 언제(날짜) 내 위치를 받았는지는 법에 따라 6개월 남겨요(위치는 안 남겨요).</small></div></div>
    <div class="opt"><div><b>알림</b><small>친구에게 내 위치가 보이기 시작하면 앱이 알려 줘요. 언제든 ☰ → 설정에서 끌 수 있어요.</small></div></div>
    <label class="opt" style="cursor:pointer"><input type="checkbox" id="ok14" style="width:22px;height:22px"><div><b>만 14세 이상이에요</b><small>만 14세 미만은 위치 공유를 쓸 수 없어요</small></div></label>
    <label class="opt" style="cursor:pointer"><input type="checkbox" id="okLoc" style="width:22px;height:22px"><div><b>위 내용에 동의해요</b><small><a href="/privacy#loc" target="_blank">위치기반서비스 이용약관·개인정보 처리방침</a></small></div></label>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" data-no="1" style="background:#f1f3f4;color:#3c4043;margin:0">안 할래요</button><button class="btn" data-yes="1" style="flex:1;margin:0;height:44px">동의하고 켜기</button></div>`;
  sheet.bd.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.no) return openSettings();
    if (b.dataset.yes) {
      if (!sheet.bd.querySelector('#ok14').checked) return toastMsg('만 14세 이상만 켤 수 있어요');
      if (!sheet.bd.querySelector('#okLoc').checked) return toastMsg('동의해야 켤 수 있어요');
      setSet('shareOk', { v: 1, t: Date.now() }); setSet('share', true); ping();
      toastMsg('친구에게 내 위치를 보여 줘요'); openSettings();
    }
  });
}
/* 내 정보 모두 지우기 */
async function wipeMe() {
  const m = read(LS.me, null);
  if (m?.id && m?.key) {
    try {
      const r = await fetch('/api/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.id, key: m.key, del: true }) });
      if (!r.ok && r.status !== 400) throw new Error(r.status);
    } catch { return toastMsg('서버에 연결하지 못했어요. 인터넷을 확인하고 다시 해 주세요'); }
  }
  clearTimeout(timer); timer = 0;
  try { for (const k of Object.keys(localStorage)) if (/^gilchi/i.test(k)) localStorage.removeItem(k); } catch { }
  try { for (const d of (await indexedDB.databases?.()) || []) if (d.name) indexedDB.deleteDatabase(d.name); } catch { }   // 지나간 동네 지도 저장(어디 다녔는지 알 수 있어서)도 지워요
  closeSheet(); toastMsg('내 정보를 모두 지웠어요');
  setTimeout(() => location.reload(), 1200);
}

/* ---------- 앱 설치 안내 (설치 창을 바로 띄울 수 없는 브라우저) ---------- */
export function openInstallHelp(ios) {
  openSheet('install', '휴대폰에 길칮 설치하기');
  const step = (n, t) => `<div class="opt"><div><b>${n}. ${t}</b></div></div>`;
  sheet.bd.innerHTML = (ios
    ? step(1, 'Safari 아래쪽의 공유 버튼(네모에 위쪽 화살표)을 눌러요') + step(2, '아래로 내려서 <u>홈 화면에 추가</u>를 눌러요') + step(3, '오른쪽 위 <u>추가</u>를 누르면 끝!')
    : step(1, '브라우저 오른쪽 위(또는 아래) 메뉴 ⋮ 를 눌러요') + step(2, '<u>앱 설치</u> 또는 <u>홈 화면에 추가</u>를 눌러요') + step(3, '<u>설치</u>를 누르면 끝!'))
    + `<div class="note">설치해도 열 때마다 최신 버전을 받아요. 따로 업데이트할 필요가 없어요.${ios ? '<br>Safari가 아닌 앱(카카오톡 등)에서 열었다면 Safari로 열어 주세요.' : ''}</div>`;
}
