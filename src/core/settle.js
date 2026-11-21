/* 일일 정산 파이프라인. 날짜가 바뀌면 고정된 순서로 단계를 실행한다.
 * 순서가 바뀌면 같은 세이브에서 다른 결과가 나오므로, 단계 순서는 여기서만 정한다.
 *
 * 시스템은 단계에 함수만 등록한다:
 *   LU.settle.on('body', ctx => { ... ctx.report('survival.starving') })
 * ctx.days 는 지나간 일수다. 빨리감기 때 하루씩 반복하지 않고 한 번에 계산할 수 있게
 * 모든 정산 함수는 days를 받아 처리해야 한다. */
(function (LU) {
  'use strict';
  const STAGES = ['body', 'npc', 'work', 'economy', 'social', 'news'];
  const steps = {};
  for (const s of STAGES) steps[s] = [];

  function now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  LU.settle = {
    STAGES,
    on(stage, fn) {
      if (!steps[stage]) throw new Error('알 수 없는 정산 단계: ' + stage);
      steps[stage].push(fn);
    },
    /** 정산 실행. 결과 요약은 core.summary 에 남고 다음 화면에서 보여준다. */
    run(opts) {
      const t0 = now();
      const core = LU.state.core();
      const lines = [];
      const ctx = {
        day: opts.day,
        days: Math.max(1, opts.days || 1),
        report(key, vars, level) {
          lines.push({ key, vars: vars || null, level: level || 'info' });
        },
      };
      for (const stage of STAGES) {
        ctx.stage = stage;
        for (const fn of steps[stage]) {
          try {
            fn(ctx);
          } catch (e) {
            console.error('[LU] 정산 단계 실패', stage, e);
            lines.push({ key: 'core.settleError', vars: { stage }, level: 'error' });
          }
        }
      }
      if (LU.conditions) LU.conditions.expire(LU.clock.now());
      const summary = { day: ctx.day, days: ctx.days, lines };
      core.summary = summary;
      core.history.unshift(summary);
      if (core.history.length > LU.state.HISTORY_MAX) core.history.length = LU.state.HISTORY_MAX;
      core.perf.settleMs = Math.round((now() - t0) * 10) / 10;
      core.perf.bytes = LU.state.size();
      LU.events.emit('settle:done', summary);
      return summary;
    },
  };
})(globalThis.LU);
