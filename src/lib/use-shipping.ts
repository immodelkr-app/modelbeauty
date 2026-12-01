"use client";

import { useEffect, useState } from "react";
import { parseShipping, SHIPPING_DEFAULT, type ShippingSettings } from "@/lib/shipping";

/** 클라이언트 화면용 — 불러오기 전/실패 시 기본값 */
export function useShippingSettings(): ShippingSettings {
  const [s, setS] = useState(SHIPPING_DEFAULT);
  useEffect(() => {
    fetch("/api/shipping")
      .then((r) => r.json())
      .then((res) => res.success && setS(parseShipping(res.data)))
      .catch(() => {});
  }, []);
  return s;
}
