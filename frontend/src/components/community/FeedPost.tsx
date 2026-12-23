"use client";

import Link from "next/link";
import { BadgeCheck, Bookmark, Eye, Heart, ImageIcon, MessageCircle } from "lucide-react";
import { Avatar, RelativeTime } from "@/components/common";
import { cx } from "@/lib/format";
import { postCategoryLabel, type PostSummary } from "@/lib/community/types";

const actionBtn =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-body-sm font-medium text-fg-muted transition-colors hover:bg-gray-100 hover:text-fg disabled:opacity-60";
const stat = "inline-flex h-8 items-center gap-1.5 px-2.5 text-body-sm text-fg-muted";

/**
 * 커뮤니티 메인 전용 매거진형 글 카드 (공용 PostCard 는 마이페이지·저장함이 쓰므로 그대로 둔다)
 * - feature: 첫 글을 크게 (이미지가 있을 때 위쪽 와이드 이미지)
 * - 제목·요약은 텍스트로만 렌더링 (HTML 해석 X), 좋아요·북마크는 부모의 Optimistic Update 를 그대로 쓴다
 */
export function FeedPost({
  post,
  feature = false,
  onToggleLike,
  onToggleBookmark,
  busy,
}: {
  post: PostSummary;
  feature?: boolean;
  onToggleLike: (post: PostSummary) => void;
  onToggleBookmark: (post: PostSummary) => void;
  busy?: boolean;
}) {
  const wide = feature && !!post.thumbnailUrl;
  return (
    <article className={cx("group/post flex flex-col gap-3", feature ? "rounded-2xl bg-sky-tint p-5 md:p-6" : "py-6")}>
      <Link href={`/community/${post.id}`} className={cx("flex gap-5 rounded-sm", wide ? "flex-col" : "flex-row")}>
        {wide && <Thumb post={post} className="aspect-[16/8] w-full rounded-xl" />}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
            <span className="font-bold text-point-strong">{postCategoryLabel(post.category)}</span>
            {feature && <span className="rounded-full bg-point px-2 py-0.5 text-[11px] font-bold text-white">PICK</span>}
            {post.verifiedTrade && (
              <span className="inline-flex items-center gap-1 font-semibold text-success">
                <BadgeCheck size={14} aria-hidden />
                거래 인증 후기 · {post.verifiedTrade.talentTitle}
              </span>
            )}
          </p>
          <h3
            className={cx(
              "line-clamp-2 font-bold tracking-tight wrap-break-word group-hover/post:text-point-strong",
              feature ? "text-[clamp(1.25rem,2.2vw,1.625rem)] leading-snug" : "text-[1.1875rem] leading-snug",
            )}
          >
            {post.title}
          </h3>
          <p className={cx("wrap-break-word text-fg-secondary", feature ? "line-clamp-3" : "line-clamp-2 text-body-sm")}>{post.excerpt}</p>
          <p className="mt-1 flex items-center gap-2 text-caption text-fg-muted">
            <Avatar name={post.author.nickname} src={post.author.profileImageUrl ?? undefined} size={22} />
            <strong className="truncate font-semibold text-fg-secondary">{post.author.nickname}</strong>
            <span aria-hidden>·</span>
            <RelativeTime iso={post.createdAt} className="font-normal" />
            {post.edited && <span>· 수정됨</span>}
          </p>
        </div>
        {!wide && post.thumbnailUrl && <Thumb post={post} className={cx("shrink-0 rounded-xl", feature ? "size-28 sm:h-32 sm:w-44" : "size-24 sm:h-28 sm:w-40")} />}
      </Link>

      {post.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="태그">
          {post.tags.map((t) => (
            <li key={t}>
              <Link href={`/community?tag=${encodeURIComponent(t)}`} className="text-caption font-medium text-sub-strong hover:underline">
                #{t}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <footer className="-mx-2.5 flex items-center gap-0.5">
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
        <Link href={`/community/${post.id}#comments`} className={actionBtn} aria-label={`댓글 ${post.commentCount}개`}>
          <MessageCircle size={16} aria-hidden />
          {post.commentCount}
        </Link>
        <span className={stat} aria-label={`조회 ${post.viewCount}회`}>
          <Eye size={16} aria-hidden />
          {post.viewCount}
        </span>
        <button
          type="button"
          aria-pressed={post.bookmarked}
          aria-label={post.bookmarked ? "북마크 해제" : "북마크"}
          disabled={busy}
          onClick={() => onToggleBookmark(post)}
          className={cx(actionBtn, "ml-auto", post.bookmarked && "text-point-strong")}
        >
          <Bookmark size={16} className={post.bookmarked ? "fill-current" : undefined} />
          {post.bookmarked ? "저장됨" : "저장"}
        </button>
      </footer>
    </article>
  );
}

function Thumb({ post, className }: { post: PostSummary; className?: string }) {
  return (
    <div className={cx("relative overflow-hidden bg-gray-100", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={post.thumbnailUrl ?? ""} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover/post:scale-[1.03] motion-reduce:transition-none" />
      {post.imageCount > 1 && (
        <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-0.5 rounded-sm bg-black/60 px-1.5 text-[11px] text-white">
          <ImageIcon size={11} aria-hidden />
          {post.imageCount}
        </span>
      )}
    </div>
  );
}
