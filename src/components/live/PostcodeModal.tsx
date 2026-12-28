"use client";

// 우편번호 검색 창. 앱 웹뷰에서 팝업(.open())이 막혀 페이지 안에 그린다(.embed())

import { useEffect, useRef } from "react";

const SRC = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";

export default function PostcodeModal({ onSelect, onClose, onFail }: {
  onSelect: (address: string, isApartment: boolean) => void;
  onClose: () => void;
  /** 검색 서비스를 불러오지 못함 */
  onFail: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const on = useRef({ onSelect, onFail });
  useEffect(() => { on.current = { onSelect, onFail }; });

  useEffect(() => {
    let closed = false;
    const draw = () => {
      if (closed || !box.current) return;
      box.current.innerHTML = "";
      new (window as any).daum.Postcode({
        oncomplete: (d: any) => {
          const extra = d.addressType === "R" ? [d.bname, d.buildingName].filter(Boolean).join(", ") : "";
          on.current.onSelect(`(${d.zonecode}) ${d.address}${extra && ` (${extra})`}`, d.apartment === "Y");
        },
        width: "100%",
        height: "100%",
      }).embed(box.current);
    };
    if ((window as any).daum?.Postcode) draw();
    else {
      const script = document.createElement("script");
      script.src = SRC;
      script.onload = draw;
      script.onerror = () => { script.remove(); if (!closed) on.current.onFail(); };
      document.head.appendChild(script);
    }
    return () => { closed = true; };
  }, []);

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem", boxSizing: "border-box" }}>
      <div role="dialog" aria-modal="true" aria-label="주소 검색" onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 16, width: "100%", maxWidth: 420, height: "80%", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.6rem 1rem", color: "#111" }}>
          <b>주소 검색</b>
          <button type="button" onClick={onClose} style={{ border: 0, background: "#f3f4f6", borderRadius: 8, padding: "0.5rem 0.9rem", fontSize: "0.95rem", color: "#111", cursor: "pointer" }}>닫기</button>
        </div>
        <div ref={box} style={{ flex: 1, minHeight: 0 }} />
      </div>
    </div>
  );
}
