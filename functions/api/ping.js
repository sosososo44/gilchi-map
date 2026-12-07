/* 친구 접속 상태·위치 주고받기 (Cloudflare Pages Functions + D1 데이터베이스)
   - Cloudflare 대시보드에서 D1 데이터베이스를 만들고, Pages 프로젝트 설정 → 바인딩에 이름 "DB"로 연결해야 작동해요
   - 표는 처음 부를 때 스스로 만들어요
   - 보안: id(친구 코드)마다 비밀 key의 해시를 저장해서, 다른 사람이 내 코드로 위치를 바꿔 쓰지 못하게 해요
   - 위치는 "서로 친구 + 상대가 위치 공유 켬 + 상대가 접속 중 + 나도 위치를 보냄"일 때만 돌려줘요
   - 접속 상태도 서로 친구일 때만 알려 줘요
   - 친구 요청: 나를 추가했지만 나는 아직 추가하지 않은 사람을 req로 돌려줘요.
     그 사람이 내 초대 링크(iv = 내 초대 값)로 들어왔으면 auto: true → 휴대폰이 바로 수락해요
   - 보안 강화
     · 위치는 접속 중일 때만 남겨요: 앱을 닫거나(off) 공유를 끄면 바로 지우고, 10분 넘게 신호가 없는 위치도 지워요
     · 초대 값은 처음 본 뒤 24시간만 자동 수락에 써요 (휴대폰도 하루마다 새 값으로 바꿔요)
     · 우리 사이트(gilchi-map.pages.dev)에서 온 요청만 받아요, 요청 크기·횟수를 제한해요
     · 이름에서 보이지 않는 글자·꺾쇠(<>)를 지워요 */
const ON_MS = 90_000;          // 마지막 신호가 90초 안이면 접속 중
const KEEP_MS = 10 * 60_000;   // 신호가 10분 없으면 위치를 지워요
const IV_MS = 24 * 3600_000;   // 초대 값 자동 수락 기간

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
let ready = false;
async function init(db) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, kh TEXT NOT NULL, name TEXT, ch TEXT, t INTEGER, share INTEGER, lat REAL, lng REAL, fr TEXT)`).run();
  for (const c of ['iv TEXT', 'fi TEXT', 'ivt INTEGER']) { try { await db.prepare(`ALTER TABLE users ADD COLUMN ${c}`).run(); } catch { } }   // 이미 있으면 그냥 넘어가요
  ready = true;
}
// 같은 곳(IP)에서 1분에 40번까지 (정상 앱은 15초마다 한 번)
const hits = new Map();
function limited(ip, now) {
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) { hits.set(ip, { t: now, n: 1 }); if (hits.size > 5000) hits.clear(); return false; }
  return ++h.n > 40;
}
const okOrigin = o => !o || /^https:\/\/([a-z0-9-]+\.)?gilchi-map\.pages\.dev$/.test(o);

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'no-db' }, 503);
  if (!okOrigin(request.headers.get('Origin'))) return json({ error: 'origin' }, 403);
  const now = Date.now();
  if (limited(request.headers.get('CF-Connecting-IP') || '?', now)) return json({ error: 'slow-down' }, 429);
  const text = await request.text();
  if (text.length > 6000) return json({ error: 'too-big' }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return json({ error: 'bad-json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad-json' }, 400);
  const ID = /^[A-Z0-9]{8}$/;
  if (!ID.test(b.id) || !/^[0-9a-f]{32}$/.test(b.key)) return json({ error: 'bad-id' }, 400);
  const fr = [...new Set((Array.isArray(b.friends) ? b.friends : []).filter(x => ID.test(x) && x !== b.id))].slice(0, 100);
  const name = String(b.name || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩<>]/g, '').trim().slice(0, 12);
  const ch = String(b.ch || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e5) / 1e5 : null;
  const share = b.share && !b.off ? 1 : 0, lat = share ? num(b.lat, -90, 90) : null, lng = share && lat != null ? num(b.lng, -180, 180) : null;
  const iv = ID.test(b.iv) ? b.iv : null;
  const fi = {}; if (b.fi && typeof b.fi === 'object') for (const [k, v] of Object.entries(b.fi).slice(0, 100)) if (fr.includes(k) && ID.test(v)) fi[k] = v;
  const db = env.DB;
  await init(db);
  const kh = await sha(b.key);
  const old = await db.prepare('SELECT kh, iv, ivt FROM users WHERE id = ?').bind(b.id).first();
  if (old && old.kh !== kh) return json({ error: 'not-yours' }, 403);
  const ivt = old && old.iv === iv && old.ivt ? old.ivt : now;   // 초대 값이 바뀐 때
  await db.prepare(`INSERT INTO users (id, kh, name, ch, t, share, lat, lng, fr, iv, fi, ivt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
    ON CONFLICT(id) DO UPDATE SET name = ?3, ch = ?4, t = ?5, share = ?6, lat = ?7, lng = ?8, fr = ?9, iv = ?10, fi = ?11, ivt = ?12`)
    .bind(b.id, kh, name, ch, b.off ? 0 : now, share, lat, lng, fr.join(','), iv, JSON.stringify(fi), ivt).run();
  if (Math.random() < 0.05) await db.prepare('UPDATE users SET lat = NULL, lng = NULL WHERE lat IS NOT NULL AND (t IS NULL OR t < ?)').bind(now - KEEP_MS).run();   // 오래된 위치 지우기
  if (b.off) return json({ friends: [] });
  // 나를 추가한 사람 중 내가 아직 추가 안 한 사람 = 친구 요청
  const rq = (await db.prepare(`SELECT id, name, ch, fi FROM users WHERE instr(',' || fr || ',', ?) > 0 LIMIT 60`).bind(',' + b.id + ',').all()).results || [];
  const ivOk = !!iv && now - ivt < IV_MS;
  const req = rq.filter(r => !fr.includes(r.id)).slice(0, 30).map(r => {
    let f = {}; try { f = JSON.parse(r.fi || '{}'); } catch { }
    return { id: r.id, name: r.name || '', ch: r.ch, auto: ivOk && f[b.id] === iv };
  });
  if (!fr.length) return json({ now, friends: [], req });
  const rows = (await db.prepare(`SELECT id, name, ch, t, share, lat, lng, fr FROM users WHERE id IN (${fr.map(() => '?').join(',')})`).bind(...fr).all()).results || [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const iSend = lat != null;
  const out = fr.map(id => {
    const r = byId.get(id);
    if (!r) return { id, exists: false, on: false };
    const on = now - (r.t || 0) < ON_MS, mutual = (r.fr || '').split(',').includes(b.id);
    const o = { id, exists: true, on: on && mutual, mutual, name: mutual ? r.name : '', ch: mutual ? r.ch : '' };
    if (on && mutual && r.share && iSend && r.lat != null) { o.lat = r.lat; o.lng = r.lng; }
    return o;
  });
  return json({ now, friends: out, req });
}
export const onRequestGet = () => json({ error: 'POST only' }, 405);
