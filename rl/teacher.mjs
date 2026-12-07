// 시범(5차): 성실한 사람의 하루. 학습 처음 몇 판은 이 하루를 자주 따라 하게 해서, 선형 Q 학습이 혼자서는 못 찾던
// "붙은 직장에 제때 나간다"를 보여 준다(시범 학습). 시범이 고른 걸음도 똑같이 배우고, 판이 갈수록 시범을 덜 따른다.
// 하루 계획(plans.mjs) 중에서만 고르고, 장면 화면(경찰·법)에서는 고르지 않는다(null → 학습 AI가 고름).
const MEAL = new Set([6, 7, 8, 17, 18, 19]);
const HUNT = ['hunt|army', 'hunt|police', 'hunt|fire', 'hunt|coastguard', 'hunt|security', 'hunt|docks', 'hunt|cleaner'];

export function teacher(env, acts) {
  if (!acts.length || acts[0].id !== 'plan') return null;
  const V = env.V;
  const h = env.now().hour;
  const has = new Map(acts.map((a) => [a.arg, a]));
  const pick = (...ids) => {
    for (const id of ids) if (has.has(id)) return has.get(id);
    return null;
  };
  const night = h >= 20 || h < 4;
  return (
    pick('work', 'specops') ||
    (V.thirst > 700 || V.hunger > 900 || (MEAL.has(h) && V.hunger > 300) ? pick('care') : null) ||
    ((night && V.tiredness > 200) || V.tiredness > 1500 ? pick('sleep') : null) ||
    pick('doctor', 'quitSchool', ...HUNT) ||
    (h >= 6 && h < 20 && V.tiredness < 800 ? pick('train') : null) ||
    pick('care', 'wait') ||
    acts[0]
  );
}
