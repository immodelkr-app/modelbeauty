"use client";

// 라이브 방송 위로 올라오는 상품 창. 화면 전체를 덮는 투명 스크롤 영역 안에 창을 두어,
// 위로 밀면 상세가 올라오고 아래로 내리면 방송이 다시 보인다(휴대폰 기본 스크롤을 그대로 쓴다)

import { useEffect, useRef, useState } from "react";
import type { ProductOption, ProductVariant } from "@/types";

type Summary = { id: string; name: string; slug: string; basePrice: number; salePrice: number | null; stockQuantity?: number; images: { url: string }[] };
type Detail = { description: string | null; content: string | null; images: { url: string }[]; stockQuantity: number; options: ProductOption[]; variants: ProductVariant[] };

const won = (n: number) => n.toLocaleString("ko-KR") + "원";

export default function LiveProductSheet({ product, badges, loginHref, detailHref, onAdd, onClose }: {
  product: Summary;
  badges: React.ReactNode;
  /** 로그인 상태면 null */
  loginHref: string | null;
  detailHref: string;
  /** 성공하면 null, 실패하면 안내 문구 */
  onAdd: (variantId: string | undefined, quantity: number) => Promise<string | null>;
  onClose: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const openedRef = useRef(false);
  const touchingRef = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    sheetRef.current?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
    sheetRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let stale = false;
    fetch(`/api/products/${encodeURIComponent(product.slug)}`)
      .then((r) => r.json())
      .then((r) => { if (stale) return; if (r.success) setDetail(r.data); else setFailed(true); })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [product.slug]);

  // 처음 멈추는 높이(방송이 위에 보이는 위치)까지의 스크롤 양
  const restTop = () => {
    const sheet = sheetRef.current!;
    return sheet.offsetTop - parseFloat(getComputedStyle(sheet).scrollMarginTop);
  };
  // 손을 떼고 스크롤이 멈추면: 절반 넘게 내렸으면 닫고, 덜 내렸으면 처음 높이로 되돌린다
  const settle = () => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const el = scrollRef.current;
      if (!el || touchingRef.current || !openedRef.current) return;
      const rest = restTop();
      if (el.scrollTop < rest - 1) el.scrollTo({ top: el.scrollTop < rest * 0.6 ? 0 : rest, behavior: "smooth" });
    }, 120);
  };
  const handleScroll = () => {
    const top = scrollRef.current!.scrollTop;
    if (top > restTop() * 0.9) openedRef.current = true;
    else if (openedRef.current && top <= 8) return onClose();
    settle();
  };

  const options = detail?.options ?? [];
  const variants = detail?.variants ?? [];
  const allPicked = options.every((o) => picked[o.name]);
  const variant = allPicked && options.length ? variants.find((v) => options.every((o) => v.optionValues[o.name] === picked[o.name])) : undefined;
  const missingVariant = allPicked && options.length > 0 && variants.length > 0 && !variant;
  const stock = variant?.stockQuantity ?? product.stockQuantity ?? detail?.stockQuantity ?? 0;
  const soldOut = missingVariant || stock <= 0;
  const price = (product.salePrice ?? product.basePrice) + (variant?.priceAdjustment ?? 0);
  const discount = product.salePrice != null && product.salePrice < product.basePrice ? Math.round((1 - product.salePrice / product.basePrice) * 100) : 0;
  const images = detail?.images ?? product.images ?? [];

  async function add() {
    if (!allPicked) {
      setError(`${options.filter((o) => !picked[o.name]).map((o) => o.name).join(", ")}을(를) 선택해 주세요.`);
      document.getElementById("live-sheet-options")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setAdding(true);
    setError("");
    const failure = await onAdd(variant?.id, quantity);
    setAdding(false);
    if (failure) setError(failure);
  }

  return (
    <div ref={scrollRef} className="lps-scroll" onScroll={handleScroll}
      onTouchStart={() => { touchingRef.current = true; }}
      onTouchEnd={() => { touchingRef.current = false; settle(); }}
      onTouchCancel={() => { touchingRef.current = false; settle(); }}>
      <div className="lps-window" onClick={onClose} aria-hidden="true" />
      <section ref={sheetRef} className="lps-sheet" role="dialog" aria-label={`${product.name} 상품 정보`} tabIndex={-1}>
        <header className="lps-header">
          <span className="lps-handle" aria-hidden="true" />
          <span className="lps-header-label">상품 정보</span>
          <button type="button" className="lps-back" onClick={onClose}>
            방송 보기
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </header>

        <div className="lps-summary">
          {images[0] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={images[0].url} alt="" className="lps-thumb" />
          )}
          <div style={{ minWidth: 0 }}>
            <h2 className="lps-name">{product.name}</h2>
            <p className="lps-price">
              {discount > 0 && <span className="lps-off">{discount}%</span>}
              <strong>{won(product.salePrice ?? product.basePrice)}</strong>
              {discount > 0 && <s>{won(product.basePrice)}</s>}
            </p>
            {badges}
          </div>
        </div>

        {options.length > 0 && (
          <div id="live-sheet-options" className="lps-block">
            {options.map((o) => (
              <div key={o.id} role="group" aria-label={o.name}>
                <p className="lps-label">{o.name}</p>
                <div className="lps-options">
                  {o.values.map((value) => {
                    const related = variants.filter((v) => v.optionValues[o.name] === value);
                    return (
                      <button key={value} type="button" aria-pressed={picked[o.name] === value}
                        className={`product-option-btn${picked[o.name] === value ? " active" : ""}`}
                        disabled={related.length > 0 && related.every((v) => v.stockQuantity <= 0)}
                        onClick={() => { setPicked((p) => ({ ...p, [o.name]: value })); setQuantity(1); setError(""); }}>
                        {value}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {!soldOut && (
          <div className="lps-block lps-quantity">
            <span className="lps-label" style={{ margin: 0 }}>수량</span>
            <div className="product-quantity-ctrl">
              <button type="button" className="product-quantity-btn" aria-label="수량 감소" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>−</button>
              <output className="product-quantity-val" aria-label="수량">{quantity}</output>
              <button type="button" className="product-quantity-btn" aria-label="수량 증가" disabled={quantity >= stock} onClick={() => setQuantity(quantity + 1)}>+</button>
            </div>
          </div>
        )}

        <div className="lps-detail">
          {!detail && !failed && <p className="lps-note">상세 정보를 불러오는 중입니다.</p>}
          {failed && <p className="lps-note">상세 정보를 불러오지 못했습니다. 아래 &lsquo;상품 페이지 열기&rsquo;에서 볼 수 있습니다.</p>}
          {detail?.description && <p className="lps-description">{detail.description}</p>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {images.slice(1).map((img) => <img key={img.url} src={img.url} alt="" loading="lazy" className="lps-photo" />)}
          {/* 저장할 때 서버에서 정제한 HTML (상품 상세 페이지와 같은 값) */}
          {detail?.content && <div className="product-content-body product-detail-html" dangerouslySetInnerHTML={{ __html: detail.content }} />}
          <a href={detailHref} target="_blank" rel="noreferrer" className="lps-more">상품 페이지 열기 (리뷰·배송 안내, 새 창)</a>
        </div>

        <footer className="lps-buy">
          {error && <p role="alert" className="lps-error">{error}</p>}
          <div className="lps-buy-row">
            <p className="lps-total"><span>총 금액</span><strong>{won(price * quantity)}</strong></p>
            {soldOut ? (
              <button type="button" className="lps-cta" disabled>품절</button>
            ) : loginHref ? (
              <a href={loginHref} className="lps-cta">로그인하고 담기</a>
            ) : (
              <button type="button" className="lps-cta" disabled={adding || (!detail && !failed)} onClick={add}>{adding ? "담는 중..." : "장바구니 담기"}</button>
            )}
          </div>
        </footer>
      </section>

      <style jsx>{`
        .lps-scroll {
          --peek: min(60dvh, max(45dvh, 345px)); /* 창이 처음 멈추는 위치: 가로 방송 영상 바로 아래 */
          position: fixed; inset: 0; z-index: 200;
          overflow-y: auto; overscroll-behavior: contain;
          scrollbar-width: none;
        }
        .lps-scroll::-webkit-scrollbar { display: none; }
        .lps-window { height: 100%; cursor: pointer; }
        .lps-sheet {
          position: relative; min-height: 100%; display: flex; flex-direction: column;
          background: #fff; color: #111827; border-radius: 22px 22px 0 0; overflow: clip; outline: none;
          box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.45);
          scroll-margin-top: var(--peek);
        }
        .lps-header {
          position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between;
          padding: calc(1.125rem + env(safe-area-inset-top, 0px) * 0.5) 0.75rem 0.5rem 1.25rem;
          background: #fff; border-bottom: 1px solid #f3f4f6;
        }
        .lps-handle { position: absolute; top: 8px; left: 50%; width: 44px; height: 5px; margin-left: -22px; border-radius: 9px; background: #d1d5db; }
        .lps-header-label { font-size: 0.875rem; font-weight: 700; color: #6b7280; }
        .lps-back {
          display: inline-flex; align-items: center; gap: 0.25rem; min-height: 40px; padding: 0 0.875rem;
          border: 0; border-radius: 999px; background: #f3f4f6; color: #111827;
          font: inherit; font-size: 0.8125rem; font-weight: 700; cursor: pointer;
        }
        .lps-summary { display: flex; gap: 1rem; padding: 1rem 1.25rem; }
        .lps-thumb { width: 96px; height: 96px; flex-shrink: 0; object-fit: cover; border-radius: 14px; background: #f3f4f6; }
        .lps-name { margin: 0; font-size: 1.0625rem; font-weight: 700; line-height: 1.4; word-break: keep-all; overflow-wrap: anywhere; }
        .lps-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.375rem; margin: 0.375rem 0 0; }
        .lps-price strong { font-size: 1.375rem; font-weight: 800; letter-spacing: -0.02em; }
        .lps-price s { font-size: 0.875rem; color: #6b7280; }
        .lps-off { font-size: 1.375rem; font-weight: 800; color: #db2777; }
        .lps-block { padding: 0.875rem 1.25rem; border-top: 1px solid #f3f4f6; display: grid; gap: 0.875rem; }
        .lps-label { margin: 0 0 0.5rem; font-size: 0.875rem; font-weight: 700; color: #374151; }
        .lps-options { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .lps-quantity { display: flex; align-items: center; justify-content: space-between; }
        .lps-detail { flex: 1; border-top: 8px solid #f3f4f6; padding-bottom: 1.5rem; }
        .lps-note { margin: 0; padding: 2rem 1.25rem; text-align: center; font-size: 0.875rem; color: #6b7280; word-break: keep-all; }
        .lps-description { margin: 0; padding: 1.25rem; font-size: 0.9375rem; line-height: 1.7; color: #374151; white-space: pre-line; word-break: keep-all; }
        .lps-photo { display: block; width: 100%; height: auto; }
        .lps-more { display: block; margin: 1.5rem 1.25rem 0; padding: 0.875rem; border: 1px solid #d1d5db; border-radius: 12px; text-align: center; font-size: 0.875rem; font-weight: 600; color: #374151; text-decoration: none; }
        .lps-buy {
          position: sticky; bottom: 0; z-index: 2; background: #fff; border-top: 1px solid #e5e7eb;
          padding: 0.75rem 1.25rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
        }
        .lps-buy-row { display: flex; align-items: center; gap: 1rem; }
        .lps-total { flex-shrink: 0; margin: 0; display: grid; font-size: 0.75rem; color: #6b7280; }
        .lps-total strong { font-size: 1.0625rem; color: #111827; }
        .lps-cta {
          flex: 1; min-height: 50px; display: flex; align-items: center; justify-content: center;
          border: 0; border-radius: 14px; background: #db2777; color: #fff; text-decoration: none;
          font: inherit; font-size: 1rem; font-weight: 700; cursor: pointer;
        }
        .lps-cta:disabled { background: #9ca3af; cursor: not-allowed; }
        .lps-error { margin: 0 0 0.5rem; font-size: 0.8125rem; font-weight: 600; color: #b91c1c; }
        .lps-back:focus-visible, .lps-cta:focus-visible, .lps-more:focus-visible { outline: 3px solid #a855f7; outline-offset: 2px; }
        @media (min-width: 769px) {
          /* PC: 왼쪽 방송을 가리지 않게 채팅 쪽에 띄운다 */
          .lps-scroll { --peek: 12dvh; left: auto; right: max(1rem, calc((100vw - 1200px) / 2)); width: 375px; }
        }
      `}</style>
    </div>
  );
}
