/* 내 캐릭터: 몸·머리·옷 부품을 보이기/숨기기 하고 색을 입혀요.
   모델: Quaternius "Universal Base Characters" + "Universal Animation Library" (CC0) → blender/build_char.py 로 옷을 만들어 models/char_m.glb, char_f.glb */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const KEY = 'gilchi.char';
// 기본 모습: 동네 백수 (흰 런닝 + 회색 반바지 + 파란 슬리퍼, 부스스한 검은 머리)
export const DEFAULT = { g: 'm', h: 1, skin: '#e8be9c', hair: 'SimpleParted', hairC: '#2a2420', beard: false,
  top: 'Tank', topC: '#f5f5f0', bottom: 'Shorts', botC: '#7a808a', shoes: 'Slipper', shoeC: '#2f6fd8' };

export const OPT = {
  hair: [['SimpleParted', '가르마'], ['Buzzed', '스포츠'], ['BuzzedFemale', '숏컷'], ['Long', '긴 머리'], ['Buns', '똥머리']],
  top: [['Tank', '런닝'], ['Tee', '반팔'], ['Long', '긴팔']],
  bottom: [['Shorts', '반바지'], ['Pants', '긴바지']],
  shoes: [['Slipper', '슬리퍼'], ['Sneaker', '운동화']],
  skin: ['#f6dcc8', '#ecc6a6', '#e8be9c', '#d6a07a', '#b97e56', '#8d5a3b', '#5e3a26'],
  hairC: ['#1c1a19', '#2a2420', '#4a3022', '#7a4b2a', '#b8864f', '#e3c27a', '#a8402c', '#9b9b9b', '#e98aa8', '#4d6fd0'],
  cloth: ['#f5f5f0', '#1f1f22', '#7a808a', '#2f4a7a', '#4a6fd8', '#3e7a4f', '#c8a24a', '#d24b3e', '#e98aa8', '#7b5bc4', '#8a5a3a', '#e8dcc0'],
};
const NAT = 1.81;   // 남자 모델 키(m). 여자는 조금 작아요

export function getLook() {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULT }; }
}
export function saveLook(look) {
  try { localStorage.setItem(KEY, JSON.stringify(look)); } catch {}
  dispatchEvent(new CustomEvent('charchange', { detail: look }));
}

const cache = {};
export function loadModel(g) {
  return cache[g] ||= new GLTFLoader().loadAsync(`models/char_${g}.glb`).catch(e => { delete cache[g]; throw e; });
}

// 피부 그림의 평균색(sRGB). 고른 피부색 ÷ 평균색을 곱하면 그림의 결은 남고 색만 바뀌어요
const SKIN_AVG = { m: [0.651, 0.469, 0.344], f: [0.663, 0.476, 0.341] };
const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

/** 캐릭터 하나 만들기 → { root, parts, clips, apply(look), height(look), dispose() } */
export async function makeAvatar(look) {
  const gltf = await loadModel(look.g);
  const root = SkeletonUtils.clone(gltf.scene);
  const parts = {}, mats = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    o.material = o.material.clone(); mats.push(o.material);
    o.frustumCulled = false; o.castShadow = true;
    parts[o.name] = o;
  });
  const g = look.g;
  function apply(L) {
    for (const [n, o] of Object.entries(parts)) {
      const [k, v] = n.split('_');
      if (k === 'Hair') o.visible = v === 'Beard' ? !!L.beard : v === L.hair;
      else if (k === 'Top') o.visible = v === L.top;
      else if (k === 'Bottom') o.visible = v === L.bottom;
      else if (k === 'Shoes') o.visible = v === L.shoes;
      const m = o.material;
      if (k === 'Hair' || n === 'Brows') m.color.set(L.hairC).multiplyScalar(1.6);
      else if (k === 'Top') m.color.set(L.topC);
      else if (k === 'Bottom') m.color.set(L.botC);
      else if (k === 'Shoes') m.color.set(L.shoeC);
      else if (n === 'Body') { const a = SKIN_AVG[g]; m.color.set(L.skin); m.color.r /= lin(a[0]); m.color.g /= lin(a[1]); m.color.b /= lin(a[2]); }
      if (k === 'Top' || k === 'Bottom') { m.roughness = 0.95; m.metalness = 0; }
    }
  }
  apply(look);
  return {
    root, parts, mats, clips: gltf.animations, apply,
    scaleFor: (L, person) => person / NAT * (L.h || 1),
    dispose() { for (const m of mats) m.dispose(); },
  };
}

export const clip = (clips, n) => clips.find(a => a.name === n || a.name.endsWith('|' + n));
