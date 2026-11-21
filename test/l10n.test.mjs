// 한국어 번역 파이프라인 (l10n/tools) 검사. 게임 없이 짧은 예시 본문으로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { tokenize, makeUnits, checkTranslation, applyTranslations, normalizeParticles } from '../l10n/tools/twee.mjs';
import { patchPronouns } from '../l10n/tools/pronouns.mjs';
import { maybeText, stringsRequests, runtimeDict, checkString, stringKey, retrySkipList } from '../l10n/tools/strings.mjs';
import { planRequests, usageCost, unitHash, userMessage } from '../l10n/tools/plan.mjs';
import { handleResult } from '../l10n/tools/translate.mjs';
import { modFiles } from '../l10n/tools/build-ko.mjs';
import { parseGameHtml } from '../l10n/tools/game.mjs';
import { compareData } from '../l10n/tools/compare.mjs';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const W = new Set(['He', 'he', 'his', 'person', 'gstress', 'npc']);
const units = (src) => makeUnits(tokenize(src, W));

const SAMPLE = `<<set $outside to 0>><<effects>>
You are in the main hall of the orphanage.
<<if $rng gte 50>>
	<<He>> grabs your arm. "Come with me, $pc.name," <<he>> says.<<gstress>>
<<else>>
	A <<person>> waves at you from <span class="blue">across</span> the room.
<</if>>
<br><br>
<<link "Follow" "Hallway">><<set $x to 1>><</link>>
[[Leave|Orphanage Front]]
[[Bedroom]]`;

test('조각을 이어 붙이면 원문과 같다', () => {
  for (const s of [SAMPLE, '<<if $a is "x>>y">>t<</if>>', 'a <<broken', '/* c */ x <!-- y --> z', '$a.b[0] and _t text']) {
    assert.equal(tokenize(s, W).map((p) => p.s).join(''), s);
  }
});

test('문장 단위와 자리표시', () => {
  const us = units(SAMPLE);
  const srcs = us.map((u) => u.src);
  assert.deepEqual(srcs, [
    'You are in the main hall of the orphanage.',
    '⟦1|He⟧ grabs your arm. "Come with me, ⟦2|$pc.name⟧," ⟦3|he⟧ says.⟦4|gstress⟧',
    'A ⟦1|person⟧ waves at you from ⟦2|span⟧across⟦3|/span⟧ the room.',
    'Follow',
    'Leave',
    'Bedroom',
  ]);
  assert.ok(us[3].label && us[3].quote === '"');
  assert.ok(us[5].bare);
  // 코드만 있는 줄(<<set>>, <br>)은 단위가 아니다
  assert.ok(!srcs.some((s) => s.includes('set')));
});

test('번역 검사', () => {
  const [, u2, u3, link] = units(SAMPLE);
  assert.equal(checkTranslation(u2, '⟦1⟧{이/가} 네 팔을 잡는다. "따라와, ⟦2⟧." ⟦4⟧'), null); // 대명사 ⟦3⟧은 빼도 된다
  assert.equal(checkTranslation(u2, '⟦1⟧ ⟦3⟧가 말한다.⟦4⟧'), 'missing-placeholder-2');
  assert.equal(checkTranslation(u2, '⟦2⟧ ⟦3⟧가 말한다.⟦4⟧'), 'missing-placeholder-1'); // <<He>>는 이름을 출력하므로 뺄 수 없다
  assert.equal(checkTranslation(u2, '⟦1⟧⟦1⟧ ⟦2⟧ ⟦4⟧'), 'duplicate-placeholder-1');
  assert.equal(checkTranslation(u2, '⟦1⟧ ⟦2⟧ ⟦4⟧ ⟦9⟧'), 'unknown-placeholder-9');
  assert.equal(checkTranslation(u2, '⟦1⟧ ⟦2⟧ ⟦4⟧ <<set $x to 1>>'), 'code-in-text');
  assert.equal(checkTranslation(u3, '⟦1⟧{이/가} 방 ⟦2⟧건너편⟦3⟧에서 손을 흔든다.'), null);
  assert.equal(checkTranslation(u3, '⟦1⟧ ⟦3⟧건너편⟦2⟧'), 'html-order');
  assert.equal(checkTranslation(link, '따라간다'), null);
  assert.equal(checkTranslation(link, '"따라간다"'), 'quote-in-label');
  assert.equal(checkTranslation(link, '따라|간다'), 'link-syntax-in-label');
});

test('번역 끼워 넣기: 코드는 그대로, [[대상]] 링크는 [[번역|대상]]', () => {
  const pieces = tokenize(SAMPLE, W);
  const us = makeUnits(pieces);
  const tr = new Map([
    [0, '보육원 본관에 있다.'],
    [1, '⟦1⟧{이/가} 네 팔을 잡는다. "따라와, ⟦2⟧." ⟦4⟧'],
    [3, '따라간다'],
    [4, '떠난다'],
    [5, '침실'],
  ]);
  const r = applyTranslations(pieces, us, tr);
  assert.equal(r.applied, 5);
  assert.ok(r.text.includes('보육원 본관에 있다.'));
  assert.ok(r.text.includes('\t<<He>>{이/가} 네 팔을 잡는다. "따라와, $pc.name." <<gstress>>\n'));
  assert.ok(r.text.includes('<<link "따라간다" "Hallway">><<set $x to 1>><</link>>'));
  assert.ok(r.text.includes('[[떠난다|Orphanage Front]]'));
  assert.ok(r.text.includes('[[침실|Bedroom]]'));
  // 번역하지 않은 단위와 코드는 원문 그대로
  assert.ok(r.text.includes('A <<person>> waves at you from <span class="blue">across</span> the room.'));
  assert.ok(r.text.startsWith('<<set $outside to 0>><<effects>>\n'));
  // 검사에 걸린 번역은 넣지 않는다
  const bad = applyTranslations(pieces, us, new Map([[1, '팔을 잡는다']]));
  assert.equal(bad.applied, 0);
  assert.equal(bad.text, SAMPLE);
});

test('링크 매크로 [[ ]] 형식 라벨', () => {
  const us = units('<<link [[Next|Bus Stop]]>><<pass 5>><</link>>');
  assert.deepEqual(
    us.map((u) => u.src),
    ['Next'],
  );
  const pieces = tokenize('<<link [[Next|Bus Stop]]>><<pass 5>><</link>>', W);
  const r = applyTranslations(pieces, makeUnits(pieces), new Map([[0, '다음']]));
  assert.equal(r.text, '<<link [[다음|Bus Stop]]>><<pass 5>><</link>>');
});

test('코드처럼 보이는 문장은 건드리지 않는다', () => {
  assert.deepEqual(units('<<if $a and\n $b>>Text here<</if>>').map((u) => u.src), ['Text here']);
  assert.deepEqual(units('Broken <<link here and there').map((u) => u.src), []);
});

function fakeIndex(passages) {
  const out = { passages: [], byHash: new Map() };
  for (const [name, text] of passages) {
    const pieces = tokenize(text, W);
    const us = makeUnits(pieces);
    const list = us.map((u) => {
      const hash = unitHash(u);
      out.byHash.set(hash, u);
      return { hash, src: u.src, label: !!u.label };
    });
    out.passages.push({ name, tags: '', pieces, units: us, list });
  }
  return out;
}

test('요청 묶기: 같은 문장은 한 번만, 번역된 것은 빼고, 크기로 나눈다', () => {
  const idx = fakeIndex([
    ['A', 'Hello there.\n[[Next|B]]'],
    ['B', 'Another line of text.\n[[Next|C]]'],
    ['C', 'Third passage text.'],
  ]);
  const all = planRequests(idx, {});
  assert.equal(all.length, 1);
  assert.equal(all[0].items.length, 4); // Next는 한 번만
  assert.deepEqual(all[0].passages, ['A', 'B', 'C']);
  const msg = userMessage(all[0], [{ en: 'Next', ko: '다음' }]);
  assert.ok(msg.includes('Next = 다음'));
  assert.ok(msg.includes('[2] (link) Next'));
  const done = new Set([idx.passages[0].list[0].hash]);
  assert.equal(planRequests(idx, { done })[0].items.length, 3);
  const small = planRequests(idx, { maxChars: 20 });
  assert.ok(small.length >= 3);
  assert.equal(planRequests(idx, { maxChars: 20, limit: 1 }).length, 1);
  assert.equal(planRequests(idx, { names: ['C'] })[0].items.length, 1);
});

test('배치 결과 처리', () => {
  const idx = fakeIndex([['A', 'A <<person>> waves.\nGoodbye.']]);
  const [h1, h2] = idx.passages[0].list.map((u) => u.hash);
  const req = { items: [[1, h1], [2, h2]] };
  const ok = (text, stop = 'end_turn') => ({ type: 'succeeded', message: { stop_reason: stop, content: [{ type: 'text', text }] } });
  let r = handleResult('tm', req, ok(JSON.stringify({ t: [{ i: 1, ko: '⟦1⟧{이/가} 손을 흔든다.' }, { i: 2, ko: '안녕.' }] })), idx.byHash);
  assert.equal(r.ok.length, 2);
  r = handleResult('tm', req, ok(JSON.stringify({ t: [{ i: 1, ko: '손을 흔든다.' }] })), idx.byHash);
  assert.deepEqual(r.fail.map((x) => x[1]).sort(), ['missing', 'missing-placeholder-1']);
  r = handleResult('tm', req, ok('', 'refusal'), idx.byHash);
  assert.deepEqual(r.fail.map((x) => x[1]), ['refusal', 'refusal']);
  r = handleResult('tm', req, ok('{"t":[', 'max_tokens'), idx.byHash);
  assert.equal(r.fail[0][1], 'max-tokens');
  r = handleResult('tm', req, { type: 'errored' }, idx.byHash);
  assert.equal(r.fail[0][1], 'api-errored');
  r = handleResult('glossary', {}, ok(JSON.stringify({ terms: [{ en: 'Robin', ko: '로빈', kind: 'npc', note: '' }] })), idx.byHash);
  assert.equal(r.terms[0].ko, '로빈');
});

test('비용 계산 (배치 반값)', () => {
  const usd = usageCost('sonnet', { input_tokens: 1e6, output_tokens: 1e6 });
  assert.equal(usd, (2 + 10) / 2);
});

test('번역 모드 zip 구성', () => {
  const files = modFiles([{ name: 'Saves Export/Import Overlay', tags: '', text: '저장' }], '1.0.0');
  const boot = JSON.parse(files.find((f) => f.name === 'boot.json').data);
  assert.deepEqual(boot.scriptFileList_inject_early, ['ko/inject.js']);
  assert.deepEqual(boot.additionFile, ['ko/passages.json', 'ko/strings.json']);
  for (const f of [...boot.scriptFileList, ...boot.scriptFileList_inject_early, ...boot.additionFile]) {
    assert.ok(files.some((x) => x.name === f), f);
  }
  const data = JSON.parse(files.find((f) => f.name === 'ko/passages.json').data);
  assert.equal(data['Saves Export/Import Overlay'], '저장');
});

test('게임 HTML에서 패시지 읽기', () => {
  const html =
    '<script id="twine-user-script" type="text/twine-javascript">StartConfig = { version: "0.5.12.13" };</script>' +
    '<tw-storydata name="x" startnode="1"><tw-passagedata pid="1" name="A &amp; B" tags="widget">&lt;&lt;if $a&gt;&gt;Hi &quot;you&quot;&lt;&lt;/if&gt;&gt;</tw-passagedata></tw-storydata>';
  const g = parseGameHtml(html);
  assert.equal(g.version, '0.5.12.13');
  assert.deepEqual(g.passages, [{ name: 'A & B', tags: 'widget', text: '<<if $a>>Hi "you"<</if>>' }]);
  assert.equal(g.start, 'A & B');
});

test('조사 고르기 (screen.js)', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../l10n/mod/screen.js', import.meta.url), 'utf8'), ctx);
  const pick = ctx.window.DolKo.pickParticle;
  assert.equal(pick('빈', '이', '가'), '이'); // 로빈이
  assert.equal(pick('니', '이', '가'), '가'); // 휘트니가
  assert.equal(pick('일', '으로', '로'), '로'); // ㄹ받침 → 로
  assert.equal(pick('숲', '으로', '로'), '으로');
  assert.equal(pick('3', '을', '를'), '을'); // 삼을
  assert.equal(pick('n', '은', '는'), '은'); // Robin은
  assert.equal(pick('y', '은', '는'), '는'); // Whitney는
  assert.equal(pick('빈', '와', '과'), '과'); // 순서가 바뀐 표시
  assert.equal(pick('니', '와', '과'), '와');
  assert.equal(pick('빈', '이다', '다'), '이다'); // 서술격 조사
  assert.equal(pick('니', '이라고', '라고'), '라고');
  assert.equal(pick('빈', '도', '도'), '도'); // 같은 말
  assert.equal(pick('빈', '에', '에게'), '에'); // 모르는 짝은 앞쪽
});

test('비교 페이지 데이터', () => {
  const idx = fakeIndex([
    ['A', 'Hello there.\n[[Next|B]]'],
    ['B', 'Unused.'],
  ]);
  const [h1, h2] = idx.passages[0].list.map((u) => u.hash);
  const dir = mkdtempSync(join(tmpdir(), 'dolko-'));
  mkdirSync(join(dir, 'pilot'));
  writeFileSync(join(dir, 'pilot', 'passages.json'), JSON.stringify(['A']));
  writeFileSync(join(dir, 'pilot', 'opus.json'), JSON.stringify({ [h1]: '안녕.', [h2]: '다음' }));
  writeFileSync(join(dir, 'pilot', 'haiku.json'), JSON.stringify({ [h1]: '안녕하세요.' }));
  writeFileSync(join(dir, 'failures.json'), JSON.stringify({ [h2]: { haiku: 1, last: 'bad-json' } }));
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ batches: [{ kind: 'pilot', model: 'opus', costUSD: 0.5 }] }));
  const d = compareData(idx, dir);
  assert.deepEqual(d.models, ['opus', 'haiku']);
  assert.equal(d.passages.length, 1);
  assert.deepEqual(d.passages[0].rows[1], { en: 'Next', label: true, ko: { opus: '다음', haiku: null }, why: 'bad-json' });
  assert.deepEqual(d.stats.haiku, { ok: 1, fail: 1, chars: 6 });
  assert.equal(d.cost.opus, 0.5);
  assert.ok(d.totalChars > d.pilotChars);
});

test('자리표시 뒤 조사 한쪽만 쓴 것 고치기', () => {
  assert.equal(normalizeParticles('⟦1⟧가 말한다.'), '⟦1⟧{이/가} 말한다.');
  assert.equal(normalizeParticles('⟦2|He⟧는 웃는다'), '⟦2|He⟧{은/는} 웃는다');
  assert.equal(normalizeParticles('⟦3⟧을(를) 본다'), '⟦3⟧{을/를} 본다');
  assert.equal(normalizeParticles('⟦1⟧로, 간다'), '⟦1⟧{으로/로}, 간다');
  assert.equal(normalizeParticles('⟦1⟧가방'), '⟦1⟧가방'); // 낱말의 일부는 그대로
  assert.equal(normalizeParticles('⟦1⟧{이/가} 온다'), '⟦1⟧{이/가} 온다');
  assert.equal(normalizeParticles('(link) 시선을 피한다'), '시선을 피한다');
});

test('대명사 위젯을 한국어로', () => {
  const src = `<<widget "he">><<silently>><<if $pronoun is "m">><<set _text_output to "he">><<elseif $pronoun is "f">><<set _text_output to "she">><</if>><</silently>><<print _text_output>><</widget>>
<<widget "nnpc_his">><<set _text_output to (_npcPronoun is "m" ? "his" : "her")>><</widget>>
<<widget "He">><<set _text_output to "The " + $NPCList[$index].description>><</widget>>
<<widget "other">><<set _t to "he">><</widget>>`;
  const r = patchPronouns(src);
  assert.equal(r.changed, 3);
  assert.ok(r.text.includes('$pronoun is "m">><<set _text_output to "그">>'));
  assert.ok(r.text.includes('<<set _text_output to "그녀">>'));
  assert.ok(r.text.includes('(_npcPronoun is "m" ? "그의" : "그녀의")'));
  assert.ok(r.text.includes('<<set _text_output to $NPCList[$index].description>>'));
  assert.ok(r.text.includes('<<widget "other">><<set _t to "he">>')); // 대명사 위젯이 아니면 그대로
});

test('화면 글자 후보 고르기', () => {
  for (const s of ['CHARACTERISTICS', 'white sundress', 'You have school tomorrow.', 'Sun', 'white']) assert.ok(maybeText(s), s);
  for (const s of ['analchastityparasite', 'text-align-center', 'gold m-0', 'img/ui/a.png', 'npcName', '$pc.name', '<span>', 'x']) assert.ok(!maybeText(s), s);
});

test('화면 글자 요청과 결과 처리', () => {
  const list = [{ s: 'SAVES', src: 'js' }, { s: 'white sundress', src: 'js' }, { s: 'Robin waves.', src: 'Park' }];
  const [r] = stringsRequests(list, { glossary: [{ en: 'Robin', ko: '로빈' }] });
  assert.ok(r.body.includes('Robin = 로빈'));
  assert.ok(r.body.includes('### From passage code: Park'));
  assert.deepEqual(r.items, [[1, 'SAVES'], [2, 'white sundress'], [3, 'Robin waves.']]);
  assert.equal(stringsRequests(list, { done: new Set([stringKey('SAVES')]) })[0].items.length, 2);
  const ok = (t) => ({ type: 'succeeded', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ t }) }] } });
  const res = handleResult('strings', r, ok([{ i: 1, kind: 'ui', ko: '저장' }, { i: 2, kind: 'term', ko: '<b>' }]), new Map());
  assert.deepEqual(res.ok, [['SAVES', ['저장', 'ui']]]);
  assert.deepEqual(res.fail.map((x) => x[1]).sort(), ['code-in-text', 'missing']);
  assert.equal(checkString('x', '', 'skip'), null);
});

test('게임 안 사전과 화면 글자 바꾸기', () => {
  const rd = runtimeDict({
    SAVES: ['저장', 'ui'],
    'basic desk': ['기본 책상', 'term'],
    chair: ['의자', 'term'],
    the: ['그', 'term'],
    npcName: ['', 'skip'],
  });
  assert.equal(rd.exact.SAVES, '저장');
  assert.ok(!('npcName' in rd.exact));
  assert.deepEqual(rd.terms.map((x) => x[0]), ['basic desk', 'SAVES', 'chair']); // 'the' 같은 낱말은 빼고, 긴 것부터
  const ctx = { window: { DolKo: { strings: rd } } };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../l10n/mod/screen.js', import.meta.url), 'utf8'), ctx);
  const tr = ctx.window.DolKo.translateText;
  assert.equal(tr('  SAVES '), '  저장 ');
  assert.equal(tr('당신의 basic desk{와/과} chair가 있다.'), '당신의 기본 책상{와/과} 의자가 있다.');
  assert.equal(tr('You sit on the chair.'), 'You sit on the chair.'); // 영어 문장은 그대로
  assert.equal(tr('basic desk chair'), '기본 책상 의자'); // 낱말이 모두 사전에 있으면 바꿈
  assert.equal(tr('armchair 옆'), 'armchair 옆'); // 낱말 일부는 안 바꿈
  assert.equal(tr('saves'), '저장'); // 대소문자 무시

  const rd2 = runtimeDict({ you: ['너', 'term'], sun: ['태양', 'term'] }, { You: ['', 'skip'], Sun: ['일', 'ui'], _note: ['x', 'skip'] });
  assert.equal(rd2.exact.You, null);
  assert.ok(!('_note' in rd2.exact));
  const c2 = { window: { DolKo: { strings: JSON.parse(JSON.stringify(rd2)) } } };
  vm.createContext(c2);
  vm.runInContext(readFileSync(new URL('../l10n/mod/screen.js', import.meta.url), 'utf8'), c2);
  assert.equal(c2.window.DolKo.translateText('You'), 'You'); // 사람이 skip으로 고침
  assert.equal(c2.window.DolKo.translateText('Sun'), '일');
  assert.equal(c2.window.DolKo.translateText('sun'), '태양');
});

test('skip으로 빠진 화면 글자 다시 보기 목록', () => {
  const strings = {
    chair: ['', 'skip'],
    'tube top': ['', 'skip'],
    'Bully Strip Flaunt': ['', 'skip'], // 이벤트 이름 모양
    Bedroom: ['', 'skip'], // 패시지 이름
    actionCarry: ['', 'skip'],
    green: ['', 'skip', 1], // 이미 다시 봄 (목록에는 있고, 실행기에서 거른다)
    SAVES: ['저장', 'ui'],
  };
  assert.deepEqual(retrySkipList(strings, new Set(['Bedroom'])).map((x) => x.s), ['chair', 'tube top', 'green']);
});
