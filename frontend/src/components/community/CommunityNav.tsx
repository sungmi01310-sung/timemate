"use client";

import Link from "next/link";
import { BookOpen, Flag, LayoutGrid, MessageSquareText, Sparkles, Star, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/lib/format";
import { POST_CATEGORIES, type PostCategory } from "@/lib/community/types";

const ICONS: Record<PostCategory, LucideIcon> = { FREE: MessageSquareText, TALENT: Sparkles, QUESTION: BookOpen, REVIEW: Star };

const item = "flex h-10 items-center gap-2.5 rounded-md px-3 text-body-md font-medium transition-colors";
const chip = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-body-sm font-medium transition-colors";

/**
 * 커뮤니티 카테고리 — URL(category 쿼리)과 연동
 * PC: 좌측 세로 목록 / 태블릿·모바일: 가로 스크롤 칩
 */
export function CommunityNav({ category, onSelect, variant }: { category: PostCategory | null; onSelect: (c: PostCategory | null) => void; variant: "side" | "chips" }) {
  const entries: { id: PostCategory | null; label: string; icon: LucideIcon }[] = [
    { id: null, label: "전체", icon: LayoutGrid },
    ...POST_CATEGORIES.map((c) => ({ id: c.id, label: c.label, icon: ICONS[c.id] })),
  ];

  if (variant === "chips") {
    return (
      <nav aria-label="커뮤니티 카테고리" className="-mx-(--gutter) flex gap-2 overflow-x-auto px-(--gutter) pb-1 [scrollbar-width:none]">
        {entries.map((e) => (
          <button
            key={e.label}
            type="button"
            aria-pressed={category === e.id}
            onClick={() => onSelect(e.id)}
            className={cx(chip, category === e.id ? "border-transparent bg-tab-active text-white" : "border-divider bg-surface text-fg-secondary hover:border-point hover:text-point-strong")}
          >
            {e.label}
          </button>
        ))}
        <Link href="/community/groups" className={cx(chip, "border-divider bg-surface text-fg-secondary hover:border-point hover:text-point-strong")}>
          모임
        </Link>
        <Link href="/community/challenges" className={cx(chip, "border-divider bg-surface text-fg-secondary hover:border-point hover:text-point-strong")}>
          챌린지
        </Link>
      </nav>
    );
  }

  return (
    <nav aria-label="커뮤니티 카테고리" className="flex flex-col gap-4">
      <div>
        <p className="mb-1.5 px-3 text-caption font-semibold text-fg-muted">게시판</p>
        <ul className="flex flex-col gap-0.5">
          {entries.map((e) => {
            const Icon = e.icon;
            const active = category === e.id;
            return (
              <li key={e.label}>
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelect(e.id)}
                  className={cx(item, "w-full", active ? "bg-point-soft font-semibold text-point-strong" : "text-fg-secondary hover:bg-gray-100 hover:text-fg")}
                >
                  <Icon size={18} aria-hidden />
                  {e.label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <p className="mb-1.5 px-3 text-caption font-semibold text-fg-muted">함께 성장</p>
        <ul className="flex flex-col gap-0.5">
          <li>
            <Link href="/community/groups" className={cx(item, "text-fg-secondary hover:bg-gray-100 hover:text-fg")}>
              <Users size={18} aria-hidden />
              스터디·모임
            </Link>
          </li>
          <li>
            <Link href="/community/challenges" className={cx(item, "text-fg-secondary hover:bg-gray-100 hover:text-fg")}>
              <Flag size={18} aria-hidden />
              성장 챌린지
            </Link>
          </li>
        </ul>
      </div>
    </nav>
  );
}
