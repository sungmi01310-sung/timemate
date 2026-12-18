"use client";

import Link from "next/link";
import { Flag, Flame, Hash, PenLine, Users } from "lucide-react";
import { Button, Skeleton } from "@/components/common";
import { getPopular } from "@/lib/api/community";
import { getChallenges } from "@/lib/community/challenges";
import { getGroups } from "@/lib/community/groups";
import { ChallengeCard } from "./ChallengeCard";
import { GroupCard } from "./GroupCard";
import { useAsync } from "@/lib/useAsync";
import { useWriteHref } from "./useWriteHref";

const box = "rounded-lg border border-divider bg-surface p-5";

/**
 * 커뮤니티 우측 영역 — 인기 글 TOP5 · 인기 태그 (+ 9-3/9-4 에서 모집 중 스터디 · 추천 챌린지)
 * 실제 데이터가 있는 블록만 보여준다. 가짜 데이터로 채우지 않고, 불러오기 실패 시 블록을 숨긴다.
 */
export function CommunityAside({ extra }: { extra?: React.ReactNode }) {
  const writeHref = useWriteHref();
  const popular = useAsync(getPopular, []);
  // 정원이 찬 모임은 "모집 중" 영역에서 뺀다 (서버의 recruiting 값 기준)
  const groups = useAsync(() => getGroups({ status: "recruiting", pageSize: 9 }).then((p) => p.items.filter((g) => g.recruiting).slice(0, 3)), []);
  const challenges = useAsync(() => getChallenges({ status: "active", sort: "popular", pageSize: 3 }), []);

  return (
    <aside aria-label="인기·추천" className="flex flex-col gap-4 md:sticky md:top-[calc(var(--header-h)+24px)]">
      <section className={box}>
        <h2 className="text-h4">나의 경험을 나눠 주세요</h2>
        <p className="mt-1 text-body-sm text-fg-muted">배운 것, 궁금한 것, 교환 후기 모두 환영해요.</p>
        <Button href={writeHref} fullWidth size="sm" className="mt-3" leftIcon={<PenLine size={16} />}>
          글쓰기
        </Button>
      </section>

      {popular.loading ? (
        <Skeleton className="h-56 rounded-lg" />
      ) : (
        !!popular.data?.posts.length && (
          <section className={box} aria-labelledby="popular-title">
            <h2 id="popular-title" className="mb-3 inline-flex items-center gap-1.5 text-h4">
              <Flame size={18} className="text-error" aria-hidden />
              이번 주 인기 글
            </h2>
            <ol className="flex flex-col gap-2.5">
              {popular.data.posts.map((p, i) => (
                <li key={p.id} className="flex gap-2.5">
                  <span className="w-4 shrink-0 text-right font-bold text-fg-muted tabular-nums">{i + 1}</span>
                  <Link href={`/community/${p.id}`} className="min-w-0 flex-1 group">
                    <span className="line-clamp-2 text-body-sm font-medium break-words group-hover:underline">{p.title}</span>
                    <span className="text-caption text-fg-muted">
                      좋아요 {p.likeCount} · 댓글 {p.commentCount}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )
      )}

      {!!popular.data?.tags.length && (
        <section className={box} aria-labelledby="tags-title">
          <h2 id="tags-title" className="mb-3 inline-flex items-center gap-1.5 text-h4">
            <Hash size={18} aria-hidden />
            인기 태그
          </h2>
          <ul className="flex flex-wrap gap-1.5">
            {popular.data.tags.map((t) => (
              <li key={t.name}>
                <Link href={`/community?tag=${encodeURIComponent(t.name)}`} className="inline-block rounded-full bg-gray-100 px-2.5 py-1 text-body-sm text-fg-secondary hover:bg-gray-200 hover:text-fg">
                  #{t.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!!groups.data?.length && (
        <section className={box} aria-labelledby="groups-title">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="groups-title" className="inline-flex items-center gap-1.5 text-h4">
              <Users size={18} aria-hidden />
              모집 중인 스터디
            </h2>
            <Link href="/community/groups" className="text-caption font-semibold text-fg-muted hover:text-fg">
              더 보기
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {groups.data.map((g) => (
              <li key={g.id}>
                <GroupCard g={g} compact />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 추천 챌린지 — 참여 가능한 챌린지 중 참여자 많은 순 (데이터가 없으면 영역 숨김) */}
      {!!challenges.data?.items.length && (
        <section className={box} aria-labelledby="challenges-title">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="challenges-title" className="inline-flex items-center gap-1.5 text-h4">
              <Flag size={18} aria-hidden />
              추천 챌린지
            </h2>
            <Link href="/community/challenges" className="text-caption font-semibold text-fg-muted hover:text-fg">
              더 보기
            </Link>
          </div>
          <ul className="flex flex-col gap-3">
            {challenges.data.items.map((c) => (
              <li key={c.id}>
                <ChallengeCard c={c} compact />
              </li>
            ))}
          </ul>
        </section>
      )}

      {extra}
    </aside>
  );
}
