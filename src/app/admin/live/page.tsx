"use client";

// ============================================================
// /admin/live — 라이브 방송 관리 대시보드
// ============================================================

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import MultiImageUploader from "@/components/admin/MultiImageUploader";

interface LiveStreamRow {
  id: string;
  title: string;
  description: string | null;
  streamerName: string;
  status: "upcoming" | "live" | "ended";
  coverImageUrl: string | null;
  streamUrl: string | null;
  replayUrl: string | null;
  orderFormUrl?: string | null;
  viewerCount: number;
  createdAt: string;
  startedAt: string | null;
  scheduledAt: string | null;
  notifySentAt: string | null;
  products: { id: string; name: string }[];
  crew: { id: string; nickname: string; commissionRate: number } | null;
}

interface ProductOption {
  id: string;
  name: string;
  vendorName: string | null;
  vendorCostType: string;
  vendorCostRate: number;
  vendorSupplyPrice: number;
  salePrice: number | null;
  basePrice: number;
}

interface CrewOption {
  id: string;
  nickname: string;
  ivs_playback_url: string | null;
  default_commission_rate: number;
}

export default function AdminLivePage() {
  const [streams, setStreams] = useState<LiveStreamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sendingNotifyId, setSendingNotifyId] = useState<string | null>(null);

  // 폼 상태
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [streamerName, setStreamerName] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [streamUrl, setStreamUrl] = useState("");
  const [replayUrl, setReplayUrl] = useState("");
  const [orderFormUrl, setOrderFormUrl] = useState("");
  // null이면 새 방송 등록, 값이 있으면 그 방송 수정
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scheduledAt, setScheduledAt] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  // 크루 선택
  const [allCrews, setAllCrews] = useState<CrewOption[]>([]);
  const [selectedCrewId, setSelectedCrewId] = useState<string>("");
  const [crewCommissionRate, setCrewCommissionRate] = useState<number>(0);

  // 기존 방송 크루 지정/변경 (행 단위 인라인 편집)
  const [crewEditStreamId, setCrewEditStreamId] = useState<string | null>(null);
  const [crewEditId, setCrewEditId] = useState("");
  const [crewEditRate, setCrewEditRate] = useState(0);
  const [crewSaving, setCrewSaving] = useState(false);

  // 전체 상품 옵션 리스트
  const [allProducts, setAllProducts] = useState<ProductOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const fetchStreams = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/live?status=all");
      const { data, success } = await res.json();
      if (success) {
        setStreams(data ?? []);
        setSelectedIds([]); // 로드 성공 시 선택 상태 초기화
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/products?limit=100");
      const { data, success } = await res.json();
      if (success && data?.products) {
        setAllProducts(
          data.products.map((p: any) => ({
            id: p.id,
            name: p.name,
            vendorName: p.vendor?.name ?? null,
            vendorCostType: p.vendorCostType ?? "rate",
            vendorCostRate: p.vendorCostRate ?? 0,
            vendorSupplyPrice: p.vendorSupplyPrice ?? 0,
            salePrice: p.salePrice,
            basePrice: p.basePrice,
          }))
        );
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const fetchCrews = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/crews");
      const { data, success } = await res.json();
      if (success) {
        setAllCrews(
          (data ?? []).map((c: any) => ({
            id: c.id,
            nickname: c.nickname,
            ivs_playback_url: c.ivs_playback_url ?? null,
            default_commission_rate: c.default_commission_rate ?? 0,
          }))
        );
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    fetchStreams();
    fetchProducts();
    fetchCrews();
  }, [fetchStreams, fetchProducts, fetchCrews]);

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    const isConfirmed = confirm(
      `선택한 ${selectedIds.length}개의 라이브 방송을 완전히 삭제하시겠습니까?\n삭제된 방송의 채팅 내역 및 상품 매핑 정보는 즉시 함께 영구 삭제됩니다.`
    );
    if (!isConfirmed) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/live", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const result = await res.json();
      if (result.success) {
        alert("선택한 방송이 삭제되었습니다.");
        fetchStreams();
      } else {
        alert(result.error ?? "삭제에 실패했습니다.");
      }
    } catch (err) {
      console.error(err);
      alert("삭제 요청 중 네트워크 오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendNotify = async (stream: LiveStreamRow) => {
    const already = stream.notifySentAt
      ? `\n(이전 발송: ${new Date(stream.notifySentAt).toLocaleString("ko-KR")})`
      : "";
    if (
      !confirm(
        `"${stream.title}" 라이브 방송 시작 안내를 전체 회원에게 카카오 친구톡("아임모델" 채널) + 앱푸시 + 문자(친구톡 못 받는 마케팅 문자 동의 회원)로 발송하시겠습니까?${already}`
      )
    ) return;

    setSendingNotifyId(stream.id);
    try {
      const res = await fetch(`/api/live/${stream.id}/notify`, { method: "POST" });
      const result = await res.json();
      if (result.success) {
        const ft = result.friendtalk;
        const push = result.push;
        alert(
          `✅ 발송 완료\n\n💬 친구톡(문자 대체 ${ft.smsFallbackTargets ?? 0}명 포함): 대상 ${ft.attempted}명 · 성공 ${ft.succeeded}명 · 실패 ${ft.failed}명${ft.error ? `\n   ⚠️ ${ft.error}` : ""}` +
          `\n\n📱 앱푸시: 대상 ${push.targetCount}명 · 성공 ${push.successCount}명 · 실패 ${push.failureCount}명${push.error ? `\n   ⚠️ ${push.error}` : ""}`
        );
        fetchStreams();
      } else {
        alert(result.error ?? "발송에 실패했습니다.");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSendingNotifyId(null);
    }
  };

  const openCrewEdit = (stream: LiveStreamRow) => {
    setCrewEditStreamId(stream.id);
    setCrewEditId(stream.crew?.id ?? "");
    setCrewEditRate(stream.crew?.commissionRate ?? 0);
  };

  const handleCrewSave = async (streamId: string) => {
    setCrewSaving(true);
    try {
      const res = await fetch(`/api/admin/live/${streamId}/crew`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId: crewEditId || null, commissionRate: crewEditRate }),
      });
      const result = await res.json();
      if (result.success) {
        setCrewEditStreamId(null);
        fetchStreams();
      } else {
        alert(result.error ?? "크루 저장에 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setCrewSaving(false);
    }
  };

  const handleCrewSelect = (crewId: string) => {
    setSelectedCrewId(crewId);
    if (!crewId) {
      setCrewCommissionRate(0);
      return;
    }
    const crew = allCrews.find((c) => c.id === crewId);
    if (crew) {
      setStreamerName(crew.nickname);
      setCrewCommissionRate(crew.default_commission_rate);
      if (crew.ivs_playback_url) {
        setStreamUrl(crew.ivs_playback_url);
      }
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setStreamerName("");
    setCoverImageUrl("");
    setStreamUrl("");
    setReplayUrl("");
    setOrderFormUrl("");
    setScheduledAt("");
    setSelectedProductIds([]);
    setSelectedCrewId("");
    setCrewCommissionRate(0);
  };

  const openEdit = (stream: LiveStreamRow) => {
    setEditingId(stream.id);
    setTitle(stream.title);
    setDescription(stream.description ?? "");
    setStreamerName(stream.streamerName);
    setCoverImageUrl(stream.coverImageUrl ?? "");
    setStreamUrl(stream.streamUrl ?? "");
    setReplayUrl(stream.replayUrl ?? "");
    setOrderFormUrl(stream.orderFormUrl ?? "");
    // datetime-local 입력칸에 한국시간 "YYYY-MM-DDTHH:mm"으로 표시 (KST는 서머타임 없이 항상 +9시간)
    setScheduledAt(stream.scheduledAt ? new Date(new Date(stream.scheduledAt).getTime() + 9 * 3600000).toISOString().slice(0, 16) : "");
    setSelectedProductIds(stream.products.map((p) => p.id));
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !streamerName) {
      alert("제목과 스트리머 이름은 필수입니다.");
      return;
    }

    setSubmitting(true);
    try {
      const fields = {
        title,
        description: description || null,
        streamerName,
        coverImageUrl: coverImageUrl || null,
        streamUrl: streamUrl || null,
        replayUrl: replayUrl || null,
        orderFormUrl: orderFormUrl.trim() || null,
        // datetime-local 값엔 시간대가 없어 그대로 보내면 UTC로 저장돼 9시간 밀린다 → 항상 한국시간(+09:00)으로 고정
        scheduledAt: scheduledAt ? `${scheduledAt}:00+09:00` : null,
        productIds: selectedProductIds,
      };
      const res = editingId
        ? await fetch(`/api/live/${editingId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fields),
          })
        : await fetch("/api/live", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...fields, crewId: selectedCrewId || null, crewCommissionRate }),
          });

      const result = await res.json();
      if (result.success && editingId) {
        setShowModal(false);
        resetForm();
        fetchStreams();
        alert("방송 정보가 수정되었습니다.");
      } else if (result.success) {
        setShowModal(false);
        resetForm();
        fetchStreams();
        // 크루 선택 없이 새 IVS 채널 발급 실패 시 안내 메시지
        if (!result.data?.ivsAutoCreated && !streamUrl && !selectedCrewId) {
          alert(
            "✅ 방송이 등록되었습니다.\n\n⚠️ AWS IVS 채널 자동 발급은 실패하였습니다.\n" +
            "크루 전용 채널 사용 시에는 방송 등록 시 크루를 선택해 주세요."
          );
        }
      } else {
        alert(result.error ?? "생성에 실패했습니다.");
      }
    } catch (err) {
      console.error(err);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleProductToggle = (prodId: string) => {
    setSelectedProductIds((prev) =>
      prev.includes(prodId) ? prev.filter((id) => id !== prodId) : [...prev, prodId]
    );
  };

  const formatStatus = (status: string) => {
    switch (status) {
      case "live":
        return <span className="admin-status-badge live-badge">🔴 ON AIR</span>;
      case "upcoming":
        return <span className="admin-status-badge upcoming-badge">⏳ 대기중</span>;
      case "ended":
        return <span className="admin-status-badge ended-badge">🎬 종료됨</span>;
      default:
        return <span>{status}</span>;
    }
  };

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">
          라이브커머스 관리{" "}
          <span style={{ fontSize: "0.9rem", fontWeight: 500, color: "#9ca3af" }}>
            ({streams.length}개 방송)
          </span>
        </h1>
        <div style={{ display: "flex", gap: "0.75rem" }}>
          {selectedIds.length > 0 && (
            <button
              onClick={handleDeleteSelected}
              className="admin-only admin-btn"
              disabled={submitting}
              style={{
                background: "#ef4444",
                color: "#fff",
                border: "none",
                fontWeight: 700,
              }}
            >
              🗑️ 선택 삭제 ({selectedIds.length}개)
            </button>
          )}
          <button
            onClick={() => { resetForm(); setShowModal(true); }}
            className="admin-btn admin-btn-primary"
          >
            ＋ 라이브 방송 등록
          </button>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-table-wrap">
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>
              불러오는 중...
            </div>
          ) : streams.length === 0 ? (
            <div className="admin-empty">
              <div className="admin-empty-icon">🎥</div>
              <p className="admin-empty-title">등록된 라이브 방송이 없습니다</p>
              <p className="admin-empty-desc">새 라이브커머스를 등록해 보세요.</p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: "40px", textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={streams.length > 0 && selectedIds.length === streams.length}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(streams.map((s) => s.id));
                        } else {
                          setSelectedIds([]);
                        }
                      }}
                      style={{ cursor: "pointer" }}
                    />
                  </th>
                  <th>방송 커버</th>
                  <th>방송 정보</th>
                  <th>스트리머</th>
                  <th>상태</th>
                  <th>연결 상품</th>
                  <th>방송일시</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                {streams.map((stream) => (
                  <tr key={stream.id}>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(stream.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds((prev) => [...prev, stream.id]);
                          } else {
                            setSelectedIds((prev) => prev.filter((id) => id !== stream.id));
                          }
                        }}
                        style={{ cursor: "pointer" }}
                      />
                    </td>
                    <td>
                      <div className="admin-table-thumb" style={{ width: "80px", height: "45px", position: "relative" }}>
                        {stream.coverImageUrl ? (
                          <Image unoptimized
                            src={stream.coverImageUrl}
                            alt={stream.title}
                            fill
                            sizes="80px"
                            style={{ objectFit: "cover", borderRadius: "4px" }}
                          />
                        ) : (
                          <div
                            style={{
                              width: "100%",
                              height: "100%",
                              background: "#374151",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              borderRadius: "4px",
                              fontSize: "0.75rem",
                              color: "#9ca3af",
                            }}
                          >
                            NO IMG
                          </div>
                        )}
                      </div>
                    </td>
                    <td style={{ minWidth: "280px" }}>
                      <div>
                        <div style={{ fontWeight: 600, color: "#111827", fontSize: "0.875rem", lineHeight: 1.4 }}>
                          {stream.title}
                        </div>
                        {stream.description && (
                          <div style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "4px", lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={stream.description}>
                            {stream.description}
                          </div>
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 500, fontSize: "0.8125rem", minWidth: "140px", wordBreak: "keep-all" }}>{stream.streamerName}</div>
                      {crewEditStreamId === stream.id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px", minWidth: "150px" }}>
                          <select
                            value={crewEditId}
                            onChange={(e) => {
                              setCrewEditId(e.target.value);
                              const c = allCrews.find((x) => x.id === e.target.value);
                              if (c) setCrewEditRate(c.default_commission_rate);
                            }}
                            aria-label="담당 크루"
                            style={{ fontSize: "0.75rem", padding: "4px", borderRadius: "4px", border: "1px solid #d1d5db" }}
                          >
                            <option value="">크루 없음</option>
                            {allCrews.map((c) => (
                              <option key={c.id} value={c.id}>{c.nickname}</option>
                            ))}
                          </select>
                          {crewEditId && (
                            <label style={{ fontSize: "0.75rem", color: "#4b5563", display: "flex", alignItems: "center", gap: "4px" }}>
                              수수료
                              <input
                                type="number" min={0} max={100} step={0.1}
                                value={crewEditRate}
                                onChange={(e) => setCrewEditRate(Number(e.target.value))}
                                style={{ width: "60px", fontSize: "0.75rem", padding: "3px", borderRadius: "4px", border: "1px solid #d1d5db" }}
                              />%
                            </label>
                          )}
                          <div style={{ display: "flex", gap: "4px" }}>
                            <button type="button" className="admin-btn admin-btn-primary admin-btn-sm" disabled={crewSaving} onClick={() => handleCrewSave(stream.id)}>
                              {crewSaving ? "저장 중..." : "저장"}
                            </button>
                            <button type="button" className="admin-btn admin-btn-secondary admin-btn-sm" onClick={() => setCrewEditStreamId(null)}>
                              취소
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openCrewEdit(stream)}
                          title="정산 대상 크루와 수수료율 지정/변경"
                          style={{
                            marginTop: "4px", fontSize: "0.72rem", padding: "2px 8px", borderRadius: "999px", cursor: "pointer", whiteSpace: "nowrap",
                            border: stream.crew ? "1px solid #c4b5fd" : "1px dashed #9ca3af",
                            background: stream.crew ? "#f5f3ff" : "#fff",
                            color: stream.crew ? "#5b21b6" : "#6b7280",
                          }}
                        >
                          {stream.crew ? `🎙️ ${stream.crew.nickname} · ${stream.crew.commissionRate}% ✏️` : "＋ 정산 크루 지정"}
                        </button>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{formatStatus(stream.status)}</td>
                    <td>
                      <div style={{ fontSize: "0.8125rem", color: "#4b5563", whiteSpace: "nowrap" }}>
                        {stream.products.length > 0 ? (
                          <span>📦 {stream.products.length}개 상품 연결</span>
                        ) : (
                          <span style={{ color: "#9ca3af" }}>연결 상품 없음</span>
                        )}
                      </div>
                    </td>
                    <td style={{ fontSize: "0.8125rem", color: "#6b7280", whiteSpace: "nowrap" }}>
                      {stream.scheduledAt
                        ? new Date(stream.scheduledAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" })
                        : "미정"}
                    </td>
                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.375rem", whiteSpace: "nowrap", minWidth: "110px" }}>
                        {stream.status !== "ended" ? (
                          <Link
                            href={`/admin/live/${stream.id}/control`}
                            className="admin-btn admin-btn-sm"
                            style={{
                              background: "linear-gradient(135deg, #db2777 0%, #9333ea 100%)",
                              color: "#fff",
                              border: "none",
                              fontWeight: 700,
                            }}
                          >
                            🕹️ 제어실
                          </Link>
                        ) : (
                          <Link
                            href={`/admin/live/${stream.id}/control`}
                            className="admin-btn admin-btn-secondary admin-btn-sm"
                          >
                            ⚙️ 편집본 등록
                          </Link>
                        )}
                        <button
                          onClick={() => openEdit(stream)}
                          className="admin-btn admin-btn-secondary admin-btn-sm"
                        >
                          ✏️ 방송 정보 수정
                        </button>
                        <button
                          onClick={() => handleSendNotify(stream)}
                          disabled={sendingNotifyId === stream.id}
                          className="admin-only admin-btn admin-btn-sm"
                          style={{ borderColor: "#f2b100", color: "#8a5a00", backgroundColor: "#fff8e1", fontSize: "0.72rem" }}
                          title={stream.notifySentAt ? `이전 발송: ${new Date(stream.notifySentAt).toLocaleString("ko-KR")}` : "카카오 친구톡 + 앱푸시 + 문자로 방송 시작 안내 발송"}
                        >
                          {sendingNotifyId === stream.id ? "발송 중..." : stream.notifySentAt ? "💬📱 재발송" : "💬📱 친구톡+푸시+문자"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 방송 등록 모달 */}
      {showModal && (
        <div className="admin-modal-overlay">
          <div className="admin-modal-container">
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">{editingId ? "✏️ 라이브 방송 수정" : "＋ 라이브 방송 등록"}</h2>
              <button
                onClick={() => setShowModal(false)}
                className="admin-modal-close-btn"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmit} className="admin-form">
              <div className="admin-modal-body" style={{ display: "flex", flexDirection: "column", gap: "1rem", flex: 1, overflowY: "auto", paddingRight: "6px" }}>
                <div className="admin-field">
                  <label className="admin-label admin-label-required">방송 제목</label>
                  <input
                    className="admin-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    placeholder="예) 여름 맞이 스킨케어 패키지 특별 세일!"
                  />
                </div>

                {/* 크루(호스트) 선택 드롭다운 — 수정 시엔 목록의 크루 변경 버튼 사용 */}
                {!editingId && (<>
                <div className="admin-field">
                  <label className="admin-label">👤 담당 크루(호스트) 선택</label>
                  <select
                    className="admin-input"
                    value={selectedCrewId}
                    onChange={(e) => handleCrewSelect(e.target.value)}
                    style={{ cursor: "pointer" }}
                  >
                    <option value="">— 직접 입력 / IVS 자동 발급 —</option>
                    {allCrews.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname}{c.ivs_playback_url ? " ✅ 채널 발급됨" : " ⚠️ 채널 없음"}
                      </option>
                    ))}
                  </select>
                  {selectedCrewId && (
                    <p style={{ fontSize: "0.75rem", color: "#15803d", marginTop: "4px" }}>
                      ✅ 크루의 전용 채널이 자동으로 연결됩니다. 스트리머명과 스트리밍 주소가 자동 입력되었습니다.
                    </p>
                  )}
                </div>

                {/* 크루 수수료율 (방송 단위 통일) */}
                <div className="admin-field">
                  <label className="admin-label">💰 이 방송 크루 수수료율 (%)</label>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <input
                      className="admin-input"
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={crewCommissionRate}
                      onChange={(e) => setCrewCommissionRate(parseFloat(e.target.value) || 0)}
                      style={{ maxWidth: 120 }}
                    />
                    <span style={{ fontSize: "0.875rem", color: "#374151", fontWeight: 600 }}>%</span>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "4px" }}>
                    크루 선택 시 기본 수수료율이 자동 입력됩니다. 이 방송에 한해 개별 조정 가능합니다.
                    방송의 모든 상품에 동일 비율이 적용됩니다.
                  </p>
                </div>
                </>)}

                <div className="admin-field">
                  <label className="admin-label">방송 설명</label>
                  <textarea
                    className="admin-textarea"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="라이브 방송에 대한 간략한 홍보 멘트를 적어주세요."
                    rows={2}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                  <div className="admin-field">
                    <label className="admin-label admin-label-required">스트리머명</label>
                    <input
                      className="admin-input"
                      value={streamerName}
                      onChange={(e) => setStreamerName(e.target.value)}
                      required
                      placeholder="크루 선택 시 자동 입력됩니다"
                      style={selectedCrewId ? { background: "#f0fdf4", color: "#15803d" } : undefined}
                    />
                  </div>
                  <div className="admin-field">
                    <label className="admin-label">커버 이미지 (썸네일)</label>
                    {/* 한 장만 — 새로 올리면 마지막 이미지로 교체 */}
                    <MultiImageUploader
                      images={coverImageUrl ? [{ url: coverImageUrl, alt: "" }] : []}
                      onChange={(imgs) => setCoverImageUrl(imgs.at(-1)?.url ?? "")}
                      hint="PC에서 사진 1장 선택 (jpg/png/webp/gif, 5MB 이하). 다시 올리면 교체됩니다."
                    />
                  </div>
                </div>

                <div className="admin-field">
                  <label className="admin-label">📅 방송 예정 일시</label>
                  <input
                    className="admin-input"
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    style={{ colorScheme: "light" }}
                  />
                  <p style={{ fontSize: "0.75rem", color: "#9ca3af", marginTop: "4px" }}>
                    설정 시 프론트 편성표 및 시청자 대기 화면에 카운트다운 타이머가 표시됩니다.
                  </p>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                  <div className="admin-field">
                    <label className="admin-label">스트리밍 주소 (크루 선택 시 자동 입력)</label>
                    <input
                      className="admin-input"
                      value={streamUrl}
                      onChange={(e) => setStreamUrl(e.target.value)}
                      placeholder="크루 선택 시 자동 입력 / 직접 입력도 가능"
                      style={selectedCrewId && streamUrl ? { background: "#f0fdf4", color: "#15803d" } : undefined}
                    />
                    {(() => {
                      // 크루 프리즘엔 크루 고정 채널 키가 저장돼 있어, 주소가 다르면 시청 화면이 빈다
                      const crewId = editingId ? streams.find((s) => s.id === editingId)?.crew?.id : null;
                      const crew = crewId ? allCrews.find((c) => c.id === crewId) : null;
                      if (!crew?.ivs_playback_url || !streamUrl || /youtu\.?be/.test(streamUrl) || streamUrl === crew.ivs_playback_url) return null; // 유튜브 방송은 비어 있다가 시작할 때 채워진다
                      return (
                        <p style={{ marginTop: "0.4rem", fontSize: "0.8rem", color: "#b91c1c" }}>
                          ⚠️ {crew.nickname} 크루 채널과 다름 — 크루가 프리즘으로 송출해도 화면에 안 나옵니다.{" "}
                          <button
                            type="button"
                            onClick={() => setStreamUrl(crew.ivs_playback_url!)}
                            style={{ padding: "0.15rem 0.5rem", border: "1px solid #b91c1c", borderRadius: 6, background: "#fff", color: "#b91c1c", cursor: "pointer" }}
                          >
                            크루 채널로 맞추기
                          </button>
                        </p>
                      );
                    })()}
                  </div>
                  <div className="admin-field">
                    <label className="admin-label">녹화본 다시보기 주소 (Vimeo/R2 등)</label>
                    <input
                      className="admin-input"
                      value={replayUrl}
                      onChange={(e) => setReplayUrl(e.target.value)}
                      placeholder="방송 종료 후 노출할 영상 URL"
                    />
                  </div>
                </div>

                <div className="admin-field">
                  <label className="admin-label">📝 주문서 링크 (구글폼 등, 선택)</label>
                  <input
                    className="admin-input"
                    type="url"
                    value={orderFormUrl}
                    onChange={(e) => setOrderFormUrl(e.target.value)}
                    placeholder="https://docs.google.com/forms/..."
                  />
                  <p style={{ fontSize: "0.75rem", color: "#9ca3af", marginTop: "4px" }}>
                    입력하면 시청 화면에 [주문서 작성] 버튼이 나옵니다. 구글폼의 &apos;미리 채워진 링크 가져오기&apos;로 크루·날짜를 미리 채운 링크를 넣어도 됩니다.
                  </p>
                </div>

                <div className="admin-field">
                  <label className="admin-label">판매 연계 상품 선택 (중복 선택 가능)</label>
                  <div className="admin-product-checklist-box">
                    {allProducts.length === 0 ? (
                      <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>
                        등록된 상품이 없습니다. 상품 관리에서 먼저 등록해주세요.
                      </p>
                    ) : (
                      allProducts.map((p) => (
                        <label key={p.id} className="admin-checklist-item" style={{ alignItems: "flex-start" }}>
                          <input
                            type="checkbox"
                            checked={selectedProductIds.includes(p.id)}
                            onChange={() => handleProductToggle(p.id)}
                            style={{ marginTop: "3px" }}
                          />
                          <div style={{ marginLeft: "6px" }}>
                            <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>{p.name}</span>
                            {p.vendorName && (
                              <span style={{ fontSize: "0.72rem", color: "#6b7280", marginLeft: "6px" }}>
                                [{p.vendorName}]
                                {p.vendorCostType === "rate"
                                  ? ` 업체 지급 ${p.vendorCostRate}%`
                                  : ` 공급가 ${p.vendorSupplyPrice.toLocaleString()}원`}
                              </span>
                            )}
                            {!p.vendorName && (
                              <span style={{ fontSize: "0.72rem", color: "#d97706", marginLeft: "6px" }}>⚠️ 업체 미연결</span>
                            )}
                          </div>
                        </label>
                      ))
                    )}
                  </div>
                  {/* 예상 마진 미리보기 */}
                  {selectedProductIds.length > 0 && crewCommissionRate > 0 && (() => {
                    const selectedProds = allProducts.filter(p => selectedProductIds.includes(p.id));
                    const withVendor = selectedProds.filter(p => p.vendorName);
                    if (withVendor.length === 0) return null;
                    return (
                      <div style={{ marginTop: "0.5rem", background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 8, padding: "0.6rem 0.75rem" }}>
                        <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#15803d", marginBottom: "0.25rem" }}>📊 예상 마진 미리보기 (판매가 기준)</div>
                        {withVendor.map(p => {
                          const price = p.salePrice ?? p.basePrice;
                          const crew = Math.floor(price * crewCommissionRate / 100);
                          const vendor = p.vendorCostType === "rate"
                            ? Math.floor(price * p.vendorCostRate / 100)
                            : p.vendorSupplyPrice;
                          const mb = price - crew - vendor;
                          return (
                            <div key={p.id} style={{ fontSize: "0.72rem", color: "#374151", marginBottom: "2px" }}>
                              <strong>{p.name}</strong>: {price.toLocaleString()}원 - 크루 {crew.toLocaleString()}원 - 업체 {vendor.toLocaleString()}원 = <strong style={{ color: mb >= 0 ? "#15803d" : "#dc2626" }}>MB {mb.toLocaleString()}원</strong>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-secondary"
                  onClick={() => setShowModal(false)}
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={submitting}
                >
                  {submitting ? "저장 중..." : editingId ? "수정 저장" : "방송 생성"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 스타일 */}
      <style jsx global>{`
        .admin-status-badge {
          display: inline-flex;
          align-items: center;
          padding: 0.25rem 0.5rem;
          border-radius: 9999px;
          font-size: 0.75rem;
          font-weight: 700;
        }
        .live-badge {
          background-color: #ffe4e6;
          color: #e11d48;
          animation: adminPulse 2s infinite ease-in-out;
        }
        .upcoming-badge {
          background-color: #fef3c7;
          color: #d97706;
        }
        .ended-badge {
          background-color: #f3f4f6;
          color: #4b5563;
        }
        
        .admin-product-checklist-box {
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 0.75rem;
          max-height: 180px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          background: #f9fafb;
        }
        
        .admin-checklist-item {
          display: flex;
          align-items: center;
          cursor: pointer;
          user-select: none;
        }
        
        .admin-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background-color: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 999;
          backdrop-filter: blur(4px);
        }
        
        .admin-modal-container {
          background: #fff;
          border-radius: 16px;
          width: 100%;
          max-width: 600px;
          max-height: 85vh;
          box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1);
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        
        .admin-modal-header {
          padding: 1.25rem 1.5rem;
          border-bottom: 1px solid #e5e7eb;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        
        .admin-modal-title {
          font-size: 1.25rem;
          font-weight: 700;
          color: #111827;
        }
        
        .admin-modal-close-btn {
          border: none;
          background: none;
          font-size: 1.25rem;
          color: #9ca3af;
          cursor: pointer;
          transition: color 0.15s;
        }
        .admin-modal-close-btn:hover {
          color: #374151;
        }
        
        .admin-modal-container form {
          padding: 1.5rem;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          flex: 1;
          min-height: 0;
        }
        
        .admin-modal-footer {
          margin-top: 1.5rem;
          display: flex;
          justify-content: flex-end;
          gap: 0.75rem;
        }

        @keyframes adminPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.6; }
        }
      `}</style>
    </>
  );
}
