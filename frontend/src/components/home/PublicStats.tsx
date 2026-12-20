"use client";

import { Clock3, Handshake, Sparkles, Users } from "lucide-react";
import { Skeleton } from "@/components/common";
import { formatMinutes, statisticsApi } from "@/lib/api/statistics";
import { useAsync } from "@/lib/useAsync";

/**
 * 메인 공개 통계 (STEP 11) — 서비스 전체 합계 4개 (GET /statistics/public/summary, 최대 10분 캐시)
 * 개인 정보는 없다. 불러오지 못하면 숫자를 지어내지 않고 이 영역을 숨긴다.
 */
export function PublicStats() {
  const res = useAsync(() => statisticsApi.publicSummary(), []);
  if (res.error) return null;
  const d = res.data;
  const items = d
    ? [
        { icon: <Users size={20} />, label: "함께하는 회원", value: `${d.members.toLocaleString()}명` },
        { icon: <Clock3 size={20} />, label: "나눈 시간", value: formatMinutes(d.exchangedMinutes) },
        { icon: <Handshake size={20} />, label: "완료된 재능 교환", value: `${d.completedTrades.toLocaleString()}건` },
        { icon: <Sparkles size={20} />, label: "지금 만날 수 있는 재능", value: `${d.activeTalents.toLocaleString()}개` },
      ]
    : [];
  return (
    <section aria-label="TIMEMATE 공개 통계" className="rounded-xl bg-navy px-5 py-5 text-white md:px-8">
      <ul className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
        {res.loading || !d
          ? Array.from({ length: 4 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-4 w-24 bg-white/15" />
                <Skeleton className="mt-2 h-7 w-20 bg-white/15" />
              </li>
            ))
          : items.map((x) => (
              <li key={x.label} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-point/15 text-point">{x.icon}</span>
                <div className="min-w-0">
                  <p className="text-caption text-white/70">{x.label}</p>
                  <p className="text-h3 font-bold">{x.value}</p>
                </div>
              </li>
            ))}
      </ul>
    </section>
  );
}
