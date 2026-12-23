"use client";

import { useParams } from "next/navigation";
import { FileX2 } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/common";
import { ApiError } from "@/lib/api/client";
import { getPostForEdit } from "@/lib/api/community";
import { useAsync } from "@/lib/useAsync";
import { PostForm } from "./PostForm";

export function WritePostPage() {
  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
      <div className="page-container max-w-3xl pt-8 md:pt-12">
        <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">New Story</p>
        <h1 className="mt-2 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-tight font-bold tracking-tight">어떤 이야기를 나누고 싶으신가요?</h1>
        <p className="mt-2 mb-8 text-fg-muted md:mb-10">배움과 경험을 나누면 메이트들에게 큰 힘이 돼요.</p>
        <PostForm />
      </div>
    </div>
  );
}

/** 수정 — 작성자 본인만 (서버가 403 으로 다시 확인) */
export function EditPostPage() {
  const { postId } = useParams<{ postId: string }>();
  const id = Number(postId);
  const post = useAsync(() => getPostForEdit(id), [id]);
  const status = post.error instanceof ApiError ? post.error.status : 0;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
    <div className="page-container max-w-3xl pt-8 md:pt-12">
      <h1 className="mb-8 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-tight font-bold tracking-tight md:mb-10">게시글 수정</h1>
      {post.loading ? (
        <LoadingRegion label="게시글을 불러오는 중">
          <Skeleton className="h-96 rounded-lg" />
        </LoadingRegion>
      ) : post.data ? (
        <PostForm initial={post.data} />
      ) : (
        <div className="rounded-2xl bg-gray-50">
          {[403, 404, 410].includes(status) ? (
            <EmptyState
              icon={<FileX2 size={24} />}
              title={status === 403 ? "본인이 작성한 글만 수정할 수 있어요" : status === 410 ? "삭제된 게시글이에요" : "게시글을 찾을 수 없어요"}
              action={<Button href="/community">커뮤니티로 가기</Button>}
            />
          ) : (
            <ErrorState onRetry={post.reload} />
          )}
        </div>
      )}
    </div>
    </div>
  );
}
