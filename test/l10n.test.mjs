// 한국어 번역 파이프라인 (l10n/tools) 검사. 게임 없이 짧은 예시 본문으로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { tokenize, makeUnits, checkTranslation, applyTranslations, normalizeParticles, literalSafe } from '../l10n/tools/twee.mjs';
import { patchPronouns, patchPossessed } from '../l10n/tools/pronouns.mjs';
import { parseRewrites, applyRewrites, loadRewrites } from '../l10n/tools/rewrites.mjs';
import { maybeText, stringsRequests, runtimeDict, checkString, stringKey, retrySkipList } from '../l10n/tools/strings.mjs';
import { planRequests, usageCost, unitHash, userMessage, indexGame } from '../l10n/tools/plan.mjs';
import { handleResult, loadTm } from '../l10n/tools/translate.mjs';
import { modFiles, translatePassages } from '../l10n/tools/build-ko.mjs';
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
  assert.deepEqual(boot.scriptFileList_inject_early, ['ko/sugarcube-ko.js', 'ko/inject.js']);
  assert.deepEqual(boot.additionFile, ['ko/passages.json', 'ko/strings.json', 'ko/script.json']);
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
  assert.equal(normalizeParticles('⟦1⟧와(과) ⟦2⟧'), '⟦1⟧{과/와} ⟦2⟧');
  assert.equal(normalizeParticles('⟦1⟧(으)로 간다'), '⟦1⟧{으로/로} 간다');
  assert.equal(normalizeParticles('⟦1⟧(이)라고 한다'), '⟦1⟧{이라고/라고} 한다');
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
  // 키보드 키 이름은 영어 그대로 (실제 사람 수정 목록으로 확인)
  const ov = JSON.parse(readFileSync(new URL('../l10n/ko/strings-overrides.json', import.meta.url), 'utf8'));
  const c3 = { window: { DolKo: { strings: runtimeDict({ shift: ['교대', 'term'], space: ['공간', 'term'] }, ov) } } };
  vm.createContext(c3);
  vm.runInContext(readFileSync(new URL('../l10n/mod/screen.js', import.meta.url), 'utf8'), c3);
  for (const t of ['Shift', 'shift', 'Shift + 1', 'Space']) assert.equal(c3.window.DolKo.translateText(t), t);
  // 값이 끼워지는 날씨 문구(\`It's ${warm} for this time of year.\`)는 경우마다 사람 수정 목록에 있다
  assert.equal(c3.window.DolKo.translateText("It's hot for this time of year."), '이맘때치고는 덥다.');
  assert.equal(c3.window.DolKo.translateText("It's unseasonably frigid."), '철에 맞지 않게 혹독하게 춥다.');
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

const join0 = (pieces) => pieces.map((p) => p.s).join('');
const translateWith = (src, fn) => {
  const pieces = tokenize(src, W);
  const us = makeUnits(pieces);
  const tr = new Map();
  us.forEach((u, n) => {
    const ko = fn(u);
    if (ko != null) tr.set(n, ko);
  });
  return { us, ...applyTranslations(pieces, us, tr) };
};

test('매크로 문자열 안의 문장도 번역 단위로', () => {
  const src = `<<set $_text_output to "<<possessedWord 'You' 'red'>> are completely naked!">>\n<<add_link "Travel<br>">>`;
  const pieces = tokenize(src, W);
  assert.equal(join0(pieces), src);
  const us = makeUnits(pieces);
  assert.deepEqual(us.map((u) => u.src), ["⟦1|possessedWord You red⟧ are completely naked!", 'Travel']);
  assert.ok(us.every((u) => u.lit));
  const r = translateWith(src, (u) => (u.src === 'Travel' ? '이동' : '⟦1⟧{은/는} "완전히" 알몸이다!'));
  assert.equal(r.text, `<<set $_text_output to "<<possessedWord 'You' 'red'>>{은/는} “완전히” 알몸이다!">>\n<<add_link "이동<br>">>`);
  // + 로 이어 붙이는 조각은 문장이 아니다
  assert.equal(units(`<<set _w to "<<possessedWord 'You'>> are " + (_t ? "x" : "")>>`).length, 0);
  // 조건 안 문자열은 그대로
  assert.equal(units(`<<if _x is "<span>Hi there</span>">>`).length, 0);
  assert.equal(literalSafe(`그가 "가자" 했다 '응' \\`), '그가 “가자” 했다 ’응’ ');
});

test('이어 붙인 식은 번역 어순대로 다시 만든다', () => {
  const src = `<<set _mouth["Grab " + $_target.pronouns.his + " " + _penis] to "grab">>`;
  const us = units(src);
  assert.equal(us.length, 1);
  assert.equal(us[0].src, 'Grab ⟦1|pronouns.his⟧ ⟦2|penis⟧');
  assert.ok(us[0].ph[0].drop && !us[0].ph[1].drop);
  const r = translateWith(src, () => '⟦2⟧{을/를} "꽉" 잡는다');
  assert.equal(r.applied, 1);
  assert.equal(r.text, `<<set _mouth["" + _penis + "{을/를} “꽉” 잡는다"] to "grab">>`);
  // 왼쪽 값 + 문자열, 끝의 빈 문자열
  const r2 = translateWith(`<<set _m["Ask "+_pron+""] to "ask">><<set _t to _name + " smiles at you.">>`, (u) =>
    u.src.startsWith('Ask') ? '물어본다' : '⟦1⟧{이/가} 당신에게 웃는다.',
  );
  assert.equal(r2.text, `<<set _m["물어본다"] to "ask">><<set _t to "" + _name + "{이/가} 당신에게 웃는다.">>`);
  // 남긴 대명사 값은 한국어로 바꾸는 식으로 감싼다
  const r3 = translateWith(`<<set _m["Ask "+_pron+""] to "ask">>`, () => '⟦1⟧에게 부탁한다');
  assert.equal(r3.text, `<<set _m["" + ({him:"그",her:"그녀",it:"그것",them:"그들"}[_pron] ?? _pron) + "에게 부탁한다"] to "ask">>`);
  const r4 = translateWith(`<<set _m["Lick " + $_t.pronouns.his + " hand"] to "lick">>`, () => '⟦1⟧의 손을 핥는다');
  assert.ok(r4.text.includes(`[$_t.pronouns.his] ?? $_t.pronouns.his) + " 손을 핥는다"`), r4.text);
  const ctx = { _pron: 'her' };
  assert.equal(vm.runInNewContext(r3.text.match(/\[(.*)\] to/)[1], ctx), '그녀에게 부탁한다');
  // 이름·키·클래스를 만드는 식은 그대로
  for (const s of [`<<set _x to $_loc + "Fall">>`, `<<set _cls to "bold " + _c + " tooltip">>`, `<<set _a to "img/" + _x + ".png">>`, `<<if _x is "Grab " + _y>>`, `<<set _n to _d + " year" + (_d isnot 1 ? "s" : "")>>`])
    assert.equal(units(s).length, 0, s);
  // 패시지 이름을 만드는 식
  const idx = indexGame({ passages: [{ name: 'Tutorial man', tags: '', text: 'x' }, { name: 'A', tags: '', text: '<<set _p to "Tutorial " + _x>><<set _q to "Hold the " + _x>>' }] });
  assert.deepEqual(idx.passages[1].list.map((u) => u.src), ['Hold the ⟦1|x⟧']);
  assert.ok(userMessage(planRequests(idx)[0], []).includes('(pieces) Hold the'));
});

test('possessedWord 인자를 한국어로', () => {
  const r = patchPossessed(`<<possessedWord 'You' 'red'>>{은/는} <<possessedWord "you're">> <<possessedWord 'your'>> <<possessedWord _x>>`);
  assert.equal(r.text, `<<possessedWord '당신' 'red'>>{은/는} <<possessedWord '당신'>> <<possessedWord '당신의'>> <<possessedWord _x>>`);
  assert.equal(r.changed, 3);
});

test('문장 틀 코드 패치', () => {
  const ps = parseRewrites(`# 설명
=== passage: Caption
=== find
<<set _w to "You are ">>
=== replace
<<set _w to "당신은 ">>
=== find all
"only"
=== replace
"만"
`);
  assert.equal(ps.length, 2);
  assert.deepEqual([ps[0].passage, ps[0].all, ps[1].all], ['Caption', false, true]);
  const src = `\t<<set   _w to "You are ">>\n"only" "only" $x`;
  assert.equal(applyRewrites(src, ps).text, `\t<<set _w to "당신은 ">>\n"만" "만" $x`);
  // 못 찾으면 원문 그대로
  const r = applyRewrites('<<set _w to "Hi">> "only"', ps);
  assert.equal(r.text, '<<set _w to "Hi">> "only"');
  assert.equal(r.missed.length, 1);
});

test('번역 뒤에 덧대는 패치 (=== after)', () => {
  const ps = parseRewrites(`=== after: P
## 패치 사이 주석
=== find
a<<if $n>>n<</if>> <<pcGender>>.
=== replace
<<pcGender>>다.
`);
  assert.equal(ps.length, 1);
  assert.equal(ps[0].after, true);
  assert.equal(ps[0].replace, '<<pcGender>>다.'); // 주석은 들어가지 않는다
  const idx = indexGame({ passages: [{ name: 'P', tags: '', text: 'You are\na<<if $n>>n<</if>> <<pcGender>>.' }] });
  const p = idx.passages[0];
  const tm = new Map(p.list.map((u) => [u.hash, '당신은']));
  const rw = new Map([['P', ps]]);
  const { entries, stats } = translatePassages(idx, tm, rw);
  assert.equal(entries[0].text, '당신은\n<<pcGender>>다.');
  assert.equal(stats.rewritten, 1);
  // 못 찾으면 덧대기만 건너뛰고 번역은 그대로
  const miss = new Map([['P', parseRewrites('=== after: P\n=== find\nnope\n=== replace\nx\n')]]);
  const r2 = translatePassages(idx, tm, miss);
  assert.equal(r2.entries[0].text, '당신은\na<<if $n>>n<</if>> <<pcGender>>.');
  assert.equal(r2.stats.rewriteMissed.P, 1);
});

test('저장소의 패치 파일은 모두 찾기·바꾸기 짝이 맞다', () => {
  const map = loadRewrites(new URL('../l10n/ko/rewrites', import.meta.url).pathname);
  assert.ok(map.size >= 7);
  for (const [name, ps] of map) {
    for (const x of ps) {
      assert.ok(x.find && x.find.trim(), `${name}: 빈 찾기`);
      assert.equal(typeof x.replace, 'string', `${name}: 바꾸기 없음 (${x.find.slice(0, 40)})`);
      assert.ok(!/^#/m.test(x.replace) || name === 'Widgets Clothing caption text', `${name}: 주석이 바꾸기에 들어감`);
    }
  }
  // 사교 화면 표: 영어 서술어 대신 한국어
  const social = map.get('Social');
  assert.ok(social.every((x) => x.after));
  assert.ok(social.some((x) => x.replace.includes('경찰은')));
});

test('링크 라벨이 든 문자열, 역슬래시 태그, 식으로 된 링크 라벨', () => {
  const src = `<<add_link "<<danubeicon>><<link [[Danube Street (0:05) (Mansions)|Danube Street]]>><<pass 5>><</link>><br>">>`;
  assert.deepEqual(units(src).map((u) => [u.src, !!u.label]), [['Danube Street (0:05) (Mansions)', true]]);
  const tips = `<<set _t to [\n\t"Your <span class=\\"def\\">defiant</span> acts hurt.",\n\t"It\\'s fine <b>ok</b>"\n]>>`;
  const tu = units(tips);
  assert.deepEqual(tu.map((u) => u.src), ['Your ⟦1|span⟧defiant⟦2|/span⟧ acts hurt.']); // 글자 쪽에 역슬래시가 있는 것은 그대로
  const r = translateWith(tips, () => '당신의 ⟦1⟧반항적인⟦2⟧ 행동은 아프다.');
  assert.ok(r.text.includes(`"당신의 <span class=\\"def\\">반항적인</span> 행동은 아프다."`));
  const link = `<<link [["Wear "+_outfitname+" and climb in bed"|_passage]]>><</link>>`;
  const lu = units(link);
  assert.equal(lu[0].src, 'Wear ⟦1|outfitname⟧ and climb in bed');
  const r2 = translateWith(link, () => '⟦1⟧{을/를} 입고 침대에 눕는다');
  assert.equal(r2.text, `<<link [["" + _outfitname + "{을/를} 입고 침대에 눕는다"|_passage]]>><</link>>`);
});

test('SugarCube 기본 글자: 원래 함수를 부른 뒤 한국어로 덮고, 중국어 글자가 없다', () => {
  const code = readFileSync(new URL('../l10n/mod/sugarcube-ko.js', import.meta.url), 'utf8');
  const strings = { savesLabelLoad: '读取', onlyHere: 'x' };
  const ctx = vm.createContext({ window: { initI10n: (s) => { s.savesLabelSave = '保存'; } } });
  vm.runInContext(code, ctx);
  ctx.window.initI10n(strings);
  assert.equal(strings.savesLabelLoad, '불러오기');
  assert.equal(strings.savesLabelSave, '저장');
  assert.equal(strings.onlyHere, 'x');
  const m = { exports: {} };
  vm.runInContext(code, vm.createContext({ module: m }));
  for (const [k, v] of Object.entries(m.exports.KO)) assert.ok(!/[一-鿿]/.test(v), k);
});

test('여는 태그 뒤 "이"는 조사로 바꾸지 않음', () => {
  const unit = { ph: [{ html: true, code: '<span class="red">' }, { html: false, code: '<<he>>' }] };
  assert.equal(normalizeParticles('⟦1|span⟧이 물은 차갑다', unit), '⟦1|span⟧이 물은 차갑다');
  assert.equal(normalizeParticles('⟦2|he⟧가 웃는다', unit), '⟦2|he⟧{이/가} 웃는다');
});

test('사람이 고친 번역이 번역 메모리보다 우선', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dolko-tm-'));
  mkdirSync(join(dir, 'tm'));
  writeFileSync(join(dir, 'tm', 'ab.json'), JSON.stringify({ ab1: '돕는다', ab2: '그대로' }));
  writeFileSync(join(dir, 'fixes.json'), JSON.stringify({ _note: { why: 'x' }, ab1: { src: 'Help', ko: '도움말' } }));
  const tm = loadTm(join(dir, 'tm'), join(dir, 'fixes.json'));
  assert.equal(tm.get('ab1'), '도움말');
  assert.equal(tm.get('ab2'), '그대로');
  assert.ok(!tm.has('_note'));
  // 저장소의 고친 번역은 모두 src·ko가 있다
  const fx = JSON.parse(readFileSync(new URL('../l10n/ko/tm-fixes.json', import.meta.url), 'utf8'));
  for (const [h, v] of Object.entries(fx)) if (!h.startsWith('_')) assert.ok(v.src && typeof v.ko === 'string', h);
});

test('영어 틀 문장과 이음말 (screen.js)', () => {
  const rd = runtimeDict({ sundress: ['선드레스', 'term'], nipples: ['젖꼭지들', 'term'], 'slight girl': ['마른 소녀', 'term'], 'robust boy': ['탄탄한 소년', 'term'] });
  const ctx = { window: { DolKo: { strings: rd } } };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../l10n/mod/screen.js', import.meta.url), 'utf8'), ctx);
  const tr = ctx.window.DolKo.translateText;
  assert.equal(tr('Liquid soaks through your sundress, exposing your nipples.'), '액체{이/가} 당신의 선드레스에 스며들어 젖꼭지들{이/가} 비친다.');
  assert.equal(tr('Your sundress is damp.'), '당신의 선드레스{이/가} 축축하다.');
  assert.equal(tr('robust boy and slight girl'), '탄탄한 소년{과/와} 마른 소녀');
  assert.equal(tr('It is the 4th of September, 2022.'), '오늘은 2022년 9월 4일이다.');
  assert.equal(tr('It is September 4th, 2022.'), '오늘은 2022년 9월 4일이다.');
  assert.equal(tr('School term starts on Monday the 5th of September.'), '학기는 9월 5일 월요일에 시작한다.');
  assert.equal(tr('School term finishes on Friday, December 2nd.'), '학기는 12월 2일 금요일에 끝난다.');
  assert.equal(tr('School term has finished. Next term starts on Monday the 9th of January.'), '학기가 끝났다. 다음 학기는 1월 9일 월요일에 시작한다.');
  assert.equal(tr('It is the hour.'), 'It is the hour.'); // 날짜가 아니면 그대로
  assert.equal(tr('It is Smarch 4th, 2022.'), 'It is Smarch 4th, 2022.');
});

test('번역 검수 요청과 결과', async () => {
  const { verifyRequests, verifyResult } = await import('../l10n/tools/verify.mjs');
  const idx = fakeIndex([
    ['A', 'Hello there.\n[[Next|B]]'],
    ['B', 'Hello there.\nGoodbye.'],
  ]);
  const [h1, h2] = idx.passages[0].list.map((u) => u.hash);
  const h3 = idx.passages[1].list[1].hash;
  const tm = new Map([[h1, '안녕.'], [h2, '다음'], [h3, '잘 가.']]);
  const [r] = verifyRequests(idx, { tm });
  assert.deepEqual(r.items, [[1, h1], [2, h2], [3, h3]]); // 같은 문장은 한 번만
  assert.ok(r.body.includes('[2] (link)\nEN: Next\nKO: 다음'));
  assert.ok(r.body.includes('### Passage: B'));
  assert.equal(verifyRequests(idx, { tm, done: new Set([r.cid]) }).length, 0); // 이미 검수한 요청은 빼기
  assert.equal(verifyRequests(idx, { tm, skip: new Set([h1, h2, h3]) }).length, 0); // 사람이 고친 것 빼기
  assert.equal(verifyRequests(idx, { tm, maxChars: 40 }).length, 3);
  assert.deepEqual(verifyResult(r, { bad: [{ i: 2, why: 'wrong' }, { i: 9, why: 'other' }] }), [[h2, 'wrong']]);
  const res = handleResult('verify', r, { type: 'succeeded', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"bad":[{"i":3,"why":"other"}]}' }] } }, new Map());
  assert.deepEqual(res.bad, [[h3, 'other']]);
});

test('게임 JS 문장 번역 조각 검사', async () => {
  const { checkEdit, applyEdits, jsTokens, scriptChunks } = await import('../l10n/tools/jsedit.mjs');
  const { scriptEdits } = await import('../l10n/tools/build-ko.mjs');
  const protect = new Set(['pink', 'blue']);
  const chunk = `\tif (V.a > 2) {\n\t\tsWikifier('You feel <span class="blue">calm.</span><<stress -6>>');\n\t\tfragment.append(span("Your " + toy.name + " hums.", "pink"));\n\t\tx = \`You grab \${name} gently.\`;\n\t}`;
  // 통과: 문자열만 바꾸고 값 순서를 한국어에 맞춤
  assert.equal(checkEdit(chunk, `span("Your " + toy.name + " hums.", "pink")`, `span(toy.name + "{이/가} 웅웅거린다.", "pink")`, protect), null);
  assert.equal(checkEdit(chunk, `'You feel <span class="blue">calm.</span><<stress -6>>'`, `'<span class="blue">마음이 가라앉는다.</span><<stress -6>>'`, protect), null);
  assert.equal(checkEdit(chunk, '`You grab ${name} gently.`', '`${name}{을/를} 살며시 쥔다.`', protect), null);
  // 막힘
  assert.equal(checkEdit(chunk, `span("Your " + toy.name + " hums.", "pink")`, `span(toy.colour + "{이/가} 웅웅거린다.", "pink")`, protect), 'code-changed');
  assert.equal(checkEdit(chunk, `span("Your " + toy.name + " hums.", "pink")`, `span(toy.name + "{이/가} 웅웅거린다.", "분홍")`, protect), 'protected-changed');
  assert.equal(checkEdit(chunk, `'You feel <span class="blue">calm.</span><<stress -6>>'`, `'마음이 가라앉는다.<<stress -6>>'`, protect), 'tags-changed');
  assert.equal(checkEdit(chunk, `V.a > 2`, `V.a > 3`, protect), 'no-english');
  assert.equal(checkEdit(chunk, `"Nope here."`, `"없다."`, protect), 'not-found');
  assert.equal(checkEdit(chunk, '\t', '  ', protect), 'not-unique');
  const r = applyEdits(chunk, [[`" hums."`, `" 웅웅거린다."`], [`" hums."`, `"x"`]], protect);
  assert.equal(r.ok.length, 1);
  assert.deepEqual(r.fail.map((x) => x[1]), ['not-found']);
  // 낱말 나누기: 정규식·주석·템플릿 속 코드
  assert.deepEqual(jsTokens('a / b; c = /x\\/y/g; // hi').map((x) => x.v), ['a', '/', 'b', ';', 'c', '=', '/x\\/y/g', ';']);
  assert.deepEqual(jsTokens('`a${b + "c"}d`')[0].code.map((x) => x.v), ['b', '+', 'c']);
  // 묶음: 영어 조각이 있는 파일만
  const code = `/* twine-user-script #1: "game\\\\a.js" */\nsWikifier("You moan softly.");\n/* twine-user-script #2: "game\\\\b.js" */\nconst k = "key";\n`;
  const ch = scriptChunks(code, {});
  assert.equal(ch.length, 1);
  assert.equal(ch[0].file, 'game/a.js');
  assert.equal(scriptChunks(code, { known: new Set(['you moan softly.']) }).length, 0);
  // 빌드: 원본에서 한 번만 나오고 넣은 뒤 JS가 읽히는 것만
  const s = scriptEdits(code, { _note: 'x', j1: [['"You moan softly."', '"나직하게 신음한다."'], ['"key"', '"열쇠'], ['"없음"', '"x"']] });
  assert.deepEqual(s.edits, [['"You moan softly."', '"나직하게 신음한다."']]);
  assert.equal(s.missed, 1);
  assert.equal(s.broken, 1);
});

test('검수: 걸린 단위만 다시 보기', async () => {
  const { verifyRequests } = await import('../l10n/tools/verify.mjs');
  const idx = fakeIndex([['A', 'Hello there.\nGoodbye.']]);
  const [h1, h2] = idx.passages[0].list.map((u) => u.hash);
  const tm = new Map([[h1, '안녕.'], [h2, '잘 가.']]);
  const [r] = verifyRequests(idx, { tm, only: new Set([h2]) });
  assert.deepEqual(r.items, [[1, h2]]);
});

// ── 번역이 코드를 깨뜨리지 않게 (옷 가게 printbuysendhome 오류, 2026-11-24) ──
import { desugar, exprOk, codeProblems, newProblems, lexArgs } from '../l10n/tools/syntax.mjs';

test('문법 검사: TwineScript 식과 매크로 인자', () => {
  assert.equal(desugar('$a is "b" and _c gt 1'), 'State.variables.a === "b" && State.temporary.c > 1');
  assert.equal(exprOk('$a is not 1 or def _b'), true);
  assert.notEqual(exprOk('구매 후 발송 × \' + $n'), true);
  assert.deepEqual(lexArgs('"a b" \'c\' `1 + 2` [[x|y]] $z { k: `t ${1}` } either("p", "q")').map((t) => t.type), ['str', 'str', 'expr', 'link', 'bare', 'expr', 'expr']);
  assert.equal(lexArgs('"열린 따옴표'), 'unterminated "');
  // 옷 가게 버튼: 역따옴표 식의 여는 작은따옴표가 사라진 번역
  const bad = '<<link `구매 후 발송 <<if $w is "wardrobe">>집<<else>>$w.name{으로/로}<</if>> × \' + $buyMultiple`>><</link>>';
  assert.equal(codeProblems(bad).length, 1);
  const good = '<<link `\'Buy and send <<if $w is "wardrobe">>home<<else>>to $w.name<</if>> × \' + $buyMultiple`>><</link>>';
  assert.deepEqual(codeProblems(good), []);
  // 주석 속 작은따옴표(doesn't)는 문자열이 아니다
  assert.deepEqual(codeProblems('<<if $a /* doesn\'t */\n\tor $b>>x<</if>>'), []);
  assert.equal(codeProblems('<<if $a /* doesn\'t */\n\t또는 $b>>x<</if>>').length, 1);
  assert.equal(codeProblems('<span @class="$a ? \'x\' : \'y\'">a</span>').length, 0);
  assert.equal(codeProblems('<span @class="$a ? 빨강 파랑">a</span>').length, 1);
  assert.equal(codeProblems('[[가자|Home][$x to 1]]').length, 0);
  assert.equal(codeProblems('[[가자|Home][$x 를 1]]').length, 1);
});

test('문법 검사: 원본에도 있는 문제는 빼고, 번역으로 새로 생긴 것만', () => {
  const orig = '<<= $x "a" ? : "b">> <<if $n>>Hi<</if>> [[Go|Home]] <<link "Go" "Park">><</link>>';
  assert.deepEqual(newProblems(orig, orig), []);
  assert.deepEqual(newProblems(orig, '<<= $x "a" ? : "b">> <<if $n>>안녕<</if>> [[가기|Home]] <<link "가기" "Park">><</link>>', new Set(['Home', 'Park'])), []);
  // 매크로 짝이 어긋남
  const b = newProblems(orig, '<<= $x "a" ? : "b">> 안녕<</if>> [[가기|Home]] <<link "가기" "Park">><</link>>');
  assert.deepEqual(b.map((x) => x.kind), ['balance']);
  // 링크 대상이 번역됨
  const t = newProblems(orig, '<<= $x "a" ? : "b">> <<if $n>>안녕<</if>> [[가기|집]] <<link "가기" "공원">><</link>>', new Set(['Home', 'Park']));
  assert.deepEqual(t.map((x) => x.code).sort(), ['공원', '집']);
});

test('번역 단위: 매크로 인자 자리의 `…` 식과 주석', () => {
  // <<link `'…' + $n`>>: 식이라 안쪽을 글로 나누지 않는다 (나누면 식의 따옴표가 깨진다)
  const u1 = units('<<link `\'Buy and send <<if $w is "wardrobe">>home<<else>>to $w.name<</if>> × \' + $buyMultiple`>><</link>>');
  assert.deepEqual(u1, []);
  // 식 안의 `…` 는 템플릿 문자열이라 글로 본다
  const u2 = units('<<print either(`"Take your time, <<he>> says. Really."`, `"No rush," <<he>> says.`)>>');
  assert.equal(u2.length, 2);
  // 주석의 doesn't 때문에 조건문 뒷줄이 글로 읽히지 않는다
  const u3 = units('<<if ($a is "x") /* doesn\'t seem intended */\n\t\tor ($b is "y" and $c)>>\n\tThe crowd cheers loudly.\n<</if>>');
  assert.deepEqual(u3.map((u) => u.src), ['The crowd cheers loudly.']);
});

test('빌드: 코드를 깨뜨린 번역 단위는 원문으로 둔다', () => {
  const text = '<<link `\'Buy it now\' + $n`>><</link>>\nYou walk home slowly.';
  // 예전 토크나이저처럼 식 안을 글로 나눈 조각을 직접 만든다
  const pieces = [
    { t: 'code', s: '<<link `\'', k: 'struct' },
    { t: 'text', s: 'Buy it now' },
    { t: 'code', s: '\' + $n`>><</link>>\n', k: 'struct' },
    { t: 'text', s: 'You walk home slowly.' },
  ];
  const us = makeUnits(pieces);
  const list = us.map((u) => ({ hash: unitHash(u), src: u.src, label: !!u.label }));
  const idx = { passages: [{ name: 'Shop', tags: '', pieces, units: us, list }] };
  const tm = new Map([[list[0].hash, "지금 '산다'"], [list[1].hash, '천천히 집으로 걷는다.']]);
  const { entries, stats } = translatePassages(idx, tm, new Map());
  assert.equal(entries[0].text, text.replace('You walk home slowly.', '천천히 집으로 걷는다.'));
  assert.equal(stats.broken.length, 1);
  assert.deepEqual(stats.broken[0].dropped, ['Buy it now']);
  // 패치가 코드를 깨뜨리면 패시지 전체를 원문으로 둔다
  const rw = new Map([['Shop', parseRewrites("=== after: Shop\n=== find\n'Buy it now'\n=== replace\n'산다\n")]]);
  const r2 = translatePassages(idx, new Map(), rw);
  assert.equal(r2.entries.length, 0);
  assert.equal(r2.stats.broken[0].left.length, 1);
});
