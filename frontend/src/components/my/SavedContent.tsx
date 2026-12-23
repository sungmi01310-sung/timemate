"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Heart } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingRegion, Pagination, Skeleton, Tabs } from "@/components/common";
import { PostCard, TalentCard, TalentCardSkeleton } from "@/components/domain";
import { getMyBookmarks } from "@/lib/api/community";
import { getSavedTalents } from "@/lib/api/talents";
import { ApiError } from "@/lib/api/client";
import { useAsync } from "@/lib/useAsync";
import { useLikeStore } from "@/store/likeStore";
import { toast } from "@/store/toastStore";

const TABS = [
  { value: "talents", label: "재능" },
  { value: "posts", label: "게시글" },
] as const;
type Tab = (typeof TABS)[number]["value"];
const GRID = "grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3";

/**
 * 저장한 콘텐츠 (STEP 10) — 하트를 누른 재능 + 북마크한 게시글
 * 둘 다 서버가 원본이며 로그인 회원 본인 것만 돌려준다. 탭·페이지는 URL 에 남긴다.
 */
export function SavedContent() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const t = sp.get("tab");
  const tab: Tab = t === "posts" ? "posts" : "talents";
  const n = Number(sp.get("page"));
  const page = Number.isInteger(n) && n > 1 ? n : 1;

  const go = (next: { tab?: Tab; page?: number }) => {
    const s = new URLSearchParams();
    const nt = next.tab ?? tab;
    if (nt !== "talents") s.set("tab", nt);
    if ((next.page ?? 1) > 1) s.set("page", String(next.page));
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  return (
    <div>
      <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">저장한 콘텐츠</h1>
      <p className="mt-1 mb-5 text-body-sm text-fg-muted">다시 보고 싶은 재능과 글을 모아 두었어요.</p>
      <Tabs<Tab> ariaLabel="저장한 콘텐츠 구분" items={TABS.map((x) => ({ value: x.value, label: x.label }))} value={tab} onChange={(v) => go({ tab: v })} />
      <div className="mt-4">
        {tab === "talents" ? <SavedTalents key={`t${page}`} page={page} onPage={(p) => go({ page: p })} /> : <SavedPosts key={`p${page}`} page={page} onPage={(p) => go({ page: p })} />}
      </div>
    </div>
  );
}

function Empty({ icon, title, description, href, label }: { icon: React.ReactNode; title: string; description: string; href: string; label: string }) {
  return (
    <div className="rounded-lg border border-divider bg-surface">
      <EmptyState icon={icon} title={title} description={description} action={<Button href={href}>{label}</Button>} />
    </div>
  );
}

function SavedTalents({ page, onPage }: { page: number; onPage: (p: number) => void }) {
  const list = useAsync(() => getSavedTalents(page, 12), []);
  const likedIds = useLikeStore((s) => s.ids);
  const toggle = useLikeStore((s) => s.toggle);

  const onToggle = async (id: string) => {
    try {
      const saved = await toggle(id);
      toast.show(saved ? "관심 재능에 다시 저장했어요." : "저장한 재능에서 뺐어요.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  };

  if (list.loading)
    return (
      <LoadingRegion label="저장한 재능 불러오는 중">
        <div className={GRID}>
          {Array.from({ length: 3 }, (_, i) => (
            <TalentCardSkeleton key={i} layout="responsive" />
          ))}
        </div>
      </LoadingRegion>
    );
  if (list.error || !list.data) return <ErrorState title="저장한 재능을 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length)
    return <Empty icon={<Heart size={24} />} title="아직 저장한 재능이 없어요" description="재능 카드의 하트를 누르면 여기에 모여요." href="/talents" label="재능 둘러보기" />;

  return (
    <>
      <p className="mb-3 text-caption text-fg-muted">
        지금 공개 중인 재능 {list.data.total}개 · 하트를 다시 누르면 저장이 취소돼요.
      </p>
      <ul className={GRID}>
        {list.data.items.map((t) => (
          <li key={t.id}>
            {/* 저장을 취소해도 카드는 이 화면에 남겨 두어 실수로 누른 경우 바로 되돌릴 수 있게 한다 */}
            <TalentCard talent={t} provider={t.provider} layout="responsive" liked={likedIds.includes(t.id)} onToggleLike={onToggle} />
          </li>
        ))}
      </ul>
      <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={onPage} />
    </>
  );
}

function SavedPosts({ page, onPage }: { page: number; onPage: (p: number) => void }) {
  const list = useAsync(() => getMyBookmarks(page, 10), []);
  if (list.loading)
    return (
      <LoadingRegion label="북마크한 글 불러오는 중">
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-lg" />
          ))}
        </div>
      </LoadingRegion>
    );
  if (list.error || !list.data) return <ErrorState title="북마크한 글을 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length)
    return <Empty icon={<Bookmark size={24} />} title="북마크한 글이 없어요" description="게시글의 북마크를 누르면 여기에 모여요." href="/community" label="커뮤니티 둘러보기" />;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {list.data.items.map((p) => (
          <li key={p.id}>
            <PostCard post={p} />
          </li>
        ))}
      </ul>
      <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={onPage} />
    </>
  );
}
