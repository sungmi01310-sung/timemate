"use client";

import Link from "next/link";
import { Heart, MapPin, Monitor } from "lucide-react";
import { Avatar, Rating, Skeleton } from "@/components/common";
import { TalentImage, type TalentCardData, type TalentCardProvider } from "@/components/domain";
import { cx } from "@/lib/format";
import { TRADE_MODE_LABEL, categoryLabel } from "@/types";

/**
 * 재능 찾기·상세 전용 재능 카드 (테두리·그림자 없이 이미지·여백·타이포로 구분).
 * 다른 페이지가 쓰는 공용 TalentCard 는 그대로 두고, 이 두 페이지에서만 사용한다.
 * 카드 전체가 상세 링크이며 하트 버튼만 따로 동작한다.
 */
export function TalentTile({
  talent,
  provider,
  liked,
  onToggleLike,
  size = "md",
}: {
  talent: TalentCardData & { region?: string };
  provider: TalentCardProvider;
  liked?: boolean;
  /** 넘기지 않으면 관심(하트) 버튼을 표시하지 않는다 */
  onToggleLike?: (talentId: string) => void;
  /** sm: 상세 페이지 하단 '다른 재능'처럼 작은 목록 */
  size?: "md" | "sm";
}) {
  const ModeIcon = talent.mode === "offline" ? MapPin : Monitor;
  const coin = talent.requiredTimeCoin ?? talent.hours;

  return (
    <article className="group/tile relative flex h-full flex-col has-[a:focus-visible]:focus-ring rounded-md">
      <Link href={`/talents/${talent.id}`} aria-label={`${talent.title} 상세 보기`} className="absolute inset-0 z-1 rounded-md focus-visible:shadow-none" />

      <div className="relative overflow-hidden rounded-md">
        <TalentImage
          src={talent.imageUrl}
          category={talent.category} seed={talent.id}
          className="aspect-[4/3] w-full bg-pastel! transition-transform duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover/tile:scale-[1.04] motion-reduce:transition-none"
          iconClassName={size === "sm" ? "size-9" : "size-12"}
        />
        {/* 이미지가 밝아도 읽히도록 아래쪽만 살짝 어둡게 */}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-linear-to-t from-ink/35 to-transparent" />
        <span className="absolute bottom-3 left-3 rounded-sm bg-white px-2 py-1 text-caption font-bold text-point-strong">{coin} TC</span>
      </div>

      {onToggleLike && (
        <button
          type="button"
          aria-pressed={liked}
          aria-label={liked ? "관심 재능 해제" : "관심 재능 등록"}
          onClick={() => onToggleLike(talent.id)}
          className="absolute top-2.5 right-2.5 z-2 flex size-9 items-center justify-center rounded-full bg-ink/30 text-white backdrop-blur-sm transition-[background-color,transform] hover:bg-ink/50 active:scale-90"
        >
          <Heart size={18} className={cx("transition-colors", liked && "fill-white")} />
        </button>
      )}

      <div className={cx("flex flex-1 flex-col", size === "sm" ? "pt-3" : "pt-4")}>
        <p className="flex items-center gap-1.5 text-caption font-semibold text-fg-muted">
          <span className="text-point">{categoryLabel(talent.category)}</span>
          <span aria-hidden className="text-divider">|</span>
          <ModeIcon size={12} aria-hidden />
          {TRADE_MODE_LABEL[talent.mode]}
          {talent.mode !== "online" && talent.region && <span className="truncate font-normal">· {talent.region}</span>}
        </p>
        <h3
          className={cx(
            "mt-1.5 line-clamp-2 font-bold tracking-[-0.02em] text-fg transition-colors group-hover/tile:text-point-strong",
            size === "sm" ? "text-[16px] leading-snug" : "text-[18px] leading-[1.4]",
          )}
        >
          {talent.title}
        </h3>

        <div className="mt-3 flex items-center gap-2 text-body-sm text-fg-secondary">
          <Avatar name={provider.nickname} src={provider.avatarUrl} size={22} />
          <span className="truncate font-medium">{provider.nickname}</span>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-body-sm text-fg-muted">
          <Rating value={talent.rating} count={talent.reviewCount} />
          <span aria-hidden className="h-3 w-px bg-divider" />
          <span>
            {talent.hours}시간
            {talent.availableTimes[0] && ` · ${talent.availableTimes[0]}`}
          </span>
        </div>
      </div>
    </article>
  );
}

/** 로딩 중 TalentTile 자리표시자 (실제 카드와 같은 비율) */
export function TalentTileSkeleton() {
  return (
    <div aria-hidden className="flex flex-col">
      <Skeleton className="aspect-[4/3] w-full rounded-md" />
      <Skeleton className="mt-4 h-3.5 w-24" />
      <Skeleton className="mt-2.5 h-5 w-full" />
      <Skeleton className="mt-1.5 h-5 w-2/3" />
      <div className="mt-3 flex items-center gap-2">
        <Skeleton circle className="size-[22px]" />
        <Skeleton className="h-3.5 w-20" />
      </div>
      <Skeleton className="mt-3 h-3.5 w-1/2" />
    </div>
  );
}
