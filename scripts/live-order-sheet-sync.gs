// ============================================================
// 아임모델 라이브 주문서(원본 시트) → 모델뷰티 어드민 "크루 외부 활동" 동기화
// 원본 시트 > 확장 프로그램 > Apps Script 에 이 파일 내용을 붙여넣어 사용합니다.
//
// 1) 프로젝트 설정(⚙️) > 스크립트 속성 > 속성 추가
//      이름: SHEET_SYNC_SECRET   값: Vercel 에 등록한 것과 같은 값
//    (이 저장소는 공개이므로 비밀값을 코드에 직접 적지 마세요)
// 2) 위쪽 함수 선택에서 setupTrigger 선택 > 실행 > 권한 허용
//    → 이후 10분마다 자동 동기화됩니다.
//
// 고객 이름·입금자명·연락처·주소·동의(G~L열), 송장번호·메모(Q~R열)는 보내지 않습니다.
// ============================================================

const SYNC_URL = 'https://modelbeauty.kr/api/sync/live-order-sheet';
const SHEET_NAME = '설문지 응답 시트1';
// 타임스탬프, 크루선택, 방송날짜, 상품명, 수량, 옵션, 단가, 합계, 입금확인, 발송여부
const COLS = [0, 1, 2, 3, 4, 5, 12, 13, 14, 15];

function syncLiveOrders() {
  const secret = PropertiesService.getScriptProperties().getProperty('SHEET_SYNC_SECRET');
  if (!secret) throw new Error('스크립트 속성에 SHEET_SYNC_SECRET 을 등록하세요.');

  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('시트를 찾을 수 없습니다: ' + SHEET_NAME);

  const rows = sheet.getDataRange().getValues().slice(1)
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      return COLS.map(function (i) {
        const v = r[i];
        if (v instanceof Date) {
          return Utilities.formatDate(v, 'Asia/Seoul', i === 2 ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ssXXX");
        }
        return v == null ? '' : String(v);
      });
    });

  const res = UrlFetchApp.fetch(SYNC_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + secret },
    payload: JSON.stringify({ rows: rows }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('동기화 실패 ' + res.getResponseCode() + ': ' + res.getContentText());
  }
  console.log('동기화 완료: ' + rows.length + '건');
}

// 한 번만 실행: 10분 자동 실행 트리거 등록(중복 제거) + 즉시 1회 동기화
function setupTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'syncLiveOrders'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncLiveOrders').timeBased().everyMinutes(10).create();
  syncLiveOrders();
}
