-- ============================================================
-- Migration: 00049_broadcast_rooms
-- 방송 장소 = 방송실 선택(잠실 SOGO / 헤이남대문 / 당산) + 그 외는 직접 입력.
-- 기존 값 호환: studio = 당산 스튜디오, onsite = 기타 장소(location_detail에 장소명).
-- ============================================================

ALTER TABLE model_beauty.crew_external_activities
    DROP CONSTRAINT crew_external_activities_location_type_check,
    ADD CONSTRAINT crew_external_activities_location_type_check
        CHECK (location_type IN ('jamsil', 'namdaemun', 'studio', 'onsite'));
