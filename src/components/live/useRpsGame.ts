"use client";

import { useCallback, useEffect, useState } from "react";
import type { RpsGame } from "@/lib/rps";

/** 가위바위보 상태 폴링 + 카운트다운 (시청자·관리자 공용) */
export function useRpsGame(streamId: string) {
  const [state, setState] = useState<{ game: RpsGame; pickEndsAt: number; hostEndsAt: number } | null>(null);
  const [now, setNow] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}/game`);
      const { success, data } = (await res.json()) as { success: boolean; data: RpsGame | null };
      if (!success) return;
      const t = Date.now();
      setNow(t);
      setState(data && { game: data, pickEndsAt: t + data.pickMsLeft, hostEndsAt: t + data.hostMsLeft });
    } catch (e) {
      console.error("[RpsPoll]", e);
    }
  }, [streamId]);

  const active = state?.game.status === "active";
  const picking = active && state.game.roundStatus === "picking";

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, active ? 2000 : 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh, active]);

  useEffect(() => {
    if (!picking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [picking]);

  const secondsLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - now) / 1000));
  return {
    game: state?.game ?? null,
    pickSec: picking ? secondsLeft(state.pickEndsAt) : 0,
    hostSec: picking ? secondsLeft(state.hostEndsAt) : 0,
    refresh,
  };
}
