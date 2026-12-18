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
    <Link href={`/community/challenges/${c.id}`} className="group flex h-full flex-col overflow-hidden rounded-lg border border-divider bg-surface transition-shadow hover:shadow-sm">
      <div className="relative aspect-[16/9] bg-gray-100">
        <TalentImage src={c.imageUrl ?? undefined} category={c.category} className="size-full" />
        <span className="absolute top-2 left-2 flex gap-1">
          <Badge tone={PHASE_TONE[c.phase]} dot>
            {PHASE_LABEL[c.phase]}
          </Badge>
          {c.isSample && <Badge>예시</Badge>}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="text-caption font-semibold text-fg-muted">{categoryLabel(c.category)}</p>
        <h3 className="line-clamp-2 text-h4 break-words group-hover:underline">{c.title}</h3>
        <ul className="mt-auto flex flex-col gap-1 pt-2 text-caption text-fg-muted">
          <li className="inline-flex items-center gap-1.5">
            <Flag size={14} aria-hidden />
            <span className="line-clamp-1">{c.goal}</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <CalendarDays size={14} aria-hidden />
            {md(c.startDate)} ~ {md(c.endDate)} · 목표 {c.targetCount}회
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
