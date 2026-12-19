// 테스트용: 게임 없이 src 스크립트를 boot.json 순서대로 새 컨텍스트에 로드한다.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildStrings } from '../scripts/build.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

export function loadMod() {
  const ctx = { console, State: { variables: {} }, performance };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const boot = JSON.parse(readFileSync(join(SRC, 'boot.json'), 'utf8'));
  for (const rel of boot.scriptFileList) {
    const code = rel === 'i18n/strings.js' ? buildStrings().js : readFileSync(join(SRC, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  // 난수 씨앗을 고정해 시험 결과가 늘 같게 한다(LU_SEED로 바꿔 여러 씨앗을 돌려 볼 수 있다).
  // 시스템 init()도 난수를 굴리니(연구소 직원 등) 저장 칸을 만들기 전에 씨앗부터 넣는다.
  // 그러지 않으면 init이 Date.now() 씨앗으로 굴러 같은 씨앗에서도 결과가 가끔 달라진다.
  ctx.State.variables.lu = { schema: ctx.LU.state.SCHEMA, core: { rng: Number(process.env.LU_SEED || 20261122) >>> 0 }, sys: {}, conds: [] };
  ctx.LU.state.ensure();
  // 출신 경로(원수의 손쓰기·은인의 돈·역할 경험 씨앗)는 다른 시험의 돈·주목·역할을 흔들어서 기본으로 끈다.
  // 출신 시험은 liveOrigin(ctx)으로 켠다.
  ctx.LU.origin.RULE.off = true;
  // 기업 지배(도시 위탁 계약의 보정치·기업 보복)도 병원비·단속·물가를 흔들어서 기본으로 끈다. 기업 시험은 liveCorp(ctx)로 켠다.
  ctx.LU.corp.RULE.off = true;
  return ctx;
}

/** 기업 지배를 켠다(loadMod는 기본으로 끈다) */
export function liveCorp(ctx) {
  ctx.LU.corp.RULE.off = false;
  return ctx;
}

/** 출신 경로를 켠다(loadMod는 기본으로 끈다) */
export function liveOrigin(ctx) {
  ctx.LU.origin.RULE.off = false;
  return ctx;
}

/** 도시의 경기 변화·사건(정리해고, 비리 소식 등)을 끈다. 다른 시스템만 보는 시험에서 쓴다 */
export function quietCity(ctx) {
  ctx.LU.city.RULE.eventsPerDay = 0;
  for (const p of Object.values(ctx.LU.city.PHASES)) p.next = {};
  return quietWorkplace(quietFriends(quietPower(ctx)));
}

/** 일터(업종 일·상사·라이벌·야근·체불·팁)를 끈다. 직업 규칙만 보는 시험에서 쓴다. 일터 시험은 따로 본다 */
export function quietWorkplace(ctx) {
  ctx.LU.workplace.RULE.off = true;
  ctx.LU.labour.RULE.off = true;
  return ctx;
}

/** 친구의 부탁·보증 부탁·비밀 털어놓기가 저절로 생기지 않게 한다. 친구 시험은 따로 본다 */
export function quietFriends(ctx) {
  const R = ctx.LU.friends.RULE;
  R.need.odds = 0;
  R.need.sickOdds = 0;
  R.guar.odds = 0;
  R.secret.odds = 0;
  return ctx;
}

/** 도시 권력(자리·노선·줄)을 멈춘다. 노선이 거는 보정치(단속·재개발 등) 없이 다른 시스템만 보는 시험에서 쓴다 */
export function quietPower(ctx) {
  ctx.LU.power.RULE.off = true;
  return ctx;
}

/** 가면이 무너지지 않게 한다(오래 굶고 지나가는 시험에서 인사평가 면담이 무너지지 않게). 가면 시험은 따로 본다 */
export function quietMask(ctx) {
  ctx.LU.mask.RULE.breakAt = [];
  return ctx;
}

/** 굶기는 시험이 아니면: 며칠씩 건너뛰어도 배고픔·목마름이 오르지 않게(오래 굶으면 쓰러지는 규칙이 끼어들지 않게) */
export function quietHunger(ctx) {
  const R = ctx.LU.systems.survival.RATE.perHour;
  R.hunger = 0;
  R.thirst = 0;
  return ctx;
}

/** DoL 시각 흉내: days일 + time분 */
export function at(days, hh, mm = 0) {
  return { days, time: hh * 60 + mm };
}

/** DoL 0.5.12.13·0.5.13.8 방식: $startDate(서기 1년부터의 초) + $timeStamp(시작일부터의 초).
 *  시작일은 게임 기본값과 같은 2022-09-04 07:00 근처의 자정 정렬 값으로 흉내낸다. */
export const START = 86400 * 738400 + 25200; // 아무 날 07:00 (= 자정 + 25200초)
export function dol(hoursSinceStart, sleepStat) {
  const v = { startDate: START, timeStamp: Math.round(hoursSinceStart * 3600) };
  if (sleepStat != null) v.sleepStat = sleepStat;
  return v;
}
