"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BadgeCheck, Bookmark, Eye, FileX2, Flag, Heart, MessageCircle, Pencil, Share2, Trash2 } from "lucide-react";
import { Avatar, Button, ConfirmModal, EmptyState, ErrorState, LoadingRegion, RelativeTime, Skeleton } from "@/components/common";
import { PostCard } from "@/components/domain";
import { ApiError } from "@/lib/api/client";
import { deletePost, getPost, getRelatedPosts } from "@/lib/api/community";
import { useAsync } from "@/lib/useAsync";
import { cx } from "@/lib/format";
import { postCategoryLabel, type PostDetail } from "@/lib/community/types";
import { CommentSection, type RemoteHandler } from "./CommentSection";
import { ReportModal, type ReportTarget } from "./ReportModal";
import { useCommunityEvents } from "@/lib/community/socket";
import { useAuthStore } from "@/store/authStore";
import { usePostReactions } from "./usePostReactions";
import { toast } from "@/store/toastStore";

/** 게시글 상세 — 본문은 텍스트로만 렌더링 (사용자 입력을 HTML 로 삽입하지 않음) */
export function PostDetailPage() {
  const { postId } = useParams<{ postId: string }>();
  const id = Number(postId);
  const valid = Number.isInteger(id) && id > 0;
  const router = useRouter();
  const post = useAsync(() => (valid ? getPost(id) : Promise.reject(new ApiError(404, "게시글을 찾을 수 없어요."))), [id]);
  const related = useAsync(() => (valid ? getRelatedPosts(id) : Promise.resolve([])), [id]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // 서버 응답 위에 덮어쓰는 화면 상태 (좋아요·북마크·댓글 수)
  const [patch, setPatch] = useState<{ key: number; v: Partial<PostDetail> }>({ key: id, v: {} });
  const overlay = patch.key === id ? patch.v : {};
  const onPatch = useCallback((_: number, v: Partial<PostDetail>) => setPatch((s) => ({ key: id, v: { ...(s.key === id ? s.v : {}), ...v } })), [id]);
  const { toggleLike, toggleBookmark, busy } = usePostReactions(onPatch);
  const setCount = useCallback((n: number) => onPatch(id, { commentCount: n }), [id, onPatch]);
  const addCount = useCallback(
    (d: number) => setPatch((s) => {
      const v = s.key === id ? s.v : {};
      return { key: id, v: { ...v, commentCount: Math.max(0, (v.commentCount ?? post.data?.commentCount ?? 0) + d) } };
    }),
    [id, post.data?.commentCount],
  );
  const myId = useAuthStore((s) => s.member?.id ?? null);
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);

  // ── 실시간 (로그인 회원만 연결됨) — 서버가 DB 저장 후 post:{id} 방에만 보낸 이벤트 ──
  const remote = useRef<RemoteHandler | null>(null);
  const registerRemote = useCallback((fn: RemoteHandler) => {
    remote.current = fn;
  }, []);
  /** 화면을 비우지 않고 글을 다시 읽어 덮어쓴다 (수정·재연결) */
  const refreshQuietly = () => {
    getPost(id).then(
      (d) => onPatch(id, d),
      (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 410) && post.reload(),
    );
  };
  useCommunityEvents(
    {
      "comment:created": (e) => {
        if (e.postId !== id) return;
        remote.current?.created({ ...e.comment, isAuthor: myId !== null && e.comment.author?.id === myId });
        remote.current?.count(e.commentCount);
      },
      "comment:updated": (e) => e.postId === id && remote.current?.updated(e.comment),
      "comment:deleted": (e) => {
        if (e.postId !== id) return;
        remote.current?.deleted(e.commentId, e.parentId);
        remote.current?.count(e.commentCount);
      },
      "post:updated": (e) => {
        if (e.postId !== id) return;
        if (e.kind === "counts" && e.likeCount !== undefined && !busy.has(id)) onPatch(id, { likeCount: e.likeCount });
        else if (e.kind === "edited") refreshQuietly();
        else if (e.kind === "deleted") post.reload(); // → 삭제된 게시글 안내
      },
      resync: () => {
        refreshQuietly();
        remote.current?.resync();
      },
    },
    valid ? { postId: id } : null,
  );

  if (post.loading) {
    return (
      <div className="page-container max-w-3xl">
        <LoadingRegion label="게시글을 불러오는 중">
          <Skeleton className="mb-4 h-6 w-24" />
          <Skeleton className="mb-6 h-10 w-3/4" />
          <Skeleton className="h-64 rounded-lg" />
        </LoadingRegion>
      </div>
    );
  }

  if (post.error || !post.data) {
    const status = post.error instanceof ApiError ? post.error.status : 0;
    return (
      <div className="page-container max-w-3xl">
        <div className="rounded-lg border border-divider bg-surface">
          {status === 404 || status === 410 ? (
            <EmptyState
              icon={<FileX2 size={24} />}
              title={status === 410 ? "삭제된 게시글이에요" : "게시글을 찾을 수 없어요"}
              description={status === 410 ? "작성자가 삭제한 글이에요." : "주소가 잘못되었거나 더 이상 볼 수 없는 글이에요."}
              action={<Button href="/community">커뮤니티로 가기</Button>}
            />
          ) : (
            <ErrorState title="게시글을 불러오지 못했어요" onRetry={post.reload} />
          )}
        </div>
      </div>
    );
  }

  const p = { ...post.data, ...overlay };
  const isBusy = busy.has(p.id);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: p.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success("링크를 복사했어요.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("링크를 복사하지 못했어요.");
    }
  };

  const onDelete = async () => {
    setDeleting(true);
    try {
      await deletePost(p.id);
      toast.success("게시글을 삭제했어요.");
      router.replace("/community");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "삭제하지 못했어요. 다시 시도해 주세요.");
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
    <div className="page-container max-w-3xl pt-8 md:pt-12">
      <Link href="/community" className="mb-6 inline-flex items-center gap-1 text-body-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden />
        커뮤니티
      </Link>

      <article>
        <header className="border-b border-divider pb-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Link href={`/community?category=${p.category}`} className="text-body-sm font-bold text-point-strong hover:underline">
              {postCategoryLabel(p.category)}
            </Link>
            {p.verifiedTrade && (
              <span className="inline-flex items-center gap-1 text-caption font-semibold text-success">
                <BadgeCheck size={14} aria-hidden />
                실제 거래 인증 후기 · {p.verifiedTrade.talentTitle}
              </span>
            )}
          </div>
          <h1 className="text-[clamp(1.75rem,3.6vw,2.5rem)] leading-[1.25] font-bold tracking-tight wrap-break-word">{p.title}</h1>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Avatar name={p.author.nickname} src={p.author.profileImageUrl ?? undefined} size={40} />
            <div className="flex min-w-0 flex-1 flex-col">
              <strong className="truncate">{p.author.nickname}</strong>
              <span className="text-caption text-fg-muted">
                <RelativeTime iso={p.createdAt} className="font-normal" />
                {p.edited && " · 수정됨"}
              </span>
            </div>
            {!p.isAuthor && (
              <button
                type="button"
                disabled
                title="팔로우 기능은 준비 중이에요"
                className="h-8 cursor-not-allowed rounded-full border border-divider px-3 text-caption font-semibold text-fg-disabled"
              >
                팔로우 · 준비 중
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-body-sm text-fg-muted" aria-label={`조회 ${p.viewCount}회`}>
              <Eye size={16} aria-hidden />
              {p.viewCount}
            </span>
          </div>
        </header>

        {/* 본문: 텍스트 노드로만 렌더링 → <script> 등은 글자 그대로 보인다 */}
        <div className="py-8 text-body-lg leading-[1.85] wrap-break-word whitespace-pre-wrap text-fg">{p.content}</div>

        {p.images.length > 0 && (
          <div className="mb-6 flex flex-col gap-3">
            {p.images.map((img, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={img.id} src={img.url} alt={`첨부 이미지 ${i + 1}`} loading="lazy" className="max-h-[560px] w-full rounded-2xl bg-gray-50 object-contain" />
            ))}
          </div>
        )}

        {p.tags.length > 0 && (
          <ul className="mb-6 flex flex-wrap gap-1.5" aria-label="태그">
            {p.tags.map((t) => (
              <li key={t}>
                <Link href={`/community?tag=${encodeURIComponent(t)}`} className="rounded-full bg-sub-soft px-3 py-1 text-body-sm font-medium text-sub-strong hover:bg-[#d6eefd]">
                  #{t}
                </Link>
              </li>
            ))}
          </ul>
        )}

        <footer className="flex flex-wrap items-center gap-2 border-t border-divider pt-4">
          <Button
            variant={p.liked ? "secondary" : "outline"}
            size="sm"
            aria-pressed={p.liked}
            aria-label={`좋아요 ${p.likeCount}개${p.liked ? ", 누름" : ""}`}
            disabled={isBusy}
            onClick={() => toggleLike(p)}
            leftIcon={<Heart size={16} className={cx(p.liked && "fill-error text-error")} />}
          >
            {p.likeCount}
          </Button>
          <a href="#comments" className="inline-flex h-9 items-center gap-1.5 rounded-sm px-2 text-body-sm text-fg-muted hover:bg-gray-100">
            <MessageCircle size={18} aria-hidden />
            {p.commentCount}
          </a>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-pressed={p.bookmarked}
            aria-label={p.bookmarked ? "북마크 해제" : "북마크"}
            disabled={isBusy}
            onClick={() => toggleBookmark(p)}
            className="ml-auto"
          >
            <Bookmark size={18} className={cx(p.bookmarked && "fill-point text-point")} />
          </Button>
          <Button variant="ghost" size="sm" leftIcon={<Share2 size={16} />} onClick={share}>
            공유
          </Button>
          {!p.isAuthor && loggedIn && (
            <Button variant="ghost" size="sm" leftIcon={<Flag size={16} />} onClick={() => setReportTarget({ type: "POST", id: p.id })}>
              신고
            </Button>
          )}
          {p.isAuthor && (
            <>
              <Button variant="outline" size="sm" leftIcon={<Pencil size={16} />} href={`/community/${p.id}/edit`}>
                수정
              </Button>
              <Button variant="danger" size="sm" leftIcon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>
                삭제
              </Button>
            </>
          )}
        </footer>
      </article>

      <CommentSection postId={p.id} onCountChange={setCount} onCountDelta={addCount} registerRemote={registerRemote} onReport={(c) => setReportTarget({ type: "COMMENT", id: c.id })} />

      {!!related.data?.length && (
        <section aria-labelledby="related-title" className="mt-10">
          <h2 id="related-title" className="mb-4 text-[1.375rem] font-bold tracking-tight">
            관련 글
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {related.data.map((r) => (
              <li key={r.id}>
                <PostCard post={r} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmModal
        open={confirmDelete}
        onClose={() => !deleting && setConfirmDelete(false)}
        onConfirm={onDelete}
        loading={deleting}
        danger
        title="게시글을 삭제할까요?"
        description="삭제한 글은 목록과 검색에서 사라지고 되돌릴 수 없어요."
        confirmText="삭제"
      />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
    </div>
  );
}
