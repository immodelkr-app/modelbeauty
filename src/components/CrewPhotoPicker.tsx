"use client";

// 크루 고정 사진 올리기·바꾸기 — 크루 홈(본인)과 크루 관리(관리자)에서 같이 쓴다

import { useState } from "react";
import { compressImage } from "@/lib/compress-image";

/** endpoint에 PUT { photoUrl }로 저장한다 */
export default function CrewPhotoPicker({ photoUrl, endpoint, name, size = 64, onSaved }: { photoUrl: string | null; endpoint: string; name: string; size?: number; onSaved: (url: string | null) => void }) {
  const [busy, setBusy] = useState(false);

  const save = async (file: File | null) => {
    setBusy(true);
    try {
      let url: string | null = null;
      if (file) {
        const fd = new FormData();
        const blob = await compressImage(file);
        fd.append("file", new File([blob], "photo", { type: blob.type }));
        const up = await (await fetch("/api/admin/upload", { method: "POST", body: fd })).json();
        if (!up.success) return alert(up.error);
        url = up.url;
      }
      const r = await (await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoUrl: url }) })).json();
      if (!r.success) return alert(r.error ?? "사진을 저장하지 못했습니다.");
      onSaved(url);
    } catch {
      alert("사진을 올리지 못했습니다. 다른 사진으로 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt={`${name} 사진`} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
      ) : (
        <span aria-hidden="true" style={{ width: size, height: size, borderRadius: "50%", background: "#fce7f3", display: "grid", placeItems: "center", fontSize: size / 2.4, flexShrink: 0 }}>👤</span>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
        <label className="crew-photo-btn">
          {busy ? "올리는 중..." : photoUrl ? "사진 바꾸기" : "사진 올리기"}
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={`${name} 사진 고르기`} disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) save(f); }}
            style={{ position: "absolute", inset: 0, width: "100%", opacity: 0, cursor: "pointer" }} />
        </label>
        {photoUrl && <button type="button" className="crew-photo-btn" disabled={busy} onClick={() => confirm(`${name} 사진을 뺄까요?`) && save(null)}>빼기</button>}
      </div>
    </div>
  );
}
