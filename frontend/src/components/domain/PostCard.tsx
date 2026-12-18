"use client";

import Link from "next/link";
import { BadgeCheck, Bookmark, Eye, Heart, ImageIcon, MessageCircle } from "lucide-react";
import { Avatar, Badge, RelativeTime } from "@/components/common";
import { cx } from "@/lib/format";
import { postCategoryLabel, type PostSummary } from "@/lib/community/types";

export interface PostCardProps {
  post: PostSummary;
  /** 없으면 좋아요 수만 표시 (버튼 없음) */
  onToggleLike?: (post: PostSummary) => void;
  onToggleBookmark?: (post: PostSummary) => void;
  /** 요청 중인 동작 — 연속 클릭 방지 */
  busy?: boolean;
  /** 태그 클릭 시 이동할 주소 (기본: /community?tag=…) */
  tagHref?: (tag: string) => string;
}

const actionBtn =
  "inline-flex h-[34px] items-center gap-1.5 rounded-sm px-2.5 text-body-sm font-medium text-fg-muted transition-colors hover:bg-gray-100 hover:text-fg disabled:opacity-60";
const stat = "inline-flex h-[34px] items-center gap-1.5 px-2.5 text-body-sm text-fg-muted";

/**
 * 커뮤니티 피드 게시글 카드 (API PostSummary 그대로 사용)
 * - 제목·요약은 텍스트로만 렌더링 (HTML 해석 X)
 * - 좋아요·북마크 상태는 부모가 관리 (Optimistic Update + 실패 시 복구)
 */
export function PostCard({ post, onToggleLike, onToggleBookmark, busy, tagHref = (t) => `/community?tag=${encodeURIComponent(t)}` }: PostCardProps) {
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-divider bg-surface p-4 transition-shadow hover:shadow-sm md:p-5">
      <header className="flex items-center gap-2.5">
        <Avatar name={post.author.nickname} src={post.author.profileImageUrl ?? undefined} size={36} />
        <div className="flex min-w-0 flex-1 flex-col">
          <strong className="truncate text-[14px]">{post.author.nickname}</strong>
          <span className="text-caption text-fg-muted">
            <RelativeTime iso={post.createdAt} className="font-normal" />
            {post.edited && " · 수정됨"}
          </span>
        </div>
        <Badge tone={post.category === "REVIEW" ? "accent" : "neutral"}>{postCategoryLabel(post.category)}</Badge>
      </header>

      <Link href={`/community/${post.id}`} className="group flex gap-4 rounded-sm">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {post.verifiedTrade && (
            <span className="inline-flex w-fit items-center gap-1 text-caption font-semibold text-success">
              <BadgeCheck size={14} aria-hidden />
              거래 인증 후기 · {post.verifiedTrade.talentTitle}
            </span>
          )}
          <h3 className="line-clamp-2 text-h4 break-words group-hover:underline group-hover:underline-offset-[3px]">{post.title}</h3>
          <p className="line-clamp-2 break-words text-fg-secondary">{post.excerpt}</p>
        </div>
        {post.thumbnailUrl && (
          <div className="relative size-20 shrink-0 overflow-hidden rounded-md bg-gray-100 sm:size-24">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={post.thumbnailUrl} alt="" loading="lazy" className="size-full object-cover" />
            {post.imageCount > 1 && (
              <span className="absolute right-1 bottom-1 inline-flex items-center gap-0.5 rounded-sm bg-black/60 px-1 text-[11px] text-white">
                <ImageIcon size={11} aria-hidden />
                {post.imageCount}
              </span>
            )}
          </div>
        )}
      </Link>

      {post.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="태그">
          {post.tags.map((t) => (
            <li key={t}>
              <Link href={tagHref(t)} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-caption text-fg-secondary hover:bg-gray-200 hover:text-fg">
                #{t}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <footer className="-mx-1 flex items-center gap-0.5 border-t border-divider pt-2">
        {onToggleLike ? (
          <button
            type="button"
            aria-pressed={post.liked}
            aria-label={`좋아요 ${post.likeCount}개${post.liked ? ", 누름" : ""}`}
            disabled={busy}
            onClick={() => onToggleLike(post)}
            className={cx(actionBtn, post.liked && "text-error")}
          >
            <Heart size={16} className={post.liked ? "fill-current" : undefined} />
            {post.likeCount}
          </button>
        ) : (
          <span className={stat} aria-label={`좋아요 ${post.likeCount}개`}>
            <Heart size={16} aria-hidden />
            {post.likeCount}
          </span>
        )}
        <Link href={`/community/${post.id}#comments`} className={actionBtn} aria-label={`댓글 ${post.commentCount}개`}>
          <MessageCircle size={16} aria-hidden />
          {post.commentCount}
        </Link>
        <span className={stat} aria-label={`조회 ${post.viewCount}회`}>
          <Eye size={16} aria-hidden />
          {post.viewCount}
        </span>
        {onToggleBookmark && (
          <button
            type="button"
            aria-pressed={post.bookmarked}
            aria-label={post.bookmarked ? "북마크 해제" : "북마크"}
            disabled={busy}
            onClick={() => onToggleBookmark(post)}
            className={cx(actionBtn, "ml-auto", post.bookmarked && "text-fg")}
          >
            <Bookmark size={16} className={post.bookmarked ? "fill-navy" : undefined} />
          </button>
        )}
      </footer>
    </article>
  );
}
