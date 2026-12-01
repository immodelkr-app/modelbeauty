-- 유튜브 채널 행에 자동 매칭된 라이브 영상 ID (있으면 크론이 조회수를 계속 갱신)
alter table model_beauty.crew_external_activity_channels add column if not exists youtube_video_id text;
