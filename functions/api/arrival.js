/* 지하철 실시간 도착 (서울 열린데이터광장 "실시간 지하철" API)를 대신 받아 주는 곳
   - 그 API는 http 주소만 있어서 https 페이지가 직접 부를 수 없어요 → 이 서버(Cloudflare)가 대신 받아요
   - 인증키는 Cloudflare Pages 설정 → 환경 변수 SEOUL_KEY 에 넣어요 (키가 화면 코드에 드러나지 않아요)
   - 키가 없으면 { error: 'no-key' } 를 돌려주고, 앱은 시간표 시간만 보여 줘요
   - 역 이름만 받고(한글·숫자 20자까지), 사용자 위치는 받지 않아요 */
const json = (o, s = 200, age = 0) => new Response(JSON.stringify(o), { status: s, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': age ? `public, max-age=${age}` : 'no-store', 'X-Content-Type-Options': 'nosniff' } });

// 같은 곳(IP)에서 1분에 60번까지 (서울시 키의 하루 사용량을 지켜요)
const hits = new Map();
function limited(ip, now) {
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) {
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60_000) hits.delete(k);
    if (hits.size > 20000) return true;
    hits.set(ip, { t: now, n: 1 }); return false;
  }
  return ++h.n > 60;
}

export async function onRequestGet({ request, env }) {
  if (limited(request.headers.get('CF-Connecting-IP') || '?', Date.now())) return json({ error: 'slow-down' }, 429);
  const key = String(env.SEOUL_KEY ?? Object.entries(env).find(([k]) => k.trim() === 'SEOUL_KEY')?.[1] ?? '').trim();   // 이름 앞뒤 빈칸이 있어도 찾아요
  if (!key) return json({ error: 'no-key' }, 200, 300);
  const st = (new URL(request.url).searchParams.get('st') || '').replace(/역$/, '').trim();
  if (!/^[가-힣0-9A-Za-z·()]{1,20}$/.test(st)) return json({ error: 'bad-station' }, 400);
  try {
    const r = await fetch(`http://swopenapi.seoul.go.kr/api/subway/${encodeURIComponent(key)}/json/realtimeStationArrival/0/40/${encodeURIComponent(st)}`,
      { cf: { cacheTtl: 15, cacheEverything: true } });
    const j = await r.json();
    const list = (j.realtimeArrivalList || []).map(a => ({
      line: a.subwayId, dir: a.updnLine, to: a.bstatnNm, name: a.trainLineNm, sec: +a.barvlDt || 0,
      msg: a.arvlMsg2, at: a.recptnDt, last: a.lstcarAt === '1', kind: a.btrainSttus }));
    return json({ st, list }, 200, 15);
  } catch {
    return json({ error: 'upstream' }, 502);
  }
}
export const onRequestPost = () => json({ error: 'GET only' }, 405);
