"use client";

import Link from "next/link";
import { CalendarDays, Flag, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { PHASE_LABEL, type ChallengePhase, type ChallengeSummary } from "@/lib/community/challenges";
import { categoryLabel } from "@/types";

export const PHASE_TONE: Record<ChallengePhase, BadgeTone> = { UPCOMING: "info", ONGOING: "success", ENDED: "neutral" };
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;

export function ChallengeCard({ c, compact }: { c: ChallengeSummary; compact?: boolean }) {
  if (compact) {
    return (
      <Link href={`/community/challenges/${c.id}`} className="group flex flex-col gap-0.5">
        <span className="line-clamp-1 text-body-sm font-medium group-hover:underline">{c.title}</span>
        <span className="text-caption text-fg-muted">
          {PHASE_LABEL[c.phase]} · {c.participantCount}명 참여
        </span>
      </Link>
    );
  }
  return (
    <Link href={`/community/challenges/${c.id}`} className="group flex h-full flex-col gap-4 rounded-2xl">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-pastel!">
        <TalentImage src={c.imageUrl ?? undefined} category={c.category} seed={c.id} className="size-full bg-pastel! transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
        <span className="absolute top-3 left-3 flex gap-1">
          <Badge tone={PHASE_TONE[c.phase]} dot>
            {PHASE_LABEL[c.phase]}
          </Badge>
          {c.isSample && <Badge>예시</Badge>}
        </span>
        <span className="absolute right-3 bottom-3 rounded-full bg-point px-2.5 py-1 text-caption font-bold text-white">목표 {c.targetCount}회</span>
      </div>
      <div className="flex flex-1 flex-col gap-2">
        <p className="text-caption font-bold text-point-strong">{categoryLabel(c.category)}</p>
        <h3 className="line-clamp-2 text-[1.125rem] leading-snug font-bold tracking-tight wrap-break-word group-hover:text-point-strong">{c.title}</h3>
        <p className="inline-flex items-start gap-1.5 text-body-sm text-fg-secondary">
          <Flag size={14} aria-hidden className="mt-1 shrink-0 text-point" />
          <span className="line-clamp-2">{c.goal}</span>
        </p>
        <ul className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-2 text-caption text-fg-muted">
          <li className="inline-flex items-center gap-1.5">
            <CalendarDays size={14} aria-hidden />
            {md(c.startDate)} ~ {md(c.endDate)}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Users size={14} aria-hidden />
            {c.participantCount}명 참여 중
          </li>
        </ul>
      </div>
    </Link>
  );
}
