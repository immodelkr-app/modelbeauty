-- ============================================================
-- Migration: 00045_external_activities_multi_crew
-- 공동 방송(예: 핸썸한수다 라이브 = 핸썸언니 + 찐언니)을 위해
-- 외부 활동의 등록 크루를 1명(crew_id) → 여러 명(crew_ids)으로 변경.
-- 적용 시점 테이블이 비어 있어 데이터 이전 없음.
-- ============================================================

ALTER TABLE model_beauty.crew_external_activities DROP COLUMN crew_id;
ALTER TABLE model_beauty.crew_external_activities ADD COLUMN crew_ids UUID[] NOT NULL DEFAULT '{}';
