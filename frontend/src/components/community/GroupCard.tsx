"use client";

import Link from "next/link";
import { CalendarDays, MapPin, Monitor, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { GROUP_STATUS_LABEL, MEETING_LABEL, type GroupStatus, type GroupSummary } from "@/lib/community/groups";
import { categoryLabel } from "@/types";

export const GROUP_STATUS_TONE: Record<GroupStatus, BadgeTone> = {
  RECRUITING: "success",
  CLOSED: "neutral",
  IN_PROGRESS: "info",
  COMPLETED: "neutral",
  CANCELLED: "error",
};

const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;

/** 모임 카드 — 모집 상태·인원·일정 */
export function GroupCard({ g, compact }: { g: GroupSummary; compact?: boolean }) {
  const full = g.memberCount >= g.maxMembers;
  const statusLabel = g.status === "RECRUITING" && full ? "정원 마감" : GROUP_STATUS_LABEL[g.status];
  const tone = g.status === "RECRUITING" && full ? "warning" : GROUP_STATUS_TONE[g.status];

  if (compact) {
    return (
      <Link href={`/community/groups/${g.id}`} className="group flex flex-col gap-0.5">
        <span className="line-clamp-1 text-body-sm font-medium group-hover:underline">{g.title}</span>
        <span className="text-caption text-fg-muted">
          {g.memberCount}/{g.maxMembers}명 · {md(g.recruitUntil)} 마감
        </span>
      </Link>
    );
  }

  return (
    <Link href={`/community/groups/${g.id}`} className="group flex h-full flex-col overflow-hidden rounded-lg border border-divider bg-surface transition-shadow hover:shadow-sm">
      <div className="relative aspect-[16/9] bg-gray-100">
        <TalentImage src={g.imageUrl ?? undefined} category={g.category} className="size-full" />
        <span className="absolute top-2 left-2">
          <Badge tone={tone} dot>
            {statusLabel}
          </Badge>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="text-caption font-semibold text-fg-muted">{categoryLabel(g.category)}</p>
        <h3 className="line-clamp-2 text-h4 break-words group-hover:underline">{g.title}</h3>
        <p className="line-clamp-2 text-body-sm text-fg-secondary">{g.summary}</p>
        <ul className="mt-auto flex flex-col gap-1 pt-2 text-caption text-fg-muted">
          <li className="inline-flex items-center gap-1.5">
            <Users size={14} aria-hidden />
            <span>
              <strong className="text-fg">{g.memberCount}</strong>/{g.maxMembers}명 · {g.joinPolicy === "INSTANT" ? "바로 참여" : "승인제"}
            </span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <CalendarDays size={14} aria-hidden />
            {md(g.startDate)} ~ {md(g.endDate)} · 모집 {md(g.recruitUntil)}까지
          </li>
          <li className="inline-flex items-center gap-1.5">
            {g.meetingType === "ONLINE" ? <Monitor size={14} aria-hidden /> : <MapPin size={14} aria-hidden />}
            {MEETING_LABEL[g.meetingType]}
            {g.location && ` · ${g.location}`}
          </li>
        </ul>
      </div>
    </Link>
  );
}
