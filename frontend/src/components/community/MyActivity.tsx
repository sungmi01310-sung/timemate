"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Flag, MessageCircle, PenLine, Trophy, UserPlus, Users } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, LoadingRegion, Pagination, RelativeTime, Skeleton, Tabs } from "@/components/common";
import { PostCard } from "@/components/domain";
import { getMyComments, getMyPosts } from "@/lib/api/community";
import { getMyChallenges, PHASE_LABEL } from "@/lib/community/challenges";
import { getMyGroups, GROUP_STATUS_LABEL, type MyGroupStatus } from "@/lib/community/groups";
import { useAsync } from "@/lib/useAsync";
import { GROUP_STATUS_TONE } from "./GroupCard";
import { PHASE_TONE } from "./ChallengeCard";

const TABS = [
  { value: "posts", label: "내 글" },
  { value: "comments", label: "내 댓글" },
  { value: "owned", label: "만든 모임" },
  { value: "groups", label: "참여 모임" },
  { value: "challenges", label: "참여 챌린지" },
  { value: "done", label: "완료 챌린지" },
] as const;
type Tab = (typeof TABS)[number]["value"];
const PAGE_SIZE = 10;

const MY_GROUP_LABEL: Record<MyGroupStatus, string> = { OWNER: "모임장", APPROVED: "참여 중", PENDING: "승인 대기", REJECTED: "거절됨", WITHDRAWN: "나감", NONE: "" };

/**
 * 커뮤니티 활동 (STEP 10) — 내 글 · 내 댓글 · 만든 모임 · 참여 모임 · 참여 챌린지 · 완료 챌린지
 * 북마크한 글은 마이페이지 "저장한 콘텐츠"(/my/bookmarks)로 옮겼다 (예전 ?tab=bookmarks 링크는 그쪽으로 보낸다).
 * 모두 로그인 회원 본인 것만 서버가 돌려준다 (/community/me/*). 탭·페이지는 URL 쿼리에 남긴다.
 */
export function MyActivity() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const t = sp.get("tab");
  const tab: Tab = TABS.some((x) => x.value === t) ? (t as Tab) : "posts";
  const pageNum = Number(sp.get("page"));
  const page = Number.isInteger(pageNum) && pageNum > 1 ? pageNum : 1;

  useEffect(() => {
    if (t === "bookmarks") router.replace("/my/bookmarks?tab=posts");
  }, [t, router]);

  const go = (next: { tab?: Tab; page?: number }) => {
    const s = new URLSearchParams();
    const nt = next.tab ?? tab;
    if (nt !== "posts") s.set("tab", nt);
    if ((next.page ?? 1) > 1) s.set("page", String(next.page));
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  return (
    <div>
      <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">커뮤니티 활동</h1>
      <p className="mt-1 mb-5 text-body-sm text-fg-muted">내가 남긴 글과 함께한 모임·챌린지를 한곳에서 돌아봐요.</p>
      <Tabs<Tab> ariaLabel="내 활동 구분" items={TABS.map((x) => ({ value: x.value, label: x.label }))} value={tab} onChange={(v) => go({ tab: v })} />
      <div className="mt-4">
        {tab === "posts" && <PostList key={`p${page}`} load={() => getMyPosts(page, PAGE_SIZE)} empty={{ icon: <PenLine size={24} />, title: "아직 쓴 글이 없어요", action: "/community/write", actionLabel: "글쓰기" }} onPage={(p) => go({ page: p })} />}
        {tab === "comments" && <CommentList key={`c${page}`} page={page} onPage={(p) => go({ page: p })} />}
        {tab === "owned" && <GroupList key={`o${page}`} role="OWNER" page={page} onPage={(p) => go({ page: p })} />}
        {tab === "groups" && <GroupList key={`g${page}`} role="MEMBER" page={page} onPage={(p) => go({ page: p })} />}
        {tab === "challenges" && <ChallengeList key={`h${page}`} state="ONGOING" page={page} onPage={(p) => go({ page: p })} />}
        {tab === "done" && <ChallengeList key={`d${page}`} state="ENDED" page={page} onPage={(p) => go({ page: p })} />}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <LoadingRegion label="불러오는 중">
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
    </LoadingRegion>
  );
}

function Empty({ icon, title, action, actionLabel }: { icon: React.ReactNode; title: string; action: string; actionLabel: string }) {
  return (
    <div className="rounded-lg border border-divider bg-surface">
      <EmptyState icon={icon} title={title} action={<Button href={action}>{actionLabel}</Button>} />
    </div>
  );
}

type PageOf<T> = { items: T[]; page: number; totalPages: number };
function useList<T>(load: () => Promise<PageOf<T>>) {
  return useAsync(load, []);
}

function PostList({ load, empty, onPage }: { load: () => ReturnType<typeof getMyPosts>; empty: Parameters<typeof Empty>[0]; onPage: (p: number) => void }) {
  const list = useList(load);
  if (list.loading) return <Loading />;
  if (list.error || !list.data) return <ErrorState title="목록을 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length) return <Empty {...empty} />;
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

function CommentList({ page, onPage }: { page: number; onPage: (p: number) => void }) {
  const list = useList(() => getMyComments(page, PAGE_SIZE));
  if (list.loading) return <Loading />;
  if (list.error || !list.data) return <ErrorState title="댓글을 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length) return <Empty icon={<MessageCircle size={24} />} title="아직 남긴 댓글이 없어요" action="/community" actionLabel="커뮤니티 둘러보기" />;
  return (
    <>
      <ul className="divide-y divide-divider rounded-lg border border-divider bg-surface">
        {list.data.items.map((c) => (
          <li key={c.id}>
            <Link href={`/community/${c.postId}#comments`} className="block px-4 py-3 hover:bg-gray-50">
              <p className="line-clamp-2 break-words">{c.content}</p>
              <p className="mt-1 text-caption text-fg-muted">
                <span className="line-clamp-1 inline">{c.postTitle}</span> · <RelativeTime iso={c.createdAt} />
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={onPage} />
    </>
  );
}

function GroupList({ role, page, onPage }: { role: "OWNER" | "MEMBER"; page: number; onPage: (p: number) => void }) {
  const list = useList(() => getMyGroups(page, PAGE_SIZE, role));
  if (list.loading) return <Loading />;
  if (list.error || !list.data) return <ErrorState title="모임을 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length)
    return role === "OWNER" ? (
      <Empty icon={<UserPlus size={24} />} title="아직 만든 모임이 없어요" action="/community/groups/new" actionLabel="모임 만들기" />
    ) : (
      <Empty icon={<Users size={24} />} title="참여 중인 모임이 없어요" action="/community/groups" actionLabel="모임 둘러보기" />
    );
  return (
    <>
      <ul className="divide-y divide-divider rounded-lg border border-divider bg-surface">
        {list.data.items.map((g) => (
          <li key={g.id}>
            <Link href={`/community/groups/${g.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 font-medium">{g.title}</p>
                <p className="text-caption text-fg-muted">
                  {g.memberCount}/{g.maxMembers}명 · {MY_GROUP_LABEL[g.myStatus]}
                </p>
              </div>
              <Badge tone={GROUP_STATUS_TONE[g.status]} dot>
                {GROUP_STATUS_LABEL[g.status]}
              </Badge>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={onPage} />
    </>
  );
}

function ChallengeList({ state, page, onPage }: { state: "ONGOING" | "ENDED"; page: number; onPage: (p: number) => void }) {
  const list = useList(() => getMyChallenges(page, PAGE_SIZE, state));
  if (list.loading) return <Loading />;
  if (list.error || !list.data) return <ErrorState title="챌린지를 불러오지 못했어요" onRetry={list.reload} />;
  if (!list.data.items.length)
    return state === "ENDED" ? (
      <Empty icon={<Trophy size={24} />} title="아직 기간이 끝난 챌린지가 없어요" action="/community/challenges" actionLabel="챌린지 둘러보기" />
    ) : (
      <Empty icon={<Flag size={24} />} title="참여 중인 챌린지가 없어요" action="/community/challenges" actionLabel="챌린지 둘러보기" />
    );
  return (
    <>
      <ul className="divide-y divide-divider rounded-lg border border-divider bg-surface">
        {list.data.items.map((c) => (
          <li key={c.id}>
            <Link href={`/community/challenges/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 font-medium">{c.title}</p>
                <div className="mt-1.5 flex items-center gap-2">
                  {/* 진행률은 서버가 계산한 값 */}
                  <div role="progressbar" aria-label={`${c.title} 진행률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.percent} className="h-1.5 w-32 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-point" style={{ width: `${c.percent}%` }} />
                  </div>
                  <span className="text-caption text-fg-muted">
                    {c.checkInCount}/{c.targetCount}회 · {c.percent}%
                  </span>
                </div>
              </div>
              {state === "ENDED" && c.checkInCount >= c.targetCount ? (
                <Badge tone="success" dot>
                  목표 달성
                </Badge>
              ) : (
                <Badge tone={PHASE_TONE[c.phase]} dot>
                  {PHASE_LABEL[c.phase]}
                </Badge>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <Pagination className="mt-6" page={list.data.page} totalPages={list.data.totalPages} onChange={onPage} />
    </>
  );
}
