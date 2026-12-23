"use client";

import Link from "next/link";
import { CalendarDays, Clock, Info, MapPin, MessageCircle, Monitor, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar, Button } from "@/components/common";
import { TRADE_MODE_LABEL } from "@/types";
import type { TalentDetailResponse } from "@/lib/api/talents";
import { useAuthStore } from "@/store/authStore";
import { useWallet } from "@/store/walletStore";
import { openDaysLabel } from "./DetailSchedule";

/**
 * 신청 버튼 상태 (예약 패널·모바일 하단 바 공통)
 * 실제 신청은 /talents/:id/apply 에서 서버 API 로 처리한다. 여기서는 이동만 한다.
 * 본인 여부는 서버가 준 isOwner 를 따른다.
 */
function ApplyButton({ talent, size = "lg" }: { talent: TalentDetailResponse; size?: "md" | "lg" }) {
  if (talent.isOwner) {
    return (
      <Button href={talent.status === "ACTIVE" ? `/talents/${talent.id}/edit` : "/my/talents"} variant="outline" size={size} fullWidth>
        {talent.status === "ACTIVE" ? "재능 수정" : "내 재능 관리"}
      </Button>
    );
  }
  return (
    <Button href={`/talents/${talent.id}/apply`} variant="accent" size={size} fullWidth>
      재능 신청하기
    </Button>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className="inline-flex shrink-0 items-center gap-2 text-fg-muted">
        {icon}
        {label}
      </dt>
      <dd className="text-right font-semibold text-fg">{children}</dd>
    </div>
  );
}

/** PC 오른쪽 예약 패널 (sticky) — 테두리·그림자 없이 옅은 회색 면으로 구분 */
export function ApplyCard({ talent }: { talent: TalentDetailResponse }) {
  const user = useAuthStore((s) => s.user);
  const wallet = useWallet(user?.id);
  const short = wallet.ready ? Math.max(0, talent.requiredTimeCoin - wallet.available) : 0;
  const ModeIcon = talent.mode === "offline" ? MapPin : Monitor;
  const days = openDaysLabel(talent.schedule, talent.hours);

  return (
    <aside aria-label="재능 신청" className="flex flex-col rounded-lg bg-gray-100 p-7">
      <p className="text-body-sm font-semibold text-fg-muted">1회 {talent.hours}시간 진행</p>
      <p className="mt-1.5 flex items-baseline gap-1.5">
        <span className="text-[40px] leading-none font-bold tracking-[-0.04em] text-point">{talent.requiredTimeCoin}</span>
        <span className="text-[18px] font-bold text-fg">Time Coin</span>
      </p>
      <p className="mt-1.5 text-caption text-fg-muted">1시간 = 1 Time Coin</p>

      <dl className="mt-6 divide-y divide-divider border-y border-divider text-body-sm">
        <Row icon={<Clock size={15} aria-hidden />} label="소요 시간">
          {talent.hours}시간
        </Row>
        <Row icon={<CalendarDays size={15} aria-hidden />} label="제공 가능 요일">
          {days ?? "협의"}
          {talent.availableTimes.length > 0 && <span className="block text-caption font-normal text-fg-muted">{talent.availableTimes.join(", ")}</span>}
        </Row>
        <Row icon={<ModeIcon size={15} aria-hidden />} label="거래 방식">
          {TRADE_MODE_LABEL[talent.mode]}
          {talent.mode !== "online" && talent.region && <span className="block text-caption font-normal text-fg-muted">{talent.region}</span>}
        </Row>
        {user && !talent.isOwner && (
          <Row icon={<Wallet size={15} aria-hidden />} label="내 사용 가능 코인">
            <span className={short > 0 ? "text-error" : undefined}>{wallet.ready ? `${wallet.available} TC` : wallet.error ? "불러오지 못함" : "…"}</span>
          </Row>
        )}
      </dl>

      <div className="mt-6 flex flex-col gap-2.5">
        <ApplyButton talent={talent} />
        {talent.isOwner ? (
          <p className="text-center text-caption text-fg-muted">내가 등록한 재능이에요.</p>
        ) : user ? (
          <p className="flex items-start gap-1.5 text-caption text-fg-muted">
            <Info size={13} className="mt-0.5 shrink-0" aria-hidden />
            {short > 0
              ? `지금은 ${short} TC 가 부족해요. 신청은 할 수 있지만, 제공자가 수락한 뒤 거래를 확정할 때 코인이 충분해야 해요.`
              : "신청은 무료예요. 제공자가 수락한 뒤 내가 거래를 확정하면 그때 코인이 잠기고, 거래가 끝나면 정산돼요."}
          </p>
        ) : (
          <p className="text-center text-caption text-fg-muted">
            신청하려면{" "}
            <Link href={`/login?next=/talents/${talent.id}/apply`} className="font-semibold text-fg underline underline-offset-2">
              로그인
            </Link>
            이 필요해요.
          </p>
        )}
      </div>

      {/* 채팅은 거래(신청)마다 열리는 구조라 신청 전 문의 채팅은 없다 — 버튼 대신 안내만 */}
      {!talent.isOwner && (
        <p className="mt-5 flex items-start gap-2 border-t border-divider pt-5 text-caption text-fg-secondary">
          <MessageCircle size={15} className="mt-px shrink-0 text-point" aria-hidden />
          <span>
            <strong className="font-semibold text-fg">채팅 문의</strong> · 신청이 수락되면 제공자와 1:1 채팅방이 열려 일정과 준비물을 맞출 수 있어요.
          </span>
        </p>
      )}

      <div className="mt-5 flex items-center gap-3 border-t border-divider pt-5">
        <Avatar name={talent.provider.nickname} src={talent.provider.avatarUrl} size={40} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{talent.provider.nickname}</p>
          <p className="text-caption text-fg-muted">받은 신청 {talent.bookingCount}건</p>
        </div>
      </div>
    </aside>
  );
}

/** 모바일·태블릿 하단 고정 신청 바 (하단 탭 바로 위). 본문은 페이지 아래 여백으로 가려지지 않게 한다 */
export function MobileApplyBar({ talent }: { talent: TalentDetailResponse }) {
  return (
    <div className="fixed inset-x-0 bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] z-40 border-t border-divider bg-white/95 backdrop-blur-md lg:hidden">
      <div className="page-container flex items-center gap-4 py-3">
        <div className="shrink-0">
          <p className="text-caption text-fg-muted">{talent.hours}시간 진행</p>
          <p className="text-[18px] leading-tight font-bold text-point">
            {talent.requiredTimeCoin} <span className="text-body-sm text-fg">Time Coin</span>
          </p>
        </div>
        <div className="min-w-0 flex-1">
          <ApplyButton talent={talent} size="md" />
        </div>
      </div>
    </div>
  );
}
