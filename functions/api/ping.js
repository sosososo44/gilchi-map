/* 친구 접속 상태·위치 주고받기 (Cloudflare Pages Functions + D1 데이터베이스)
   - Cloudflare 대시보드에서 D1 데이터베이스를 만들고, Pages 프로젝트 설정 → 바인딩에 이름 "DB"로 연결해야 작동해요
   - 표는 처음 부를 때 스스로 만들어요
   - 보안: id(친구 코드)마다 비밀 key의 해시를 저장해서, 다른 사람이 내 코드로 위치를 바꿔 쓰지 못하게 해요
   - 위치는 "서로 친구 + 상대가 위치 공유 켬 + 상대가 접속 중 + 나도 위치를 보냄"일 때만 돌려줘요
   - 접속 상태도 서로 친구일 때만 알려 줘요
   - 친구 요청: 나를 추가했지만 나는 아직 추가하지 않은 사람을 req로 돌려줘요.
     그 사람이 내 초대 링크(iv = 내 초대 값)로 들어왔으면 auto: true → 휴대폰이 바로 수락해요 (한 번에 한 사람만)
   - 가짜 코드 대량 만들기 막기
     · 친구 요청은 색인 있는 edges 표로 찾아요 (예전엔 요청 한 번마다 사용자 표 전체를 읽었어요 → 가짜 코드가 쌓이면 금방 한도 초과)
     · 친구가 없는 사람(light)은 서버에 저장하지 않아요, 바뀐 게 없으면 저장을 건너뛰어요
     · 새 코드는 하루 NEW_CAP(기본 2000)개까지만
     · 환경 변수 TURNSTILE_SECRET·TURNSTILE_SITE 를 넣으면 새 코드를 만들 때 사람 확인(Cloudflare Turnstile)을 해요
   - 개인정보
     · 위치는 접속 중일 때만 남겨요: 앱을 닫거나(off) 공유를 끄면 바로 지우고, 10분 넘게 신호가 없는 위치도 지워요
     · 60일 동안 안 쓴 코드, 친구 없이 14일 지난 코드는 지워요
     · del: true 로 부르면 내 정보를 바로 다 지워요
     · 위치 제공 기록(날짜·받은 사람 코드·위치 주인 코드, 위치 자체는 없음)은 위치정보법 때문에 6개월 남겨요
     · 초대 값은 처음 본 뒤 24시간만 자동 수락에 써요
     · 이름에서 보이지 않는 글자·꺾쇠(<>)와 사칭하기 쉬운 이름(카카오·고객센터 등)을 지워요 */
const ON_MS = 150_000;               // 마지막 신호가 2분 30초 안이면 접속 중 (휴대폰은 30~60초마다 신호)
const KEEP_MS = 10 * 60_000;         // 신호가 10분 없으면 위치를 지워요
const IV_MS = 24 * 3600_000;         // 초대 값 자동 수락 기간
const IDLE_MS = 60 * 86400_000;      // 60일 안 쓴 코드 지우기
const LONE_MS = 14 * 86400_000;      // 친구 없이 14일 지난 코드 지우기
const LOG_DAYS = 190;                // 위치 제공 기록 보관 (6개월 + 여유)
const SKIP_MS = 50_000;              // 바뀐 게 없으면 50초 동안은 다시 저장하지 않아요

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const day = t => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);   // 한국 날짜
let ready = false;
async function init(db) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, kh TEXT NOT NULL, name TEXT, ch TEXT, t INTEGER, share INTEGER, lat REAL, lng REAL, fr TEXT)`).run();
  for (const c of ['iv TEXT', 'fi TEXT', 'ivt INTEGER', 'seen INTEGER', 'ev INTEGER']) { try { await db.prepare(`ALTER TABLE users ADD COLUMN ${c}`).run(); } catch { } }   // 이미 있으면 그냥 넘어가요
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS edges (a TEXT NOT NULL, b TEXT NOT NULL, PRIMARY KEY (a, b))`),   // a가 b를 친구로 추가함
    db.prepare(`CREATE INDEX IF NOT EXISTS edges_b ON edges (b)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS users_seen ON users (seen)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS users_loc ON users (t) WHERE lat IS NOT NULL`),
    db.prepare(`CREATE TABLE IF NOT EXISTS daily (d TEXT PRIMARY KEY, n INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS loclog (d TEXT NOT NULL, viewer TEXT NOT NULL, owner TEXT NOT NULL, PRIMARY KEY (d, viewer, owner))`),
    db.prepare(`UPDATE users SET seen = ?1 WHERE seen IS NULL`).bind(Date.now()),   // 예전 줄: 지금부터 60일 세기
  ]);
  ready = true;
}
// 같은 곳(IP)에서 1분에 40번까지 (정상 앱은 30~60초마다 한 번). 서버 복사본마다 따로 세는 거라 보조 장치예요
const hits = new Map();
function limited(ip, now) {
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) {
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60_000) hits.delete(k);   // 오래된 것만 지워요 (예전엔 전부 지워서 제한이 풀렸어요)
    if (hits.size > 20000) return true;
    hits.set(ip, { t: now, n: 1 }); return false;
  }
  return ++h.n > 40;
}
// 환경 변수 읽기: 대시보드에서 이름 앞뒤에 빈칸이 들어가도 찾아요
const envOf = (env, name) => { const v = env[name] ?? Object.entries(env).find(([k]) => k.trim() === name)?.[1]; return typeof v === 'string' ? v.trim() : v; };
const okOrigin = o => !o || /^https:\/\/([a-z0-9-]+\.)?gilchi-map\.pages\.dev$/.test(o);
const FAKE = /카카오|kakao|고객\s*센터|관리자|운영자|운영팀|경찰|검찰|법원|은행|국세청|길칮|공식|admin|support|official/i;
const cleanName = s => { const n = String(s || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩<>]/g, '').trim().slice(0, 12); return FAKE.test(n) ? '' : n; };
// D1은 한 문장에 값 100개까지 → 나눠서 넣어요
function chunked(db, head, rows, per) {
  const out = [];
  for (let i = 0; i < rows.length; i += per) {
    const part = rows.slice(i, i + per);
    out.push(db.prepare(head + part.map(r => '(' + r.map(() => '?').join(',') + ')').join(',')).bind(...part.flat()));
  }
  return out;
}
async function human(env, token, ip) {
  if (typeof token !== 'string' || token.length > 2048) return false;
  const fd = new FormData(); fd.append('secret', envOf(env, 'TURNSTILE_SECRET')); fd.append('response', token); if (ip) fd.append('remoteip', ip);
  try { const v = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd })).json(); return !!v.success; }
  catch { return false; }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'no-db' }, 503);
  if (!okOrigin(request.headers.get('Origin'))) return json({ error: 'origin' }, 403);
  const now = Date.now(), ip = request.headers.get('CF-Connecting-IP') || '';
  if (limited(ip || '?', now)) return json({ error: 'slow-down' }, 429);
  const text = await request.text();
  if (text.length > 8000) return json({ error: 'too-big' }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return json({ error: 'bad-json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad-json' }, 400);
  const ID = /^[A-Z0-9]{8}$/;
  if (!ID.test(b.id) || !/^[0-9a-f]{32}$/.test(b.key)) return json({ error: 'bad-id' }, 400);
  const db = env.DB;
  await init(db);
  const kh = await sha(b.key);
  const old = await db.prepare('SELECT kh, name, ch, t, share, lat, lng, fr, iv, fi, ivt, ev FROM users WHERE id = ?').bind(b.id).first();
  if (old && old.kh !== kh) return json({ error: 'not-yours' }, 403);

  // 내 정보 지우기
  if (b.del === true) {
    await db.batch([db.prepare('DELETE FROM users WHERE id = ?').bind(b.id), db.prepare('DELETE FROM edges WHERE a = ?1 OR b = ?1').bind(b.id)]);
    return json({ deleted: true });
  }

  const fr = [...new Set((Array.isArray(b.friends) ? b.friends : []).filter(x => ID.test(x) && x !== b.id))].slice(0, 100);
  const name = cleanName(b.name);
  const ch = String(b.ch || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e5) / 1e5 : null;
  const share = b.share && !b.off ? 1 : 0, lat = share ? num(b.lat, -90, 90) : null, lng = share && lat != null ? num(b.lng, -180, 180) : null;
  const iv = ID.test(b.iv) ? b.iv : null;
  const fi = {}; if (b.fi && typeof b.fi === 'object') for (const [k, v] of Object.entries(b.fi).slice(0, 100)) if (fr.includes(k) && ID.test(v)) fi[k] = v;
  const frS = fr.join(','), fiS = JSON.stringify(fi);
  // 친구 없고 코드도 준 적 없는 사람(light)은 저장하지 않고 받은 요청만 봐요. 이미 저장된 사람이 친구를 다 지웠으면 정리해요
  const light = b.light === true && !fr.length;

  if (!light) {
    if (!old) {   // 새 코드
      if (envOf(env, 'TURNSTILE_SECRET') && !(await human(env, b.ts, ip))) return json({ error: 'need-human', site: envOf(env, 'TURNSTILE_SITE') || '' }, 403);
      const cap = +envOf(env, 'NEW_CAP') || 2000;
      const c = await db.prepare('INSERT INTO daily (d, n) VALUES (?1, 1) ON CONFLICT(d) DO UPDATE SET n = n + 1 RETURNING n').bind(day(now)).first();
      if (c && c.n > cap) return json({ error: 'full' }, 429);
    }
    const ivt = old && old.iv === iv && old.ivt ? old.ivt : now;   // 초대 값이 바뀐 때
    const same = old && old.name === name && old.ch === ch && old.share === share && old.lat === lat && old.lng === lng
      && (old.fr || '') === frS && old.iv === iv && (old.fi || '{}') === fiS && old.ev === 1 && now - (old.t || 0) < SKIP_MS && !b.off;
    if (!same) {
      const st = [db.prepare(`INSERT INTO users (id, kh, name, ch, t, share, lat, lng, fr, iv, fi, ivt, seen, ev) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1)
        ON CONFLICT(id) DO UPDATE SET name = ?3, ch = ?4, t = ?5, share = ?6, lat = ?7, lng = ?8, fr = ?9, iv = ?10, fi = ?11, ivt = ?12, seen = ?13, ev = 1`)
        .bind(b.id, kh, name, ch, b.off ? 0 : now, share, lat, lng, frS, iv, fiS, ivt, now)];
      if (!old || (old.fr || '') !== frS || old.ev !== 1) {   // 친구 목록이 바뀐 때만 edges 다시 쓰기
        st.push(db.prepare('DELETE FROM edges WHERE a = ?').bind(b.id));
        st.push(...chunked(db, 'INSERT OR IGNORE INTO edges (a, b) VALUES ', fr.map(x => [b.id, x]), 45));
      }
      await db.batch(st);
    }
  } else if (old) {   // 저장돼 있던 사람이 친구를 다 지움 → 위치·친구 관계 지우기 (코드는 남겨 둬요: 요청을 받을 수 있게)
    if (old.fr || old.lat != null) await db.batch([db.prepare('UPDATE users SET fr = ?2, lat = NULL, lng = NULL, share = 0, seen = ?3 WHERE id = ?1').bind(b.id, '', now), db.prepare('DELETE FROM edges WHERE a = ?').bind(b.id)]);
  }

  if (Math.random() < 0.02) {   // 가끔 청소 (모두 색인으로 찾아서 표 전체를 읽지 않아요)
    const gone = 'SELECT id FROM users WHERE seen < ?1 OR (seen < ?2 AND (fr IS NULL OR fr = \'\'))';
    try {
      await db.batch([
        db.prepare('UPDATE users SET lat = NULL, lng = NULL WHERE lat IS NOT NULL AND t < ?').bind(now - KEEP_MS),
        db.prepare(`DELETE FROM edges WHERE a IN (${gone})`).bind(now - IDLE_MS, now - LONE_MS),
        db.prepare('DELETE FROM users WHERE seen < ?1 OR (seen < ?2 AND (fr IS NULL OR fr = \'\'))').bind(now - IDLE_MS, now - LONE_MS),
        db.prepare('DELETE FROM loclog WHERE d < ?').bind(day(now - LOG_DAYS * 86400_000)),
        db.prepare('DELETE FROM daily WHERE d < ?').bind(day(now - 7 * 86400_000)),
      ]);
    } catch { }
  }
  if (b.off) return json({ friends: [] });

  // 나를 추가한 사람 중 내가 아직 추가 안 한 사람 = 친구 요청 (edges 색인으로 찾아요)
  const rq = (await db.prepare(`SELECT u.id, u.name, u.ch, u.fi FROM edges e JOIN users u ON u.id = e.a WHERE e.b = ? LIMIT 40`).bind(b.id).all()).results || [];
  const ivOk = !!iv && now - (old?.ivt || now) < IV_MS;
  let autoUsed = false;
  const req = rq.filter(r => !fr.includes(r.id)).slice(0, 20).map(r => {
    let f = {}; try { f = JSON.parse(r.fi || '{}'); } catch { }
    const auto = !autoUsed && ivOk && f[b.id] === iv; if (auto) autoUsed = true;   // 초대 링크 자동 수락은 한 사람만 (휴대폰이 그 뒤 초대 값을 바꿔요)
    return { id: r.id, name: cleanName(r.name), ch: r.ch, auto };
  });
  if (!fr.length) return json({ now, friends: [], req });
  const rows = (await db.prepare(`SELECT id, name, ch, t, share, lat, lng, fr FROM users WHERE id IN (${fr.map(() => '?').join(',')})`).bind(...fr).all()).results || [];
  const byId = new Map(rows.map(r => [r.id, r]));
  const iSend = lat != null;
  const got = [];   // 내가 위치를 받은 친구 = 내 위치도 받는 친구 (서로 공유할 때만 보이니까)
  const out = fr.map(id => {
    const r = byId.get(id);
    if (!r) return { id, exists: false, on: false };
    const on = now - (r.t || 0) < ON_MS, mutual = (r.fr || '').split(',').includes(b.id);
    const o = { id, exists: true, on: on && mutual, mutual, name: mutual ? cleanName(r.name) : '', ch: mutual ? r.ch : '' };
    if (on && mutual && r.share && iSend && r.lat != null) { o.lat = r.lat; o.lng = r.lng; got.push(id); }
    return o;
  });
  if (got.length) { try { await db.batch(chunked(db, 'INSERT OR IGNORE INTO loclog (d, viewer, owner) VALUES ', got.map(o => [day(now), b.id, o]), 30)); } catch { } }   // 위치 제공 기록 (하루 한 줄)
  return json({ now, friends: out, req, seeMe: got });
}
export const onRequestGet = () => json({ error: 'POST only' }, 405);
