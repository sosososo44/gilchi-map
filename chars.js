/* 고를 수 있는 캐릭터들 (poly.pizza에서 받은 무료 모델, 출처는 LICENSE와 고르기 화면에 적어요)
   - 뼈대·동작이 있는 모델: 서 있기·걷기 동작을 그대로 써요
   - 동작이 없는 모델(음식·식물·건물·행성…): 통통 튀며 걷기, 숨쉬기, 둥둥 뜨기·빙글 돌기를 코드로 줘요 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const CATS = [['people', '캐릭터'], ['food', '음식'], ['animal', '동물'], ['plant', '식물'], ['build', '건물'], ['space', '우주']];
// id: poly.pizza 모델 번호, h: 키(m), idle·walk: 동작 이름, move: 동작 없는 모델의 움직임, float: 땅에서 뜬 높이(m)
export const CHARS = [
  { id: 'kKtL4zvS3n', name: '파랑이', cat: 'people', h: 1.5, idle: 'Idle', walk: 'Run', ws: 0.8, by: 'Quaternius', lic: 'CC0' },
  { id: 'K1IczhnvQ5', name: '큐브맨', cat: 'people', h: 1.6, idle: 'Idle', walk: 'Run', ws: 0.8, by: 'Quaternius', lic: 'CC0' },
  { id: 'DgOCW9ZCRJ', name: '모험가', cat: 'people', h: 1.6, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: 'QCm7qe9uNJ', name: '로봇', cat: 'people', h: 1.6, idle: 'Robot_Idle', walk: 'Robot_Walking', by: 'Quaternius', lic: 'CC0' },
  { id: '5w8lyCoYczM', name: '땅콩군', cat: 'people', h: 1.4, rot: Math.PI, move: 'hop', by: 'sugamo', lic: 'CC-BY 3.0' },
  { id: 'TFlEjNafR1', name: '바나나', cat: 'food', h: 1.6, move: 'hop', by: 'Polygonal Mind', lic: 'CC0' },
  { id: 'iLXK3xuc0y', name: '당근', cat: 'food', h: 1.6, move: 'hop', by: 'Polygonal Mind', lic: 'CC0' },
  { id: '2lGhZbQKqS', name: '아보카도', cat: 'food', h: 1.4, rot: -Math.PI / 2, move: 'hop', by: 'Polygonal Mind', lic: 'CC0' },
  { id: 'zBo8hMoMlZ', name: '샌드위치', cat: 'food', h: 1.4, move: 'hop', by: 'Polygonal Mind', lic: 'CC0' },
  { id: 'y4wdQpg767', name: '시바견', cat: 'animal', h: 1.0, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: 'qKICY6xla2', name: '고양이', cat: 'animal', h: 0.9, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: '9Z2V8fpazF', name: '개구리', cat: 'animal', h: 0.9, idle: 'Frog_Idle', walk: 'Frog_Jump', by: 'Quaternius', lic: 'CC0' },
  { id: 'q1uJ28Hs8T', name: '판다', cat: 'animal', h: 1.4, idle: 'Idle', walk: 'Run', ws: 0.8, by: 'Quaternius', lic: 'CC0' },
  { id: '9NGlBTpDEr', name: '비둘기', cat: 'animal', h: 1.0, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: '2GSHsxaDIo', name: '펭귄', cat: 'animal', h: 1.3, rot: Math.PI, move: 'waddle', by: 'Polygonal Mind', lic: 'CC0' },
  { id: 'IGn9lhdama', name: '선인장', cat: 'plant', h: 1.5, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: 'LWKmS30Xxl', name: '버섯돌이', cat: 'plant', h: 1.2, idle: 'Idle', walk: 'Walk', by: 'Quaternius', lic: 'CC0' },
  { id: '5Py1NsYDX3', name: '버섯', cat: 'plant', h: 1.5, move: 'hop', by: 'Polygonal Mind', lic: 'CC0' },
  { id: 'qZtx0AHhcy', name: '나무', cat: 'plant', h: 2.6, move: 'waddle', by: 'Quaternius', lic: 'CC0' },
  { id: 'RSwoYSLblu', name: '집', cat: 'build', h: 2.2, move: 'hop', by: 'Quaternius', lic: 'CC0' },
  { id: 'iuMDwgTRMU', name: '탑', cat: 'build', h: 3.0, move: 'waddle', by: 'Quaternius', lic: 'CC0' },
  { id: '9awwTQWYux', name: '로켓', cat: 'build', h: 2.4, move: 'float', float: 0.4, by: 'hat_my_guy', lic: 'CC0' },
  { id: '18Uxrb2dIc', name: '용암 행성', cat: 'space', h: 1.5, move: 'spin', float: 0.5, by: 'Quaternius', lic: 'CC0' },
  { id: '2isCiJxCqG4', name: '토성', cat: 'space', h: 1.2, wide: 2.2, move: 'spin', float: 0.5, by: 'Zoe XR', lic: 'CC-BY 3.0' },
  { id: '77wHkzwlpOq', name: '해', cat: 'space', h: 1.5, move: 'spin', float: 0.5, by: 'Poly by Google', lic: 'CC-BY 3.0' },
  { id: 'cfM9k9LFaLz', name: '지구', cat: 'space', h: 1.5, move: 'spin', float: 0.5, by: 'Poly by Google', lic: 'CC-BY 3.0' },
  { id: '6hu2h8v78mO', name: 'UFO', cat: 'space', h: 0.9, move: 'float', float: 0.8, wide: 2.2, by: 'Poly by Google', lic: 'CC-BY 3.0' },
];
export const DEFAULT_ID = 'kKtL4zvS3n';
const KEY = 'gilchi.char';
export const byId = id => CHARS.find(c => c.id === id) || CHARS.find(c => c.id === DEFAULT_ID);
export function getChar() { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return byId(v.id); } catch { return byId(DEFAULT_ID); } }
export function saveChar(id) {
  try { localStorage.setItem(KEY, JSON.stringify({ id })); } catch {}
  dispatchEvent(new CustomEvent('charchange', { detail: id }));
}
export const thumb = id => `models/chars/${id}.webp`;

const cache = {};
const load = id => cache[id] ||= new GLTFLoader().loadAsync(`models/chars/${id}.glb`).catch(e => { delete cache[id]; throw e; });
export const preload = id => load(id).catch(() => {});
/** 고르기 화면을 닫을 때: 지금 캐릭터 말고 둘러본 모델들은 메모리에서 지워요 (휴대폰 렉 방지) */
export function trimCache(keep) {
  for (const id of Object.keys(cache)) {
    if (id === keep) continue;
    cache[id].then(g => g.scene.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const m of [o.material].flat()) { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); }
    })).catch(() => {});
    delete cache[id];
  }
}

const last = n => n.split('|').pop();
const findClip = (clips, n) => n && clips.find(a => last(a.name) === n);

/** 캐릭터 하나 만들기 → { root, mats, update(dt, speed), dispose() }
    root: 발이 땅(0)에 닿고 앞이 +z를 보는 묶음. speed(m/s)에 따라 걷기·서 있기를 바꿔요 */
export async function makeChar(c) {
  const g = await load(c.id);
  const model = SkeletonUtils.clone(g.scene);
  const mats = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
    for (const m of [o.material].flat()) mats.push(m);
    o.frustumCulled = false; o.castShadow = true;
  });
  const inner = new THREE.Group(); inner.add(model);   // 움직임(통통·흔들) 넣는 층
  const root = new THREE.Group(); root.add(inner);
  // 동작
  const mixer = g.animations.length ? new THREE.AnimationMixer(model) : null;
  const ia = mixer && findClip(g.animations, c.idle), wa = mixer && findClip(g.animations, c.walk);
  const idle = ia ? mixer.clipAction(ia) : null, walk = wa ? mixer.clipAction(wa) : null;
  (idle || walk)?.play();
  if (c.rot) model.rotation.y = c.rot;   // 앞이 +z를 보도록
  // 크기 맞추기: 서 있는 자세에서 실제 모양을 재서 키 c.h, 발 = 0, 가운데 = 0
  mixer?.update(0); model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true), size = box.getSize(new THREE.Vector3());
  let s = c.h / Math.max(1e-6, size.y);
  if (c.wide) s = Math.min(s, c.wide / Math.max(size.x, size.z));
  model.scale.multiplyScalar(s);
  model.position.set(-(box.min.x + box.max.x) / 2 * s, -box.min.y * s + (c.float || 0), -(box.min.z + box.max.z) / 2 * s);
  let moving = false, t = Math.random() * 10;
  function update(dt, spd = 0) {
    t += dt;
    const go = spd > 0.2;
    if (mixer) {
      if (walk && idle && go !== moving) { const [a, b] = go ? [idle, walk] : [walk, idle]; b.reset().play(); a.crossFadeTo(b, 0.25, false); }
      if (walk) walk.timeScale = Math.max(0.6, spd / 1.4) * (c.ws || 1);
      if (!idle && walk) walk.paused = !go;
      mixer.update(dt);
    }
    moving = go;
    if (mixer) return;
    // 동작 없는 모델: 코드로 움직이기
    inner.position.y = 0; inner.rotation.set(0, inner.rotation.y, 0); inner.scale.set(1, 1, 1);
    const k = Math.min(2.2, Math.max(1, spd / 1.2));
    if (c.move === 'spin') { inner.rotation.y += dt * (go ? 2.5 : 0.6); inner.position.y = Math.sin(t * 2) * 0.08; return; }
    if (c.move === 'float') { inner.rotation.y += dt * (go ? 1.5 : 0.4); inner.position.y = Math.sin(t * 2.4) * 0.1; inner.rotation.z = go ? 0.12 : 0; return; }
    if (!go) { const b = Math.sin(t * 2.2) * 0.018; inner.scale.set(1 - b / 2, 1 + b, 1 - b / 2); return; }   // 숨쉬기
    const ph = t * 7 * k;
    if (c.move === 'waddle') { inner.rotation.z = Math.sin(ph / 2) * 0.12; inner.position.y = Math.abs(Math.sin(ph / 2)) * 0.06 * c.h; return; }
    const up = Math.abs(Math.sin(ph / 2));   // 통통 튀기: 뛸 때 늘어나고 땅에서 눌려요
    inner.position.y = up * 0.16 * Math.min(1.6, c.h);
    const sq = up < 0.2 ? (0.2 - up) * 0.5 : -up * 0.04;
    inner.scale.set(1 + sq, 1 - sq * 1.4, 1 + sq);
    inner.rotation.z = Math.sin(ph / 2) * 0.06;
  }
  update(0, 0);
  // 표지 그림용: 동작 하나의 한 순간으로 멈춰 세우기
  function pose(name, k = 0.3) {
    const cl = mixer && findClip(g.animations, name); if (!cl) return false;
    mixer.stopAllAction(); const a = mixer.clipAction(cl); a.play(); a.time = cl.duration * k; mixer.update(0); return true;
  }
  return { root, mats, def: c, update, pose, clips: g.animations.map(a => last(a.name)), dispose() { for (const m of mats) m.dispose(); } };
}
