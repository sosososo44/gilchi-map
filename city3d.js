/* 3D 길안내: 건물·길·나무·사람을 실제 미터로 그려요. clean3d.html 이 [3D 길안내 시작]을 누를 때 불러와요 (map, hero, cam, route 등은 그 페이지 것을 써요) */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/* ---- 실제 크기 (단위: 미터) ---- */
const M = {
  person: 1.72,                 // 내 키 (걷는 자세에서 발끝~머리)
  villaFloor: 3.0, villaBay: 3.0, villaWin: [1.4, 1.3, 0.9],    // 빌라: 층 높이, 창 간격, 창 [가로, 세로, 바닥에서 창턱까지]
  brickPhoto: 0.9,              // 벽돌 사진 한 장이 덮는 크기 (벽돌 약 12줄 = 0.9m)
  officeFloor: 3.4, officeBay: 3.5, officeWin: [2.6, 1.7, 0.9],
  plasterPhoto: 2.0,
  glassFloor: 3.8, glassPanel: 1.5, spandrel: 0.9, mullion: 0.06, // 유리 빌딩: 층 높이, 유리 한 장 폭, 층 사이 불투명 띠, 창틀 굵기
  aptFloor: 2.8,                // 아파트: 층 높이 2.8m, 한 집(베이) 폭 약 3m
  aptSlab: 26,                  // 바닥 모양의 짧은 폭이 이보다 좁고 높이가 높으면 판상형 아파트로 봐요
  glassFrom: 30,                // 이 높이(m) 이상은 유리 빌딩 (아파트가 아니면)
  road: { motorway: 20, trunk: 20, primary: 20, secondary: 15, tertiary: 11, minor: 7, service: 4.5, track: 3.5, path: 2.6, pedestrian: 3.5 },
  walkW: 3,                     // 차도 양옆 인도 폭
  roadRadius: 700,              // 내 주변 몇 m까지 길을 그릴지
  officeFrom: 14,               // 이 높이 이상은 사무실(흰 벽)
  radius: 1500,                 // 내 주변 몇 m까지 건물을 그릴지
  osmRadius: 550,               // 오픈스트리트맵 원본 자료를 받는 범위(내 주변 ±m). 이 밖은 지도 타일 건물로 채워요
};
const PHONE = matchMedia('(pointer: coarse)').matches;
if (PHONE) Object.assign(M, { roadRadius: 500, radius: 1000, osmRadius: 420 });   // 휴대폰은 메모리가 적어서 범위를 줄여요
const PPM = 64;                 // 벽 그림 해상도: 1m = 64px

// 실사 재질 사진은 페이지(init3d)가 이 파일을 부르기 전에 다 받아 둬요
const renderer = { r: null };
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdfe6ee, 350, M.radius);
/* 빛: 하늘빛 + 해. 해는 진짜 그림자를 드리워요 (SMASH 게임처럼). 그림자 범위는 나를 따라다녀요 */
const hemi = new THREE.HemisphereLight(0xe2ecff, 0x857b6c, 1.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0dc, 2.9);
const SUN_DIR = (() => { const b = rad(210), e = rad(46); return new THREE.Vector3(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e)); })();
const SB = PHONE ? 90 : 140;   // 그림자를 그리는 범위: 내 주변 ±m
sun.castShadow = true;
sun.shadow.mapSize.set(PHONE ? 2048 : 4096, PHONE ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -SB, right: SB, top: SB, bottom: -SB, near: 10, far: 900 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const camera = new THREE.PerspectiveCamera();
camera.matrixAutoUpdate = false;

/* ---- 좌표: 기준점(origin)에서 동쪽 x, 위 y, 남쪽 z (미터) ---- */
let origin = null, oMerc = null, S = 1;
function setOrigin(ll) { origin = ll.slice(); oMerc = maplibregl.MercatorCoordinate.fromLngLat(ll, 0); S = oMerc.meterInMercatorCoordinateUnits(); railInfo = null; elevGrid = new Map(); }
function toLocal(ll) { const m = maplibregl.MercatorCoordinate.fromLngLat(ll, 0); return [(m.x - oMerc.x) / S, (m.y - oMerc.y) / S]; }

/* ---- 벽 그림 (캔버스로 만듦, 크기는 모두 미터 × PPM) ---- */
function canvas(wM, hM) { const c = document.createElement('canvas'); c.width = Math.round(wM * PPM); c.height = Math.round(hM * PPM); return [c, c.getContext('2d')]; }
function tilePhoto(g, img, photoM, wM, hM, tint) {
  const p = photoM * PPM;
  if (img) for (let x = 0; x < wM * PPM; x += p) for (let y = 0; y < hM * PPM; y += p) g.drawImage(img, x, y, p, p);
  else { g.fillStyle = tint; g.fillRect(0, 0, wM * PPM, hM * PPM); }
}
function windowGlass(g, x, y, w, h, frame) {
  g.fillStyle = frame; g.fillRect(x - 5, y - 5, w + 10, h + 10);
  const gr = g.createLinearGradient(x, y, x + w * 0.6, y + h); gr.addColorStop(0, '#9fb6cc'); gr.addColorStop(0.45, '#4d6276'); gr.addColorStop(1, '#2a3846');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = frame; g.fillRect(x + w / 2 - 2, y, 4, h);   // 가운데 창틀
}
function wallTex(img, photoM, tint, floorM, bayM, [ww, wh, sill], frame) {
  const [c, g] = canvas(bayM * 2, floorM);                     // 창 2칸 × 1층
  tilePhoto(g, img, photoM, bayM * 2, floorM, tint);
  for (let i = 0; i < 2; i++) windowGlass(g, (i * bayM + (bayM - ww) / 2) * PPM, (floorM - sill - wh) * PPM, ww * PPM, wh * PPM, frame);
  return [c, bayM * 2, floorM];
}
function glassTex() {
  const W = M.glassPanel * 2, H = M.glassFloor, [c, g] = canvas(W, H);
  // 유리에 하늘이 비친 색 (위는 밝은 하늘색, 아래로 갈수록 살짝 진하게)
  const gr = g.createLinearGradient(0, 0, W * PPM * 0.4, H * PPM); gr.addColorStop(0, '#b8d0e6'); gr.addColorStop(0.5, '#8eaecb'); gr.addColorStop(1, '#6d8eab');
  g.fillStyle = gr; g.fillRect(0, 0, W * PPM, H * PPM);
  g.fillStyle = '#5a6d7e'; g.fillRect(0, (H - M.spandrel) * PPM, W * PPM, M.spandrel * PPM);     // 층 사이 띠
  g.fillStyle = '#b9c3cc';
  for (let i = 0; i <= 2; i++) g.fillRect(i * M.glassPanel * PPM - M.mullion * PPM / 2, 0, M.mullion * PPM, H * PPM);   // 세로 창틀
  g.fillRect(0, (H - M.spandrel) * PPM - 2, W * PPM, 4); g.fillRect(0, H * PPM - 4, W * PPM, 4);
  return [c, W, H];
}
function aptTex() {   // 한국 아파트 외벽: 흰 판넬 기둥 + 회색 띠 + 큰 거실창(난간) + 작은 방 창, 2집 × 1층
  const F = M.aptFloor, W = 6.4, [c, g] = canvas(W, F), P = x => x * PPM;
  g.fillStyle = '#ecebe7'; g.fillRect(0, 0, P(W), P(F));
  g.fillStyle = '#a3a5a7'; g.fillRect(P(2.75), 0, P(0.9), P(F)); g.fillRect(P(5.9), 0, P(0.5), P(F));    // 회색 세로 띠
  g.fillStyle = '#d9d8d4'; g.fillRect(0, P(F - 0.12), P(W), P(0.12));                                       // 층 사이 줄눈
  const glassW = (x, y, w, h) => {
    g.fillStyle = '#2e3a44'; g.fillRect(P(x), P(y), P(w), P(h));
    const gr = g.createLinearGradient(P(x), P(y), P(x + w), P(y + h)); gr.addColorStop(0, 'rgba(170,195,215,.55)'); gr.addColorStop(0.6, 'rgba(60,80,95,.2)');
    g.fillStyle = gr; g.fillRect(P(x), P(y), P(w), P(h));
    g.fillStyle = '#c9cbcc'; g.fillRect(P(x + w / 2) - 2, P(y), 4, P(h));                                    // 가운데 창틀
    g.strokeStyle = '#c9cbcc'; g.lineWidth = 3; g.strokeRect(P(x), P(y), P(w), P(h));
  };
  // 큰 거실창 + 검은 난간
  for (const x of [0.35, 3.75]) {
    glassW(x, 0.35, 2.1, 2.05);
    g.fillStyle = '#23272b'; g.fillRect(P(x), P(1.35), P(2.1), 3); g.fillRect(P(x), P(2.35), P(2.1), 3);
    for (let k = 0; k <= 21; k++) g.fillRect(P(x + k * 0.1), P(1.35), 2, P(1.0));
  }
  glassW(2.95, 0.75, 0.5, 1.2);   // 작은 방 창 (회색 띠 안)
  return [c, W, F];
}
/* ---- City Builder Bits 느낌 벽 (Kay Lousberg 'City Builder Bits' CC0 모델 모양을 따라 그림)
   벽 부분(알파 1)은 건물마다 다른 색(꼭짓점 색)으로 물들이고, 흰 창틀·창턱·짙은 유리(알파 0.93)는 그대로 둬요 ---- */
function maskTex(c, g, paintKeep) {   // paintKeep(ctx): 물들이지 않을 부분을 그 자리에 칠하는 함수
  const [m, mg] = canvas(c.width / PPM, c.height / PPM);
  mg.fillStyle = '#fff'; mg.fillRect(0, 0, m.width, m.height);
  const real = mg.fillStyle; mg.fillStyle = '#000';
  paintKeep(mg, true); paintKeep(g, false);
  const A = g.getImageData(0, 0, c.width, c.height), B = mg.getImageData(0, 0, m.width, m.height).data;
  for (let i = 0; i < A.data.length; i += 4) A.data[i + 3] = B[i] < 128 ? 236 : 255;
  g.putImageData(A, 0, 0);
}
function cbbWindow(g, P, x, y, w, h, mask) {   // 흰 틀 + 창턱 + 윗인방 + 짙은 파란 유리(빛 반사 한 줄) + 십자 창살
  if (mask) { g.fillRect(P(x - 0.14), P(y - 0.24), P(w + 0.28), P(h + 0.38)); g.fillRect(P(x - 0.22), P(y + h), P(w + 0.44), P(0.16)); return; }
  g.fillStyle = '#f3efe6'; g.fillRect(P(x - 0.14), P(y - 0.24), P(w + 0.28), P(h + 0.38));
  g.fillStyle = '#d9d3c6'; g.fillRect(P(x - 0.22), P(y + h), P(w + 0.44), P(0.16));
  const gr = g.createLinearGradient(P(x), P(y), P(x + w), P(y + h)); gr.addColorStop(0, '#41618a'); gr.addColorStop(1, '#1f2f48');
  g.fillStyle = gr; g.fillRect(P(x), P(y), P(w), P(h));
  g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(P(x + w * 0.15), P(y + h)); g.lineTo(P(x + w * 0.55), P(y)); g.lineTo(P(x + w * 0.75), P(y)); g.lineTo(P(x + w * 0.35), P(y + h)); g.fill();
  g.fillStyle = '#f3efe6'; g.fillRect(P(x + w / 2) - 3, P(y), 6, P(h)); g.fillRect(P(x), P(y + h * 0.42) - 3, P(w), 6);
}
function cbbWallTex(floorM, bayM, [ww, wh, sill], brick) {
  const W = bayM * 2, [c, g] = canvas(W, floorM), P = v => v * PPM;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, P(W), P(floorM));
  if (brick) {   // 옅은 벽돌 줄눈
    g.fillStyle = 'rgba(0,0,0,.09)';
    for (let r = 0, y = 0; y < floorM; y += 0.2, r++) { g.fillRect(0, P(y), P(W), 2); for (let x = (r % 2) * 0.2; x < W; x += 0.4) g.fillRect(P(x), P(y), 2, P(0.2)); }
  }
  g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, P(floorM - 0.16), P(W), P(0.16));   // 층 사이 띠
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, P(floorM - 0.2), P(W), P(0.04));
  const wins = [0, 1].map(i => [i * bayM + (bayM - ww) / 2, floorM - sill - wh]);
  maskTex(c, g, (cx, mask) => { for (const [x, y] of wins) cbbWindow(cx, P, x, y, ww, wh, mask); });
  return [c, W, floorM];
}
function cbbAptTex() {   // 아파트: 같은 창 자리(밤 불빛과 맞게), 흰 틀 + 난간
  const F = M.aptFloor, W = 6.4, [c, g] = canvas(W, F), P = x => x * PPM;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, P(W), P(F));
  g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(P(2.75), 0, P(0.9), P(F)); g.fillRect(P(5.9), 0, P(0.5), P(F));
  g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, P(F - 0.14), P(W), P(0.14));
  maskTex(c, g, (cx, mask) => {
    for (const x of [0.35, 3.75]) {
      cbbWindow(cx, P, x, 0.35, 2.1, 2.05, mask);
      if (!mask) { cx.fillStyle = '#f3efe6'; cx.fillRect(P(x), P(1.35), P(2.1), 5); for (let k = 0; k <= 14; k++) cx.fillRect(P(x + k * 0.15), P(1.35), 3, P(1.0)); }
    }
    cbbWindow(cx, P, 2.95, 0.75, 0.5, 1.2, mask);
  });
  return [c, W, F];
}
function cbbGlassTex() {   // 유리 빌딩: 청록 유리 + 흰 창틀 (물들이지 않음)
  const W = M.glassPanel * 2, H = M.glassFloor, [c, g] = canvas(W, H), P = v => v * PPM;
  const gr = g.createLinearGradient(0, 0, P(W) * 0.5, P(H)); gr.addColorStop(0, '#7cc0dc'); gr.addColorStop(0.55, '#4d93b8'); gr.addColorStop(1, '#346f96');
  g.fillStyle = gr; g.fillRect(0, 0, P(W), P(H));
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(P(0.2), 0, P(0.35), P(H - M.spandrel));
  g.fillStyle = '#e9eef1'; g.fillRect(0, P(H - M.spandrel), P(W), P(M.spandrel));
  g.fillStyle = '#f6f8f9'; for (let i = 0; i <= 2; i++) g.fillRect(P(i * M.glassPanel) - 4, 0, 8, P(H));
  const A = g.getImageData(0, 0, c.width, c.height); for (let i = 3; i < A.data.length; i += 4) A.data[i] = 236; g.putImageData(A, 0, 0);
  return [c, W, H];
}
function tintMask(m) {   // 무늬 알파가 1인 곳만 꼭짓점 색으로 물들여요
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n float tintK = step( 0.965, sampledDiffuseColor.a );\n diffuseColor.rgb *= sampledDiffuseColor.rgb / max( sampledDiffuseColor.a, 0.9 );\n#endif')
      .replace('#include <color_fragment>', '#if defined( USE_COLOR ) && defined( USE_MAP )\n diffuseColor.rgb *= mix( vec3( 1.0 ), vColor, tintK );\n#elif defined( USE_COLOR )\n diffuseColor.rgb *= vColor;\n#endif');
  };
  m.customProgramCacheKey = () => 'cbbTint';
  return m;
}
function groundImg(base, joint, tileM, sizeM, noise = 0) {   // 바닥 무늬 (보도블록 줄눈 / 아스팔트 결)
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), R = rnd(7);
  g.fillStyle = base; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 900 * noise; i++) { g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.05)'; const s = 1 + R() * 3; g.fillRect(R() * N, R() * N, s, s); }
  if (joint) { g.fillStyle = joint; const k = N / (sizeM / tileM); for (let x = 0; x < N; x += k) { g.fillRect(x, 0, 2, N); g.fillRect(0, x, N, 2); } }
  return c;
}
const maxAniso = () => renderer.r.capabilities.getMaxAnisotropy();
function makeTex([c, wM, hM]) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso();
  return { t, wM, hM };
}
/* 밤 창문 불빛: 창문 자리만 칠한 작은 그림(1m = 8px)을 벽 무늬 N칸 × F층 크기로 만들어, 창마다 켜짐·꺼짐을 섞어요.
   벽 무늬와 같은 좌표를 쓰고 반복 간격만 N×F배라서 무늬가 덜 반복돼 보여요. 낮엔 세기 0 (그리기 부담 거의 없음) */
function litTex(tileW, tileH, wins, rate, N = 8, F = 6) {
  const S = 8, c = document.createElement('canvas'); c.width = Math.round(tileW * N * S); c.height = Math.round(tileH * F * S);
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const warm = ['#ffb35c', '#ffc070', '#ffa84e', '#ffcb85', '#f5a55a', '#ffd49a'];   // 따뜻한 주황빛 전등색 (은은하게)
  for (let i = 0; i < N; i++) for (let j = 0; j < F; j++) for (const [x, y, w, h] of wins) {
    if (Math.random() > rate) continue;
    g.fillStyle = warm[Math.floor(Math.random() * warm.length)];
    g.fillRect((i * tileW + x) * S, (j * tileH + y) * S, w * S, h * S);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1 / N, 1 / F);
  return t;
}
function windowLights() {   // 창문 자리(m, 위에서부터): 벽 무늬 그리는 식과 똑같이
  const bay = (bayM, floorM, [ww, wh, sill]) => [0, 1].map(i => [i * bayM + (bayM - ww) / 2, floorM - sill - wh, ww, wh]);
  const gp = M.glassPanel, gh = M.glassFloor - M.spandrel;
  return {
    brick: litTex(M.villaBay * 2, M.villaFloor, bay(M.villaBay, M.villaFloor, M.villaWin), 0.5),
    office: litTex(M.officeBay * 2, M.officeFloor, bay(M.officeBay, M.officeFloor, M.officeWin), 0.45),
    glass: litTex(gp * 2, M.glassFloor, [[0.05, 0, gp - 0.1, gh], [gp + 0.05, 0, gp - 0.1, gh]], 0.4, 10, 8),
    apt: litTex(6.4, M.aptFloor, [[0.35, 0.35, 2.1, 2.05], [3.75, 0.35, 2.1, 2.05], [2.95, 0.75, 0.5, 1.2]], 0.55)
  };
}
let MAT = null, envSrc = null, envDone = false;
function makeMaterials() {
  const brick = makeTex(cbbWallTex(M.villaFloor, M.villaBay, M.villaWin, true));
  const office = makeTex(cbbWallTex(M.officeFloor, M.officeBay, M.officeWin, false));
  const glass = makeTex(cbbGlassTex());
  const apt = makeTex(cbbAptTex());
  // 바닥 재질: 사진 한 장 = 실제 몇 m (세상 좌표 x,z를 그대로 무늬 좌표로 써서 이음매 없이)
  const groundTex = (img, color) => {
    if (!img) return new THREE.MeshStandardMaterial({ color, roughness: 0.95, depthWrite: false });
    const t = new THREE.Texture(img); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso(); t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, depthWrite: false });
  };
  const flat = (color, opacity = 1) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, depthWrite: false, transparent: opacity < 1, opacity });
  // 건물 재질: 빛·그림자를 받는 재질 + 건물마다 다른 벽 색(꼭짓점 색으로 곱해요)
  const std = o => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true, ...o });
  const wallM = o => tintMask(std(o));
  // 유리에 비치는 하늘: 하늘 사진(위쪽 절반)으로 360° 반사 그림을 만듦
  let env = null;
  if (texImg.sky) {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const g = c.getContext('2d');
    g.fillStyle = '#8d8a84'; g.fillRect(0, 0, 2048, 1024);
    g.drawImage(texImg.sky, 0, 0, 2048, 1024 * (90 + TEX.skyBelow) / 180);
    env = new THREE.CanvasTexture(c); env.mapping = THREE.EquirectangularReflectionMapping; env.colorSpace = THREE.SRGBColorSpace;
  }
  envSrc = env;
  const lit = windowLights(), L = k => ({ emissiveMap: lit[k], emissive: 0xffffff, emissiveIntensity: 0 });
  MAT = {
    brick: { tex: brick, m: wallM({ map: brick.t, roughness: 0.85, ...L('brick') }), cast: true },
    office: { tex: office, m: wallM({ map: office.t, roughness: 0.85, ...L('office') }), cast: true },
    glass: { tex: glass, m: wallM({ map: glass.t, roughness: 0.25, metalness: 0.3, ...L('glass') }), cast: true },
    apt: { tex: apt, m: wallM({ map: apt.t, roughness: 0.85, ...L('apt') }), cast: true },
    roof: { m: std({ roughness: 0.95 }), cast: true },
    deco: { m: std({ roughness: 0.7 }), cast: true },      // 옥상 설비·버스 정류장·의자
    land: { o: -50 },                                      // 바닥 그림(잔디·공원·물·주차장)은 buildLand에서
    // 바닥: 그리는 순서(renderOrder)로 위아래를 정해요 (인도 → 연석 → 차도 → 차선 → 내 길)
    // City Builder Bits 느낌: 밝은 회색 보도블록 + 짙은 청회색 차도 + 흰 연석
    walk: { m: groundTex(groundImg('#b7bcc2', 'rgba(70,78,90,.28)', 1, 2), 0xb7bcc2), o: -40, photo: 2 },
    curb: { m: flat(0xe2e4e6), o: -35 },
    road: { m: groundTex(groundImg('#525a65', null, 1, 4, 1), 0x525a65), o: -30, photo: 4 },
    alley: { m: groundTex(groundImg('#8f969e', 'rgba(50,56,66,.22)', 1.5, 3), 0x8f969e), o: -30, photo: 3 },
    yellow: { m: flat(0xf5c542), o: -20 },
    white: { m: flat(0xf7f7f2), o: -20 },
    route: { m: new THREE.MeshBasicMaterial({ color: 0xe8467c, transparent: true, opacity: 0.6, depthWrite: false }), o: 10 },
  };
  // 다리 위·파인 길 바닥: 같은 무늬지만 깊이를 써서 건물·기둥과 제대로 앞뒤가 맞아요
  const deep = k => { const m = MAT[k].m.clone(); m.depthWrite = true; return { m, o: 0, photo: MAT[k].photo }; };
  MAT.deckRoad = deep('road'); MAT.deckWalk = deep('walk');
}

/* ---- 건물 만들기: 지도 데이터의 바닥 모양 + 높이(m) → 벽·지붕 ---- */
let city = null, builtAt = null, builtT = 0, dirty = true;
function slabWidth(p) {   // 바닥 모양의 짧은 쪽 폭(m): 가장 긴 변 방향으로 돌려서 잰 두께
  let best = 0, ang = 0;
  for (let i = 0; i < p.length - 1; i++) { const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); if (L > best) { best = L; ang = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]); } }
  const s = Math.sin(ang), c = Math.cos(ang); let lo = Infinity, hi = -Infinity;
  for (const q of p) { const v = -s * q[0] + c * q[1]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return hi - lo;
}

/* ---- 바닥(도로·인도·차선·내 길)도 실제 미터로: 무늬 좌표 = 세상 좌표(m) ÷ 사진 한 장 크기(m) ---- */
function tri(arr, A, B, C, y, photo) {
  if ((B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) < 0) [B, C] = [C, B];   // 위를 보게
  for (const q of [A, B, C]) arr.push(q[0], y, q[1], 0, 1, 0, photo ? q[0] / photo : 0, photo ? q[1] / photo : 0);
}
function ribbon(arr, pts, hw, y = 0, photo = 0, off = 0, caps = true) {   // 선을 폭 2·hw 띠로 (off = 가운데에서 옆으로 m)
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
    const nx = -dz / L, nz = dx / L, o1 = off - hw, o2 = off + hw;
    const A = [a[0] + nx * o1, a[1] + nz * o1], B = [b[0] + nx * o1, b[1] + nz * o1], C = [b[0] + nx * o2, b[1] + nz * o2], D = [a[0] + nx * o2, a[1] + nz * o2];
    tri(arr, A, B, C, y, photo); tri(arr, A, C, D, y, photo);
  }
  if (caps) for (const c of pts) {   // 꺾이는 곳 틈 메우기: 둥근 이음
    for (let k = 0; k < 6; k++) {
      const t0 = k / 6 * Math.PI * 2, t1 = (k + 1) / 6 * Math.PI * 2;
      tri(arr, c, [c[0] + Math.cos(t0) * hw, c[1] + Math.sin(t0) * hw], [c[0] + Math.cos(t1) * hw, c[1] + Math.sin(t1) * hw], y, photo);
    }
  }
}
let junc = new Map();   // 교차로 [x, z, 반지름]을 20m 칸마다 모아 둠: 이 안에서는 차선을 그리지 않아요 (실제 도로처럼)
function nearJunc(p) {
  const cx = Math.floor(p[0] / 20), cz = Math.floor(p[1] / 20);
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++)
    for (const j of junc.get((cx + i) + ',' + (cz + k)) || []) if ((p[0] - j[0]) ** 2 + (p[1] - j[1]) ** 2 < j[2] * j[2]) return true;
  return false;
}
function dashes(arr, pts, w, off, on = 1e9, gap = 0) {   // 차선: on m 칠하고 gap m 띄우기 (기본 = 실선), 교차로 안은 건너뜀
  let phase = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
    const nx = -(b[1] - a[1]) / L * off, nz = (b[0] - a[0]) / L * off;
    let s = 0;
    while (s < L) {
      const inDash = phase < on, len = Math.min(L - s, 2, inDash ? on - phase : on + gap - phase);   // 2m씩 잘라서 교차로 검사
      const p = t => [a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L];
      const mid = p(s + len / 2);
      if (inDash && !nearJunc([mid[0] + nx, mid[1] + nz])) ribbon(arr, [p(s), p(s + len)], w / 2, 0, 0, off, false);
      s += len; phase = (phase + len) % (on + gap);
    }
  }
}
function zebra(arr, a, b, hw, at) {   // 횡단보도: 길 방향으로 3m 길이 흰 막대를 0.9m 간격으로 길 폭만큼
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < at + 2) return;
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  zebraAt(arr, [a[0] + dx * at, a[1] + dz * at], dx, dz, hw);
}
function zebraAt(arr, c, dx, dz, hw) {
  const seg = [[c[0] - dx * 1.5, c[1] - dz * 1.5], [c[0] + dx * 1.5, c[1] + dz * 1.5]];
  for (let o = -hw + 0.6; o <= hw - 0.4; o += 0.9) ribbon(arr, seg, 0.225, 0, 0, o, false);
}
const SEG_CELL = 20, segGrids = new WeakMap();
function segGrid(lines) {   // 길 조각을 20m 칸마다 모아 둬요 (가까운 길 찾기를 전부 훑지 않고 근처 칸만 보게)
  let G = segGrids.get(lines); if (G) return G;
  G = new Map(); segGrids.set(lines, G);
  for (const L of lines) for (let i = 0; i < L.pts.length - 1; i++) {
    const a = L.pts[i], b = L.pts[i + 1];
    for (let x = Math.floor(Math.min(a[0], b[0]) / SEG_CELL); x <= Math.floor(Math.max(a[0], b[0]) / SEG_CELL); x++)
      for (let z = Math.floor(Math.min(a[1], b[1]) / SEG_CELL); z <= Math.floor(Math.max(a[1], b[1]) / SEG_CELL); z++) {
        const k = x * 100003 + z; let c = G.get(k); if (!c) G.set(k, c = []); c.push(L, i);
      }
  }
  return G;
}
function nearestSeg(lines, p, maxD, carOnly = true) {   // p에서 가장 가까운 길 조각 {L, a, b, t, d, side}
  const G = segGrid(lines), n = Math.ceil(maxD / SEG_CELL), cx = Math.floor(p[0] / SEG_CELL), cz = Math.floor(p[1] / SEG_CELL);
  let best = null;
  for (let x = cx - n; x <= cx + n; x++) for (let z = cz - n; z <= cz + n; z++) {
    const c = G.get(x * 100003 + z); if (!c) continue;
    for (let j = 0; j < c.length; j += 2) {
      const L = c[j], i = c[j + 1]; if (carOnly && !L.car) continue;
      const a = L.pts[i], b = L.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz; if (l2 < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
      const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
      if (d < maxD && (!best || d < best.d)) best = { L, a, b, t, d, side: Math.sign(dx * (p[1] - a[1]) - dz * (p[0] - a[0])) || 1 };
    }
  }
  return best;
}
const CAR = c => !['path', 'pedestrian', 'track'].includes(c);
function tileLines() {   // 지도 타일의 길 (오픈스트리트맵 원본을 아직 못 받았을 때)
  let fs; try { fs = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' }); } catch { return []; }
  const [hx, hz] = toLocal(focus()), seen = new Set();
  const lines = [];
  for (const f of fs) {
    const P = f.properties, cls = P.class;
    if (!(cls in M.road) || P.indoor) continue;
    const tu = P.brunnel === 'tunnel', br = P.brunnel === 'bridge';
    const g = f.geometry, parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const part of parts) {
      const key = cls + part[0].join() + part.at(-1).join(); if (seen.has(key)) continue; seen.add(key);   // 타일마다 겹쳐 오는 같은 선
      const pts = part.map(toLocal);
      if (!pts.some(p => Math.hypot(p[0] - hx, p[1] - hz) < M.roadRadius)) continue;
      lines.push({ cls, pts, w: M.road[cls], car: CAR(cls), tu, br, layer: +P.layer || 0, steps: P.subclass === 'steps' });
    }
  }
  return lines;
}
function buildGround(acc, lines, crossings) {
  for (const L of lines) if (L.car) ribbon(acc.walk, L.pts, L.w / 2 + M.walkW, 0, MAT.walk.photo);
  for (const L of lines) if (L.car) ribbon(acc.curb, L.pts, L.w / 2 + 0.25);
  for (const L of lines) L.car ? ribbon(acc.road, L.pts, L.w / 2, 0, MAT.road.photo) : ribbon(acc.alley, L.pts, L.w / 2, 0, MAT.alley.photo);
  // 교차로 찾기: 차도 두 개 이상이 같은 점을 지나면 교차로. 반지름 = 만나는 길 중 가장 넓은 길의 절반 + 1.5m
  const cnt = new Map(), key = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  for (const L of lines) if (L.car) for (const p of L.pts) {
    const k = key(p), e = cnt.get(k) || { p, n: 0, w: 0, ids: new Set() };
    if (!e.ids.has(L)) { e.ids.add(L); e.n++; e.w = Math.max(e.w, L.w); } cnt.set(k, e);
  }
  junc = new Map();
  for (const e of cnt.values()) if (e.n >= 2) { const k = Math.floor(e.p[0] / 20) + ',' + Math.floor(e.p[1] / 20); if (!junc.has(k)) junc.set(k, []); junc.get(k).push([e.p[0], e.p[1], e.w / 2 + 1.5]); }
  const isJ = p => { const e = cnt.get(key(p)); return e && e.n >= 2 ? e : null; };
  for (const L of lines) {
    if (!L.car) continue;
    const hw = L.w / 2;
    if (L.lanes >= 2 || L.w >= 13) {   // 큰길: 차선 수만큼 (지도에 차선 수가 있으면 그대로)
      const n = L.lanes || Math.max(2, 2 * Math.round(L.w / 6.8)), lw = L.w / n;
      if (L.oneway) for (let k = 1; k < n; k++) dashes(acc.white, L.pts, 0.15, -hw + k * lw, 5, 8);   // 일방통행: 흰 점선만
      else {   // 가운데 노란 겹선 + 양쪽 차선 흰 점선
        dashes(acc.yellow, L.pts, 0.15, -0.17); dashes(acc.yellow, L.pts, 0.15, 0.17);
        for (let k = 1; k < n / 2; k++) { dashes(acc.white, L.pts, 0.15, k * lw, 5, 8); dashes(acc.white, L.pts, 0.15, -k * lw, 5, 8); }
      }
      if (L.w >= 11) { dashes(acc.white, L.pts, 0.15, hw - 0.35); dashes(acc.white, L.pts, 0.15, -(hw - 0.35)); }   // 가장자리 흰 실선
    } else if (L.cls === 'tertiary' || L.cls === 'secondary') dashes(acc.yellow, L.pts, 0.15, 0);   // 중간 길: 가운데 노란 선
    else if (L.cls === 'minor' && L.w >= 5) dashes(acc.white, L.pts, 0.12, 0, 3, 5);   // 동네 길: 가운데 흰 점선
    // 횡단보도: 지도에 실제 위치가 있으면 그 자리에만 (아래), 없으면 넓은 길이 교차로에 닿는 끝마다
    if (!crossings?.length && L.w >= 11) {
      const P = L.pts, s = isJ(P[0]), e = isJ(P.at(-1));
      if (s) zebra(acc.white, P[0], P[1], hw, s.w / 2 + 3.5);
      if (e) zebra(acc.white, P.at(-1), P.at(-2), hw, e.w / 2 + 3.5);
    }
  }
  for (const c of crossings || []) {   // 오픈스트리트맵의 진짜 횡단보도 자리
    const s = nearestSeg(lines, c, 6); if (!s || s.L.w < 5) continue;
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), dx = (s.b[0] - s.a[0]) / L, dz = (s.b[1] - s.a[1]) / L;
    zebraAt(acc.white, [s.a[0] + dx * L * s.t, s.a[1] + dz * L * s.t], dx, dz, s.L.w / 2);
  }
}
let routeMesh = null, routeFor = null, routeOrigin = null;
function buildRoute() {   // 내 길: 바닥에 깔린 분홍 띠 (폭 1.2m)
  if (routeMesh) { scene.remove(routeMesh); routeMesh.traverse(o => o.geometry?.dispose()); routeMesh = null; }
  routeFor = route; routeOrigin = origin;
  if (!route || !MAT) return;
  MAT.route.m.color.set(route.color || 0xe8467c);   // 버스·지하철 구간은 그 노선 색 (걷는 길은 분홍)
  const walkLeg = !route.color;
  const pts = densify(route.coords.map(toLocal), 2), hs = walkLeg ? heightsOf(pts) : pts.map(() => 0), arr = [];
  ribbonH(arr, pts, hs, route.color ? 0.9 : 0.6, 0, 0.02);
  routeMesh = meshOf(arr, MAT.route);
  // 가는 방향 흰 화살표(꺾쇠)를 5m마다 분홍 띠 위에 그려요
  const ar = [], STEP = 5, w = 0.17;
  let acc = STEP / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, nx = -dz, nz = dx;
    for (; acc < L; acc += STEP) {
      const P = [a[0] + dx * acc, a[1] + dz * acc], T = [P[0] + dx * 0.3, P[1] + dz * 0.3];
      for (const sd of [1, -1]) {
        const Lp = [P[0] - dx * 0.25 + nx * 0.42 * sd, P[1] - dz * 0.25 + nz * 0.42 * sd];
        const T2 = [T[0] - dx * w * 1.6, T[1] - dz * w * 1.6], L2 = [Lp[0] - dx * w, Lp[1] - dz * w];
        const yh = 0.035 + (hs[i] + (hs[i + 1] - hs[i]) * acc / L); tri(ar, Lp, T, T2, yh, 0); tri(ar, Lp, T2, L2, yh, 0);
      }
    }
    acc -= L;
  }
  ARROW_MAT ||= { m: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false }), o: 11 };
  if (ar.length) { const am = meshOf(ar, ARROW_MAT); am.receiveShadow = false; routeMesh.add(am); }
  // 대중교통: 지금 구간만이 아니라 처음부터 끝까지 모든 구간을 옅게 같이 그려요 (걷기 = 분홍, 타는 길 = 노선 색)
  if (typeof trip !== 'undefined' && trip && route.leg) for (const l of trip.legs) {
    if (l === route.leg || l.coords.length < 2) continue;
    const c = l.walk ? '#e8467c' : l.color;
    const mat = LEG_MAT[c] ||= { m: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.42, depthWrite: false }), o: 9 };
    const a2 = [], lp = densify(l.coords.map(toLocal), 3); ribbonH(a2, lp, l.walk ? heightsOf(lp) : lp.map(() => 0), l.walk ? 0.45 : 0.8, 0, 0.015);
    const lm = meshOf(a2, mat); lm.receiveShadow = false; routeMesh.add(lm);
  }
  scene.add(routeMesh);
}
const LEG_MAT = {};
let ARROW_MAT = null;
function densify(pts, step) {   // 점 사이를 step m 이하로 촘촘하게 (높이를 점마다 맞추려고)
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
function heightsOf(pts) {   // 걷는 길 점마다 높이 (그 방향으로 놓인 육교·경사로·지하보도만)
  return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; return elevAtLocal(p, deg(Math.atan2(b[0] - a[0], -(b[1] - a[1])))); });
}
function meshOf(arr, mat, stride = 8) {   // stride 11 = 위치·법선·무늬 좌표 + 색
  const buf = new THREE.InterleavedBuffer(new Float32Array(arr), stride), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
  geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(buf, 3, 3));
  geo.setAttribute('uv', new THREE.InterleavedBufferAttribute(buf, 2, 6));
  if (stride === 11) geo.setAttribute('color', new THREE.InterleavedBufferAttribute(buf, 3, 8));
  const mesh = new THREE.Mesh(geo, mat.m); mesh.frustumCulled = false; mesh.renderOrder = mat.o ?? 0;
  mesh.castShadow = !!mat.cast; mesh.receiveShadow = true;
  return mesh;
}
/* ======== 오픈스트리트맵 원본 자료 (Overpass) ========
   SMASH 대학교 게임이 쓰는 방법: 지도 타일(화면용으로 간략하게 줄인 모양)이 아니라 오픈스트리트맵 원본에서
   건물 모양·층수·지붕 모양·색, 길 폭·차선 수, 공원·잔디·물, 나무, 버스 정류장·가로등·횡단보도를 직접 받아서 3D로 세워요. */
const OSM = { at: null, data: null, busy: false, failT: -1e9 };
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const num = v => { const x = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : null; };
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function pipLL(p, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function ringArea(r) { let A = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; A += a[0] * b[1] - b[0] * a[1]; } return A / 2; }
function segDist(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)); return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]); }
const sameLL = (a, b) => a[0] === b[0] && a[1] === b[1];

/* 받은 자료는 이 기기(IndexedDB)에 저장해 둬요: 공용 서버가 느려서(30초 넘게 걸리기도 함) 같은 동네는 다음부터 바로 */
const idb = (() => {
  let db = null;
  const open = () => db || (db = new Promise((ok, no) => { const r = indexedDB.open('gilchi3d', 1); r.onupgradeneeded = () => r.result.createObjectStore('osm'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
  const tx = (mode, fn) => open().then(d => new Promise((ok, no) => { const t = d.transaction('osm', mode), q = fn(t.objectStore('osm')); t.oncomplete = () => ok(q?.result); t.onerror = () => no(t.error); }));
  return { get: k => tx('readonly', s => s.get(k)).catch(() => null), set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => null) };
})();
const OSM_CELL = 300;   // 자료 범위의 가운데를 300m 칸에 맞춰요 → 조금 움직여도 같은 자료(저장본)를 다시 써요
function osmCenter(ll) {
  const sy = OSM_CELL / 111320, sx = OSM_CELL / (111320 * Math.cos(rad(37.5)));
  return [Math.round(ll[0] / sx) * sx, Math.round(ll[1] / sy) * sy];
}
/* ======== 브이월드 건물 (국토교통부 도로명주소 건물: 전국 건물 모양 + 지상 층수 + 건물 이름) ========
   오픈스트리트맵 공용 서버(Overpass)가 자주 꽉 차서 실패하면, 지도 타일에는 작은 건물이 많이 빠져 있어서 골목이 텅 비어 보였어요.
   브이월드는 빠르고(0.1초대) 빠진 건물이 거의 없어요. 키는 gilchi-map.pages.dev 에서만 돼요 (JSONP 방식으로 받아요) */
const VW_KEY = '40A6ABB5-DD26-40AF-88C1-B69575B40B20';
const VW = { at: null, data: null, busy: false, failT: -1e9, failKey: null };
let vwSeq = 0;
function jsonp(url, ms = 15000) {
  return new Promise((ok, no) => {
    const cb = '__vw' + (++vwSeq) + '_' + Date.now(), s = document.createElement('script');
    const end = () => { delete window[cb]; s.remove(); clearTimeout(t); };
    const t = setTimeout(() => { end(); no('timeout'); }, ms);
    window[cb] = d => { end(); ok(d); };
    s.charset = 'euc-kr';   // 브이월드는 한글을 EUC-KR로 보내요 (안 맞추면 건물 이름이 깨져요)
    s.onerror = () => { end(); no('load'); };
    s.src = url + '&callback=' + cb; document.head.appendChild(s);
  });
}
async function loadVW(ll) {
  const c = osmCenter(ll), key = 'vw1:' + c.map(v => v.toFixed(5)).join(',');
  if (VW.busy || (VW.at && sameLL(VW.at, c)) || (VW.failKey === key && performance.now() - VW.failT < 30000)) return;
  VW.busy = true;
  const done = D => { VW.data = D; VW.at = c; VW.busy = false; dirty = true; builtT = 0; builtAt = null; };
  const saved = await idb.get(key);
  if (saved && Date.now() - saved.t < 30 * 864e5) { done(saved.D); return; }
  const R = M.osmRadius + 40, dLat = R / 111320, dLng = R / (111320 * Math.cos(rad(c[1])));
  const box = [c[0] - dLng, c[1] - dLat, c[0] + dLng, c[1] + dLat].map(v => v.toFixed(6)).join(',');
  const url = p => `https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LT_C_SPBD&key=${VW_KEY}&domain=${encodeURIComponent(location.origin)}`
    + `&format=json&size=1000&page=${p}&geometry=true&attribute=true&crs=EPSG:4326&columns=gro_flo_co,buld_nm,bd_mgt_sn&geomFilter=BOX(${box})`;
  try {
    const first = await jsonp(url(1)), res = first?.response;
    if (res?.status === 'NOT_FOUND') { const D = { blds: [] }; idb.set(key, { t: Date.now(), D }); done(D); return; }
    if (res?.status !== 'OK') throw res?.error?.text || res?.status || 'bad';
    const pages = Math.min(12, +res.page.total || 1), all = [first];
    for (let p = 2; p <= pages; p += 4) all.push(...await Promise.all([p, p + 1, p + 2, p + 3].filter(x => x <= pages).map(x => jsonp(url(x)))));
    const blds = [];
    for (const j of all) for (const f of j?.response?.result?.featureCollection?.features || []) {
      const g = f.geometry; if (!g) continue;
      const polys = (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).map(rs => rs.map(r => r.map(p => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6])));
      if (!polys.length) continue;
      const P = f.properties || {}, lv = +P.gro_flo_co || null, nm = String(P.buld_nm || '').trim();
      blds.push({ id: 'vw' + (P.bd_mgt_sn || f.id), polys, t: { building: 'yes', ...(lv ? { 'building:levels': String(lv) } : {}), ...(nm ? { name: nm } : {}) } });
    }
    const D = { blds };
    idb.set(key, { t: Date.now(), D });
    done(D);
  } catch (e) { console.warn('브이월드 건물 실패', e); VW.busy = false; VW.failT = performance.now(); VW.failKey = key; }
}
async function loadOSM(ll) {
  const c = osmCenter(ll), key = 'v3:' + c.map(v => v.toFixed(5)).join(',');
  if (OSM.busy || (OSM.at && sameLL(OSM.at, c)) || (OSM.failKey === key && performance.now() - OSM.failT < 25000)) return;
  OSM.busy = true;
  const done = D => { OSM.data = D; OSM.at = c; OSM.busy = false; dirty = true; builtT = 0; builtAt = null; };
  const saved = await idb.get(key);
  if (saved && Date.now() - saved.t < 30 * 864e5) { done(saved.D); return; }   // 30일 안에 받은 자료
  const dLat = M.osmRadius / 111320, dLng = M.osmRadius / (111320 * Math.cos(rad(c[1])));
  const bb = [c[1] - dLat, c[0] - dLng, c[1] + dLat, c[0] + dLng].map(v => v.toFixed(6)).join(',');
  const q = `[out:json][timeout:60][bbox:${bb}];(
    way[building];way["building:part"];relation[building][type=multipolygon];
    way[highway];way[railway~"^(subway|rail|light_rail|monorail)$"];way[public_transport=platform];way[landuse];way[leisure];way[natural];way[amenity~"^(parking|school|university|college|kindergarten)$"];
    relation[landuse][type=multipolygon];relation[leisure][type=multipolygon];relation[natural][type=multipolygon];
    node[natural=tree];node[highway~"^(crossing|bus_stop|street_lamp)$"];node[amenity=bench];node[railway=subway_entrance];
    node[name][shop];node[name][amenity~"^(restaurant|cafe|fast_food|bar|pub|bank|pharmacy|hospital|clinic|dentist|post_office|police|library|cinema|fuel|ice_cream|school|kindergarten)$"];
  );out geom qt;`;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!res.ok) continue;
      const D = parseOSM(await res.json());
      idb.set(key, { t: Date.now(), D });
      done(D); return;
    } catch (e) { console.warn('Overpass 실패', url, e); }
  }
  OSM.busy = false; OSM.failT = performance.now(); OSM.failKey = key;
}
/* 원본을 받기 전엔 지도 타일에 들어 있는 공원·숲·물·학교·운동장·버스 정류장으로 바닥과 나무를 그려요 */
function tileData() {
  const q = layer => { try { return map.querySourceFeatures('openmaptiles', { sourceLayer: layer }); } catch { return []; } };
  const LC = { grass: 'grass', wood: 'wood', sand: 'sand', farmland: 'grass', wetland: 'grass' };
  const LU = { residential: 'urban', commercial: 'urban', retail: 'urban', school: 'school', university: 'school', college: 'school', kindergarten: 'school', pitch: 'pitch', playground: 'play', track: 'track', cemetery: 'grass', stadium: 'pitch', garages: 'parking' };
  const areas = [], seen = new Set();
  for (const layer of ['landuse', 'landcover', 'park', 'water']) for (const f of q(layer)) {
    const p = f.properties, k = layer === 'water' ? (p.brunnel === 'tunnel' ? null : 'water') : layer === 'park' ? 'grass' : layer === 'landcover' ? LC[p.class] : LU[p.class];
    const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
    if (!k || !polys) continue;
    const id = k + JSON.stringify(polys[0][0].slice(0, 3)) + polys[0][0].length; if (seen.has(id)) continue; seen.add(id);   // 타일마다 겹쳐 오는 같은 모양
    areas.push({ k, polys });
  }
  const nodes = [];
  for (const f of q('poi')) if (f.properties.subclass === 'bus_stop' && f.geometry.type === 'Point') nodes.push({ ll: f.geometry.coordinates, t: { highway: 'bus_stop' } });
  const rails = [];
  for (const f of q('transportation')) if (['rail', 'transit'].includes(f.properties.class) && f.properties.brunnel === 'bridge') {
    const g = f.geometry; for (const part of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) rails.push(part);
  }
  return { areas, trees: [], rows: [], nodes, rails, tile: true };
}
function joinWays(ws) {   // 여러 조각으로 나뉜 테두리를 이어 붙여 닫힌 고리로
  const out = []; ws = ws.map(w => w.slice());
  while (ws.length) {
    let cur = ws.shift(), guard = 0;
    while (!sameLL(cur[0], cur.at(-1)) && guard++ < 500) {
      const i = ws.findIndex(w => sameLL(w[0], cur.at(-1)) || sameLL(w.at(-1), cur.at(-1))); if (i < 0) break;
      const w = ws.splice(i, 1)[0];
      cur = cur.concat(sameLL(w[0], cur.at(-1)) ? w.slice(1) : w.reverse().slice(1));
    }
    if (cur.length >= 4) out.push(cur);
  }
  return out;
}
function relPolys(e) {
  const outer = [], inner = [];
  for (const m of e.members || []) if (m.type === 'way' && m.geometry) (m.role === 'inner' ? inner : outer).push(m.geometry.map(p => [p.lon, p.lat]));
  const I = joinWays(inner);
  return joinWays(outer).map(o => [o, ...I.filter(h => pipLL(h[0], o))]);
}
function landClass(t) {
  const l = t.landuse, s = t.leisure, n = t.natural, a = t.amenity;
  if (n === 'water' || l === 'reservoir' || l === 'basin' || s === 'swimming_pool') return 'water';
  if (s === 'track') return 'track';
  if (s === 'pitch' || s === 'stadium') return 'pitch';
  if (s === 'playground') return 'play';
  if (l === 'forest' || n === 'wood') return 'wood';
  if (['park', 'garden', 'golf_course'].includes(s) || ['grass', 'meadow', 'village_green', 'recreation_ground', 'cemetery', 'flowerbed'].includes(l) || ['grassland', 'scrub', 'heath'].includes(n)) return 'grass';
  if (a === 'parking' || l === 'garages') return 'parking';
  if (['school', 'university', 'college', 'kindergarten'].includes(a) || l === 'education') return 'school';
  if (l === 'construction' || l === 'brownfield') return 'dirt';
  if (n === 'sand' || n === 'beach') return 'sand';
  if (t.highway) return 'plaza';
  if (['residential', 'commercial', 'retail'].includes(l)) return 'urban';
  return null;
}
function parseOSM(j) {
  const D = { blds: [], roads: [], areas: [], trees: [], rows: [], nodes: [], rails: [], railAll: [], plats: [] };
  for (const e of j.elements || []) {
    const t = e.tags || {};
    if (e.type === 'node') { if (t.natural === 'tree') D.trees.push([e.lon, e.lat]); else D.nodes.push({ ll: [e.lon, e.lat], t }); continue; }
    const line = e.type === 'way' && e.geometry ? e.geometry.map(p => [p.lon, p.lat]) : null;
    const closed = !!line && line.length >= 4 && sameLL(line[0], line.at(-1));
    const polys = e.type === 'relation' ? relPolys(e) : closed ? [[line]] : null;
    if ((t.building && t.building !== 'no') || t['building:part']) {
      if (polys?.length && t.location !== 'underground' && !(+t.layer < 0)) D.blds.push({ id: e.type + e.id, polys, t, part: !!t['building:part'] && !t.building });
      continue;
    }
    if (line && (t.public_transport === 'platform' || t.highway === 'platform') && !t.railway) { D.plats.push({ pts: line, closed, t: { bus: t.bus, name: t.name } }); continue; }   // 버스 승강장(중앙차로 섬 등)
    if (t.highway && line && !(closed && t.area === 'yes')) { D.roads.push({ pts: line, t }); continue; }
    if (t.railway && line) {
      const br = !!t.bridge && t.bridge !== 'no', tu = (!!t.tunnel && t.tunnel !== 'no') || +t.layer < 0;
      D.railAll.push({ pts: line, br, tu });                     // 선로가 땅속인지(지하철 안 보여 주기)·다리 위인지 알아보는 데 써요
      if (br) D.rails.push(line);                                // 고가 선로(지하철 다리)
      continue;
    }
    if (t.natural === 'tree_row' && line) { D.rows.push(line); continue; }
    const k = landClass(t); if (k && polys) D.areas.push({ k, polys });
  }
  // 건물 부분(building:part)으로 나눠 그린 건물은 바깥 윤곽은 빼고 부분만 세워요 (오픈스트리트맵 3D 규칙)
  const parts = D.blds.filter(b => b.part).map(b => { const r = b.polys[0][0]; return r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]); });
  if (parts.length) D.blds = D.blds.filter(b => {
    if (b.part) return true;
    const r = b.polys[0][0]; let x0 = 180, x1 = -180, y0 = 90, y1 = -90; for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    return !parts.some(c => c[0] > x0 && c[0] < x1 && c[1] > y0 && c[1] < y1 && pipLL(c, r));
  });
  return D;
}

/* ---- 건물 높이·겉모습 정하기 (한국 도시 기준 어림값 포함) ---- */
const PITCH_TYPES = ['house', 'detached', 'semidetached_house', 'bungalow', 'cabin', 'hut', 'farm', 'temple', 'shrine', 'church', 'chapel', 'barn'];
const BIG_TYPES = ['commercial', 'office', 'retail', 'school', 'university', 'college', 'hospital', 'public', 'civic', 'government', 'hotel', 'train_station', 'transportation'];
function bldHeight(t, area, slab) {
  const typ = t.building && t.building !== 'yes' ? t.building : t['building:part'] && t['building:part'] !== 'yes' ? t['building:part'] : 'yes';
  const FH = typ === 'apartments' ? 2.8 : BIG_TYPES.includes(typ) ? 3.6 : ['industrial', 'warehouse', 'factory'].includes(typ) ? 4.5 : 3.0;
  let lv = num(t['building:levels']), h = num(t.height), est = false;
  if (h == null && lv == null) {   // 층수가 비어 있으면 종류·크기로 어림 (SMASH도 이렇게 채워요)
    est = true;
    lv = ['garage', 'garages', 'shed', 'kiosk', 'hut', 'roof', 'carport', 'toilets', 'container', 'service', 'cabin'].includes(typ) ? 1
      : PITCH_TYPES.includes(typ) || typ === 'kindergarten' ? 2
      : typ === 'apartments' ? (area > 350 && slab < M.aptSlab ? 15 : 5)
      : ['residential', 'terrace', 'dormitory'].includes(typ) ? 4
      : ['commercial', 'retail', 'office', 'hotel'].includes(typ) ? (area > 1500 ? 8 : 4)
      : BIG_TYPES.includes(typ) ? 5
      : ['industrial', 'warehouse', 'factory'].includes(typ) ? 2
      : area < 60 ? 1 : area < 200 ? 3 : area < 800 ? 4 : 6;
  }
  let top = h ?? lv * FH + (t.building === 'roof' ? 0 : 0.6);
  let base = num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * FH : 0);
  if (t.building === 'roof' || t['building:part'] === 'roof') base = Math.max(base, top - 0.5);   // 주유소 지붕 같은 덮개
  // 지붕 모양
  let shape = t['roof:shape'], pitch = null;
  shape = { 'half-hipped': 'hipped', gambrel: 'hipped', mansard: 'hipped', saltbox: 'gabled', side_hipped: 'hipped' }[shape] || shape;
  if (!shape && PITCH_TYPES.includes(typ) && lv <= 3 && area < 500) shape = 'auto';
  if (['gabled', 'hipped', 'pyramidal', 'auto'].includes(shape)) {
    pitch = { shape, rise: num(t['roof:height']) };
    if (h != null && pitch.rise) top = Math.max(base + 2, h - pitch.rise);
  }
  return { top, base, typ, est, pitch, lv };
}
function bldKind(t, typ, top, slab, seed) {
  const mat = t['building:material'] || t['building:facade:material'];
  if (mat === 'glass' || mat === 'mirror') return 'glass';
  if (mat === 'brick') return 'brick';
  if (top >= 24 && slab < M.aptSlab && !['office', 'commercial', 'hotel'].includes(typ)) return 'apt';   // 길쭉하고 높은 건물 = 아파트
  if (typ === 'apartments' && top >= 24) return 'apt';
  if (top >= M.glassFrom) return 'glass';
  if (BIG_TYPES.includes(typ) || top >= M.officeFrom || ['concrete', 'plaster', 'stone'].includes(mat)) return 'office';
  if (PITCH_TYPES.includes(typ) || typ === 'residential' || typ === 'apartments') return seed % 4 === 0 ? 'office' : 'brick';
  return seed % 3 === 0 ? 'office' : 'brick';
}
const C3 = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };   // 꼭짓점 색은 선형(빛 계산용) 값
const WALL_TINT = {   // City Builder Bits 건물 색: 벽돌 빨강·주황·자주, 남색, 초록, 겨자색 / 큰 건물은 크림·청회색
  brick: ['#b4553a', '#c46a35', '#8f3c35', '#2f5172', '#2c7356', '#c99a3c', '#a5473a', '#3d6380', '#b8633f'].map(C3),
  office: ['#c9654a', '#3f6688', '#3d8467', '#d1a24c', '#b9553f', '#577a96', '#d8cdb8', '#4f7f8f', '#c47b45'].map(C3),
  glass: ['#ffffff'].map(C3),
  apt: ['#f4e3c4', '#cfe3f0', '#f6d6c4', '#d4ebd8', '#efe7da', '#e6d3ea'].map(C3),
};
const ROOF_FLAT = ['#6e767f', '#7a828b', '#646c75', '#858d95', '#5f6770'].map(C3);
const ROOF_PITCH = ['#a5523a', '#5a6470', '#7a3d2f', '#4d5560', '#8e4a34'].map(C3);
function colorTag(v, fallback) { if (!v) return fallback; try { const c = new THREE.Color(); c.setStyle(v.replace(/^([0-9a-f]{6})$/i, '#$1')); return [c.r, c.g, c.b]; } catch { return fallback; } }
function makeRec(polys, H, seed, t) {
  const outer = polys[0][0], area = Math.abs(ringArea(outer)), slab = slabWidth(outer.concat([outer[0]]));
  const R = rnd(seed), kind = bldKind(t, H.typ, H.top, slab, seed);
  const pick = a => a[Math.floor(R() * a.length)];
  let wall = pick(WALL_TINT[kind]);
  if (t['building:colour'] && kind !== 'glass') {   // 지도에 벽 색이 있으면 그 색으로 (벽돌은 반만 섞어요)
    const c = colorTag(t['building:colour'], null);
    if (c) { const m = Math.max(...c, 0.05), k = Math.min(1.15, 0.95 / m); wall = kind === 'brick' ? wall.map((v, i) => (v + c[i] * k) / 2) : c.map(v => v * k); }
  }
  const pitched = H.pitch && polys.length === 1 && polys[0].length === 1 && outer.length >= 3;
  const roofC = colorTag(t['roof:colour'], pick(pitched ? ROOF_PITCH : ROOF_FLAT));
  if (pitched && H.pitch.shape === 'auto') H.pitch.shape = R() < 0.6 ? 'hipped' : 'gabled';
  return { polys, top: H.top, base: H.base, kind, wall, roofC, pitch: pitched ? H.pitch : null, seed, area, orient: t['roof:orientation'], name: String(t.name || '').slice(0, 24) };
}
function locRing(r) { const p = r.map(toLocal); if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p.pop(); return p; }
function osmBuildings(D) {
  const out = [];
  for (const b of D.blds) {
    const polys = b.polys.map(rings => rings.map(locRing).filter(r => r.length >= 3)).filter(r => r.length);
    if (!polys.length) continue;
    const area = Math.abs(ringArea(polys[0][0])), H = bldHeight(b.t, area, slabWidth(polys[0][0].concat([polys[0][0][0]]))); if (!(H.top > H.base)) continue;
    out.push(makeRec(polys, H, hashStr(b.id), b.t));
  }
  return out;
}
/* 브이월드 건물 + 브이월드에 없는 오픈스트리트맵 구조물(역 건물·고가 부분·건물 부분 등) */
function vwBuildings(V, D) {
  const out = osmBuildings(V);
  if (!D) return out;
  const inV = bldGrid(out);
  for (const b of osmBuildings(D)) {
    const r = b.polys[0][0], c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]);
    if (b.base > 2 || !inV(c)) out.push(b);   // 브이월드 건물 안에 있으면 같은 건물이라 빼요 (떠 있는 부분은 남겨요)
  }
  return out;
}
function tileBuildings(skipNear) {   // 지도 타일 건물 (원본을 아직 못 받았거나, 원본 범위 밖의 먼 건물)
  let fs; try { fs = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' }); } catch { return null; }
  if (!fs.length) return null;
  const best = new Map();   // 같은 건물이 여러 타일에 겹쳐 오면 하나만
  for (const f of fs) {
    const g = f.geometry; if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
    if (f.properties.hide_3d) continue;   // 건물 윤곽 + 건물 부분이 겹쳐 깜빡이던 문제
    const first = g.type === 'Polygon' ? g.coordinates[0][0] : g.coordinates[0][0][0];
    if (dist(first, focus()) > M.radius) continue;
    if (skipNear && Math.abs(first[1] - skipNear[1]) * 111320 < M.osmRadius + 10 && Math.abs(first[0] - skipNear[0]) * 111320 * Math.cos(rad(skipNear[1])) < M.osmRadius + 10) continue;
    const n = JSON.stringify(g.coordinates).length, key = f.id ?? first.join();
    if (!best.has(key) || best.get(key).n < n) best.set(key, { f, n });
  }
  const out = [];
  for (const { f } of best.values()) {
    const P = f.properties, top = +(P.render_height ?? 8), base = +(P.render_min_height ?? 0);
    if (!(top > base)) continue;
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(rings => rings.map(locRing).filter(r => r.length >= 3)).filter(r => r.length);
    if (!polys.length) continue;
    out.push(makeRec(polys, { top, base, typ: 'yes', pitch: null }, typeof f.id === 'number' ? f.id : hashStr(String(f.id)), {}));
  }
  return out;
}

/* ---- 삼각형·벽·상자 쌓기 (위치3 + 법선3 + 무늬2 + 색3) ---- */
function pushTri(arr, A, B, C, col, uv = null, want = null) {   // want: 이 면이 바라봐야 할 방향 (반대면 순서를 뒤집어요)
  let ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const L = Math.hypot(nx, ny, nz); if (L < 1e-9) return;
  let uA = uv ? uv[0] : [0, 0], uB = uv ? uv[1] : [0, 0], uC = uv ? uv[2] : [0, 0];
  if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { [B, C] = [C, B]; [uB, uC] = [uC, uB]; nx = -nx; ny = -ny; nz = -nz; }
  nx /= L; ny /= L; nz /= L;
  for (const [p, u] of [[A, uA], [B, uB], [C, uC]]) arr.push(p[0], p[1], p[2], nx, ny, nz, u[0], u[1], col[0], col[1], col[2]);
}
function wallQuad(arr, a, b, y0a, y1a, y0b, y1b, out, col, u0 = 0, u1 = 0, tv = 1) {   // a→b 벽 (끝마다 높이가 다를 수 있음 = 박공벽)
  const A0 = [a[0], y0a, a[1]], B0 = [b[0], y0b, b[1]], B1 = [b[0], y1b, b[1]], A1 = [a[0], y1a, a[1]];
  const w = [out[0], 0, out[1]];
  pushTri(arr, A0, B0, B1, col, [[u0, y0a / tv], [u1, y0b / tv], [u1, y1b / tv]], w);
  pushTri(arr, A0, B1, A1, col, [[u0, y0a / tv], [u1, y1b / tv], [u0, y1a / tv]], w);
}
function boxTo(arr, cx, cz, y0, w, d, h, ang, col, under = false) {   // 바닥 가운데 (cx,cz), 가로 w(ang 방향)·세로 d·높이 h, under = 아랫면도 (공중에 뜬 것)
  const c = Math.cos(ang), s = Math.sin(ang), P = (u, v) => [cx + u * c - v * s, cz + u * s + v * c];
  const q = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)];
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; wallQuad(arr, a, b, y0, y0 + h, y0, y0 + h, [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cz], col); }
  const T = p => [p[0], y0 + h, p[1]];
  pushTri(arr, T(q[0]), T(q[1]), T(q[2]), col, null, [0, 1, 0]); pushTri(arr, T(q[0]), T(q[2]), T(q[3]), col, null, [0, 1, 0]);
  if (under) { const U = p => [p[0], y0, p[1]], dc = col.map(v => v * 0.7); pushTri(arr, U(q[0]), U(q[1]), U(q[2]), dc, null, [0, -1, 0]); pushTri(arr, U(q[0]), U(q[2]), U(q[3]), dc, null, [0, -1, 0]); }
}
/* 고가 선로: 기둥 위 콘크리트 다리. 지도엔 상행·하행 선로가 따로 그려져 있어서 한 줄당 폭 5.4m (두 줄이 모이면 약 10m 다리), 바닥판 위 7.6m, 25m마다 기둥 */
function viaduct(arr, pts) {
  const top = 7.6, deck = 1.4, w = 5.4, con = [0.62, 0.6, 0.57], pil = [0.55, 0.54, 0.51], track = [0.24, 0.23, 0.22];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.3) continue;
    const ang = Math.atan2(dz, dx), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, nx = -dz / L, nz = dx / L;
    boxTo(arr, mx, mz, top - deck, L + 0.4, w, deck, ang, con, true);                                       // 바닥판
    for (const s of [-1, 1]) {
      boxTo(arr, mx + nx * s * (w / 2 - 0.15), mz + nz * s * (w / 2 - 0.15), top, L + 0.4, 0.3, 1.1, ang, con);   // 양옆 난간 벽
    }
    {
      boxTo(arr, mx, mz, top, L + 0.4, 3.0, 0.25, ang, track);                      // 선로 (자갈·레일)
    }
  }
  along(pts, 25, 12, (p, dx, dz) => {
    const ang = Math.atan2(dz, dx);
    boxTo(arr, p[0], p[1], 0, 1.8, 2.2, top - deck - 0.9, ang, pil);                 // 기둥
    boxTo(arr, p[0], p[1], top - deck - 1.0, 1.8, w - 1.2, 1.0, ang, pil, true);      // 기둥 머리(가로보)
  });
}
function longAxis(p) { let best = 0, ang = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > best) { best = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } } return ang; }
function clipHalf(poly, a, b, c) {   // a·x + b·y ≤ c 쪽만 남기기
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length], fp = a * P[0] + b * P[1] - c, fq = a * Q[0] + b * Q[1] - c;
    if (fp <= 0) out.push(P);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
  }
  return out;
}
const TEXM = { brick: () => [M.villaBay * 2, M.villaFloor], office: () => [M.officeBay * 2, M.officeFloor], glass: () => [M.glassPanel * 2, M.glassFloor], apt: () => [6.4, M.aptFloor] };
function addBuilding(acc, b) {
  const W = acc[b.kind], [tu, tv] = TEXM[b.kind](), col = b.wall;
  const par = !b.pitch && b.top - b.base > 4 ? 0.6 : 0;   // 평지붕 둘레 난간(파라펫) 높이
  const parC = [col[0] * 0.62, col[1] * 0.61, col[2] * 0.6];
  for (const rings of b.polys) {
    rings.forEach((p, ri) => {
      const sgn = (ringArea(p) > 0 ? 1 : -1) * (ri ? -1 : 1);   // 바깥을 향하는 쪽
      let u = 0;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], c = p[(i + 1) % p.length], dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.01) continue;
        const out = [sgn * dz / L, -sgn * dx / L];
        wallQuad(W, a, c, b.base, b.top, b.base, b.top, out, col, u / tu, (u + L) / tu, tv); u += L;
        if (par) wallQuad(acc.roof, a, c, b.top - par, b.top, b.top - par, b.top, [-out[0], -out[1]], parC);   // 난간 안쪽 면
      }
    });
    if (b.pitch) continue;
    // 평지붕
    const V = v => new THREE.Vector2(v[0], v[1]), holes = rings.slice(1);
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(rings[0].map(V), holes.map(h => h.map(V))); } catch { continue; }
    const all = rings[0].concat(...holes), y = b.top - par;
    for (const [i, j, k] of tris) pushTri(acc.roof, [all[i][0], y, all[i][1]], [all[j][0], y, all[j][1]], [all[k][0], y, all[k][1]], b.roofC, null, [0, 1, 0]);
  }
  if (b.pitch) pitchedRoof(acc, b, W, tu, tv);
  else if (b.area > 120 && b.top > 6) roofUnits(acc.deco, b, b.top - par);
  if (b.base > 2) {   // 공중에 뜬 부분: 아래에서 올려다봐도 비어 보이지 않게 아랫면을, 도로 위 고가 구조물이면 기둥도
    const V = v => new THREE.Vector2(v[0], v[1]), dc = b.wall.map(v => v * 0.5);
    for (const rings of b.polys) {
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(rings[0].map(V), rings.slice(1).map(h => h.map(V))); } catch { continue; }
      const all = rings[0].concat(...rings.slice(1));
      for (const [i, j, k] of tris) pushTri(acc.roof, [all[i][0], b.base, all[i][1]], [all[j][0], b.base, all[j][1]], [all[k][0], b.base, all[k][1]], dc, null, [0, -1, 0]);
    }
    if (b.elev) {
      const r = b.polys[0][0], c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]);
      along(r.concat([r[0]]), 12, 3, p => { const d = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, k = Math.min(1.2, d) / d; boxTo(acc.deco, p[0] + (c[0] - p[0]) * k, p[1] + (c[1] - p[1]) * k, 0, 0.9, 0.9, b.base, 0, [0.55, 0.54, 0.51]); });
    }
  }
}
/* 경사 지붕(박공·우진각·모임): 지붕면 하나하나는 평평한 판이라서, 바닥 모양을 면마다 잘라 각각 기울여요 */
function pitchedRoof(acc, b, W, tu, tv) {
  const p = b.polys[0][0];
  let ang = longAxis(p);
  let c = Math.cos(ang), s = Math.sin(ang);
  const ext = () => { let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity; for (const q of p) { const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } return [u0, u1, v0, v1]; };
  let [u0, u1, v0, v1] = ext();
  if ((v1 - v0 > u1 - u0) !== (b.orient === 'across')) { ang += Math.PI / 2; c = Math.cos(ang); s = Math.sin(ang); [u0, u1, v0, v1] = ext(); }   // 용마루 = 긴 쪽
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, hu = Math.max(0.5, (u1 - u0) / 2), hv = Math.max(0.5, (v1 - v0) / 2);
  const rise = b.pitch.rise || Math.max(1, Math.min(6, hv * Math.tan(rad(b.pitch.shape === 'gabled' ? 32 : 27))));
  // 지붕면 = [k0, ku, kv]: 높이 = rise × min(k0 + ku·du + kv·dv)
  const P = [[1, 0, -1 / hv], [1, 0, 1 / hv]];
  if (b.pitch.shape === 'hipped') P.push([hu / hv, -1 / hv, 0], [hu / hv, 1 / hv, 0]);
  if (b.pitch.shape === 'pyramidal') P.push([1, -1 / hu, 0], [1, 1 / hu, 0]);
  const hAt = (du, dv) => rise * Math.max(0, Math.min(...P.map(([k0, ku, kv]) => k0 + ku * du + kv * dv)));
  const back = (du, dv) => { const u = du + uc, v = dv + vc; return [u * c - v * s, u * s + v * c]; };
  const rel = p.map(q => [q[0] * c + q[1] * s - uc, -q[0] * s + q[1] * c - vc]);
  const V = v => new THREE.Vector2(v[0], v[1]);
  P.forEach((Pi, i) => {
    let poly = rel;
    P.forEach((Pj, j) => { if (i !== j) poly = clipHalf(poly, Pi[1] - Pj[1], Pi[2] - Pj[2], Pj[0] - Pi[0]); });
    if (poly.length < 3 || Math.abs(ringArea(poly)) < 0.05) return;
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(poly.map(V), []); } catch { return; }
    const pt = q => { const w = back(q[0], q[1]); return [w[0], b.top + hAt(q[0], q[1]), w[1]]; };
    for (const [x, y, z] of tris) pushTri(acc.roof, pt(poly[x]), pt(poly[y]), pt(poly[z]), b.roofC, null, [0, 1, 0]);
  });
  // 지붕 아래 벽(박공벽): 바닥 변을 지붕면이 바뀌는 곳마다 나눠서, 벽 위쪽을 지붕 높이까지 채워요
  const sgn = ringArea(p) > 0 ? 1 : -1;
  let u = 0;
  for (let i = 0; i < rel.length; i++) {
    const a = rel[i], e = rel[(i + 1) % rel.length], ts = [0, 1];
    for (let x = 0; x < P.length; x++) for (let y = x + 1; y < P.length; y++) {
      const d = [P[x][0] - P[y][0], P[x][1] - P[y][1], P[x][2] - P[y][2]];
      const fa = d[0] + d[1] * a[0] + d[2] * a[1], fe = d[0] + d[1] * e[0] + d[2] * e[1];
      if ((fa < 0) !== (fe < 0) && Math.abs(fa - fe) > 1e-9) ts.push(fa / (fa - fe));
    }
    ts.sort((m, n) => m - n);
    const wa = back(...a), we = back(...e), L = Math.hypot(we[0] - wa[0], we[1] - wa[1]); if (L < 0.01) continue;
    const out = [sgn * (we[1] - wa[1]) / L, -sgn * (we[0] - wa[0]) / L];
    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k], t1 = ts[k + 1]; if (t1 - t0 < 1e-4) continue;
      const q0 = [a[0] + (e[0] - a[0]) * t0, a[1] + (e[1] - a[1]) * t0], q1 = [a[0] + (e[0] - a[0]) * t1, a[1] + (e[1] - a[1]) * t1];
      const h0 = hAt(...q0), h1 = hAt(...q1); if (h0 + h1 < 0.02) continue;
      wallQuad(W, back(...q0), back(...q1), b.top, b.top + h0, b.top, b.top + h1, out, b.wall, (u + L * t0) / tu, (u + L * t1) / tu, tv);
    }
    u += L;
  }
}
/* 옥상 설비: 실외기·물탱크·계단실(옥탑) */
function roofUnits(arr, b, y) {
  const outer = b.polys[0][0], holes = b.polys[0].slice(1), R = rnd(b.seed * 3 + 1);
  const want = Math.max(1, Math.min(6, Math.round(b.area / 350))), ang = longAxis(outer);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const q of outer) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  const placed = [];
  for (let n = 0; n < 60 && placed.length < want; n++) {
    const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0), stair = R() < 0.3;
    const w = stair ? 3 + R() * 2 : 1.2 + R() * 2.6, d = stair ? 2.6 + R() * 1.5 : 1.0 + R() * 2, h = stair ? 2.5 + R() * 0.5 : 0.7 + R() * 1.2, r = Math.hypot(w, d) / 2;
    if (!pipLL([x, z], outer) || holes.some(hh => pipLL([x, z], hh))) continue;
    if (outer.some((q, i) => segDist([x, z], q, outer[(i + 1) % outer.length]) < r + 0.9)) continue;
    if (placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr + r + 0.8)) continue;
    const g = 0.55 + R() * 0.2, col = stair ? b.wall.map(v => v * 0.8) : R() < 0.2 ? [0.18, 0.32, 0.45] : [g, g, g * 1.02];
    boxTo(arr, x, z, y, w, d, h, ang, col);
    placed.push([x, z, r]);
  }
}

/* ---- 바닥 그림: 넓은 캔버스 한 장에 실제 미터로 잔디·공원·숲·운동장·물·주차장·건물 둘레 그늘을 그려요 ---- */
function buildLand(D, recs, center, light = false) {
  const R = M.osmRadius + 60, [cx, cz] = toLocal(center);
  const N = Math.min(light ? 768 : PHONE ? 1536 : 4096, renderer.r.capabilities.maxTextureSize), PX = N / (2 * R), rand = rnd(84);
  const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d');
  const X = x => (x - cx + R) * PX, Y = z => (z - cz + R) * PX;
  const path = rings => { g.beginPath(); for (const r of rings) { r.forEach((q, i) => i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))); g.closePath(); } };
  g.fillStyle = '#a9b0b7'; g.fillRect(0, 0, N, N);   // 도시 바닥 (City Builder Bits 회색 판)
  const LAND = { urban: '#a9b0b7', school: '#c9b99c', parking: '#6c747d', dirt: '#b0895c', sand: '#e3cf98', plaza: '#bcc2c8', grass: '#62ad5c', wood: '#3f8f4f', play: '#e0b06a', pitch: '#4fa457', track: '#c0573f', water: '#4aa3d6' };
  const loc = D.areas.map(a => ({ k: a.k, polys: a.polys.map(poly => poly.map(r => r.map(toLocal))) }));
  for (const k of Object.keys(LAND)) {
    g.fillStyle = LAND[k];
    for (const a of loc) if (a.k === k) for (const poly of a.polys) { path(poly); g.fill('evenodd'); }
  }
  g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 0.15 * PX;   // 운동장 흰 선
  for (const a of loc) if (a.k === 'pitch') for (const poly of a.polys) { path(poly); g.stroke(); }
  // 잔디·숲 얼룩 (밝고 어두운 둥근 무늬)
  g.save(); g.beginPath();
  for (const a of loc) if (a.k === 'grass' || a.k === 'wood' || a.k === 'pitch') for (const poly of a.polys) for (const r of poly) { r.forEach((q, i) => i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))); g.closePath(); }
  g.clip('evenodd');
  for (let n = 0; n < (light ? 0 : 2500); n++) {
    const x = rand() * N, y = rand() * N, r = (2 + rand() * 12) * PX, dark = rand() < 0.55;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, dark ? 'rgba(20,40,10,.16)' : 'rgba(210,230,150,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  g.restore();
  // 건물이 땅에 닿는 곳의 부드러운 그늘
  const near = recs.filter(b => b.near);
  for (const [w, a] of [[4, 0.05], [2.4, 0.07], [1.2, 0.1], [0.5, 0.14]]) {
    g.strokeStyle = `rgba(25,22,18,${a})`; g.lineWidth = w * PX;
    for (const b of near) { path(b.polys[0]); g.stroke(); }
  }
  // 고운 결
  const nc = document.createElement('canvas'); nc.width = nc.height = 256; const nx = nc.getContext('2d'), img = nx.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = 105 + rand() * 50; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  nx.putImageData(img, 0, 0);
  g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.35; g.fillStyle = g.createPattern(nc, 'repeat'); g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso();
  const geo = new THREE.PlaneGeometry(2 * R, 2 * R); geo.rotateX(-Math.PI / 2); geo.translate(cx, 0, cz);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, depthWrite: false }));
  mesh.renderOrder = -50; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.land = true;
  return mesh;
}

/* ---- City Builder Bits 소품 (Kay Lousberg, CC0, poly.pizza): 가로등·신호등·소화전·의자·화분·차·물탱크 ---- */
const CBB_FILES = { lamp: 'streetlight', signal: 'trafficlight', hydrant: 'hydrant', bench: 'bench', bush: 'bush', car1: 'car_hatchback', car2: 'stationwagon', taxi: 'taxi', police: 'police_car', tower: 'watertower', dumpster: 'dumpster' };
const CBB_SIZE = { lamp: ['y', 7.4], signal: ['y', 5.8], hydrant: ['y', 0.85], bench: ['x', 1.8], bush: ['y', 1.25], car1: ['z', 4.1], car2: ['z', 4.6], taxi: ['z', 4.6], police: ['z', 4.8], tower: ['y', 4.4], dumpster: ['x', 1.9] };
const CBB = {};
let cbbStarted = false;
const loadCBB = async () => {   // 도시가 처음 보인 뒤에 불러와요 (처음 3D를 여는 데 방해되지 않게)
  if (cbbStarted) return; cbbStarted = true;
  const L = new GLTFLoader();
  await Promise.all(Object.entries(CBB_FILES).map(async ([k, f]) => {
    try {
      const g = await L.loadAsync(`models/city/${f}.glb`); g.scene.updateMatrixWorld(true);
      const geos = []; let mat = null;
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        let ge = o.geometry.clone().applyMatrix4(o.matrixWorld); if (ge.index) ge = ge.toNonIndexed();
        for (const a of Object.keys(ge.attributes)) if (!['position', 'normal', 'uv'].includes(a)) ge.deleteAttribute(a);
        geos.push(ge); mat ||= o.material;
      });
      const geo = geos.length > 1 ? mergeGeometries(geos) : geos[0];
      geo.computeBoundingBox(); const bb = geo.boundingBox, sz = bb.getSize(new THREE.Vector3());
      const [ax, want] = CBB_SIZE[k], s = want / sz[ax], pole = k === 'lamp' || k === 'signal';   // 기둥은 원래 자리 그대로 (팔이 한쪽으로 뻗어서)
      geo.translate(pole ? 0 : -(bb.min.x + bb.max.x) / 2, -bb.min.y, pole ? 0 : -(bb.min.z + bb.max.z) / 2); geo.scale(s, s, s);
      mat.roughness = 0.75; mat.metalness = 0;
      CBB[k] = { geo, mat };
    } catch (e) { console.warn('소품을 못 불러왔어요', f, e); }
  }));
  if (city) { dirty = true; builtT = performance.now() - 3000; }   // 소품을 넣어 다시 만들어요 (2초 뒤쯤)
};
function cbbMesh(k, list, castShadow = true) {   // list: [x, y, z, 각도, 크기]
  if (!CBB[k] || !list.length) return null;
  const m = new THREE.InstancedMesh(CBB[k].geo, CBB[k].mat, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
  list.forEach(([x, y, z, a, k2 = 1], i) => { q.setFromAxisAngle(Y, a); m4.compose(v.set(x, y, z), q, s.set(k2, k2, k2)); m.setMatrixAt(i, m4); });
  m.castShadow = castShadow; m.receiveShadow = true; m.frustumCulled = false; m.userData.keep = true;
  return m;
}
/* ---- 나무·가로등 (같은 모양을 많이 찍어내는 InstancedMesh) ---- */
const TREE = (() => {
  const trunk = new THREE.CylinderGeometry(0.12, 0.16, 1, 5, 1, true); trunk.translate(0, 0.5, 0);
  const gem = new THREE.OctahedronGeometry(1, 0); gem.scale(0.8, 1.15, 0.8); gem.rotateY(Math.PI / 4);   // 각진 보석 모양 나뭇잎 (면마다 납작하게)
  const parts = [gem.toNonIndexed()]; parts[0].computeVertexNormals();
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 8, 6); pole.translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(1.5, 0.07, 0.07); arm.translate(0.72, 7.9, 0);
  const head = new THREE.BoxGeometry(0.62, 0.12, 0.26); head.translate(1.45, 7.84, 0);
  return { trunk, crown: mergeGeometries(parts), lamp: mergeGeometries([pole, arm, head]) };
})();
const PROP_MAT = {
  trunk: new THREE.MeshStandardMaterial({ color: 0x7a4b2e, roughness: 1, flatShading: true }),
  crown: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }),
  lamp: new THREE.MeshStandardMaterial({ color: 0x5d6166, roughness: 0.5, metalness: 0.4 }),
};
function along(pts, step, start, fn) {   // 선을 따라 step m마다 fn(점, 방향x, 방향z)
  let next = start, acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
    const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    while (next <= acc + L) { const t = next - acc; fn([a[0] + dx * t, a[1] + dz * t], dx, dz); next += step; }
    acc += L;
  }
}
function bldGrid(recs) {   // 점이 건물 안인지 빨리 알아보는 20m 칸 목록
  const G = new Map(), K = (i, k) => i + ',' + k;
  for (const b of recs) for (const rings of b.polys) {
    const r = rings[0]; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const q of r) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    if (x1 - x0 > 600 || z1 - z0 > 600) continue;
    for (let i = Math.floor(x0 / 20); i <= Math.floor(x1 / 20); i++) for (let k = Math.floor(z0 / 20); k <= Math.floor(z1 / 20); k++) { const key = K(i, k); if (!G.has(key)) G.set(key, []); G.get(key).push(r); }
  }
  return p => (G.get(K(Math.floor(p[0] / 20), Math.floor(p[1] / 20))) || []).some(r => pipLL(p, r));
}
function buildProps(acc, D, lines, inBld, center, recs = []) {
  const R = rnd(99), [ox, oz] = toLocal(center), far = p => Math.abs(p[0] - ox) > M.osmRadius || Math.abs(p[1] - oz) > M.osmRadius;
  const trees = [], lamps = [], benches = [], onRoad = p => { const s = nearestSeg(lines, p, 12); return s && s.d < s.L.w / 2 + 0.3; };
  const addTree = (p, s = 0.85 + R() * 0.4) => { if (!far(p)) trees.push([p[0], p[1], s]); };
  for (const ll of D.trees) addTree(toLocal(ll));                                   // 지도에 하나하나 찍힌 나무
  for (const row of D.rows) along(row.map(toLocal), 7, 2, p => addTree(p));         // 가로수 줄
  // 넓은 차도: 양쪽 인도에 가로수 9m 간격, 한쪽씩 번갈아 가로등 30m 간격 (한국 큰길 모습)
  for (const L of lines) if (L.car && L.w >= 11) {
    const off = L.w / 2 + M.walkW - 0.8;
    along(L.pts, 9, 4.5, (p, dx, dz) => { for (const sd of [-1, 1]) { const q = [p[0] - dz * off * sd, p[1] + dx * off * sd]; if (!far(q) && !nearJunc(q) && !inBld(q) && !onRoad(q)) addTree(q, 0.8 + R() * 0.25); } });
  }
  for (const L of lines) if (L.car && L.w >= 7) {
    const off = L.w / 2 + 0.5; let k = 0;
    along(L.pts, 30, 13, (p, dx, dz) => {
      const sd = (k++ % 2) ? 1 : -1, q = [p[0] - dz * off * sd, p[1] + dx * off * sd];
      if (far(q) || nearJunc(q) || inBld(q) || onRoad(q)) return;
      const ax = dz * sd, az = -dx * sd;   // 팔은 길 가운데 쪽으로
      lamps.push([q[0], q[1], Math.atan2(-az, ax)]);
    });
  }
  // 공원·숲은 넓이에 맞춰 나무를 심어요
  for (const a of D.areas) if (a.k === 'grass' || a.k === 'wood') for (const poly of a.polys) {
    const rings = poly.map(r => r.map(toLocal)), area = Math.abs(ringArea(rings[0]));
    const want = Math.min(400, area / (a.k === 'wood' ? 40 : 170)); if (want < 1) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const q of rings[0]) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
    for (let n = 0, got = 0; n < want * 3 && got < want; n++) {
      const p = [x0 + R() * (x1 - x0), z0 + R() * (z1 - z0)];
      if (!far(p) && pipLL(p, rings[0]) && !rings.slice(1).some(h => pipLL(p, h)) && !inBld(p) && !onRoad(p)) { addTree(p, 0.9 + R() * 0.5); got++; }
    }
  }
  // 버스 정류장·의자·가로등 (지도에 찍힌 자리)
  for (const n of D.nodes) {
    const p = toLocal(n.ll), t = n.t; if (far(p)) continue;
    if (t.highway === 'street_lamp') lamps.push([p[0], p[1], R() * 6.28]);
    else if (t.highway === 'bus_stop') busStop(acc.deco, p, lines);
    else if (t.amenity === 'bench') { const s = nearestSeg(lines, p, 20, false), ang = s ? Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) : 0; if (CBB.bench) benches.push([p[0], 0, p[1], -ang]); else bench(acc.deco, p, ang); }
  }
  /* City Builder Bits 소품: 큰 교차로 신호등, 인도 화분·소화전, 길가에 세운 차, 낮은 건물 옥상 물탱크 */
  const signals = [], hydrants = [], bushes = [], cars = { car1: [], car2: [], taxi: [], police: [] }, towers = [];
  const routeLoc = route ? route.coords.filter((_, i) => i % 2 === 0).map(toLocal) : [];
  const nearRoute = p => routeLoc.some(r => Math.abs(r[0] - p[0]) < 4 && Math.abs(r[1] - p[1]) < 4);
  const seenJ = new Set();
  for (const list of junc.values()) for (const [x, z, r] of list) {
    if (r < 7 || signals.length > 140 || far([x, z])) continue;
    const k = Math.round(x / 6) + ',' + Math.round(z / 6); if (seenJ.has(k)) continue; seenJ.add(k);
    const ok = [];
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + Math.PI / 8, d = r + 1.3, q = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      if (!inBld(q) && !onRoad(q)) ok.push([q, a]);
    }
    if (!ok.length) continue;
    const A = ok[0], B = ok.reduce((m, o) => Math.abs(Math.cos(o[1] - A[1])) < Math.abs(Math.cos(m[1] - A[1])) || Math.cos(o[1] - A[1]) < Math.cos(m[1] - A[1]) ? o : m, ok[0]);
    for (const [q, a] of B === A ? [A] : [A, B]) signals.push([q[0], 0, q[1], -a]);   // 팔(모델의 -x 쪽)이 교차로 가운데로
  }
  for (const L of lines) if (L.car && L.w >= 7) {
    const off = L.w / 2 + M.walkW - 0.55; let n = 0;
    along(L.pts, 14, 7, (p, dx, dz) => {
      const sd = (n++ % 2) ? 1 : -1, q = [p[0] + dz * off * sd, p[1] - dx * off * sd];
      if (far(q) || nearJunc(q) || inBld(q) || onRoad(q)) return;
      const r = R();
      if (r < 0.28 && bushes.length < 500) bushes.push([q[0], 0, q[1], R() * 6.28]);
      else if (r < 0.36 && hydrants.length < 200) hydrants.push([q[0], 0, q[1], R() * 6.28]);
    });
  }
  for (const L of lines) if (L.car && L.w >= 6 && L.w <= 14 && !L.oneway) {
    const off = L.w / 2 - 1.25;
    along(L.pts, 8, 4, (p, dx, dz) => {
      if (R() > 0.2) return;
      const sd = R() < 0.5 ? 1 : -1, q = [p[0] + dz * off * sd, p[1] - dx * off * sd];
      if (far(q) || nearJunc(q) || inBld(q) || nearRoute(q)) return;
      const r = R(), k = r < 0.42 ? 'car1' : r < 0.74 ? 'car2' : r < 0.96 ? 'taxi' : 'police';
      if (Object.values(cars).reduce((a, l) => a + l.length, 0) < (PHONE ? 40 : 70)) cars[k].push([q[0], 0, q[1], Math.atan2(dx * sd, dz * sd)]);
    });
  }
  for (const b of recs) {
    if (!b.near || b.pitch || b.top > 22 || b.top < 5 || b.area < 70 || b.seed % 3 || towers.length > (PHONE ? 80 : 150) || (b.kind !== 'brick' && b.kind !== 'office')) continue;
    const r = b.polys[0][0], c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]);
    if (pipLL(c, r)) towers.push([c[0] + ((b.seed >> 4) % 5 - 2) * 0.6, b.top - (b.top - b.base > 4 ? 0.6 : 0), c[1] + ((b.seed >> 8) % 5 - 2) * 0.6, b.seed % 6.28]);
  }
  const MAXT = PHONE ? 1000 : 3500, list = trees.length > MAXT ? trees.filter((_, i) => i % Math.ceil(trees.length / MAXT) === 0) : trees;
  const out = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  if (list.length) {
    const trunks = new THREE.InstancedMesh(TREE.trunk, PROP_MAT.trunk, list.length), crowns = new THREE.InstancedMesh(TREE.crown, PROP_MAT.crown, list.length);
    list.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(Y, (i * 2.399) % 6.283);
      m4.compose(ps.set(x, 0, z), q, sc.set(s, 2.6 * s, s)); trunks.setMatrixAt(i, m4);
      m4.compose(ps.set(x, 4.5 * s, z), q, sc.set(2.2 * s, 2.3 * s, 2.2 * s)); crowns.setMatrixAt(i, m4);
      crowns.setColorAt(i, col.setHSL(0.39 + R() * 0.05, 0.55 + R() * 0.15, 0.2 + R() * 0.07));
    });
    out.push(trunks, crowns);
  }
  const cb = [cbbMesh('lamp', lamps.map(([x, z, a]) => [x, 0, z, a + Math.PI])), cbbMesh('signal', signals), cbbMesh('hydrant', hydrants), cbbMesh('bush', bushes),
    cbbMesh('bench', benches), cbbMesh('tower', towers), ...Object.keys(cars).map(k => cbbMesh(k, cars[k]))].filter(Boolean);
  out.push(...cb);
  if (lamps.length && !CBB.lamp) {
    const lm = new THREE.InstancedMesh(TREE.lamp, PROP_MAT.lamp, lamps.length);
    lamps.forEach(([x, z, a], i) => { q.setFromAxisAngle(Y, a); m4.compose(ps.set(x, 0, z), q, sc.set(1, 1, 1)); lm.setMatrixAt(i, m4); });
    out.push(lm);
  }
  for (const m of out) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.keep = true; }
  return out;
}
function localBox(arr, p, ux, uz, u, v, y0, w, d, h, col) {   // p 기준, u = 길 방향, v = 길에서 멀어지는 방향
  boxTo(arr, p[0] + ux * u - uz * v, p[1] + uz * u + ux * v, y0, w, d, h, Math.atan2(uz, ux), col);
}
function busStop(arr, p, lines) {
  // 정류장 위치: 지도에 찍힌 자리를 그대로 써요 (예전엔 늘 가장 가까운 길의 인도로 옮겨서, 중앙버스차로 정류장이 엉뚱한 인도에 서 있었어요)
  //  - 넓은 길(14m 이상) 한가운데 찍힘 = 중앙차로 정류장 → 그 자리에 섬(승강장)을 깔고 세워요
  //  - 좁은 길 위에 찍힘(길 가운데에 대충 찍은 것) → 찍힌 쪽 인도로 옮겨요
  //  - 길 밖(인도)에 찍힘 → 그 자리 그대로, 등은 길 반대쪽
  const s = nearestSeg(lines, p, 25);
  let ux = 1, uz = 0, c = p;
  if (s) {
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); ux = (s.b[0] - s.a[0]) / L; uz = (s.b[1] - s.a[1]) / L;
    if (s.side < 0) { ux = -ux; uz = -uz; }   // v(길에서 멀어지는 쪽) = 정류장이 있는 쪽
    const cx = s.a[0] + (s.b[0] - s.a[0]) * s.t, cz = s.a[1] + (s.b[1] - s.a[1]) * s.t, hw = s.L.w / 2;
    if (s.d < hw - 0.5 && s.L.w >= 14) {   // 중앙차로 섬
      localBox(arr, p, ux, uz, 0, 0, 0, 22, 3.0, 0.2, [0.8, 0.79, 0.76]);
      const dark = [0.16, 0.17, 0.19], glass = [0.42, 0.52, 0.6];
      localBox(arr, p, ux, uz, 0, 0, 2.5, 12, 2.4, 0.14, dark);
      for (const u of [-5.5, 0, 5.5]) localBox(arr, p, ux, uz, u, 0, 0.2, 0.12, 0.12, 2.3, dark);
      localBox(arr, p, ux, uz, 0, 0, 0.2, 10, 0.05, 1.6, glass);
      localBox(arr, p, ux, uz, -4, 0.5, 0.6, 2.2, 0.38, 0.06, [0.55, 0.38, 0.22]);
      return;
    }
    if (s.d < hw + 0.3) { const off = hw + M.walkW - 0.9; c = [cx - uz * off, cz + ux * off]; }
  }
  const glass = [0.42, 0.52, 0.6], dark = [0.16, 0.17, 0.19], blue = [0.08, 0.3, 0.7];
  localBox(arr, c, ux, uz, 0, 0.65, 0, 3.6, 0.06, 2.3, glass);          // 뒤 유리판
  localBox(arr, c, ux, uz, 0, 0.15, 2.32, 3.9, 1.6, 0.12, dark);        // 지붕
  for (const u of [-1.8, 1.8]) localBox(arr, c, ux, uz, u, 0.65, 0, 0.1, 0.1, 2.33, dark);   // 기둥
  localBox(arr, c, ux, uz, 0, 0.4, 0.42, 1.9, 0.38, 0.06, [0.55, 0.38, 0.22]);               // 의자
  localBox(arr, c, ux, uz, 2.4, -0.3, 0, 0.08, 0.08, 2.7, dark);        // 정류장 표지 기둥
  localBox(arr, c, ux, uz, 2.4, -0.3, 2.0, 0.55, 0.05, 0.75, blue);     // 표지판
}
function bench(arr, p, ang) {
  const ux = Math.cos(ang), uz = Math.sin(ang), wood = [0.5, 0.33, 0.2], iron = [0.2, 0.2, 0.22];
  localBox(arr, p, ux, uz, 0, 0, 0.42, 1.7, 0.45, 0.06, wood);
  localBox(arr, p, ux, uz, 0, 0.21, 0.55, 1.7, 0.05, 0.38, wood);
  for (const u of [-0.7, 0.7]) localBox(arr, p, ux, uz, u, 0, 0, 0.06, 0.42, 0.42, iron);
}
const HW = { motorway: 'motorway', motorway_link: 'trunk', trunk: 'trunk', trunk_link: 'secondary', primary: 'primary', primary_link: 'tertiary', secondary: 'secondary', secondary_link: 'tertiary', tertiary: 'tertiary', tertiary_link: 'minor', residential: 'minor', unclassified: 'minor', living_street: 'minor', road: 'minor', busway: 'minor', service: 'service', track: 'track', pedestrian: 'pedestrian', footway: 'path', path: 'path', cycleway: 'path', steps: 'path', bridleway: 'path' };
function osmLines(D) {   // 오픈스트리트맵 길: 실제 폭(width)·차선 수(lanes)·일방통행을 그대로 써요
  const [hx, hz] = toLocal(focus()), out = [];
  for (const r of D.roads) {
    const t = r.t, cls = HW[t.highway]; if (!cls) continue;
    if (t.indoor === 'yes' || +t.level < 0 || t.tunnel === 'building_passage') continue;   // 지하상가·건물 안 통로는 빼요
    const tu = (!!t.tunnel && t.tunnel !== 'no') || (+t.layer < 0 && !(t.bridge && t.bridge !== 'no'));   // 지하차도·지하보도 (입구만 그려요)
    const br = !!t.bridge && t.bridge !== 'no' && t.bridge !== 'culvert' && !tu;                          // 고가도로·육교
    if (['sidewalk', 'crossing', 'traffic_island'].includes(t.footway) || t.cycleway === 'crossing' || t.path === 'sidewalk') continue;   // 인도는 차도 옆에 따로 그려요
    if (t.service === 'parking_aisle' || t.service === 'drive-through') continue;
    const pts = r.pts.map(toLocal);
    if (!pts.some(p => Math.hypot(p[0] - hx, p[1] - hz) < M.roadRadius)) continue;
    const car = CAR(cls), lanes = car ? num(t.lanes) : null;
    let w = num(t.width);
    if (w == null && lanes) w = lanes * 3.25 + (cls === 'minor' ? 0 : 1);
    w = Math.max(1.5, Math.min(45, w ?? M.road[cls]));
    out.push({ cls, pts, w, car, lanes: lanes && lanes >= 2 ? Math.round(lanes) : null, oneway: t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout',
      br, tu, layer: num(t.layer) || 0, steps: t.highway === 'steps', name: (t['name:ko'] || t.name || '').slice(0, 20) });
  }
  return out;
}

/* =========================================================
   고가도로·육교·지하차도
   - 다리(bridge) 길은 땅에 그리지 않고 높이(층 × 약 6m) 위에 상판·난간·기둥으로 세워요
   - 다리 끝이 다른 다리와 이어지지 않으면, 이어진 땅 위 길을 따라 경사로(계단)를 내려요
   - 지하차도(tunnel) 입구: 이어진 길을 따라 땅이 파여 내려가는 길(옹벽) + 입구 테두리
   - 걷는 육교·지하보도는 높이를 기억해 두고, 내 길(분홍 띠)과 캐릭터가 그 높이를 따라가요
   ========================================================= */
let elevGrid = new Map(), nearRecs = [], cityLines = [], railInfo = null;
const EG = 20;
function riding3d() { return typeof route !== 'undefined' && !!route?.leg && !route.leg.walk && (follow || sim); }
function bridgeH(L) { const lay = Math.max(1, L.layer || 1); return (L.car ? 6.2 : 5.2) + (lay - 1) * 6; }
function polyPath(L, i, dir, R) {   // L.pts의 i번째 점에서 dir(+1/-1) 쪽으로 R m까지
  const out = [L.pts[i]]; let acc = 0;
  for (let k = i + dir; k >= 0 && k < L.pts.length; k += dir) {
    const a = out.at(-1), b = L.pts[k], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + d >= R) { const t = (R - acc) / d; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); return out; }
    out.push(b); acc += d;
  }
  return out;
}
const cumOf = pts => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; };
function buildElevInfo(all, ground) {
  const vkey = p => Math.round(p[0]) + ',' + Math.round(p[1]);
  const vmap = new Map();
  for (const L of ground) L.pts.forEach((p, i) => { const k = vkey(p); if (!vmap.has(k)) vmap.set(k, []); vmap.get(k).push({ L, i }); });
  const near = p => { const out = []; const x = Math.round(p[0]), z = Math.round(p[1]); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const c of vmap.get((x + a) + ',' + (z + b)) || []) if (Math.hypot(c.L.pts[c.i][0] - p[0], c.L.pts[c.i][1] - p[1]) < 1.5) out.push(c); return out; };
  const bridges = all.filter(L => L.br), tunnels = all.filter(L => L.tu);
  const bEnds = new Map(); for (const L of bridges) for (const p of [L.pts[0], L.pts.at(-1)]) { const k = vkey(p); bEnds.set(k, (bEnds.get(k) || 0) + 1); }
  const E = { decks: [], ramps: [], trenches: [], portals: [], tunnelsWalk: [] };
  // 다리 끝에서 땅으로: 다리 방향과 비슷하게 멀어지는 쪽 길을 따라
  const descend = (L, end, h0, kind) => {
    const P = end ? L.pts.at(-1) : L.pts[0], Q = end ? L.pts.at(-2) : L.pts[1];
    const ox = P[0] - Q[0], oz = P[1] - Q[1], ol = Math.hypot(ox, oz) || 1;
    let best = null, bc = 0.3;
    for (const c of near(P)) for (const dir of [1, -1]) {
      const j = c.i + dir; if (j < 0 || j >= c.L.pts.length) continue;
      const R = c.L.pts[j], dx = R[0] - P[0], dz = R[1] - P[1], cs = (dx * ox + dz * oz) / ((Math.hypot(dx, dz) || 1) * ol);
      if (cs > bc) { bc = cs; best = { c, dir }; }
    }
    if (!best) return;
    const C = best.c.L, len = kind === 'trench' ? (L.car ? 85 : 9) : C.steps ? Math.abs(h0) * 2.2 : L.car ? Math.min(75, Math.abs(h0) * 11) : Math.abs(h0) * 7;
    const pts = polyPath(C, best.c.i, best.dir, len), cum = cumOf(pts), tot = cum.at(-1) || 1;
    const hs = cum.map(d => h0 * Math.max(0, 1 - d / tot));
    const rec = { pts, hs, hw: (kind === 'trench' ? C.w / 2 : Math.max(C.w, L.w) / 2) + (L.car && kind !== 'trench' ? 0.6 : 0), car: L.car, steps: C.steps, walk: !L.car };
    (kind === 'trench' ? E.trenches : E.ramps).push(rec);
    if (kind === 'trench') E.portals.push({ p: P, dir: [ox / ol, oz / ol], hw: rec.hw, depth: h0 });
  };
  for (const L of bridges) {
    const H = bridgeH(L);
    E.decks.push({ pts: L.pts, hs: L.pts.map(() => H), hw: L.w / 2 + (L.car ? 0.6 : 0.2), car: L.car, walk: !L.car });
    for (const end of [false, true]) if ((bEnds.get(vkey(end ? L.pts.at(-1) : L.pts[0])) || 0) < 2) descend(L, end, H, 'ramp');
  }
  for (const L of tunnels) {
    const d0 = L.car ? -6.5 : -4.2;
    if (!L.car) E.tunnelsWalk.push({ pts: L.pts, hs: L.pts.map(() => d0), hw: L.w / 2 });
    for (const end of [false, true]) descend(L, end, d0, 'trench');
  }
  // 높이 찾기용 칸 (걷는 곳만: 육교·경사로·지하보도·보도 내려가는 길)
  elevGrid = new Map();
  const reg = r => { for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], s = [a, b, r.hw, r.hs[i], r.hs[i + 1]];
    for (let x = Math.floor((Math.min(a[0], b[0]) - r.hw) / EG); x <= Math.floor((Math.max(a[0], b[0]) + r.hw) / EG); x++)
      for (let z = Math.floor((Math.min(a[1], b[1]) - r.hw) / EG); z <= Math.floor((Math.max(a[1], b[1]) + r.hw) / EG); z++) { const k = x * 100003 + z; if (!elevGrid.has(k)) elevGrid.set(k, []); elevGrid.get(k).push(s); } } };
  for (const r of [...E.decks, ...E.ramps, ...E.tunnelsWalk]) if (r.walk) reg(r);
  for (const r of E.trenches) if (r.walk) reg(r);
  return E;
}
/* 이 점(지역 좌표)의 걷는 높이. brg(°)를 주면 그 방향으로 놓인 다리만 (다리 밑을 지나는 길에서 떠오르지 않게) */
function elevAtLocal(p, brg) {
  const c = elevGrid.get(Math.floor(p[0] / EG) * 100003 + Math.floor(p[1] / EG)); if (!c) return 0;
  let best = 0, bd = Infinity;
  for (const [a, b, hw, ha, hb] of c) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]); if (d > hw + 0.6 || d >= bd) continue;
    if (brg != null) { const sb = deg(Math.atan2(dx, -dz)), df = Math.abs(((brg - sb) % 180 + 270) % 180 - 90); if (df > 35) continue; }
    bd = d; best = ha + (hb - ha) * t;
  }
  return best;
}
window.__elev = (ll, brg) => origin ? elevAtLocal(toLocal(ll), brg) : 0;
/* 높이가 점마다 다른 띠 (상판·경사로·파인 길 바닥) */
function ribbonH(arr, pts, hs, hw, photo, dy = 0) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
    const nx = -dz / L, nz = dx / L, ya = hs[i] + dy, yb = hs[i + 1] + dy;
    const V = [[a[0] - nx * hw, ya, a[1] - nz * hw], [b[0] - nx * hw, yb, b[1] - nz * hw], [b[0] + nx * hw, yb, b[1] + nz * hw], [a[0] + nx * hw, ya, a[1] + nz * hw]];
    const up = q => { arr.push(q[0], q[1], q[2], 0, 1, 0, photo ? q[0] / photo : 0, photo ? q[2] / photo : 0); };
    // 위를 보게: (a-, b-, b+) 순서가 반시계인지 확인
    const cw = (V[1][0] - V[0][0]) * (V[2][2] - V[0][2]) - (V[1][2] - V[0][2]) * (V[2][0] - V[0][0]) > 0;
    for (const [x, y, z] of cw ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) { up(V[x]); up(V[y]); up(V[z]); }
  }
}
const CON = [0.66, 0.65, 0.62], CON_D = [0.5, 0.49, 0.47], DARK = [0.05, 0.05, 0.06];
function sideWalls(arr, pts, hs, off, y0f, y1f, col, inward = false) {   // 띠 양옆 벽: 높이 y0f(h)~y1f(h)
  for (const sd of [-1, 1]) for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
    const nx = -dz / L * sd, nz = dx / L * sd, o = off;
    const A = [a[0] + nx * o, a[1] + nz * o], B = [b[0] + nx * o, b[1] + nz * o], out = inward ? [-nx, -nz] : [nx, nz];
    wallQuad(arr, A, B, y0f(hs[i]), y1f(hs[i]), y0f(hs[i + 1]), y1f(hs[i + 1]), out, col);
  }
}
function underside(arr, pts, hs, hw, dy, col) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
    const nx = -dz / L * hw, nz = dx / L * hw, ya = hs[i] + dy, yb = hs[i + 1] + dy;
    pushTri(arr, [a[0] - nx, ya, a[1] - nz], [b[0] - nx, yb, b[1] - nz], [b[0] + nx, yb, b[1] + nz], col, null, [0, -1, 0]);
    pushTri(arr, [a[0] - nx, ya, a[1] - nz], [b[0] + nx, yb, b[1] + nz], [a[0] + nx, ya, a[1] + nz], col, null, [0, -1, 0]);
  }
}
function piers(arr, pts, hs, step, hw, thick, car) {
  const cum = cumOf(pts), tot = cum.at(-1);
  for (let d = step / 2; d < tot; d += step) {
    let i = 0; while (i < cum.length - 2 && cum[i + 1] < d) i++;
    const t = (d - cum[i]) / ((cum[i + 1] - cum[i]) || 1), a = pts[i], b = pts[i + 1], h = hs[i] + (hs[i + 1] - hs[i]) * t - thick;
    if (h < 2.2) continue;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (car) { boxTo(arr, p[0], p[1], 0, 1.4, Math.max(1.6, hw * 0.55), h, ang, CON_D); boxTo(arr, p[0], p[1], h - 0.8, 1.6, hw * 1.7, 0.8, ang, CON_D, true); }
    else boxTo(arr, p[0], p[1], 0, 0.45, 0.45, h, ang, [0.42, 0.44, 0.48]);
  }
}
function buildElev(acc, E) {
  for (const r of [...E.decks, ...E.ramps]) {
    const thick = r.car ? 1.1 : 0.45, tgt = r.walk ? acc.deckWalk : acc.deckRoad, photo = r.walk ? MAT.walk.photo : MAT.road.photo;
    ribbonH(tgt, r.pts, r.hs, r.hw, photo, 0.02);
    if (r.steps) for (const q of stepLines(r)) pushTri(acc.deco, ...q, [0.45, 0.45, 0.47], null, [0, 1, 0]);
    // 옆면: 상판 두께 + 난간 (경사로는 땅까지 막힌 옹벽)
    const isRamp = E.ramps.includes(r);
    sideWalls(acc.deco, r.pts, r.hs, r.hw, h => isRamp && r.car ? Math.min(0, h) : h - thick, h => h + (r.car ? 0.9 : 1.1), r.walk ? [0.78, 0.8, 0.83] : CON);
    sideWalls(acc.deco, r.pts, r.hs, r.hw - 0.22, h => h, h => h + (r.car ? 0.9 : 1.1), r.walk ? [0.72, 0.75, 0.79] : CON, true);   // 난간 안쪽
    if (!(isRamp && r.car)) underside(acc.deco, r.pts, r.hs, r.hw, -thick, CON_D);
    piers(acc.deco, r.pts, r.hs, r.car ? 24 : 14, r.hw, thick, r.car);
  }
  for (const r of E.trenches) {
    ribbonH(acc.deckRoad, r.pts, r.hs, r.hw, MAT.road.photo, 0);
    sideWalls(acc.deco, r.pts, r.hs, r.hw + 0.3, h => h, () => 1.0, CON, true);     // 옹벽 안쪽 (파인 길 바닥 ~ 땅 위 1m)
    sideWalls(acc.deco, r.pts, r.hs, r.hw + 0.55, () => 0, () => 1.0, CON_D);        // 옹벽 바깥 (땅 위로 나온 부분)
  }
  for (const pt of E.portals) {   // 입구: 위 테두리 + 어두운 굴
    const { p, dir, hw, depth } = pt, ang = Math.atan2(dir[1], dir[0]);
    boxTo(acc.deco, p[0] + dir[0] * 0.7, p[1] + dir[1] * 0.7, depth + 4.7, 1.4, hw * 2 + 1.2, -depth - 4.7 + 1.1, ang, CON, true);
    const nx = -dir[1] * (hw + 0.3), nz = dir[0] * (hw + 0.3), A = [p[0] - nx, p[1] - nz], B = [p[0] + nx, p[1] + nz];
    wallQuad(acc.deco, A, B, depth, depth + 4.7, depth, depth + 4.7, [dir[0], dir[1]], DARK);
  }
}
function stepLines(r) {   // 계단 줄무늬 (0.3m마다)
  const out = [], cum = cumOf(r.pts), tot = cum.at(-1);
  for (let d = 0.3; d < tot; d += 0.3) {
    let i = 0; while (i < cum.length - 2 && cum[i + 1] < d) i++;
    const t = (d - cum[i]) / ((cum[i + 1] - cum[i]) || 1), a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], h = r.hs[i] + (r.hs[i + 1] - r.hs[i]) * t + 0.035, nx = -(b[1] - a[1]) / L * r.hw, nz = (b[0] - a[0]) / L * r.hw;
    const ux = (b[0] - a[0]) / L * 0.04, uz = (b[1] - a[1]) / L * 0.04;
    out.push([[p[0] - nx - ux, h, p[1] - nz - uz], [p[0] + nx - ux, h, p[1] + nz - uz], [p[0] + nx + ux, h, p[1] + nz + uz]], [[p[0] - nx - ux, h, p[1] - nz - uz], [p[0] + nx + ux, h, p[1] + nz + uz], [p[0] - nx + ux, h, p[1] - nz + uz]]);
  }
  return out;
}

/* =========================================================
   버스 승강장(중앙차로 섬)·지하철 출입구
   ========================================================= */
function buildStopsExtra(acc, D, lines) {
  const PL = [0.8, 0.79, 0.76];
  for (const pl of D.plats) {
    const pts = pl.pts.map(toLocal);
    if (pl.closed && pts.length >= 4) {
      const ring = pts.slice(0, -1), sgn = ringArea(ring) > 0 ? 1 : -1;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], c = ring[(i + 1) % ring.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 0.01) continue; wallQuad(acc.deco, a, c, 0, 0.2, 0, 0.2, [sgn * (c[1] - a[1]) / L, -sgn * (c[0] - a[0]) / L], PL); }
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(ring.map(v => new THREE.Vector2(v[0], v[1])), []); } catch { continue; }
      for (const [i, j, k] of tris) pushTri(acc.deco, [ring[i][0], 0.2, ring[i][1]], [ring[j][0], 0.2, ring[j][1]], [ring[k][0], 0.2, ring[k][1]], PL, null, [0, 1, 0]);
    } else for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) continue;
      boxTo(acc.deco, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, L + 0.3, 2.6, 0.2, Math.atan2(b[1] - a[1], b[0] - a[0]), PL);
    }
  }
  // 지하철 출입구: 길 반대쪽으로 내려가는 계단 + 유리 지붕 + 양옆 벽
  for (const n of D.nodes) {
    if (n.t.railway !== 'subway_entrance') continue;
    const p = toLocal(n.ll), s = nearestSeg(lines, p, 30, false);
    let vx = 1, vz = 0;
    if (s) { const cx = s.a[0] + (s.b[0] - s.a[0]) * s.t, cz = s.a[1] + (s.b[1] - s.a[1]) * s.t, l = Math.hypot(p[0] - cx, p[1] - cz); if (l > 0.3) { vx = (p[0] - cx) / l; vz = (p[1] - cz) / l; } else { const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); vx = -(s.b[1] - s.a[1]) / L; vz = (s.b[0] - s.a[0]) / L; } }
    const ang = Math.atan2(vz, vx), ux = -vz, uz = vx, at = (f, g) => [p[0] + vx * f + ux * g, p[1] + vz * f + uz * g];
    for (const g of [-1.55, 1.55]) { const c = at(3, g); boxTo(acc.deco, c[0], c[1], 0, 6.2, 0.25, 1.1, ang, [0.62, 0.64, 0.68]); }
    { const c = at(6.1, 0); boxTo(acc.deco, c[0], c[1], 0, 0.25, 3.35, 1.1, ang, [0.62, 0.64, 0.68]); }
    for (const [f, g] of [[0.2, -1.6], [0.2, 1.6], [6, -1.6], [6, 1.6]]) { const c = at(f, g); boxTo(acc.deco, c[0], c[1], 0, 0.12, 0.12, 2.7, ang, [0.3, 0.32, 0.36]); }
    { const c = at(3.1, 0); boxTo(acc.deco, c[0], c[1], 2.7, 6.6, 3.7, 0.14, ang, [0.48, 0.6, 0.68], true); }
    for (let k = 0; k < 18; k++) {   // 계단: 땅 밑으로 (먼저 그린 땅을 덮어서 구멍처럼 보여요)
      const y = -k * 0.17, f0 = 0.3 + k * 0.3, f1 = f0 + 0.3, col = k % 2 ? [0.2, 0.2, 0.22] : [0.32, 0.32, 0.34];
      const A = at(f0, -1.4), B = at(f1, -1.4), C = at(f1, 1.4), Dd = at(f0, 1.4);
      pushTri(acc.deco, [A[0], y, A[1]], [B[0], y, B[1]], [C[0], y, C[1]], col, null, [0, 1, 0]); pushTri(acc.deco, [A[0], y, A[1]], [C[0], y, C[1]], [Dd[0], y, Dd[1]], col, null, [0, 1, 0]);
    }
    for (const g of [-1.42, 1.42]) { const A = at(0.3, g), B = at(5.7, g); wallQuad(acc.deco, A, B, 0, 0.01, -3.1, 0.01, [-ux * Math.sign(g), -uz * Math.sign(g)], [0.4, 0.4, 0.42]); }
  }
}

/* =========================================================
   간판·건물 이름·도로명 표지·지하철 출구 번호
   글자는 그림 한 장(2048×2048, 칸 256×64)에 모아 그려서 한 번에 그려요 (휴대폰 부담 적게)
   ========================================================= */
const SIGN_COL = { cafe: ['#6b3f22', '#fff'], restaurant: ['#c23b22', '#fff'], fast_food: ['#e0661b', '#fff'], bar: ['#3b2a5a', '#ffd86b'], pub: ['#3b2a5a', '#ffd86b'],
  convenience: ['#0b7d3e', '#fff'], supermarket: ['#0b7d3e', '#fff'], bank: ['#163d7a', '#fff'], pharmacy: ['#1b8f4a', '#fff'], hospital: ['#1565c0', '#fff'], clinic: ['#1565c0', '#fff'],
  dentist: ['#1565c0', '#fff'], school: ['#5d4037', '#fff'], fuel: ['#d32f2f', '#fff'], bld: ['#24324a', '#fff'], road: ['#1d4fa0', '#fff'], exit: ['#ffcf1f', '#1b1b1b'] };
let signPois = [];   // 갈림길 안내에 쓰는 가게 이름 [{p, name}]
function buildSigns(LD, lines, recs, D) {
  const [fx, fz] = toLocal(focus()), RMAX = PHONE ? 260 : 380, items = [];
  const fdist = p => Math.hypot(p[0] - fx, p[1] - fz);
  // 1) 가게: 오픈스트리트맵 이름 있는 가게, 없으면 지도 타일의 가게
  let pois = [];
  if (D) for (const n of D.nodes) { const t = n.t; if (t.name && (t.shop || t.amenity) && !t.highway) pois.push({ p: toLocal(n.ll), name: t.name, cat: t.amenity || (['convenience', 'supermarket'].includes(t.shop) ? t.shop : 'shop') }); }
  if (!pois.length) { try { for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' })) { const P = f.properties, nm = P['name:ko'] || P.name; if (nm && f.geometry.type === 'Point' && !['bus', 'railway'].includes(P.class)) pois.push({ p: toLocal(f.geometry.coordinates), name: nm, cat: P.subclass || P.class }); } } catch { } }
  const seen = new Set(); pois = pois.filter(q => { const k = q.name + Math.round(q.p[0] / 5) + ',' + Math.round(q.p[1] / 5); if (seen.has(k) || fdist(q.p) > RMAX) return false; seen.add(k); return true; }).sort((a, b) => fdist(a.p) - fdist(b.p));
  signPois = pois.map(q => ({ p: q.p, name: q.name }));
  // 건물 벽 칸 (가게 간판을 가장 가까운 벽에 붙여요)
  const EGs = new Map(), edges = [];
  for (const b of recs) { if (!b.near || b.top - b.base < 2.8 || b.base > 1) continue; const r = b.polys[0][0], sgn = ringArea(r) > 0 ? 1 : -1;
    for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 2.5) continue;
      const e = { a, c, L, out: [sgn * (c[1] - a[1]) / L, -sgn * (c[0] - a[0]) / L], b, used: [] }; edges.push(e);
      const k = Math.floor((a[0] + c[0]) / 20) + ',' + Math.floor((a[1] + c[1]) / 20); if (!EGs.has(k)) EGs.set(k, []); EGs.get(k).push(e); } }
  const nearEdge = (p, maxD) => { let best = null, bd = maxD; const cx = Math.floor(p[0] / 10), cz = Math.floor(p[1] / 10);
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) for (const e of EGs.get((cx + i) + ',' + (cz + k)) || []) { const d = segDist(p, e.a, e.c); if (d < bd) { bd = d; best = e; } } return best; };
  const place = (e, tc, w, h, y, text, col) => {   // 벽 e 위 t(0~1) 가운데, 폭 w
    const half = w / 2 / e.L; let t = Math.max(half, Math.min(1 - half, tc));
    if (half > 0.5) return false;
    for (const [u0, u1] of e.used) if (t + half > u0 && t - half < u1) { t = u1 + half + 0.02; if (t > 1 - half) return false; }
    e.used.push([t - half, t + half]);
    const dx = (e.c[0] - e.a[0]) / e.L, dz = (e.c[1] - e.a[1]) / e.L, cx = e.a[0] + (e.c[0] - e.a[0]) * t + e.out[0] * 0.14, cz = e.a[1] + (e.c[1] - e.a[1]) * t + e.out[1] * 0.14;
    items.push({ text, col, c: [cx, y, cz], u: [dx, dz], w, h, out: e.out }); return true;
  };
  let nShop = 0;
  for (const q of pois) {
    if (nShop >= (PHONE ? 110 : 200)) break;
    const e = nearEdge(q.p, 14); if (!e) continue;
    const w = Math.min(4.2, 0.62 * [...q.name].length + 0.9), t = ((q.p[0] - e.a[0]) * (e.c[0] - e.a[0]) + (q.p[1] - e.a[1]) * (e.c[1] - e.a[1])) / (e.L * e.L);
    if (place(e, t, w, w / 4, Math.min(3.4, e.b.top - 0.6), q.name, SIGN_COL[q.cat] || ['#7b3fa0', '#fff'])) nShop++;
  }
  // 2) 건물 이름: 길 쪽 벽 위쪽에 크게
  let nB = 0;
  for (const b of recs.filter(b => b.near && b.name && b.top >= 6).sort((x, y) => fdist(x.polys[0][0][0]) - fdist(y.polys[0][0][0]))) {
    if (nB >= (PHONE ? 40 : 80) || fdist(b.polys[0][0][0]) > RMAX + 60) break;
    const r = b.polys[0][0]; let be = null, bd = Infinity;
    for (const e of edges) if (e.b === b && e.L >= 5) { const m = [(e.a[0] + e.c[0]) / 2 + e.out[0] * 3, (e.a[1] + e.c[1]) / 2 + e.out[1] * 3], s = nearestSeg(lines, m, 40, false); const d = s ? s.d : 99; if (d < bd) { bd = d; be = e; } }
    if (!be) continue;
    const w = Math.min(be.L * 0.85, 0.9 * [...b.name].length + 1.2, 12);
    if (place(be, 0.5, w, w / 4, b.top - w / 8 - 0.5, b.name, SIGN_COL.bld)) nB++;
  }
  // 3) 도로명 표지 (파란 판): 이름 있는 길이 교차로에 닿는 끝, 오른쪽 인도에 기둥
  const cnt = new Map(), key = p => Math.round(p[0] / 2) + ',' + Math.round(p[1] / 2);
  for (const L of lines) if (L.car) for (const p of [L.pts[0], L.pts.at(-1)]) cnt.set(key(p), (cnt.get(key(p)) || 0) + 1);
  const plates = [];
  for (const L of lines) {
    if (!L.car || !L.name || L.pts.length < 2) continue;
    for (const end of [0, 1]) {
      const P = end ? L.pts.at(-1) : L.pts[0], Q = end ? L.pts.at(-2) : L.pts[1]; if ((cnt.get(key(P)) || 0) < 2 || fdist(P) > RMAX) continue;
      const l = Math.hypot(Q[0] - P[0], Q[1] - P[1]); if (l < 10) continue;
      const dx = (Q[0] - P[0]) / l, dz = (Q[1] - P[1]) / l, off = L.w / 2 + M.walkW - 0.6;
      const pos = [P[0] + dx * 7 - dz * off, P[1] + dz * 7 + dx * off];
      plates.push({ pos, d: fdist(pos), dx, dz, name: L.name });
    }
  }
  plates.sort((a, b) => a.d - b.d);
  const POLE = [0.25, 0.27, 0.3], deco = [];
  for (const pl of plates.slice(0, PHONE ? 50 : 110)) {
    boxTo(deco, pl.pos[0], pl.pos[1], 0, 0.09, 0.09, 3.05, 0, POLE);
    items.push({ text: pl.name + ' →', col: SIGN_COL.road, c: [pl.pos[0], 2.75, pl.pos[1]], u: [-pl.dz, pl.dx], w: 2.0, h: 0.5, out: [pl.dx, pl.dz], two: true });
  }
  // 4) 지하철 출구 번호 (노란 판)
  if (D) for (const n of D.nodes) if (n.t.railway === 'subway_entrance' && n.t.ref) {
    const p = toLocal(n.ll); if (fdist(p) > RMAX) continue;
    boxTo(deco, p[0], p[1], 0, 0.1, 0.1, 3.4, 0, POLE);
    items.push({ text: n.t.ref + '번 출구', col: SIGN_COL.exit, c: [p[0], 3.25, p[1]], u: [1, 0], w: 1.4, h: 0.35, out: [0, 1], two: true, bill: true });
  }
  if (!items.length) return null;
  // 글자 그림
  const CW = 256, CH = 64, COLS = 8, ROWS = 32, N = Math.min(items.length, COLS * ROWS);
  const cv = document.createElement('canvas'); cv.width = CW * COLS; cv.height = CH * Math.ceil(N / COLS); const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const pos = [], uv = [];
  for (let i = 0; i < N; i++) {
    const it = items[i], x0 = (i % COLS) * CW, y0 = Math.floor(i / COLS) * CH;
    g.fillStyle = it.col[0]; g.beginPath(); g.roundRect(x0 + 2, y0 + 2, CW - 4, CH - 4, 10); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = it.col[1]; g.font = `800 ${it.col === SIGN_COL.road ? 30 : 34}px system-ui, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif`;
    g.fillText(it.text, x0 + CW / 2, y0 + CH / 2 + 2, CW - 18);
    const u0 = x0 / cv.width, u1 = (x0 + CW) / cv.width, v0 = 1 - y0 / cv.height, v1 = 1 - (y0 + CH) / cv.height;
    const [cx, cy, cz] = it.c, hx = it.u[0] * it.w / 2, hz = it.u[1] * it.w / 2, hh = it.h / 2;
    // 바깥(out)에서 보면 글자가 바로 보이게: 왼쪽 = 바깥을 보는 사람의 왼쪽
    const flip = (it.u[0] * it.out[1] - it.u[1] * it.out[0]) > 0 ? 1 : -1;
    const L = [cx - hx * flip, cz - hz * flip], R = [cx + hx * flip, cz + hz * flip];
    const quad = (Lp, Rp, uL, uR) => { pos.push(Lp[0], cy - hh, Lp[1], Rp[0], cy - hh, Rp[1], Rp[0], cy + hh, Rp[1], Lp[0], cy - hh, Lp[1], Rp[0], cy + hh, Rp[1], Lp[0], cy + hh, Lp[1]);
      uv.push(uL, v1, uR, v1, uR, v0, uL, v1, uR, v0, uL, v0); };
    quad(L, R, u0, u1);
    if (it.two) { const o = [it.out[0] * 0.02, it.out[1] * 0.02]; quad([R[0] - o[0], R[1] - o[1]], [L[0] - o[0], L[1] - o[1]], u0, u1); }   // 뒷면도 바로 읽히게
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.frustumCulled = false; mesh.userData.land = true; mesh.renderOrder = 2;
  const grp = new THREE.Group(); grp.add(mesh); grp.userData.keep = false;
  if (deco.length) grp.add(meshOf(deco, MAT.deco, 11));
  return grp;
}

function buildCity() {
  if (!origin || dist(origin, focus()) > 2000) setOrigin(focus());
  loadVW(focus().slice()); loadOSM(focus().slice());
  const nearC = c => c && dist(c, focus()) < M.osmRadius - 120;
  const D = OSM.data && nearC(OSM.at) ? OSM.data : null;
  const V = VW.data && nearC(VW.at) ? VW.data : null;
  const light = riding3d();   // 버스·지하철로 빨리 지나갈 땐 가볍게 (나무·소품·간판 빼고) 만들어서 덜 멈춰요
  let recs = V ? vwBuildings(V, D) : D ? osmBuildings(D) : [];
  recs.forEach(b => b.near = true);
  const far = tileBuildings(V ? VW.at : D ? OSM.at : null);
  if (!recs.length && !far) return false;
  if (far) recs = recs.concat(far);
  const allLines = D ? osmLines(D) : tileLines();
  const lines = allLines.filter(L => !L.br && !L.tu);   // 땅 위 길 (다리·지하차도는 따로 그려요)
  const elev = buildElevInfo(allLines, lines);   // 고가도로·육교·지하차도 (다리 위 높이, 내려가는 길)
  // 차도 한가운데 서 있는 건물은 실제로 없어요 → 고가 역·육교처럼 '떠 있는 부분'인데 높이 정보가 빠진 경우라서 띄워 그려요
  {
    const G = new Map(), K = (i, k) => i + ',' + k;
    for (const L of lines) if (L.car && L.w >= 6) for (let i = 0; i < L.pts.length - 1; i++) {
      const a = L.pts[i], b = L.pts[i + 1];
      for (let x = Math.floor(Math.min(a[0], b[0]) / 20); x <= Math.floor(Math.max(a[0], b[0]) / 20); x++)
        for (let z = Math.floor(Math.min(a[1], b[1]) / 20); z <= Math.floor(Math.max(a[1], b[1]) / 20); z++) { const k = K(x, z); if (!G.has(k)) G.set(k, []); G.get(k).push([a, b, L.w / 2]); }
    }
    const onRoad = p => (G.get(K(Math.floor(p[0] / 20), Math.floor(p[1] / 20))) || []).some(([a, b, hw]) => segDist(p, a, b) < hw - 0.5);
    recs = recs.filter(b => {
      const r = b.polys[0][0], c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]);
      if (!pipLL(c, r) || !onRoad(c)) return true;
      if (b.base > 2) { b.elev = true; return true; }   // 이미 높이 정보가 있는 고가 부분: 기둥만 세워요
      if (b.top < 9) return false;                 // 낮은 덮개·가판대 같은 것: 빼요
      b.base = Math.max(b.base, 6.5); b.pitch = null; b.elev = true; return true;   // 높이 정보가 빠진 고가 구조물: 6.5m 위에 띄우고 기둥
    });
  }
  const acc = { brick: [], office: [], glass: [], apt: [], roof: [], deco: [], walk: [], curb: [], road: [], alley: [], yellow: [], white: [], deckRoad: [], deckWalk: [], hole: [] };
  for (const b of recs) addBuilding(acc, b);
  buildElev(acc, elev);
  const LD = D || tileData();
  {   // 고가 선로 (내 주변만, 타일마다 겹쳐 오는 같은 선은 하나만)
    const [fx, fz] = toLocal(focus()), seen = new Set();
    for (const r of LD.rails || []) {
      const k = r[0].join() + r.at(-1).join(); if (seen.has(k)) continue; seen.add(k);
      const pts = r.map(toLocal); if (pts.some(p => Math.hypot(p[0] - fx, p[1] - fz) < M.roadRadius)) viaduct(acc.deco, pts);
    }
  }
  buildGround(acc, lines, D ? D.nodes.filter(n => n.t.highway === 'crossing').map(n => toLocal(n.ll)) : null);
  const grp = new THREE.Group();
  {
    const center = D ? OSM.at : focus();
    if (!D && !V) recs.forEach(b => b.near = true);   // 타일 건물도 바닥 그늘·나무 피하기에 써요
    const inBld = bldGrid(recs.filter(b => b.near));
    if (!light) for (const m of buildProps(acc, LD, lines, inBld, center, recs)) grp.add(m);
    if (!light) { const sg = buildSigns(LD, lines, recs, D); if (sg) grp.add(sg); }
    if (D && !light) { buildStopsExtra(acc, D, lines); }
    grp.add(buildLand(LD, recs, center, light));
  }
  const S11 = new Set(['brick', 'office', 'glass', 'apt', 'roof', 'deco']);
  for (const k in acc) if (acc[k].length) grp.add(meshOf(acc[k], MAT[k], S11.has(k) ? 11 : 8));
  if (city) { scene.remove(city); city.traverse(o => { if (!o.userData.keep) o.geometry?.dispose(); if (o.userData.land) { o.material.map.dispose(); o.material.dispose(); } }); }
  city = grp; scene.add(city);
  nearRecs = recs.filter(b => b.near); cityLines = lines; railInfo = D ? D.railAll.map(r => ({ pts: r.pts.map(toLocal), br: r.br, tu: r.tu })) : railInfo;
  cityInfo = { osm: !!D, vw: !!V, light, buildings: recs.length, near: D ? recs.filter(b => b.near).length : 0, lines: lines.length };
  buildRoute();   // 다리 높이가 새로 정해졌을 수 있어서 내 길도 다시
  builtAt = focus().slice(); builtT = performance.now(); dirty = false;
  if (!cbbStarted) setTimeout(loadCBB, 1500);   // 소품 모델은 도시가 처음 보인 뒤에 받아요
  return true;
}
let cityInfo = null;

/* ---- 나: 고른 캐릭터 (chars.js, ☰ → 캐릭터에서 바꿔요) ---- */
let me = null, mats = [], meCh = null, meGen = 0;
async function loadMe() {
  const gen = ++meGen;
  try {
    const C = await import('./chars.js');
    const ch = await C.makeChar(C.getChar());
    if (gen !== meGen) { ch.dispose(); return; }
    const grp = new THREE.Group(); grp.add(ch.root);
    const r = Math.min(1.1, 0.35 * Math.max(1, ch.def.wide || ch.def.h / 1.6));
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color: 0x1b1b2f, transparent: true, opacity: 0.28, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02; grp.add(shadow);
    if (me) { scene.remove(me); me.children[1]?.geometry.dispose(); me.children[1]?.material.dispose(); meCh?.dispose(); }
    me = grp; meCh = ch; mats = ch.mats;
    scene.add(me);
  } catch (err) { console.error('캐릭터를 못 불러왔어요', err); document.body.classList.remove('model3d'); }
}
loadMe();
addEventListener('charchange', loadMe);

/* ---- 친구: 위치를 보여 주는 친구를 머리 위 이름표로 (social.js가 window.friendsLive를 채워요) ---- */
const frGrp = new THREE.Group(); let frV = -1;
function friendTag(f) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 300;
  const g = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const draw = img => {
    g.clearRect(0, 0, 256, 300);
    g.fillStyle = '#22b455'; g.beginPath(); g.arc(128, 110, 100, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 110, 88, 0, 7); g.fill();
    if (img) g.drawImage(img, 44, 26, 168, 168);
    g.font = 'bold 40px system-ui, Malgun Gothic, sans-serif'; g.textAlign = 'center';
    const w = Math.min(250, g.measureText(f.name).width + 34);
    g.fillStyle = '#22b455'; g.beginPath(); g.roundRect(128 - w / 2, 222, w, 56, 28); g.fill();
    g.fillStyle = '#fff'; g.fillText(f.name, 128, 264, 230); tex.needsUpdate = true;
  };
  draw(null);
  const img = new Image(); img.onload = () => draw(img); img.src = `models/chars/${f.ch || 'kKtL4zvS3n'}.webp`;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(2.2, 2.6, 1); sp.renderOrder = 50; sp.userData.ll = f.ll;
  return sp;
}
function updFriends3D() {
  if (window.friendsV === frV) return;
  frV = window.friendsV;
  for (const s of frGrp.children) { s.material.map.dispose(); s.material.dispose(); }
  frGrp.clear();
  for (const f of window.friendsLive || []) frGrp.add(friendTag(f));
  if (!frGrp.parent) scene.add(frGrp);
  window.__fr3d = frGrp.children.length;   // 시험용
}

/* ---- 날씨·시간 → 해(방향·세기·색), 하늘빛, 안개, 밝기 (페이지의 wx를 읽어요) ---- */
let wxV = -1;
function applyWx3D() {
  if (typeof wx === 'undefined' || wx.v === wxV || !renderer.r) return;
  wxV = wx.v;
  // [햇빛, 하늘빛, 밝기, 안개색, 안개 시작(m), 안개 끝(반경 비율)] — 날씨 느낌만 내고 길·건물은 잘 보이게 밝게 유지해요
  const W = { clear: [2.9, 1.1, 1.05, 0xdfe6ee, 350, 1], partly: [2.5, 1.2, 1.05, 0xdfe6ee, 350, 1], cloudy: [1.3, 1.6, 1.05, 0xd3d8de, 300, 1],
    fog: [1.0, 1.6, 1.05, 0xd5d9dd, 120, 0.6], rain: [1.0, 1.5, 1.0, 0xb4bcc6, 200, 0.8], storm: [0.8, 1.45, 1.0, 0xa3abb6, 180, 0.75],
    snow: [1.2, 1.7, 1.05, 0xe6eaef, 150, 0.7] }[wx.kind] || [2.9, 1.1, 1.05, 0xdfe6ee, 350, 1];
  let [sunI, hemiI, expo, fogC, fogN, fogF] = W;
  let az = wx.sunAz, el = Math.max(8, wx.sunEl);
  const sunC = new THREE.Color(0xfff0dc), hemiC = new THREE.Color(wx.kind === 'clear' || wx.kind === 'partly' ? 0xe2ecff : 0xd8dde3), groundC = new THREE.Color(0x857b6c);
  if (wx.night) {   // 밤: 달빛(해 반대쪽), 푸른 어둠
    // 밤 느낌(푸른 달빛·짙은 하늘)만 내고, 밝기는 낮과 비슷하게 둬요
    az = (wx.sunAz + 180) % 360; el = 40; sunI = Math.min(sunI, 1.1); hemiI = Math.max(hemiI, 1.2); expo = 1.0; fogC = 0x5a6a90; fogN = 250;
    sunC.set(0xc4d0ff); hemiC.set(0xa8b8e6); groundC.set(0x6a6a76);
  } else if (wx.dusk > 0) {   // 노을: 낮은 해, 주황빛
    sunC.lerp(new THREE.Color(0xffa060), wx.dusk * 0.8); sunI *= 1 - 0.35 * wx.dusk; hemiI *= 1 - 0.3 * wx.dusk;
  }
  const b = rad(az), e = rad(el);
  SUN_DIR.set(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e));
  sun.color.copy(sunC); sun.intensity = sunI;
  hemi.color.copy(hemiC); hemi.groundColor.copy(groundC); hemi.intensity = hemiI;
  renderer.r.toneMappingExposure = expo;
  scene.fog.color.set(fogC); scene.fog.near = fogN; scene.fog.far = M.radius * fogF;
  // 창문 불: 밤엔 켜고, 해 질 녘엔 조금, 낮엔 끄기
  const glow = wx.night ? 0.55 : wx.dusk > 0.5 ? (wx.dusk - 0.5) * 1.2 : 0;
  if (MAT) for (const k of ['brick', 'office', 'glass', 'apt']) MAT[k].m.emissiveIntensity = glow;
  scene.environmentIntensity = wx.night ? 0.3 : wx.kind === 'clear' || wx.kind === 'partly' ? 0.5 : 0.35;
}

/* =========================================================
   버스·지하철: 타는 구간에선 차(열차)가 길을 따라 달리고, 나는 그 안에 서 있어요
   (윗부분·지붕은 유리라서 위·뒤에서 봐도 안에 탄 내가 보여요)
   ========================================================= */
const VEH_MAT = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.15, vertexColors: true });
const GLASS_MAT = new THREE.MeshStandardMaterial({ color: 0x9cc3da, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
const hexC = h => { const c = new THREE.Color(h || '#3D5BAB'); return [c.r, c.g, c.b]; };
let veh = null, vehFor = null;
function makeVehicle(leg) {
  const grp = new THREE.Group(), col = hexC(leg.color), silver = [0.8, 0.82, 0.85], dark = [0.1, 0.11, 0.13], W = [1, 1, 1];
  const part = (fn) => { const a = [], g = []; fn(a, g); const o = new THREE.Group(); o.add(meshOf(a, { m: VEH_MAT, o: 0, cast: true }, 11)); if (g.length) { const gm = meshOf(g, { m: GLASS_MAT, o: 6 }, 11); gm.castShadow = false; o.add(gm); } return o; };
  // 속이 빈 차: 바닥판 + 얇은 옆벽·앞뒤 벽 (안에 선 내가 창으로 보여요)
  const shell = (a, g, L, Wd, floor, wall, band, win, bodyCol) => {
    boxTo(a, 0, 0, floor - 0.08, L, Wd - 0.1, 0.08, 0, [0.55, 0.56, 0.6]);                                   // 바닥
    for (const v of [-Wd / 2 + 0.05, Wd / 2 - 0.05]) {
      boxTo(a, 0, v, floor, L, 0.1, wall, 0, bodyCol);                                                       // 아래 옆벽
      boxTo(a, 0, v, floor + wall, L + 0.02, 0.12, band, 0, col);                                            // 노선 색 띠
    }
    for (const u of [-L / 2 + 0.05, L / 2 - 0.05]) boxTo(a, u, 0, floor, 0.1, Wd, wall + band, 0, bodyCol);   // 앞뒤 벽
    const y = floor + wall + band;
    for (let u = -L / 2 + 0.2; u <= L / 2; u += L / Math.round(L / 3)) for (const v of [-Wd / 2 + 0.05, Wd / 2 - 0.05]) boxTo(a, u, v, y, 0.25, 0.1, win, 0, bodyCol);   // 창 사이 기둥
    boxTo(g, 0, 0, y, L, Wd - 0.02, win, 0, W);                                                              // 유리창 + 유리 지붕
    for (const v of [-Wd / 2 + 0.15, Wd / 2 - 0.15]) boxTo(a, 0, v, y + win, L, 0.3, 0.06, 0, bodyCol);      // 지붕 테두리(가장자리만 — 가운데는 유리라 안이 보여요)
    for (const u of [-L / 2 + 0.15, L / 2 - 0.15]) boxTo(a, u, 0, y + win, 0.3, Wd, 0.06, 0, bodyCol);
  };
  if (leg.rail) {
    const n = 6, Lc = 19.5, floor = 1.08;
    for (let k = 0; k < n; k++) grp.add(part((a, g) => {
      boxTo(a, 0, 0, 0.15, Lc - 1.2, 2.4, floor - 0.25, 0, dark);   // 바퀴·대차
      shell(a, g, Lc, 3.1, floor, 0.9, 0.2, 1.2, silver);
    }));
    grp.userData = { rail: true, n, Lc, floor };
  } else {
    const Lb = 11, floor = 0.6;
    grp.add(part((a, g) => {
      for (const u of [-3.6, 3.4]) for (const v of [-1.15, 1.15]) boxTo(a, u, v, 0, 1.0, 0.3, 1.0, 0, dark);   // 바퀴
      boxTo(a, 0, 0, 0.3, Lb - 0.4, 2.3, floor - 0.38, 0, dark);   // 차 밑
      shell(a, g, Lb, 2.5, floor, 0.55, 0.14, 1.35, col);
      boxTo(a, Lb / 2 + 0.02, 0, 2.1, 0.06, 1.6, 0.35, 0, [0.08, 0.08, 0.08]);   // 앞 전광판
    }));
    grp.userData = { rail: false, n: 1, Lc: 11, floor };
  }
  return grp;
}
function railState(p, dir) {   // 이 자리 선로: 'tu'(땅속) | 'br'(다리 위) | 'gr'(땅 위) | null(모름). dir = 가는 방향 [x,z] (그 방향으로 놓인 선로만 — 건대입구처럼 고가와 지하 선로가 엇갈리는 곳)
  if (!railInfo) return null;
  const near = { tu: 45, br: 45, gr: 45 };
  for (const r of railInfo) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], d = segDist(p, a, b); if (d >= 45) continue;
    if (dir) { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; if (Math.abs(dx * dir[0] + dz * dir[1]) / l < 0.82) continue; }
    const k = r.tu ? 'tu' : r.br ? 'br' : 'gr'; if (d < near[k]) near[k] = d;
  }
  if (near.br < 30) return 'br';   // 다리가 가까우면 다리 위 (밑을 지나는 선로보다 먼저)
  const m = Math.min(near.tu, near.br, near.gr); if (m >= 45) return null;
  return near.tu === m ? 'tu' : near.br === m ? 'br' : 'gr';
}
let under = false, underT = 0, rideBase = 0;
function decideUnder(now) {
  if (now - underT < 600) return; underT = now;
  const L = typeof route !== 'undefined' && route?.leg;
  if (!L || L.walk || !L.rail || !origin) { under = false; rideBase = 0; return; }
  const P = toLocal(pointAt(curAlong() - 8)), Q = toLocal(pointAt(curAlong() + 8)), dl = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1;
  const s = railState(toLocal(hero.pos), [(Q[0] - P[0]) / dl, (Q[1] - P[1]) / dl]);
  under = s ? s === 'tu' : /SUBWAY|METRO/.test(L.mode || '');   // 자료가 없으면 지하철 노선은 땅속으로 봐요
  rideBase = s === 'br' ? 7.85 : 0.25;
}
function updVehicle() {
  const L = typeof route !== 'undefined' && route?.leg && !route.leg.walk && route.coords?.length > 1 && isFinite(curAlong()) ? route.leg : null;
  if (!L) { if (veh) { scene.remove(veh); veh.traverse(o => o.geometry?.dispose()); veh = null; vehFor = null; } window.__rideY = null; return; }
  if (vehFor !== L) { if (veh) { scene.remove(veh); veh.traverse(o => o.geometry?.dispose()); } veh = makeVehicle(L); vehFor = L; scene.add(veh); }
  const u = veh.userData, base = under ? UND : rideBase;
  veh.children.forEach((car, k) => {
    const d = u.rail ? curAlong() + 2 + (Math.floor(u.n / 2) - k) * (u.Lc + 0.8) : curAlong() - 1.2;   // 나는 가운데 칸 안(칸 사이 틈이 아니라), 가운데보다 2m 뒤
    const P = toLocal(pointAt(d)), A = toLocal(pointAt(d - 5)), B = toLocal(pointAt(d + 5));
    car.position.set(P[0], base, P[1]); car.rotation.y = Math.atan2(-(B[1] - A[1]), B[0] - A[0]);
  });
  window.__rideY = base + u.floor;
}

/* =========================================================
   지하철 안: 땅속 선로를 지날 땐 터널(벽 조명이 휙휙 지나가요)과 역(승강장·스크린도어·역 이름판)을 그려요
   땅 위 도시는 숨기고 3D 화면만 따로 그려요
   ========================================================= */
const UND = -16;
const UNDER_MAT = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true, side: THREE.DoubleSide });
const LAMP_MAT = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
let underGrp = null, underAt = -1e9, underLeg = null;
function stationSign(name, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#1e2430'; g.beginPath(); g.roundRect(0, 0, 512, 128, 18); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(64, 64, 40, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = "900 64px system-ui, 'Malgun Gothic', sans-serif"; g.textBaseline = 'middle'; g.fillText(name, 124, 68, 370);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildUnder() {
  if (underGrp) { scene.remove(underGrp); underGrp.traverse(o => { o.geometry?.dispose(); if (o.userData.own) { o.material.map?.dispose(); o.material.dispose(); } }); }
  underAt = curAlong(); underLeg = route.leg;
  const L = route.leg, a0 = Math.max(0, curAlong() - 260), a1 = Math.min(route.total, curAlong() + 480), col = hexC(L.color);
  const st = (legStops || []).filter(s => s.along > a0 - 90 && s.along < a1 + 90);
  const inSt = d => st.find(s => Math.abs(s.along - d) < 78);
  const wall = [], lamps = [], glass = [], grp = new THREE.Group();
  const P = d => toLocal(pointAt(d));
  for (let d = a0; d < a1; d += 3) {
    const e = Math.min(a1, d + 3), A = P(d), B = P(e), dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz); if (l < 0.2) continue;
    const nx = -dz / l, nz = dx / l, s = inSt((d + e) / 2), hw = s ? 11 : 4.4, hh = s ? 7.4 : 5.8, at = (p, o) => [p[0] + nx * o, p[1] + nz * o];
    const wc = s ? [0.9, 0.9, 0.88] : [0.42, 0.42, 0.4];
    for (const sd of [-1, 1]) wallQuad(wall, at(A, hw * sd), at(B, hw * sd), UND, UND + hh, UND, UND + hh, [-nx * sd, -nz * sd], wc);
    const C = [at(A, -hw), at(B, -hw), at(B, hw), at(A, hw)];
    pushTri(wall, [C[0][0], UND + hh, C[0][1]], [C[1][0], UND + hh, C[1][1]], [C[2][0], UND + hh, C[2][1]], s ? [0.8, 0.8, 0.78] : [0.3, 0.3, 0.29], null, [0, -1, 0]);
    pushTri(wall, [C[0][0], UND + hh, C[0][1]], [C[2][0], UND + hh, C[2][1]], [C[3][0], UND + hh, C[3][1]], s ? [0.8, 0.8, 0.78] : [0.3, 0.3, 0.29], null, [0, -1, 0]);
    const F = [at(A, -4.4), at(B, -4.4), at(B, 4.4), at(A, 4.4)];
    pushTri(wall, [F[0][0], UND, F[0][1]], [F[1][0], UND, F[1][1]], [F[2][0], UND, F[2][1]], [0.22, 0.21, 0.2], null, [0, 1, 0]);
    pushTri(wall, [F[0][0], UND, F[0][1]], [F[2][0], UND, F[2][1]], [F[3][0], UND, F[3][1]], [0.22, 0.21, 0.2], null, [0, 1, 0]);
    const ang = Math.atan2(dz, dx), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    for (const o of [-0.75, 0.75]) { const q = at(m, o); boxTo(wall, q[0], q[1], UND, l + 0.05, 0.08, 0.16, ang, [0.55, 0.55, 0.57]); }   // 레일
    if (s) {
      for (const sd of [-1, 1]) {
        const q = at(m, 7.7 * sd); boxTo(wall, q[0], q[1], UND, l + 0.05, 6.6, 1.1, ang, [0.74, 0.73, 0.7]);            // 승강장
        const y = at(m, 4.55 * sd); boxTo(wall, y[0], y[1], UND + 1.1, l + 0.05, 0.3, 0.01, ang, [0.95, 0.78, 0.12]);   // 노란 선
        const g2 = at(m, 4.5 * sd); boxTo(glass, g2[0], g2[1], UND + 1.1, l, 0.06, 2.2, ang, [1, 1, 1]);              // 스크린도어
        wallQuad(wall, at(A, (hw - 0.02) * sd), at(B, (hw - 0.02) * sd), UND + 2.7, UND + 3.2, UND + 2.7, UND + 3.2, [-nx * sd, -nz * sd], col);   // 벽의 노선 색 띠
        if (Math.round(d / 3) % 3 === 0) { const lq = at(m, 7.7 * sd); boxTo(lamps, lq[0], lq[1], UND + hh - 0.15, 2.4, 0.5, 0.1, ang, [1, 1, 1]); }
        if (Math.round(d / 3) % 3 === 1) { const pq = at(m, 9.6 * sd); boxTo(wall, pq[0], pq[1], UND + 1.1, 0.7, 0.7, hh - 1.1, ang, [0.86, 0.86, 0.84]); }   // 기둥
      }
    } else if (Math.round(d / 3) % 4 === 0) for (const sd of [-1, 1]) { const q = at(m, 4.25 * sd); boxTo(lamps, q[0], q[1], UND + 3.5, 1.3, 0.12, 0.18, ang, [1, 1, 1]); }   // 터널 벽 조명 (12m마다)
  }
  grp.add(meshOf(wall, { m: UNDER_MAT, o: 0 }, 11), meshOf(lamps, { m: LAMP_MAT, o: 0 }, 11), meshOf(glass, { m: GLASS_MAT, o: 6 }, 11));
  for (const s of st) {   // 역 이름판: 양쪽 벽에 25m마다
    const tex = stationSign(s.name, L.color || '#555'), mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    for (let k = -2; k <= 2; k++) for (const sd of [-1, 1]) {
      const d = Math.max(0, Math.min(route.total, s.along + k * 25)), A = P(d - 2), B = P(d + 2), dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l, c = P(d), pl = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), mat);
      pl.position.set(c[0] + nx * 10.9 * sd, UND + 4.3, c[1] + nz * 10.9 * sd);
      pl.rotation.y = Math.atan2(-nx * sd, -nz * sd); pl.userData.own = k === -2 && sd === -1; grp.add(pl);
    }
  }
  grp.traverse(o => { o.frustumCulled = false; });
  underGrp = grp; scene.add(grp);
}
const camU = new THREE.PerspectiveCamera(60, 1, 0.3, 1500);

/* =========================================================
   다음 갈림길: 모퉁이 건물을 주황빛으로 감싸고, 그 자리에 큰 화살표 판(+ 가게 이름)을 세워요
   → 작은 지도를 안 봐도 "저 건물에서 오른쪽"이 바로 보여요
   ========================================================= */
let turnGrp = null, turnFor = null, turnCity = null;
const SHELL_MAT = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
function arrowCanvas(mod, label) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 320; const g = c.getContext('2d');
  g.fillStyle = '#e8467c'; g.strokeStyle = '#fff'; g.lineWidth = 10; g.beginPath(); g.roundRect(8, 8, 240, label ? 304 : 240, 36); g.fill(); g.stroke();
  const left = /left/.test(mod), sharp = /sharp/.test(mod), slight = /slight/.test(mod), u = mod === 'uturn', s = left ? -1 : 1;
  g.save(); g.translate(128, 132); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 26; g.lineCap = 'round'; g.lineJoin = 'round';
  const ang = u ? 180 : sharp ? 135 : slight ? 40 : 90, a = rad(ang) * s;
  g.beginPath(); g.moveTo(0, 80); g.lineTo(0, 0);
  const ex = Math.sin(a) * 62, ey = -Math.cos(a) * 62; g.lineTo(ex, ey); g.stroke();
  g.translate(ex, ey); g.rotate(a); g.beginPath(); g.moveTo(0, -38); g.lineTo(34, 8); g.lineTo(-34, 8); g.closePath(); g.fill(); g.restore();
  if (label) {
    g.fillStyle = '#fff'; g.font = "800 30px system-ui, 'Malgun Gothic', sans-serif"; g.textAlign = 'center';
    const chars = [...label], l1 = chars.slice(0, 9).join(''), l2 = chars.slice(9, 18).join('');
    g.fillText(l1, 128, l2 ? 252 : 270, 226); if (l2) g.fillText(l2, 128, 290, 226);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function updTurn(now) {
  const steps = typeof turnSteps === 'function' && route ? turnSteps() : [];
  const nx = steps.find(s => s.along > curAlong() + 3), want = nx && nx.along - curAlong() < 260 && !(route.leg && !route.leg.walk) ? nx : null;
  if (want !== turnFor || turnCity !== city) {
    if (turnGrp) { scene.remove(turnGrp); turnGrp.traverse(o => { o.geometry?.dispose(); if (o.material?.map) { o.material.map.dispose(); o.material.dispose(); } }); turnGrp = null; }
    turnFor = want; turnCity = city;
    if (want) {
      const P = toLocal(pointAt(want.along)), A = toLocal(pointAt(want.along - 10)), il = Math.hypot(P[0] - A[0], P[1] - A[1]) || 1, ix = (P[0] - A[0]) / il, iz = (P[1] - A[1]) / il;
      const side = /left/.test(want.mod) ? -1 : 1;   // 오른쪽 = (−iz, ix)
      // 모퉁이 건물: 갈림길에서 22m 안, 꺾는 쪽에 있으면 더 좋아요
      let best = null, bs = Infinity;
      for (const b of nearRecs) {
        if (b.base > 2) continue;
        const r = b.polys[0][0]; let d = Infinity; for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(P, r[i], r[(i + 1) % r.length])); if (d > 22) continue;
        const c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]), on = ((c[0] - P[0]) * -iz + (c[1] - P[1]) * ix) * side > 0;
        const sc = d - (on ? 8 : 0); if (sc < bs) { bs = sc; best = b; }
      }
      turnGrp = new THREE.Group();
      if (best) {   // 주황 껍질 (건물보다 0.3m 크게)
        const r = best.polys[0][0], c = r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]), arr = [];
        const big = r.map(q => { const dx = q[0] - c[0], dz = q[1] - c[1], l = Math.hypot(dx, dz) || 1; return [q[0] + dx / l * 0.3, q[1] + dz / l * 0.3]; });
        for (let i = 0; i < big.length; i++) { const a = big[i], e = big[(i + 1) % big.length]; wallQuad(arr, a, e, 0, best.top + 0.4, 0, best.top + 0.4, [0, 0], [1, 1, 1]); }
        const sh = meshOf(arr, { m: SHELL_MAT, o: 12 }, 11); sh.castShadow = false; sh.receiveShadow = false; turnGrp.add(sh);
      }
      let label = '';
      const poi = signPois.filter(q => Math.hypot(q.p[0] - P[0], q.p[1] - P[1]) < 22).sort((a, b) => Math.hypot(a.p[0] - P[0], a.p[1] - P[1]) - Math.hypot(b.p[0] - P[0], b.p[1] - P[1]))[0];
      const nm = poi?.name || best?.name || '';
      if (nm) label = nm.slice(0, 12) + ' ' + (TURN?.[want.mod]?.[1] || '').replace(/으로$/, '');
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.0, label ? 2.5 : 2.0), new THREE.MeshBasicMaterial({ map: arrowCanvas(want.mod, label), transparent: true, toneMapped: false, depthTest: false }));
      sign.renderOrder = 40; sign.rotation.y = Math.atan2(-ix, -iz); sign.userData = { P, h: label ? 2.5 : 2.0, y0: elevAtLocal(P) };
      turnGrp.add(sign); turnGrp.userData.sign = sign;
      turnGrp.traverse(o => { o.frustumCulled = false; });
      scene.add(turnGrp);
    }
  }
  const sg = turnGrp?.userData.sign;
  if (sg) {   // 멀면 크게, 살짝 위아래로 움직여 눈에 띄게
    const u = sg.userData, d = Math.hypot(u.P[0] - camera.position.x, u.P[1] - camera.position.z), k = Math.max(1, Math.min(5, d / 20));
    sg.scale.set(k, k, 1); sg.position.set(u.P[0], u.y0 + 2.4 + u.h * k / 2 + Math.sin(now / 380) * 0.12 * k, u.P[1]);
  }
}

/* ---- 지도 안에 끼워 넣는 3D 층 ---- */
let lastT = performance.now();
const layer = {
  id: 'city3d', type: 'custom', renderingMode: '3d',
  onAdd(m, gl) {
    renderer.r = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); renderer.r.debug.checkShaderErrors = false;   // 셰이더 검사(멈추고 기다림)를 끄면 처음 그릴 때 덜 멈춰요
    renderer.r.autoClear = false;
    renderer.r.shadowMap.enabled = true; renderer.r.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.r.toneMapping = THREE.ACESFilmicToneMapping; renderer.r.toneMappingExposure = 1.05;
    makeMaterials();
  },
  render(gl, args) {
    if (!origin) return;
    renderer.r.resetState();
    if (!envDone && envSrc) {   // 하늘 사진으로 주변광·유리 반사 만들기 (그리는 중에 한 번)
      envDone = true;
      const pm = new THREE.PMREMGenerator(renderer.r);
      scene.environment = pm.fromEquirectangular(envSrc).texture; scene.environmentIntensity = 0.5; pm.dispose(); wxV = -1;
    }
    if (route !== routeFor) buildRoute();
    applyWx3D();
    const now = performance.now(), dtR = Math.min(0.5, (now - lastT) / 1000), dt = Math.min(0.05, dtR); lastT = now;   // dtR: 높이 맞추기용 실제 시간 (느린 휴대폰에서도 빨리 따라가요)
    safe(() => { decideUnder(now); updVehicle(); });
    { // 내 높이: 차 안이면 차 바닥, 걸을 땐 육교·경사로·지하보도 높이 (부드럽게 따라가요)
      const want = window.__rideY != null ? window.__rideY : elevAtLocal(toLocal(hero.pos), hero.h);
      heroY += (want - heroY) * (1 - Math.exp(-dtR * (Math.abs(want - heroY) > 12 ? 30 : 5))); window.__heroY = under ? 0 : heroY;
    }
    // 3D 세상(미터) → 지도 화면: 지도가 준 행렬 × (기준점 이동, 미터→메르카토르, y위·z남 → 지도 축)
    const l = new THREE.Matrix4().makeTranslation(oMerc.x, oMerc.y, 0)
      .multiply(new THREE.Matrix4().makeScale(S, S, S))
      .multiply(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1));
    // 카메라 실제 위치(안개·유리 반사용)
    const b = rad(map.getBearing()), p = rad(map.getPitch());
    const [ex, ez] = toLocal(offsetLL(focus(), cam.yaw + 180, cam.dNow * Math.sin(p)));   // camOpts()와 같은 계산: 내 뒤 D·sinP
    const eye = new THREE.Vector3(ex, TH + heroY + cam.dNow * Math.cos(p), ez);
    camera.position.copy(eye); camera.up.set(0, 1, 0); camera.updateMatrix(); camera.matrixWorld.copy(camera.matrix);
    camera.lookAt(eye.clone().add(new THREE.Vector3(Math.sin(b) * Math.sin(p), -Math.cos(p), -Math.cos(b) * Math.sin(p))));
    camera.updateMatrix(); camera.matrixWorld.copy(camera.matrix); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(l).multiply(camera.matrixWorld);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    updFriends3D();
    for (const sp of frGrp.children) {   // 친구 이름표: 멀면 크게, 너무 멀면 숨기기
      const [fx, fz] = toLocal(sp.userData.ll), d = Math.hypot(fx - camera.position.x, fz - camera.position.z);
      sp.visible = d < M.radius; const k = Math.max(1, d / 18);
      sp.position.set(fx, 2.4 + 1.3 * k, fz); sp.scale.set(2.2 * k, 2.6 * k, 1);
    }
    if (me) {
      const [x, z] = toLocal(hero.pos);
      me.position.set(x, heroY, z);
      me.rotation.y = Math.PI - rad(hero.h);   // 모델 앞(+z) → 내가 보는 방향 (북쪽 = -z)
      meCh.update(dt, hero.spd);
      const op = cam.dNow < 1.6 ? 0.35 : 1;
      for (const m of mats) { m.transparent = op < 1; m.opacity = op; }
    }
    // 해 그림자 상자를 내 위치로 (0.5m 칸에 맞춰 옮겨야 그림자 가장자리가 떨리지 않아요)
    { const [hx, hz] = toLocal(focus()), sx = Math.round(hx * 2) / 2, sz = Math.round(hz * 2) / 2;
      sun.target.position.set(sx, 0, sz); sun.position.set(sx, 0, sz).addScaledVector(SUN_DIR, 450);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld(); }
    safe(() => updTurn(now));
    renderer.r.resetState();
    renderer.r.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    if (under && !route?.leg) under = false;
    if (under !== underView && !underPend) { underPend = true; setTimeout(() => { underPend = false; setUnderView(under); }, 0); }   // 지도 설정은 그리는 중에 바꾸면 안 돼서 다음 차례에
    if (under) {   // 땅속: 지도는 덮고, 터널·역·열차만 내 카메라로 그려요
      if (!underGrp || underLeg !== route.leg || Math.abs(curAlong() - underAt) > 200) buildUnder();
      const yaw = rad(cam.yaw), D = Math.max(2.5, Math.min(5, cam.dNow * 0.4));   // 열차 안: 내 뒤 2.5~5m, 지붕 밑 눈높이
      const [hx, hz] = toLocal(hero.pos), cy = heroY + 1.75;
      camU.position.set(hx - Math.sin(yaw) * D, cy + 0.2, hz + Math.cos(yaw) * D);
      camU.lookAt(hx + Math.sin(yaw) * 10, cy - 0.35, hz - Math.cos(yaw) * 10);
      camU.aspect = gl.drawingBufferWidth / gl.drawingBufferHeight; camU.fov = typeof fov === 'number' ? fov : 60; camU.updateProjectionMatrix();
      if (city) city.visible = false; if (routeMesh) routeMesh.visible = false;
      renderer.r.setClearColor(0x07080a, 1); renderer.r.clear(true, true, false);
      renderer.r.render(scene, camU);
      if (city) city.visible = true; if (routeMesh) routeMesh.visible = true;
      map.triggerRepaint();
      return;
    }
    if (underGrp) { scene.remove(underGrp); underGrp.traverse(o => { o.geometry?.dispose(); if (o.userData.own) { o.material.map?.dispose(); o.material.dispose(); } }); underGrp = null; }
    renderer.r.render(scene, camera);
  }
};
let heroY = 0, underView = false, underHid = [], safeErr = 0, underPend = false;
function safe(fn) { try { fn(); } catch (e) { if (safeErr++ < 3) console.error(e); } }   // 새 기능이 틀려도 도시는 계속 그려요
function setUnderView(on) {   // 땅속에 있는 동안 지도 글자·하늘을 숨겨요 (원래 보이던 것만 숨겼다가 되돌려요)
  if (on === underView) return; underView = on;
  document.body.classList.toggle('under', on);
  try {
    if (on) { underHid = map.getStyle().layers.filter(l => l.type === 'symbol' && map.getLayoutProperty(l.id, 'visibility') !== 'none').map(l => l.id); for (const id of underHid) map.setLayoutProperty(id, 'visibility', 'none'); }
    else { for (const id of underHid) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible'); underHid = []; }
  } catch { }
}
setInterval(() => {
  if (mode !== '3d') return;   // 2D 지도를 보는 동안은 3D를 다시 만들지 않아요
  if (!map.getLayer('route-line')) return;   // 지도 모양이 아직 안 불러와짐
  if (!map.getLayer('city3d')) {   // 도로·길 안내선 다음, 글자보다 앞에 그려야 땅에 덮이지 않아요
    const L = map.getStyle().layers, i = L.findIndex(l => l.id === 'route-line');
    map.addLayer(layer, L.slice(i + 1).find(l => l.type === 'symbol' || l.type === 'fill-extrusion')?.id);
  }
  if (!renderer.r || under) return;   // 땅속에선 땅 위 도시를 새로 만들지 않아요
  const moved = builtAt && dist(builtAt, focus()) > 300;
  // 원본 자료로 그렸으면 지도 타일이 들어올 때마다 다시 만들 필요가 적어요 (먼 건물만 타일) → 10초에 한 번
  if ((dirty && performance.now() - builtT > (cityInfo?.osm ? 10000 : PHONE ? 5000 : 2000)) || moved || !city) {
    if (buildCity() && !document.body.classList.contains('model3d')) {
      // 지도 프로그램의 건물(픽셀 무늬)은 숨기고 미터로 그린 건물만 보여요
      for (const l of map.getStyle().layers) if (l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
      // 길·안내선도 미터로 다시 그렸으니 지도 프로그램의 것(픽셀 무늬라 확대하면 크기가 변함)은 숨겨요
      for (const id of ['st-walk', 'st-curb', 'st-road', 'st-lane', 'st-dash', 'route-line']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      document.body.classList.add('model3d');
    }
  }
  if (city && builtAt && dist(builtAt, focus()) < 300) document.body.classList.add('model3d');   // 덮개 걷기: 내 주변이 다 만들어졌을 때
}, 500);
map.on('sourcedata', e => { if (e.sourceId === 'openmaptiles' && e.tile) dirty = true; });
window.__city3d = { scene, camera, get me() { return me; }, THREE, OSM, VW, get info() { return cityInfo; }, elev: () => ({ grid: elevGrid.size, rail: railInfo?.length, signs: signPois.length, under, veh: !!veh, heroY, rs: origin && railState(toLocal(hero.pos)) }) };   // 시험용
