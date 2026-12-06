/* 캐릭터 꾸미기 화면 (☰ → 캐릭터). 열 때만 불러와요 */
import * as THREE from 'three';
import { DEFAULT, OPT, getLook, saveLook, makeAvatar, loadModel, clip } from './avatar.js';

const CSS = `
#ce { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; color: #f3ead2; font-family: system-ui, 'Malgun Gothic', sans-serif;
  background: radial-gradient(ellipse at 50% 38%, #3a3557 0%, #1d1b30 45%, #0c0b16 100%); user-select: none; -webkit-user-select: none; }
#ce .stage { position: relative; flex: 1; min-height: 0; touch-action: none; cursor: grab; }
#ce canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#ce .head { position: absolute; left: 0; right: 0; top: calc(10px + var(--st, 0px)); text-align: center; pointer-events: none; }
#ce .head b { font: 800 20px/1.2 'Georgia', 'Batang', serif; letter-spacing: 3px; color: #f0d48a; text-shadow: 0 0 12px rgba(240,200,110,.45); }
#ce .head small { display: block; margin-top: 3px; font-size: 12px; color: #a9a3c4; letter-spacing: 1px; }
#ce .x { position: absolute; right: 12px; top: calc(10px + var(--st, 0px)); width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(240,212,138,.5);
  background: rgba(20,18,34,.6); color: #f0d48a; font-size: 22px; line-height: 1; cursor: pointer; }
#ce .turn { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; }
#ce .turn button, #ce .walkb { height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid rgba(240,212,138,.4); background: rgba(20,18,34,.6); color: #e9dfc2; font-size: 13px; cursor: pointer; }
#ce .turn button.on { background: #f0d48a; color: #1d1b30; }
#ce .load { position: absolute; inset: 0; display: grid; place-items: center; color: #cfc6a6; font-size: 14px; pointer-events: none; }
#ce .panel { flex: none; max-height: 46vh; display: flex; flex-direction: column; background: linear-gradient(#1b1930ee, #121022f5);
  border-top: 1px solid rgba(240,212,138,.35); box-shadow: 0 -8px 30px rgba(0,0,0,.5); padding-bottom: var(--sb, 0px); }
#ce .tabs { display: flex; overflow-x: auto; border-bottom: 1px solid rgba(255,255,255,.08); scrollbar-width: none; }
#ce .tabs button { flex: 1 0 auto; min-width: 58px; padding: 10px 6px 8px; background: none; border: 0; border-bottom: 2px solid transparent; color: #9c95b8;
  font-size: 13px; font-weight: 700; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 3px; }
#ce .tabs button svg { width: 22px; height: 22px; fill: currentColor; }
#ce .tabs button.on { color: #f0d48a; border-bottom-color: #f0d48a; }
#ce .body { overflow-y: auto; padding: 10px 14px 4px; }
#ce .lbl { font-size: 12px; color: #a9a3c4; margin: 6px 2px 7px; letter-spacing: 1px; }
#ce .opts { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
#ce .opt { min-width: 74px; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(240,212,138,.25); background: rgba(255,255,255,.04);
  color: #e9dfc2; font-size: 14px; font-weight: 600; cursor: pointer; }
#ce .opt.on { border-color: #f0d48a; background: rgba(240,212,138,.16); color: #fff3cf; box-shadow: 0 0 0 1px #f0d48a inset, 0 0 12px rgba(240,212,138,.25); }
#ce .sw { width: 34px; height: 34px; border-radius: 50%; border: 2px solid rgba(255,255,255,.18); cursor: pointer; padding: 0; }
#ce .sw.on { border-color: #f0d48a; box-shadow: 0 0 0 2px #1b1930, 0 0 0 4px #f0d48a; }
#ce input[type=range] { width: 100%; accent-color: #f0d48a; }
#ce .foot { display: flex; gap: 8px; padding: 8px 14px 12px; }
#ce .foot button { height: 44px; border-radius: 12px; font-size: 15px; font-weight: 700; cursor: pointer; }
#ce .ghost { flex: 1; background: rgba(255,255,255,.05); border: 1px solid rgba(240,212,138,.35); color: #e9dfc2; }
#ce .gold { flex: 1.4; border: 0; color: #1d1b30; background: linear-gradient(#f7e0a0, #d9b45f); box-shadow: 0 4px 14px rgba(217,180,95,.35); }
@media (min-width: 820px) {
  #ce { flex-direction: row; }
  #ce .panel { width: 380px; max-height: none; border-top: 0; border-left: 1px solid rgba(240,212,138,.35); }
  #ce .x { right: 392px; }
}`;

const ICON = {
  body: 'M12 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm-4 7h8l1 7h-2l-.5 6h-5L9 16H7z',
  face: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-3.5 7a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 18c-2.6 0-4.5-1.6-5-3.5h10c-.5 1.9-2.4 3.5-5 3.5z',
  hair: 'M12 2C7 2 4 5.5 4 10v8h3v-7c2.5 0 5.5-1.5 7-4 1 2 2.5 3.5 3 4v7h3v-8c0-4.5-3-8-8-8z',
  top: 'M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z',
  bottom: 'M6 2h12l1 20h-5l-2-12-2 12H5z',
  shoes: 'M2 15c0-2 1-4 2-5l4 2c2 1 5 1 8 1 3 0 6 1 6 4v2H2z',
};
const TABS = [['body', '체형'], ['face', '얼굴'], ['hair', '머리'], ['top', '상의'], ['bottom', '하의'], ['shoes', '신발']];

let st = null;   // 열려 있는 동안의 상태

export async function openEditor() {
  if (st) return;
  if (!document.getElementById('ceCss')) { const s = document.createElement('style'); s.id = 'ceCss'; s.textContent = CSS; document.head.append(s); }
  const el = document.createElement('div'); el.id = 'ce';
  el.innerHTML = `<div class="stage"><canvas></canvas><div class="load">캐릭터 불러오는 중…</div>
    <div class="head"><b>캐릭터 만들기</b><small>끌어서 돌려 보세요</small></div>
    <button class="x" title="닫기">×</button>
    <div class="turn"><button data-a="Idle" class="on">서 있기</button><button data-a="Walk">걷기</button><button data-a="Jog">뛰기</button></div></div>
    <div class="panel"><div class="tabs">${TABS.map(([k, t]) => `<button data-t="${k}"><svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg>${t}</button>`).join('')}</div>
    <div class="body"></div>
    <div class="foot"><button class="ghost" data-f="reset">기본(백수)</button><button class="ghost" data-f="rand">무작위</button><button class="gold" data-f="ok">완료</button></div></div>`;
  document.body.append(el);
  history.pushState({ ce: 1 }, '');
  const look = getLook();
  st = { el, look, tab: 'body', av: null, anim: 'Idle', yaw: 0.35, raf: 0, gen: 0, camT: 0, camK: 0 };

  // ---- 미리보기 무대
  const canvas = el.querySelector('canvas'), stage = el.querySelector('.stage');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio)); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x3a2f45, 1.6));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6); key.position.set(1.6, 3, 2.4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.5, bottom: -0.5 }); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffcf7a, 2.2); rim.position.set(-2, 2.2, -2.5); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x8fa4ff, 1.2); rim2.position.set(2.5, 1.5, -2); scene.add(rim2);
  // 받침대: 금빛 고리가 있는 둥근 단
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 0.12, 64), new THREE.MeshStandardMaterial({ color: 0x2a2640, roughness: 0.5, metalness: 0.3 }));
  ped.position.y = -0.06; ped.receiveShadow = true; scene.add(ped);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: 0xf0d48a }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(1.3, 64), new THREE.MeshBasicMaterial({ color: 0xf0d48a, transparent: true, opacity: 0.08, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.11; scene.add(glow);
  const holder = new THREE.Group(); scene.add(holder);
  let mixer = null, acts = {}, cur = null;

  function size() {
    const w = stage.clientWidth, h = stage.clientHeight;
    r.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(size); ro.observe(stage); size();

  async function rebuild() {
    const gen = ++st.gen;
    el.querySelector('.load').style.display = '';
    let av;
    try { av = await makeAvatar(st.look); } catch (e) { el.querySelector('.load').textContent = '캐릭터를 못 불러왔어요'; return; }
    if (!st || gen !== st.gen) { av.dispose(); return; }
    el.querySelector('.load').style.display = 'none';
    if (st.av) { holder.remove(st.av.root); st.av.dispose(); }
    st.av = av;
    av.root.scale.setScalar(av.scaleFor(st.look, 1.72));
    av.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    holder.add(av.root);
    mixer = new THREE.AnimationMixer(av.root); acts = {};
    for (const n of ['Idle', 'Walk', 'Jog']) { const c = clip(av.clips, n); if (c) acts[n] = mixer.clipAction(c); }
    cur = acts[st.anim] || acts.Idle; cur?.play();
  }
  function setAnim(n) {
    st.anim = n; el.querySelectorAll('.turn button').forEach(b => b.classList.toggle('on', b.dataset.a === n));
    const nx = acts[n]; if (!nx || nx === cur) return;
    nx.reset().play(); cur?.crossFadeTo(nx, 0.3, false); cur = nx;
  }

  // 끌어서 돌리기
  let drag = null;
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: st.yaw }; stage.setPointerCapture(e.pointerId); stage.style.cursor = 'grabbing'; });
  stage.addEventListener('pointermove', e => { if (drag) st.yaw = drag.y + (e.clientX - drag.x) * 0.012; });
  stage.addEventListener('pointerup', () => { drag = null; stage.style.cursor = ''; });

  let last = performance.now();
  (function loop(now) {
    if (!st) return;
    st.raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!drag) st.yaw += dt * 0.15;
    holder.rotation.y = st.yaw;
    mixer?.update(dt);
    // 얼굴·머리를 고를 땐 얼굴 가까이
    st.camK += ((st.tab === 'face' || st.tab === 'hair' ? 1 : 0) - st.camK) * Math.min(1, dt * 5);
    const k = st.camK, H = 1.72 * (st.look.h || 1);
    const fit = camera.aspect < 0.8 ? 0.8 / camera.aspect * 0.9 + 0.1 : 1;   // 좁은 화면이면 조금 뒤로
    const ty = THREE.MathUtils.lerp(H * 0.52, H * 0.9, k), d = THREE.MathUtils.lerp(4.6 * fit, 2.1, k);
    camera.position.set(0, ty + THREE.MathUtils.lerp(0.25, 0.04, k), d); camera.lookAt(0, ty, 0);
    r.render(scene, camera);
  })(last);

  // ---- 고르는 칸
  const body = el.querySelector('.body');
  const optRow = (key, list) => `<div class="opts">${list.map(([v, t]) => `<button class="opt${st.look[key] === v ? ' on' : ''}" data-k="${key}" data-v="${v}">${t}</button>`).join('')}</div>`;
  const swRow = (key, list) => `<div class="opts">${list.map(c => `<button class="sw${st.look[key] === c ? ' on' : ''}" data-k="${key}" data-v="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>`;
  function render() {
    el.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === st.tab));
    const L = st.look;
    body.innerHTML = {
      body: () => `<div class="lbl">성별</div>${optRow('g', [['m', '남자'], ['f', '여자']])}
        <div class="lbl">키 <b id="ceH">${Math.round(172 * L.h)}cm</b></div><input type="range" min="0.9" max="1.1" step="0.01" value="${L.h}" data-k="h">`,
      face: () => `<div class="lbl">피부색</div>${swRow('skin', OPT.skin)}
        ${L.g === 'm' ? `<div class="lbl">수염</div>${optRow('beard', [[false, '없음'], [true, '덥수룩']])}` : ''}
        <div class="lbl" style="opacity:.7">눈썹 색은 머리색을 따라가요</div>`,
      hair: () => `<div class="lbl">머리 모양</div>${optRow('hair', OPT.hair)}<div class="lbl">머리색</div>${swRow('hairC', OPT.hairC)}`,
      top: () => `<div class="lbl">상의</div>${optRow('top', OPT.top)}<div class="lbl">색</div>${swRow('topC', OPT.cloth)}`,
      bottom: () => `<div class="lbl">하의</div>${optRow('bottom', OPT.bottom)}<div class="lbl">색</div>${swRow('botC', OPT.cloth)}`,
      shoes: () => `<div class="lbl">신발</div>${optRow('shoes', OPT.shoes)}<div class="lbl">색</div>${swRow('shoeC', OPT.cloth)}`,
    }[st.tab]();
  }
  function set(k, v) {
    const regen = k === 'g' && v !== st.look.g;
    st.look = { ...st.look, [k]: v };
    if (k === 'g') st.look.beard = st.look.beard && v === 'm';
    if (regen) rebuild(); else st.av?.apply(st.look);
    if (k === 'h' && st.av) { st.av.root.scale.setScalar(st.av.scaleFor(st.look, 1.72)); el.querySelector('#ceH').textContent = Math.round(172 * v) + 'cm'; return; }
    render();
  }
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('x')) return closeEditor(false);
    if (b.dataset.t) { st.tab = b.dataset.t; render(); return; }
    if (b.dataset.a) return setAnim(b.dataset.a);
    if (b.dataset.k) { let v = b.dataset.v; if (v === 'true' || v === 'false') v = v === 'true'; return set(b.dataset.k, v); }
    if (b.dataset.f === 'reset') { const re = st.look.g !== DEFAULT.g; st.look = { ...DEFAULT }; re ? rebuild() : st.av?.apply(st.look); st.av?.root.scale.setScalar(st.av.scaleFor(st.look, 1.72)); render(); }
    if (b.dataset.f === 'rand') {
      const p = a => a[Math.floor(Math.random() * a.length)], g = p(['m', 'f']);
      const re = g !== st.look.g;
      st.look = { g, h: +(0.94 + Math.random() * 0.12).toFixed(2), skin: p(OPT.skin), hair: p(OPT.hair)[0], hairC: p(OPT.hairC), beard: g === 'm' && Math.random() < 0.3,
        top: p(OPT.top)[0], topC: p(OPT.cloth), bottom: p(OPT.bottom)[0], botC: p(OPT.cloth), shoes: p(OPT.shoes)[0], shoeC: p(OPT.cloth) };
      re ? rebuild() : (st.av?.apply(st.look), st.av?.root.scale.setScalar(st.av.scaleFor(st.look, 1.72)));
      render();
    }
    if (b.dataset.f === 'ok') { saveLook(st.look); closeEditor(true); }
  });
  el.addEventListener('input', e => { if (e.target.dataset.k === 'h') set('h', +e.target.value); });
  st.cleanup = () => { cancelAnimationFrame(st.raf); ro.disconnect(); if (st.av) st.av.dispose(); r.dispose(); r.forceContextLoss(); };
  addEventListener('popstate', onPop);
  render();
  await rebuild();
  loadModel(look.g === 'm' ? 'f' : 'm').catch(() => {});   // 다른 성별도 미리 받아 두기
}

function onPop() { if (st) closeEditor(false, true); }
export function closeEditor(saved, fromPop) {
  if (!st) return;
  removeEventListener('popstate', onPop);
  st.cleanup(); st.el.remove(); st = null;
  if (!fromPop) history.back();
  if (saved) window.toast?.('캐릭터를 저장했어요');
}
