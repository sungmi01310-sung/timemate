"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CornerDownRight, Heart, MessageCircle } from "lucide-react";
import { Avatar, Button, ConfirmModal, ErrorState, RelativeTime, Skeleton, Textarea } from "@/components/common";
import { ApiError } from "@/lib/api/client";
import { createComment, deleteComment, getComments, setCommentLike, updateComment } from "@/lib/api/community";
import { cx } from "@/lib/format";
import { COMMENT_MAX, type Comment, type CommentPage, type CommentThread } from "@/lib/community/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError && e.status !== 0 ? e.message : fallback);

/** 댓글 입력창 — 요청 중 중복 제출 방지, 실패하면 입력 내용 유지 */
function CommentEditor({
  initial = "",
  placeholder,
  submitLabel,
  onSubmit,
  onCancel,
  autoFocus,
}: {
  initial?: string;
  placeholder: string;
  submitLabel: string;
  onSubmit: (content: string) => Promise<boolean>;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  const submit = async () => {
    const content = value.trim();
    if (!content || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    const ok = await onSubmit(content);
    sendingRef.current = false;
    setSending(false);
    if (ok) setValue("");
  };

  return (
    <div className="flex flex-col gap-2">
      <Textarea
        aria-label={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={COMMENT_MAX}
        showCount
        rows={3}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={sending}>
            취소
          </Button>
        )}
        <Button size="sm" onClick={() => void submit()} loading={sending} disabled={!value.trim() || sending}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

interface ItemProps {
  c: Comment;
  reply?: boolean;
  loggedIn: boolean;
  onReply?: () => void;
  onChanged: (c: Comment) => void;
  onDelete: (c: Comment) => void;
  onReport?: (c: Comment) => void;
}

function CommentItem({ c, reply, loggedIn, onReply, onChanged, onDelete, onReport }: ItemProps) {
  const [editing, setEditing] = useState(false);
  const [liking, setLiking] = useState(false);

  if (c.deleted) {
    return <p className={cx("py-3 text-body-sm text-fg-muted italic", reply && "pl-1")}>삭제된 댓글입니다.</p>;
  }

  const like = async () => {
    if (!loggedIn) return toast.info("로그인 후 좋아요를 누를 수 있어요.");
    if (liking) return;
    const prev = c;
    setLiking(true);
    onChanged({ ...c, liked: !c.liked, likeCount: Math.max(0, c.likeCount + (c.liked ? -1 : 1)) }); // Optimistic
    try {
      const r = await setCommentLike(c.id, !prev.liked);
      onChanged({ ...prev, liked: r.liked, likeCount: r.likeCount });
    } catch (e) {
      onChanged(prev); // 실패 → 이전 상태로
      toast.error(errMsg(e, "좋아요를 처리하지 못했어요."));
    } finally {
      setLiking(false);
    }
  };

  return (
    <div className="flex gap-3 py-3" data-comment-id={c.id}>
      <Avatar name={c.author?.nickname ?? "?"} src={c.author?.profileImageUrl ?? undefined} size={reply ? 28 : 32} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-body-sm">
          <strong>{c.author?.nickname}</strong>
          <span className="text-caption text-fg-muted">
            <RelativeTime iso={c.createdAt} className="font-normal" />
            {c.edited && " · 수정됨"}
          </span>
        </p>
        {editing ? (
          <div className="mt-2">
            <CommentEditor
              initial={c.content ?? ""}
              placeholder="댓글 수정"
              submitLabel="수정"
              autoFocus
              onCancel={() => setEditing(false)}
              onSubmit={async (content) => {
                try {
                  onChanged(await updateComment(c.id, content));
                  setEditing(false);
                  return true;
                } catch (e) {
                  toast.error(errMsg(e, "댓글을 수정하지 못했어요."));
                  return false;
                }
              }}
            />
          </div>
        ) : (
          // 텍스트로만 렌더링 (HTML 해석 X)
          <p className="mt-1 break-words whitespace-pre-wrap">{c.content}</p>
        )}
        {!editing && (
          <div className="mt-1 flex items-center gap-1 text-caption">
            <button
              type="button"
              onClick={() => void like()}
              disabled={liking}
              aria-pressed={c.liked}
              aria-label={`댓글 좋아요 ${c.likeCount}개`}
              className={cx("inline-flex h-7 items-center gap-1 rounded-sm px-1.5 text-fg-muted hover:bg-gray-100", c.liked && "text-error")}
            >
              <Heart size={14} className={c.liked ? "fill-current" : undefined} />
              {c.likeCount}
            </button>
            {onReply && loggedIn && (
              <button type="button" onClick={onReply} className="h-7 rounded-sm px-1.5 font-medium text-fg-muted hover:bg-gray-100 hover:text-fg">
                답글
              </button>
            )}
            {c.isAuthor && (
              <>
                <button type="button" onClick={() => setEditing(true)} className="h-7 rounded-sm px-1.5 font-medium text-fg-muted hover:bg-gray-100 hover:text-fg">
                  수정
                </button>
                <button type="button" onClick={() => onDelete(c)} className="h-7 rounded-sm px-1.5 font-medium text-fg-muted hover:bg-gray-100 hover:text-error">
                  삭제
                </button>
              </>
            )}
            {!c.isAuthor && loggedIn && onReport && (
              <button type="button" onClick={() => onReport(c)} className="ml-auto h-7 rounded-sm px-1.5 text-fg-muted hover:bg-gray-100 hover:text-fg">
                신고
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 댓글 · 대댓글 영역
 * - 목록은 비회원도 보이고, 작성·좋아요는 로그인 필요
 * - 저장(API 성공) 후에만 목록에 반영 — 실패한 댓글을 성공처럼 보이지 않음
 * - applyRemote: 실시간(Socket) 이벤트로 받은 댓글을 같은 규칙(id 기준 병합)으로 반영
 */
export function CommentSection({
  postId,
  onCountChange,
  onCountDelta,
  registerRemote,
  onReport,
}: {
  postId: number;
  /** 서버가 알려준 전체 댓글 수 */
  onCountChange: (n: number) => void;
  /** 내가 작성(+1)·삭제(-1)한 직후 */
  onCountDelta: (d: number) => void;
  registerRemote?: (fn: RemoteHandler) => void;
  /** 다른 사람 댓글 신고 */
  onReport?: (c: Comment) => void;
}) {
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<Comment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const threadsRef = useRef(threads);
  /**
   * 댓글 수 중복 반영 방지: 내 작성·삭제는 REST 응답(+1/-1)과 소켓 이벤트(서버 절대값) 두 경로로 온다.
   * 소켓이 먼저 오면 절대값이 이미 반영됐으므로 REST 쪽 증감을 건너뛴다.
   */
  const counted = useRef(new Set<string>());
  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  /** 받아온 페이지를 목록에 반영 (1페이지면 교체, 아니면 이어 붙임 — id 중복 제거) */
  const applyPage = useCallback(
    (p: number, res: CommentPage) => {
      setThreads((prev) => {
        const base = p === 1 ? [] : prev;
        const seen = new Set(base.map((t) => t.id));
        return [...base, ...res.items.filter((t) => !seen.has(t.id))];
      });
      setPage(res.page);
      setTotalPages(res.totalPages);
      onCountChange(res.commentCount);
    },
    [onCountChange],
  );
  const load = useCallback(async (p: number) => applyPage(p, await getComments(postId, p)), [postId, applyPage]);

  useEffect(() => {
    let alive = true;
    getComments(postId, 1).then(
      (res) => {
        if (!alive) return;
        applyPage(1, res);
        setState("ready");
      },
      () => alive && setState("error"),
    );
    return () => {
      alive = false;
    };
  }, [postId, applyPage]);

  const patchComment = useCallback((c: Comment) => {
    setThreads((list) =>
      list.map((t) => (t.id === c.id ? { ...t, ...c, replies: t.replies } : t.id === c.parentId ? { ...t, replies: t.replies.map((r) => (r.id === c.id ? c : r)) } : t)),
    );
  }, []);

  /** 새 댓글 병합 (내가 쓴 것 · 실시간 수신 모두) — 이미 있으면 무시 */
  const addComment = useCallback((c: Comment) => {
    setThreads((list) => {
      if (c.parentId === null) return list.some((t) => t.id === c.id) ? list : [...list, { ...c, replies: [] }];
      return list.map((t) => (t.id === c.parentId && !t.replies.some((r) => r.id === c.id) ? { ...t, replies: [...t.replies, c] } : t));
    });
  }, []);

  const removeComment = useCallback((id: number, parentId: number | null) => {
    setThreads((list) => {
      if (parentId !== null) {
        return list.flatMap((t) => {
          if (t.id !== parentId) return [t];
          const replies = t.replies.filter((r) => r.id !== id);
          return t.deleted && replies.length === 0 ? [] : [{ ...t, replies }];
        });
      }
      // 답글이 있으면 "삭제된 댓글입니다"로 자리 유지, 없으면 제거
      return list.flatMap((t) =>
        t.id !== id ? [t] : t.replies.length ? [{ ...t, deleted: true, content: null, author: null, isAuthor: false, likeCount: 0, liked: false }] : [],
      );
    });
  }, []);

  useEffect(() => {
    registerRemote?.({
      created: (c) => {
        counted.current.add(`c${c.id}`);
        addComment({ ...c, liked: false });
      }, // isAuthor 는 받는 쪽(상세 화면)이 내 id 로 정한다
      updated: (c) => patchComment({ ...c, isAuthor: threadsOwner(c.id), liked: threadsLiked(c.id) }),
      deleted: (id, parentId) => {
        counted.current.add(`d${id}`);
        removeComment(id, parentId);
      },
      count: onCountChange,
      resync: () => void load(1).catch(() => undefined),
    });
    // 원격 수정 시 내 화면의 isAuthor / liked 값은 유지
    function threadsOwner(id: number) {
      return findIn(id)?.isAuthor ?? false;
    }
    function threadsLiked(id: number) {
      return findIn(id)?.liked ?? false;
    }
    function findIn(id: number) {
      for (const t of threadsRef.current) {
        if (t.id === id) return t;
        const r = t.replies.find((x) => x.id === id);
        if (r) return r;
      }
      return undefined;
    }
  }, [registerRemote, addComment, patchComment, removeComment, onCountChange, load]);

  const write = async (content: string, parentId?: number) => {
    try {
      const c = await createComment(postId, content, parentId);
      addComment(c);
      if (!counted.current.has(`c${c.id}`)) {
        counted.current.add(`c${c.id}`);
        onCountDelta(1);
      }
      if (parentId) setReplyTo(null);
      return true;
    } catch (e) {
      toast.error(errMsg(e, "댓글을 등록하지 못했어요. 다시 시도해 주세요."));
      return false;
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await deleteComment(toDelete.id);
      removeComment(toDelete.id, toDelete.parentId);
      if (!counted.current.has(`d${toDelete.id}`)) {
        counted.current.add(`d${toDelete.id}`);
        onCountDelta(-1);
      }
      toast.show("댓글을 삭제했어요.");
    } catch (e) {
      toast.error(errMsg(e, "댓글을 삭제하지 못했어요."));
    } finally {
      setDeleting(false);
      setToDelete(null);
    }
  };

  const more = async () => {
    setLoadingMore(true);
    try {
      await load(page + 1);
    } catch {
      toast.error("댓글을 더 불러오지 못했어요.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section id="comments" aria-labelledby="comments-title" className="mt-6 scroll-mt-[calc(var(--header-h)+16px)] rounded-lg border border-divider bg-surface p-5 md:p-6">
      <h2 id="comments-title" className="mb-4 inline-flex items-center gap-1.5 text-h4">
        <MessageCircle size={18} aria-hidden />
        댓글
      </h2>

      {loggedIn ? (
        <CommentEditor placeholder="따뜻한 댓글을 남겨 주세요" submitLabel="등록" onSubmit={(content) => write(content)} />
      ) : (
        <p className="rounded-md bg-gray-50 px-4 py-3 text-body-sm text-fg-muted">
          <Link href={`/login?next=${encodeURIComponent(`/community/${postId}`)}`} className="font-semibold text-fg underline underline-offset-2">
            로그인
          </Link>
          하고 댓글을 남겨 보세요.
        </p>
      )}

      <div className="mt-4" aria-live="polite">
        {state === "loading" ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : state === "error" ? (
          <ErrorState title="댓글을 불러오지 못했어요" onRetry={() => (setState("loading"), load(1).then(() => setState("ready"), () => setState("error")))} />
        ) : threads.length === 0 ? (
          <p className="py-6 text-center text-body-sm text-fg-muted">첫 댓글을 남겨 보세요.</p>
        ) : (
          <ul className="divide-y divide-divider">
            {threads.map((t) => (
              <li key={t.id}>
                <CommentItem c={t} loggedIn={loggedIn} onReply={t.deleted ? undefined : () => setReplyTo(replyTo === t.id ? null : t.id)} onChanged={patchComment} onDelete={setToDelete} onReport={onReport} />
                {(t.replies.length > 0 || replyTo === t.id) && (
                  <div className="mb-3 ml-5 border-l-2 border-divider pl-4 md:ml-11">
                    {t.replies.map((r) => (
                      <div key={r.id} className="flex gap-1">
                        <CornerDownRight size={14} className="mt-5 shrink-0 text-fg-disabled" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <CommentItem c={r} reply loggedIn={loggedIn} onChanged={patchComment} onDelete={setToDelete} onReport={onReport} />
                        </div>
                      </div>
                    ))}
                    {replyTo === t.id && (
                      <div className="py-2">
                        <CommentEditor placeholder={`${t.author?.nickname ?? ""}님에게 답글`} submitLabel="답글 등록" autoFocus onCancel={() => setReplyTo(null)} onSubmit={(content) => write(content, t.id)} />
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {state === "ready" && page < totalPages && (
          <Button variant="secondary" fullWidth className="mt-3" onClick={() => void more()} loading={loadingMore}>
            댓글 더 보기
          </Button>
        )}
      </div>

      <ConfirmModal
        open={!!toDelete}
        onClose={() => !deleting && setToDelete(null)}
        onConfirm={() => void confirmDelete()}
        loading={deleting}
        danger
        title="댓글을 삭제할까요?"
        description="답글이 있으면 '삭제된 댓글입니다'로 표시돼요."
        confirmText="삭제"
      />
    </section>
  );
}

export interface RemoteHandler {
  created: (c: Comment) => void;
  updated: (c: Comment) => void;
  deleted: (id: number, parentId: number | null) => void;
  count: (n: number) => void;
  /** 재연결 후 첫 페이지를 다시 받아 놓친 변경을 맞춘다 */
  resync: () => void;
}
