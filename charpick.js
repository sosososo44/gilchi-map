/* 캐릭터 고르기 화면 (☰ → 캐릭터). 열 때만 불러와요 */
import * as THREE from 'three';
import { CATS, CHARS, getChar, saveChar, makeChar, thumb, byId, trimCache } from './chars.js';

const CSS = `
#cp { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; color: #f3ead2; font-family: system-ui, 'Malgun Gothic', sans-serif;
  background: radial-gradient(ellipse at 50% 35%, #3a3557 0%, #1d1b30 45%, #0c0b16 100%); user-select: none; -webkit-user-select: none; }
#cp .stage { position: relative; flex: 1; min-height: 0; touch-action: none; cursor: grab; }
#cp canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#cp .head { position: absolute; left: 0; right: 0; top: calc(10px + var(--st, 0px)); text-align: center; pointer-events: none; }
#cp .head b { font: 800 20px/1.2 Georgia, 'Batang', serif; letter-spacing: 3px; color: #f0d48a; text-shadow: 0 0 12px rgba(240,200,110,.45); }
#cp .head .nm { display: block; margin-top: 4px; font-size: 17px; font-weight: 800; color: #fff; }
#cp .head small { display: block; margin-top: 2px; font-size: 11px; color: #a9a3c4; }
#cp .x { position: absolute; right: 12px; top: calc(10px + var(--st, 0px)); width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(240,212,138,.5);
  background: rgba(20,18,34,.6); color: #f0d48a; font-size: 22px; line-height: 1; cursor: pointer; }
#cp .turn { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; }
#cp .turn button { height: 32px; padding: 0 14px; border-radius: 16px; border: 1px solid rgba(240,212,138,.4); background: rgba(20,18,34,.6); color: #e9dfc2; font-size: 13px; cursor: pointer; }
#cp .turn button.on { background: #f0d48a; color: #1d1b30; }
#cp .load { position: absolute; inset: 0; display: grid; place-items: center; color: #cfc6a6; font-size: 14px; pointer-events: none; }
#cp .panel { flex: none; height: 44vh; display: flex; flex-direction: column; background: linear-gradient(#1b1930ee, #121022f5);
  border-top: 1px solid rgba(240,212,138,.35); box-shadow: 0 -8px 30px rgba(0,0,0,.5); padding-bottom: var(--sb, 0px); }
#cp .tabs { display: flex; overflow-x: auto; border-bottom: 1px solid rgba(255,255,255,.08); scrollbar-width: none; flex: none; }
#cp .tabs button { flex: 1 0 auto; padding: 11px 10px 9px; background: none; border: 0; border-bottom: 2px solid transparent; color: #9c95b8; font-size: 14px; font-weight: 700; cursor: pointer; }
#cp .tabs button.on { color: #f0d48a; border-bottom-color: #f0d48a; }
#cp .grid { flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 10px; padding: 12px 14px; align-content: start; }
#cp .card { position: relative; border-radius: 14px; border: 1px solid rgba(240,212,138,.2); background: radial-gradient(circle at 50% 40%, #3b365a, #221f36);
  padding: 6px 4px 7px; cursor: pointer; color: #e9dfc2; font-size: 13px; font-weight: 700; text-align: center; }
#cp .card img { width: 100%; aspect-ratio: 1; object-fit: contain; display: block; pointer-events: none; }
#cp .card.on { border-color: #f0d48a; box-shadow: 0 0 0 1px #f0d48a inset, 0 0 14px rgba(240,212,138,.35); color: #fff3cf; }
#cp .card.cur::after { content: '사용 중'; position: absolute; top: 5px; left: 5px; padding: 1px 6px; border-radius: 8px; background: #f0d48a; color: #1d1b30; font-size: 10px; }
#cp .foot { flex: none; display: flex; gap: 8px; padding: 8px 14px 12px; }
#cp .foot button { flex: 1; height: 46px; border: 0; border-radius: 12px; font-size: 16px; font-weight: 800; cursor: pointer; color: #1d1b30; background: linear-gradient(#f7e0a0, #d9b45f); box-shadow: 0 4px 14px rgba(217,180,95,.35); }
@media (min-width: 820px) {
  #cp { flex-direction: row; }
  #cp .panel { width: 400px; height: auto; border-top: 0; border-left: 1px solid rgba(240,212,138,.35); }
  #cp .x { right: 412px; }
}`;

let st = null;

export async function openPicker() {
  if (st) return;
  if (!document.getElementById('cpCss')) { const s = document.createElement('style'); s.id = 'cpCss'; s.textContent = CSS; document.head.append(s); }
  const cur = getChar();
  const el = document.createElement('div'); el.id = 'cp';
  el.innerHTML = `<div class="stage"><canvas></canvas><div class="load"></div>
    <div class="head"><b>캐릭터 고르기</b><span class="nm"></span><small class="by"></small></div>
    <button class="x" title="닫기">×</button>
    <div class="turn"><button data-a="0" class="on">서 있기</button><button data-a="1.4">걷기</button></div></div>
    <div class="panel"><div class="tabs"><button data-c="all">전체</button>${CATS.map(([k, t]) => `<button data-c="${k}">${t}</button>`).join('')}</div>
    <div class="grid"></div><div class="foot"><button data-f="ok">이 캐릭터로 하기</button></div></div>`;
  document.body.append(el);
  history.pushState({ cp: 1 }, '');
  st = { el, sel: cur.id, cat: 'all', spd: 0, yaw: 0.5, raf: 0, gen: 0, ch: null };

  const canvas = el.querySelector('canvas'), stage = el.querySelector('.stage');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio)); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x3a2f45, 1.8));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(1.6, 3.5, 2.4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -2, right: 2, top: 3.5, bottom: -0.5 }); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffcf7a, 2); rim.position.set(-2, 2.2, -2.5); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x8fa4ff, 1.1); rim2.position.set(2.5, 1.5, -2); scene.add(rim2);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.12, 64), new THREE.MeshStandardMaterial({ color: 0x2a2640, roughness: 0.5, metalness: 0.3 }));
  ped.position.y = -0.06; ped.receiveShadow = true; scene.add(ped);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: 0xf0d48a }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
  const holder = new THREE.Group(); scene.add(holder);
  const size = () => { const w = stage.clientWidth, h = stage.clientHeight; r.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(size); ro.observe(stage); size();

  async function show(id) {
    const gen = ++st.gen, c = byId(id);
    el.querySelector('.nm').textContent = c.name;
    el.querySelector('.by').textContent = `${c.name} by ${c.by} · ${c.lic} · poly.pizza`;
    const ld = el.querySelector('.load'); ld.textContent = '불러오는 중…'; ld.style.display = '';
    let ch;
    try { ch = await makeChar(c); } catch { if (st && gen === st.gen) ld.textContent = '못 불러왔어요'; return; }
    if (!st || gen !== st.gen) { ch.dispose(); return; }
    ld.style.display = 'none';
    if (st.ch) { holder.remove(st.ch.root); st.ch.dispose(); }
    st.ch = ch; holder.add(ch.root);
  }
  let drag = null;
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: st.yaw }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', e => { if (drag) st.yaw = drag.y + (e.clientX - drag.x) * 0.012; });
  stage.addEventListener('pointerup', () => { drag = null; });

  let last = performance.now();
  (function loop(now) {
    if (!st) return;
    st.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!drag) st.yaw += dt * 0.25;
    holder.rotation.y = st.yaw;
    st.ch?.update(dt, st.spd);
    const H = st.ch ? st.ch.def.h + (st.ch.def.float || 0) : 1.6;
    const fit = camera.aspect < 0.8 ? 0.8 / camera.aspect * 0.9 + 0.1 : 1;
    const d = Math.max(3.6, H * 2.6) * fit;
    camera.position.set(0, H * 0.55 + 0.35, d); camera.lookAt(0, H * 0.48, 0);
    r.render(scene, camera);
  })(last);

  const grid = el.querySelector('.grid');
  function render() {
    el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.c === st.cat));
    const cur = getChar().id;
    grid.innerHTML = CHARS.filter(c => st.cat === 'all' || c.cat === st.cat).map(c =>
      `<button class="card${c.id === st.sel ? ' on' : ''}${c.id === cur ? ' cur' : ''}" data-id="${c.id}"><img src="${thumb(c.id)}" alt="" loading="lazy">${c.name}</button>`).join('');
  }
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('x')) return closePicker(false);
    if (b.dataset.c) { st.cat = b.dataset.c; render(); return; }
    if (b.dataset.a) { st.spd = +b.dataset.a; el.querySelectorAll('.turn button').forEach(x => x.classList.toggle('on', x === b)); return; }
    if (b.dataset.id) { st.sel = b.dataset.id; render(); show(st.sel); return; }
    if (b.dataset.f === 'ok') { saveChar(st.sel); closePicker(true); }
  });
  st.cleanup = () => { cancelAnimationFrame(st.raf); ro.disconnect(); st.ch?.dispose(); r.dispose(); r.forceContextLoss(); };
  addEventListener('popstate', onPop);
  render();
  await show(st.sel);
}
function onPop() { if (st) closePicker(false, true); }
export function closePicker(saved, fromPop) {
  if (!st) return;
  removeEventListener('popstate', onPop);
  st.cleanup(); st.el.remove(); st = null;
  setTimeout(() => trimCache(getChar().id), 3000);   // 3D 캐릭터가 새 모델을 다 쓴 뒤에 정리
  if (!fromPop) history.back();
  if (saved) window.toast?.('캐릭터를 바꿨어요');
}
