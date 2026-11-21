/* DoL 한국어 번역 모드: SugarCube 기본 화면 글자(저장 목록, 오류, 확인 창 등).
 * 이 ModLoader 빌드는 SugarCube 글자를 중국어로 넣는다(window.initI10n). 게임이 시작될 때 그 함수를 부르므로,
 * 먼저 원래 함수를 부른 다음 같은 이름 칸을 한국어로 덮어쓴다. 없는 칸은 원래 값 그대로 둔다.
 * 번역은 손으로 했다(API 쓰지 않음). */
(function () {
  'use strict';
  var KO = {
    identity: '게임',
    aborting: '중단',
    cancel: '취소',
    close: '닫기',
    ok: '확인',
    errorTitle: '오류',
    errorToggle: '오류 보기 열기/닫기',
    errorNonexistentPassage: '"{passage}" 패시지가 없습니다',
    errorSaveDiskLoadFailed: '파일에서 저장을 불러오지 못했습니다',
    errorSaveMissingData: '저장에 꼭 필요한 데이터가 없습니다. 저장 파일이 아니거나 손상된 파일일 수 있습니다',
    errorSaveIdMismatch: '다른 {identity}의 저장입니다',
    _warningIntroLacking: '브라우저가 오래되었거나 다음 기능을 막고 있습니다:',
    _warningOutroDegraded: ' 그래서 {identity}이 제한 모드로 실행됩니다. 계속할 수는 있지만 일부가 제대로 동작하지 않을 수 있습니다.',
    warningNoWebStorage: '{_warningIntroLacking} Web Storage API.{_warningOutroDegraded}',
    warningDegraded: '{_warningIntroLacking} {identity}에 필요한 기능.{_warningOutroDegraded}',
    debugBarToggle: '디버그 막대 열기/닫기',
    debugBarNoWatches: '— 감시 없음 —',
    debugBarAddWatch: '감시 추가',
    debugBarDeleteWatch: '감시 삭제',
    debugBarWatchAll: '모두 감시',
    debugBarWatchNone: '모두 삭제',
    debugBarLabelAdd: '추가',
    debugBarLabelWatch: '감시',
    debugBarLabelTurn: '턴',
    debugBarLabelViews: '보기',
    debugBarViewsToggle: '디버그 보기 열기/닫기',
    debugBarWatchToggle: '감시 창 열기/닫기',
    uiBarToggle: '사이드바 열기/닫기',
    uiBarBackward: '뒤로',
    uiBarForward: '앞으로',
    uiBarJumpto: '{identity} 기록의 한 지점으로 이동',
    jumptoTitle: '이동',
    jumptoTurn: '턴',
    jumptoUnavailable: '지금은 이동할 지점이 없습니다…',
    savesTitle: '저장',
    savesDisallowed: '이 패시지에서는 저장할 수 없습니다',
    savesIncapable: '{_warningIntroLacking} 저장에 필요한 기능. 그래서 이번 게임에서는 저장을 쓸 수 없습니다',
    savesLabelAuto: '자동 저장',
    savesLabelDelete: '삭제',
    savesLabelExport: '파일로 저장…',
    savesLabelImport: '파일 불러오기…',
    savesLabelLoad: '불러오기',
    savesLabelClear: '모두 삭제',
    savesLabelSave: '저장',
    savesLabelSlot: '칸',
    savesUnavailable: '저장 칸이 없습니다…',
    savesUnknownDate: '알 수 없음',
    savesDisallowedReplay: '장면 다시 보기 중에는 저장할 수 없습니다.',
    savesExportReminder: '주의: 브라우저 캐시를 지우면 여기 있는 저장도 사라집니다. 가끔 파일로 내보내 두세요.',
    savesHeaderSaveLoad: '저장/불러오기',
    savesHeaderIDName: 'ID/이름',
    savesHeaderDetails: '설명',
    savesDescTitle: '제목: ',
    savesDescName: '저장 이름: ',
    savesDescId: '저장 ID: ',
    savesDescDate: '날짜: ',
    savesPagerJump: '마지막으로 직접 저장한 곳으로',
    savesPagerPage: '페이지: ',
    savesPagerSavesPerPage: '페이지당 저장 수: ',
    savesOptionsConfirmOn: '저장할 때 확인',
    savesOptionsOverwrite: '덮어쓰기',
    savesOptionsUseLegacy: '예전 저장 방식 쓰기',
    savesWarningSaveOnSlot: '이 칸에 저장: ',
    savesWarningOverwriteSlot: '이 칸에 덮어쓰기: ',
    savesWarningOverwriteID: '저장 ID가 다릅니다. 그래도 덮어쓸까요?',
    savesWarningDeleteInSlot: '이 칸 삭제: ',
    savesWarningLoad: '이 칸 불러오기: ',
    savesWarningDeleteAll: '주의: 저장을 모두 삭제할까요?',
    savesLabelToClipboard: '클립보드로 복사…',
    settingsTitle: '설정',
    settingsOff: '끔',
    settingsOn: '켬',
    settingsReset: '기본값으로',
    restartTitle: '처음부터',
    restartPrompt: '처음부터 다시 시작할까요? 저장하지 않은 진행은 사라집니다.',
    shareTitle: '공유',
    alertTitle: '알림',
    autoloadTitle: '자동 불러오기',
    autoloadCancel: '첫 패시지로',
    autoloadOk: '자동 저장 불러오기',
    autoloadPrompt: '자동 저장이 있습니다. 불러올까요, 첫 패시지로 갈까요?',
    macroBackText: '뒤로',
    macroReturnText: '돌아가기',
  };

  function apply(strings) {
    if (!strings) return;
    for (var k in KO) if (Object.prototype.hasOwnProperty.call(KO, k)) strings[k] = KO[k];
  }

  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { KO: KO, apply: apply };
    return;
  }
  var orig = window.initI10n;
  window.initI10n = function (strings) {
    var r = typeof orig === 'function' ? orig.apply(this, arguments) : undefined;
    apply(strings);
    return r;
  };
})();
