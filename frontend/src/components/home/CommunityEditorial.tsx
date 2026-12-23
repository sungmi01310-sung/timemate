"use client";

import Link from "next/link";
import { ArrowUpRight, Heart, MessageCircle } from "lucide-react";
import { ErrorState, Reveal, RelativeTime, Skeleton } from "@/components/common";
import { getPosts } from "@/lib/api/community";
import { assetUrl } from "@/lib/api/client";
import { postCategoryLabel, type PostSummary } from "@/lib/community/types";
import { useAsync } from "@/lib/useAsync";
import { LineReveal } from "./motion";

const LATEST = { q: "", category: null, tag: null, period: "all", sort: "latest", page: 1 } as const;

/**
 * SECTION 06. Community — 에디토리얼 레이아웃
 * 왼쪽: 회원이 올린 실제 사진(최근 글 중 사진이 있는 글). 없으면 사진을 지어내지 않고 브랜드 그래픽을 보여 준다.
 * 오른쪽: 최근 글 목록(실제 API) + 스터디 모임 · 성장 챌린지 이동.
 */
export function CommunityEditorial() {
  const res = useAsync(() => getPosts({ ...LATEST }, 6), []);
  const posts = res.data?.items ?? [];
  const cover = posts.find((p) => p.thumbnailUrl);
  const list = posts.filter((p) => p !== cover).slice(0, 4);

  return (
    <section aria-labelledby="community-title" className="bg-gray-100 py-24 md:py-36">
      <div className="page-container">
        <div className="mb-12 flex flex-col gap-6 md:mb-16 md:flex-row md:items-end md:justify-between">
          <LineReveal id="community-title" className="text-section" lines={["함께 배우는 사람들의", "이야기"]} />
          <p className="max-w-sm text-body-lg text-fg-secondary md:text-right">재능 교환 후기부터 질문, 스터디 모집까지. 메이트들이 나누는 지금의 이야기예요.</p>
        </div>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:gap-16">
          {/* 대표 이미지 */}
          <Reveal>
            {res.loading ? (
              <Skeleton className="aspect-[4/5] w-full rounded-3xl md:aspect-[5/4] lg:aspect-[4/5]" />
            ) : cover ? (
              <Link href={`/community/${cover.id}`} className="group relative block aspect-[4/5] overflow-hidden rounded-3xl bg-secondary md:aspect-[5/4] lg:aspect-[4/5]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assetUrl(cover.thumbnailUrl!)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.05]" />
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-[linear-gradient(to_top,rgb(14_18_28/0.8),transparent)]" />
                <span className="absolute inset-x-0 bottom-0 p-6 text-white md:p-8">
                  <span className="text-body-sm font-semibold text-white/75">{postCategoryLabel(cover.category)}</span>
                  <span className="mt-2 line-clamp-2 block text-[24px] leading-snug font-bold tracking-[-0.03em] md:text-[30px]">{cover.title}</span>
                  <span className="mt-3 block text-body-sm text-white/75">{cover.author.nickname}</span>
                </span>
              </Link>
            ) : (
              <CommunityGraphic />
            )}
          </Reveal>

          {/* 최근 글 + 이동 */}
          <div className="flex flex-col">
            {res.error ? (
              <div className="rounded-2xl bg-surface">
                <ErrorState title="커뮤니티 글을 불러오지 못했어요" onRetry={res.reload} />
              </div>
            ) : (
              <ul className="border-t border-fg" aria-busy={res.loading || undefined}>
                {res.loading
                  ? Array.from({ length: 4 }, (_, i) => (
                      <li key={i} className="border-b border-border py-6">
                        <Skeleton className="h-4 w-16" />
                        <Skeleton className="mt-3 h-6 w-4/5" />
                      </li>
                    ))
                  : list.map((p, i) => <PostRow key={p.id} post={p} index={i} />)}
                {!res.loading && !posts.length && <li className="border-b border-border py-10 text-body-md text-fg-muted">아직 올라온 글이 없어요. 첫 이야기를 남겨 보세요.</li>}
              </ul>
            )}

            <div className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:mt-auto lg:pt-12">
              <BigLink href="/community/groups" label="스터디 모임 찾기" desc="같은 관심사의 메이트와 함께" />
              <BigLink href="/community/challenges" label="성장 챌린지 참여" desc="매일 조금씩, 인증으로 꾸준하게" />
            </div>
            <Link href="/community" className="mt-6 self-start rounded-sm text-body-sm font-semibold text-fg underline-offset-4 hover:underline">
              커뮤니티 전체 보기
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function PostRow({ post: p, index }: { post: PostSummary; index: number }) {
  return (
    <li className="border-b border-border">
      <Link href={`/community/${p.id}`} className="group grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 py-6">
        <span className="pt-0.5 text-body-sm font-semibold text-fg-muted tabular-nums">{String(index + 1).padStart(2, "0")}</span>
        <span className="min-w-0">
          <span className="text-caption font-semibold text-point-strong">{postCategoryLabel(p.category)}</span>
          <span className="mt-1.5 block truncate text-[19px] font-bold tracking-[-0.02em] transition-colors group-hover:text-point md:text-[21px]">{p.title}</span>
          <span className="mt-2 flex items-center gap-3 text-caption text-fg-muted">
            <span className="truncate">{p.author.nickname}</span>
            <RelativeTime iso={p.createdAt} className="shrink-0" />
            <span className="inline-flex items-center gap-1" aria-label={`좋아요 ${p.likeCount}개`}>
              <Heart size={13} aria-hidden />
              {p.likeCount}
            </span>
            <span className="inline-flex items-center gap-1" aria-label={`댓글 ${p.commentCount}개`}>
              <MessageCircle size={13} aria-hidden />
              {p.commentCount}
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

function BigLink({ href, label, desc }: { href: string; label: string; desc: string }) {
  return (
    <Link href={href} className="group flex items-center justify-between gap-4 rounded-2xl bg-surface p-6 transition-colors duration-300 hover:bg-navy hover:text-white">
      <span>
        <span className="block text-[19px] font-bold tracking-[-0.02em]">{label}</span>
        <span className="mt-1 block text-body-sm text-fg-muted transition-colors group-hover:text-white/70">{desc}</span>
      </span>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-fg transition-[background-color,color,transform] duration-300 group-hover:rotate-45 group-hover:bg-point group-hover:text-white">
        <ArrowUpRight size={18} aria-hidden />
      </span>
    </Link>
  );
}

/** 사진이 없을 때 보여 주는 브랜드 그래픽 (가상의 사람·글을 만들지 않는다) */
function CommunityGraphic() {
  return (
    <div aria-hidden className="relative aspect-[4/5] overflow-hidden rounded-3xl bg-[linear-gradient(150deg,#e9f0ff,#dff1fd)] md:aspect-[5/4] lg:aspect-[4/5]">
      <span className="absolute top-[12%] left-[10%] aspect-square w-[52%] rounded-full bg-[radial-gradient(circle_at_32%_28%,#fff,#9fd2f8_40%,#3867ed_90%)] opacity-90 shadow-[0_40px_80px_-30px_rgb(56_103_237/0.6)]" />
      <span className="absolute right-[8%] bottom-[12%] aspect-square w-[40%] rounded-full bg-[radial-gradient(circle_at_32%_28%,#fff,#c9e8fc_40%,#60b8f2_90%)] opacity-90" />
      <span className="absolute top-[46%] left-[44%] aspect-square w-[20%] rounded-full bg-white/60 backdrop-blur" />
    </div>
  );
}
