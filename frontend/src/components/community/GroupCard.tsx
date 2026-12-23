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

  const ratio = Math.min(100, Math.round((g.memberCount / Math.max(1, g.maxMembers)) * 100));
  return (
    <Link href={`/community/groups/${g.id}`} className="group flex h-full flex-col gap-4 rounded-2xl">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-pastel!">
        <TalentImage src={g.imageUrl ?? undefined} category={g.category} seed={g.id} className="size-full bg-pastel! transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
        <span className="absolute top-3 left-3">
          <Badge tone={tone} dot>
            {statusLabel}
          </Badge>
        </span>
        <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-caption font-semibold text-fg backdrop-blur-sm">
          {g.meetingType === "ONLINE" ? <Monitor size={13} aria-hidden /> : <MapPin size={13} aria-hidden />}
          {MEETING_LABEL[g.meetingType]}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2">
        <p className="text-caption font-bold text-point-strong">{categoryLabel(g.category)}</p>
        <h3 className="line-clamp-2 text-[1.125rem] leading-snug font-bold tracking-tight wrap-break-word group-hover:text-point-strong">{g.title}</h3>
        <p className="line-clamp-2 text-body-sm text-fg-secondary">{g.summary}</p>
        <div className="mt-auto flex flex-col gap-1.5 pt-2 text-caption text-fg-muted">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <Users size={14} aria-hidden />
              <span>
                <strong className="text-fg">{g.memberCount}</strong>/{g.maxMembers}명 · {g.joinPolicy === "INSTANT" ? "바로 참여" : "승인제"}
              </span>
            </span>
            <span>모집 {md(g.recruitUntil)}까지</span>
          </div>
          <span className="h-1 overflow-hidden rounded-full bg-gray-100" aria-hidden>
            <span className={full ? "block h-full bg-gray-400" : "block h-full bg-point"} style={{ width: `${ratio}%` }} />
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays size={14} aria-hidden />
            {md(g.startDate)} ~ {md(g.endDate)}
            {g.location && ` · ${g.location}`}
          </span>
        </div>
      </div>
    </Link>
  );
}
