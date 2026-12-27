"use client";

// ============================================================
// ProductFilters — 상품 목록 카테고리 필터 클라이언트 컴포넌트
// URL searchParams 기반 상태 관리 (Next.js 16)
// ============================================================

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition } from "react";
import type { Category } from "@/types";

interface ProductFiltersProps {
  categories: Category[];
  totalCount: number;
}

export default function ProductFilters({
  categories,
  totalCount,
}: ProductFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const currentCategory = searchParams.get("category") ?? "";

  const updateParam = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      // 필터 변경 시 페이지 초기화
      if (key !== "page") params.delete("page");

      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [pathname, router, searchParams]
  );

  return (
    <div>
      {/* 헤더: 제목 + 결과 수 */}
      <div className="products-page-header">
        <h1 className="products-page-title">전체 상품</h1>
        <p className="products-page-count">
          {isPending ? "불러오는 중..." : `총 ${totalCount.toLocaleString("ko-KR")}개의 상품`}
        </p>
      </div>

      {/* 카테고리 필터 */}
      <div className="category-filters" role="group" aria-label="카테고리 필터">
        <button
          className={`category-filter-btn ${!currentCategory ? "active" : ""}`}
          onClick={() => updateParam("category", null)}
        >
          전체
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            className={`category-filter-btn ${currentCategory === cat.slug ? "active" : ""}`}
            onClick={() => updateParam("category", cat.slug)}
          >
            {cat.name}
          </button>
        ))}
      </div>
    </div>
  );
}
