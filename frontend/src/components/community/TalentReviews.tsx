"use client";

import Link from "next/link";
import { useState } from "react";
import { BadgeCheck, MessageSquareText } from "lucide-react";
import { Avatar, Button, ErrorState, LoadingRegion, RelativeTime, Skeleton } from "@/components/common";
import { getTalentReviews } from "@/lib/api/community";
import type { PostSummary } from "@/lib/community/types";
import { useAsync } from "@/lib/useAsync";
import { toast } from "@/store/toastStore";

/**
 * 재능 상세 "후기" — 이 재능의 거래가 COMPLETED 된 참여자가 쓴 교환 후기만 (서버가 거르고, 거래 id 는 내려오지 않음)
 * 별점·Review 모델 없이 커뮤니티 "교환 후기" 글을 재사용한다.
 */
export function TalentReviews({ talentId }: { talentId: number }) {
  const first = useAsync(() => getTalentReviews(talentId, 1), [talentId]);
  const [more, setMore] = useState<PostSummary[]>([]);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);

  if (first.loading) {
    return (
      <LoadingRegion label="후기를 불러오는 중">
        <Skeleton className="h-24 rounded-md" />
      </LoadingRegion>
    );
  }
  if (first.error || !first.data) return <ErrorState title="후기를 불러오지 못했어요" onRetry={first.reload} />;
  const items = [...first.data.items, ...more];
  if (!items.length) {
    return (
      <p className="flex items-center justify-center gap-2 rounded-md bg-gray-100 px-4 py-8 text-body-sm text-fg-muted">
        <MessageSquareText size={16} aria-hidden /> 아직 후기가 없어요. 거래가 완료되면 커뮤니티에 교환 후기를 남길 수 있어요.
      </p>
    );
  }

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await getTalentReviews(talentId, page + 1);
      setMore((m) => [...m, ...next.items.filter((x) => !items.some((y) => y.id === x.id))]);
      setPage(next.page);
    } catch {
      toast.error("후기를 더 불러오지 못했어요.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <p className="mb-3 text-body-sm text-fg-muted">실제로 거래를 완료한 메이트의 후기 {first.data.total}개</p>
      <ul className="flex flex-col divide-y divide-divider">
        {items.map((r) => (
          <li key={r.id}>
            <Link href={`/community/${r.id}`} className="flex gap-3 py-3 hover:bg-gray-50">
              <Avatar name={r.author.nickname} src={r.author.profileImageUrl ?? undefined} size={32} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 text-body-sm">
                  <strong>{r.author.nickname}</strong>
                  <span className="inline-flex items-center gap-0.5 text-caption font-semibold text-success">
                    <BadgeCheck size={13} aria-hidden /> 거래 인증
                  </span>
                  <RelativeTime iso={r.createdAt} className="text-caption text-fg-muted" />
                </p>
                <p className="mt-0.5 line-clamp-1 font-medium">{r.title}</p>
                <p className="line-clamp-2 text-body-sm text-fg-secondary break-words">{r.excerpt}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {page < first.data.totalPages && (
        <Button variant="secondary" fullWidth className="mt-2" loading={loadingMore} onClick={() => void loadMore()}>
          후기 더 보기
        </Button>
      )}
    </div>
  );
}
