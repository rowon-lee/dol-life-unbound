// 동작을 화면에 칠할 종류로 나눈다(학습에는 안 쓴다)
export const CATS = [
  { id: 'move', ko: '이동·기타', color: '#34343f' },
  { id: 'sleep', ko: '잠', color: '#4b56c8' },
  { id: 'work', ko: '일·부업', color: '#21a89a' },
  { id: 'care', ko: '먹기·씻기', color: '#c8b07a' },
  { id: 'study', ko: '공부·지원', color: '#9b6cd6' },
  { id: 'crime', ko: '훔치기·거리 범죄', color: '#d6334a' },
  { id: 'street', ko: '거리 사건', color: '#e0805a' },
  { id: 'passout', ko: '기절·병원', color: '#f2f2f2' },
  { id: 'train', ko: '단련·싸움판·정예 부대', color: '#7fbf3f' },
  { id: 'police', ko: '경찰·감옥', color: '#3f8fe0' },
];
const IDX = Object.fromEntries(CATS.map((c, i) => [c.id, i]));

export function catOf(key, notes) {
  if (notes && notes.some((n) => /쓰러졌다/.test(n))) return IDX.passout;
  if (/^police\||lawExit/.test(key) || (notes && notes.some((n) => /경찰이|감옥|칼에|사회봉사|경찰이 기다/.test(n)))) return IDX.police;
  if (/\|(train|ring)\||specops/.test(key)) return IDX.train;
  if (/^sleep/.test(key)) return IDX.sleep;
  if (/^go\||^wait/.test(key)) return IDX.move;
  if (/jobWork|hsGig|bizShift|jobDelegate|bizCollect|marketPlasma/.test(key)) return IDX.work;
  if (/lawSteal|crewGig|heist|vehSteal|hsEnc\|(keep|rob|take)/.test(key)) return IDX.crime;
  if (/hsEnc/.test(key)) return IDX.street;
  if (/\|(meal|snack|water|washUp|dish)\||cafe|itemEat|houseWash|houseCook|houseWater/.test(key)) return IDX.care;
  if (/edu|jobApply|bank/.test(key)) return IDX.study;
  return IDX.move;
}
