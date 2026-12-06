/* 친구 접속 상태·위치 주고받기 (Cloudflare Pages Functions + D1 데이터베이스)
   - Cloudflare 대시보드에서 D1 데이터베이스를 만들고, Pages 프로젝트 설정 → 바인딩에 이름 "DB"로 연결해야 작동해요
   - 표는 처음 부를 때 스스로 만들어요
   - 보안: id(친구 코드)마다 비밀 key의 해시를 저장해서, 다른 사람이 내 코드로 위치를 바꿔 쓰지 못하게 해요
   - 위치는 "서로 친구 + 상대가 위치 공유 켬 + 상대가 접속 중 + 나도 위치를 보냄"일 때만 돌려줘요
   - 접속 상태도 서로 친구일 때만 알려 줘요
   - 친구 요청: 나를 추가했지만 나는 아직 추가하지 않은 사람을 req로 돌려줘요.
     그 사람이 내 초대 링크(iv = 내 초대 값)로 들어왔으면 auto: true → 휴대폰이 바로 수락해요 */
const ON_MS = 90_000;   // 마지막 신호가 90초 안이면 접속 중

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
let ready = false;
async function init(db) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, kh TEXT NOT NULL, name TEXT, ch TEXT, t INTEGER, share INTEGER, lat REAL, lng REAL, fr TEXT)`).run();
  for (const c of ['iv TEXT', 'fi TEXT']) { try { await db.prepare(`ALTER TABLE users ADD COLUMN ${c}`).run(); } catch { } }   // 이미 있으면 그냥 넘어가요
  ready = true;
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'no-db' }, 503);
  let b;
  try { b = JSON.parse(await request.text()); } catch { return json({ error: 'bad-json' }, 400); }
  const ID = /^[A-Z0-9]{8}$/;
  if (!ID.test(b.id) || !/^[0-9a-f]{32}$/.test(b.key)) return json({ error: 'bad-id' }, 400);
  const fr = [...new Set((Array.isArray(b.friends) ? b.friends : []).filter(x => ID.test(x) && x !== b.id))].slice(0, 100);
  const name = String(b.name || '').slice(0, 12), ch = String(b.ch || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e5) / 1e5 : null;
  const share = b.share ? 1 : 0, lat = share ? num(b.lat, -90, 90) : null, lng = share ? num(b.lng, -180, 180) : null;
  const iv = /^[A-Z0-9]{8}$/.test(b.iv) ? b.iv : null;
  const fi = {}; if (b.fi && typeof b.fi === 'object') for (const [k, v] of Object.entries(b.fi)) if (fr.includes(k) && ID.test(v)) fi[k] = v;
  const now = Date.now(), db = env.DB;
  await init(db);
  const kh = await sha(b.key);
  const old = await db.prepare('SELECT kh FROM users WHERE id = ?').bind(b.id).first();
  if (old && old.kh !== kh) return json({ error: 'not-yours' }, 403);
  await db.prepare(`INSERT INTO users (id, kh, name, ch, t, share, lat, lng, fr, iv, fi) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    ON CONFLICT(id) DO UPDATE SET name = ?3, ch = ?4, t = ?5, share = ?6, lat = ?7, lng = ?8, fr = ?9, iv = ?10, fi = ?11`)
    .bind(b.id, kh, name, ch, b.off ? 0 : now, share, lat, lng, fr.join(','), iv, JSON.stringify(fi)).run();
  if (b.off) return json({ friends: [] });
  // 나를 추가한 사람 중 내가 아직 추가 안 한 사람 = 친구 요청
  const rq = (await db.prepare(`SELECT id, name, ch, fi FROM users WHERE instr(',' || fr || ',', ?) > 0 LIMIT 60`).bind(',' + b.id + ',').all()).results || [];
  const req = rq.filter(r => !fr.includes(r.id)).slice(0, 30).map(r => {
    let f = {}; try { f = JSON.parse(r.fi || '{}'); } catch { }
    return { id: r.id, name: r.name || '', ch: r.ch, auto: !!iv && f[b.id] === iv };
  });
  if (!fr.length) return json({ now, friends: [], req });
  const rows = (await db.prepare(`SELECT id, name, ch, t, share, lat, lng, fr FROM users WHERE id IN (${fr.map(() => '?').join(',')})`).bind(...fr).all()).results || [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const iSend = lat != null;
  const out = fr.map(id => {
    const r = byId.get(id);
    if (!r) return { id, exists: false, on: false };
    const on = now - (r.t || 0) < ON_MS, mutual = (r.fr || '').split(',').includes(b.id);
    const o = { id, exists: true, on: on && mutual, mutual, name: mutual ? r.name : '', ch: r.ch };
    if (on && mutual && r.share && iSend && r.lat != null) { o.lat = r.lat; o.lng = r.lng; }
    return o;
  });
  return json({ now, friends: out, req });
}
export const onRequestGet = () => json({ error: 'POST only' }, 405);
