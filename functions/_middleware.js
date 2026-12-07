/* 입장 코드: 공유받은 사람만 길칮을 쓸 수 있게 잠가요
   - 비밀 링크(…?k=입장코드)로 들어오면 그 브라우저에 입장 허가 쿠키(400일)를 남기고, 주소에서 코드를 지운 곳으로 보내요
   - 쿠키가 없으면 지도 페이지 대신 코드 입력 화면, 서버(/api/*)는 403
   - 저장소가 공개라서 코드는 여기 없고 지문(SHA-256)만 있어요. 코드는 무작위 16글자라 지문으로 거꾸로 알아낼 수 없어요
   - 코드를 바꾸면(지문 교체) 예전 링크와 이미 들어온 휴대폰 모두 다시 코드를 넣어야 해요
   - 어떤 주소에 이 검사를 할지는 _routes.json (그림·모델 같은 공개 파일은 검사하지 않아 무료 사용량을 아껴요) */
const CODE_H = '2d037db81c044251d07a337138aea0fd941850b35806f35c3568e0d4b4f816f6';     // sha256(입장 코드)
const TOKEN_H = 'f284348e4773dd23de976ad0fefc82ab1f2a453f4aa0a75d9e8aa3d3ded624ec';    // sha256(쿠키 값), 쿠키 값 = sha256(입장 코드 + '|cookie')
const COOKIE = 'gk';

async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
function cookieOf(req, name) {
  for (const p of (req.headers.get('Cookie') || '').split(';')) { const [k, ...v] = p.trim().split('='); if (k === name) return v.join('='); }
  return '';
}
// 틀린 코드는 같은 곳(IP)에서 10분에 10번까지
const tries = new Map();
function blocked(ip, now, add) {
  let h = tries.get(ip);
  if (!h || now - h.t > 600_000) { h = { t: now, n: 0 }; if (tries.size > 5000) tries.clear(); tries.set(ip, h); }
  if (add) h.n++;
  return h.n >= 10;
}
const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };

function gate(url, msg) {
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>길칮</title><meta name="robots" content="noindex">
<meta property="og:title" content="길칮 — 길치도 찾아가는 3D 길안내"><meta property="og:description" content="초대받은 사람만 쓸 수 있어요">
<meta property="og:image" content="https://gilchi-map.pages.dev/og-v2.png"><meta name="theme-color" content="#43b0f2">
<link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#43b0f2;font:16px/1.6 system-ui,'Malgun Gothic',sans-serif;color:#202124}
.b{width:min(340px,88vw);background:#fff;border-radius:20px;padding:26px 22px;box-shadow:0 10px 30px rgba(0,0,0,.18);text-align:center}
h1{margin:0 0 4px;font-size:24px}p{margin:0 0 16px;color:#5f6368;font-size:14px}
input{width:100%;box-sizing:border-box;height:48px;border:1px solid #dadce0;border-radius:12px;font:700 18px ui-monospace,Consolas,monospace;letter-spacing:2px;text-align:center;text-transform:uppercase}
button{margin-top:10px;width:100%;height:48px;border:0;border-radius:12px;background:#e8467c;color:#fff;font-weight:700;font-size:16px}
.e{color:#c62828;font-size:13px;min-height:20px;margin-top:8px}</style></head><body><form class="b" method="get">
<h1>길칮</h1><p>초대받은 사람만 쓸 수 있어요.<br>받은 링크로 들어오거나 입장 코드를 넣어 주세요.</p>
${[...url.searchParams].filter(([k]) => k !== 'k').map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}
<input name="k" placeholder="입장 코드" autocomplete="off" autocapitalize="characters" required><button>들어가기</button><div class="e">${msg || ''}</div></form></body></html>`;
  return new Response(html, { status: 200,   // 200: 카카오톡 미리보기가 이 화면의 og 그림을 읽을 수 있게
    headers: { ...SEC, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function onRequest({ request, next }) {
  const url = new URL(request.url), now = Date.now(), ip = request.headers.get('CF-Connecting-IP') || '?';
  const api = url.pathname.startsWith('/api/');
  // 이미 들어온 브라우저
  const ck = cookieOf(request, COOKIE);
  if (ck && /^[0-9a-f]{64}$/.test(ck) && await sha(ck) === TOKEN_H) {
    if (url.searchParams.has('k')) { url.searchParams.delete('k'); return new Response(null, { status: 302, headers: { ...SEC, Location: url.pathname + url.search } }); }
    return next();
  }
  // 코드를 넣었거나 비밀 링크로 들어옴
  const k = clean(url.searchParams.get('k'));
  if (k && !api) {
    if (blocked(ip, now, false)) return gate(url, '너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요');
    if (await sha(k) === CODE_H) {
      const tok = await sha(k + '|cookie');
      url.searchParams.delete('k');
      return new Response(null, { status: 302, headers: { ...SEC, Location: url.pathname + url.search,
        'Set-Cookie': `${COOKIE}=${tok}; Max-Age=34560000; Path=/; Secure; HttpOnly; SameSite=Lax` } });
    }
    blocked(ip, now, true);
    return gate(url, '입장 코드가 맞지 않아요');
  }
  if (api) return new Response(JSON.stringify({ error: 'locked' }), { status: 403, headers: { ...SEC, 'Content-Type': 'application/json' } });
  return gate(url, '');
}
