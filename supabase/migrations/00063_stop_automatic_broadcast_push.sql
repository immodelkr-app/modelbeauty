-- 시간 기준 방송 앱푸시 중단 (방송을 시작하지 않아도 발송되던 문제). 방송 시작·종료 버튼과 관리자 수동 버튼으로만 보낸다
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('broadcast-alerts', 'crew-report-reminder');
