"use client";

import Link from "next/link";
import { useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock, Crown, FileX2, MapPin, Monitor, Target, Users } from "lucide-react";
import { Avatar, Badge, Button, ConfirmModal, EmptyState, ErrorState, LoadingRegion, Modal, RelativeTime, Skeleton, Textarea } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { ApiError } from "@/lib/api/client";
import {
  approveMember,
  closeGroup,
  completeGroup,
  getGroup,
  GROUP_STATUS_LABEL,
  JOIN_POLICY_LABEL,
  joinGroup,
  leaveGroup,
  MEETING_LABEL,
  rejectMember,
  type GroupDetail,
} from "@/lib/community/groups";
import { useAsync } from "@/lib/useAsync";
import { useCommunityEvents } from "@/lib/community/socket";
import { categoryLabel } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { GROUP_STATUS_TONE } from "./GroupCard";

const errMsg = (e: unknown) => (e instanceof ApiError && e.status !== 0 ? e.message : "요청을 처리하지 못했어요. 다시 시도해 주세요.");
const fmt = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;

/** 모임 상세 — 참여 신청·취소·나가기 / 모임장: 수락·거절·마감·종료 (권한은 서버가 다시 확인) */
export function GroupDetailPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const id = Number(groupId);
  const group = useAsync(() => getGroup(id), [id]);
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const [busy, setBusy] = useState<string | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<null | "leave" | "close" | "complete">(null);
  // 신청·수락·거절·마감 등이 다른 곳에서 일어나면 서버가 관련 회원에게만 신호를 보낸다 → REST 로 다시 읽음
  useCommunityEvents({ "group:updated": (e) => e.groupId === id && !busy && group.reload() });

  /** 요청 → 성공하면 서버 상태를 다시 읽는다 (실패하면 화면을 바꾸지 않음) */
  const act = async (key: string, fn: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(key);
    try {
      const res = await fn();
      toast.success(res.message);
      group.reload();
      return true;
    } catch (e) {
      toast.error(errMsg(e));
      group.reload(); // 다른 사람이 먼저 신청해 정원이 찬 경우 등 최신 상태로
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (group.loading && !group.data) {
    return (
      <div className="page-container max-w-4xl">
        <LoadingRegion label="모임을 불러오는 중">
          <Skeleton className="mb-4 aspect-[21/9] rounded-lg" />
          <Skeleton className="h-64 rounded-lg" />
        </LoadingRegion>
      </div>
    );
  }
  if (!group.data) {
    const notFound = group.error instanceof ApiError && group.error.status === 404;
    return (
      <div className="page-container max-w-4xl">
        <div className="rounded-lg border border-divider bg-surface">
          {notFound ? (
            <EmptyState icon={<FileX2 size={24} />} title="모임을 찾을 수 없어요" action={<Button href="/community/groups">모임 목록</Button>} />
          ) : (
            <ErrorState title="모임을 불러오지 못했어요" onRetry={group.reload} />
          )}
        </div>
      </div>
    );
  }

  const g: GroupDetail = group.data;
  const full = g.memberCount >= g.maxMembers;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
    <div className="page-container max-w-6xl pt-8 md:pt-10">
      <Link href="/community/groups" className="mb-5 inline-flex items-center gap-1 text-body-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden />
        모임 목록
      </Link>

      <div className="mb-8 aspect-[21/9] overflow-hidden rounded-2xl bg-pastel! md:mb-10">
        <TalentImage src={g.imageUrl ?? undefined} category={g.category} seed={g.id} className="size-full bg-pastel!" />
      </div>

      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
        <article className="min-w-0">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge tone={g.status === "RECRUITING" && full ? "warning" : GROUP_STATUS_TONE[g.status]} dot>
                {g.status === "RECRUITING" && full ? "정원 마감" : GROUP_STATUS_LABEL[g.status]}
              </Badge>
              <span className="text-caption font-bold text-point-strong">{categoryLabel(g.category)}</span>
            </div>
            <h1 className="mt-1 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-[1.2] font-bold tracking-tight wrap-break-word">{g.title}</h1>
            <p className="mt-3 text-body-md text-fg-secondary">{g.summary}</p>

            <dl className="mt-8 grid gap-4 rounded-2xl bg-sky-tint p-5 text-body-sm sm:grid-cols-2">
              <Info icon={<CalendarDays size={16} />} label="기간" value={`${fmt(g.startDate)} ~ ${fmt(g.endDate)}`} />
              <Info icon={<Clock size={16} />} label="일정" value={g.schedule} />
              <Info icon={g.meetingType === "ONLINE" ? <Monitor size={16} /> : <MapPin size={16} />} label="방식" value={`${MEETING_LABEL[g.meetingType]}${g.location ? ` · ${g.location}` : ""}`} />
              <Info icon={<Users size={16} />} label="모집" value={`${g.memberCount}/${g.maxMembers}명 · ${fmt(g.recruitUntil)} 마감 · ${JOIN_POLICY_LABEL[g.joinPolicy]}`} />
            </dl>

            <section className="mt-10">
              <h2 className="mb-3 inline-flex items-center gap-1.5 text-[1.25rem] font-bold tracking-tight">
                <Target size={18} aria-hidden className="text-point" />
                목표
              </h2>
              <p className="break-words whitespace-pre-wrap">{g.goal}</p>
            </section>
            <section className="mt-10 border-t border-divider pt-10">
              <h2 className="mb-3 text-[1.25rem] font-bold tracking-tight">모임 소개</h2>
              <p className="leading-relaxed break-words whitespace-pre-wrap">{g.description}</p>
            </section>
            {g.target && (
              <section className="mt-10">
                <h2 className="mb-3 text-[1.25rem] font-bold tracking-tight">이런 분께 추천해요</h2>
                <p className="break-words whitespace-pre-wrap">{g.target}</p>
              </section>
            )}
          </div>
        </article>

        <aside className="flex flex-col gap-4 md:sticky md:top-[calc(var(--header-h)+24px)] md:self-start">
          {/* ── 참여 영역 ── */}
          <section className="rounded-2xl border border-point/20 bg-surface p-5 shadow-[0_8px_30px_rgb(56_103_237/0.10)]" aria-label="참여">
            <p className="mb-1 text-caption font-semibold text-fg-muted">모집 현황</p>
            <p className="mb-2 text-[1.5rem] leading-none font-bold tracking-tight">
              {g.memberCount}
              <span className="text-body-md font-semibold text-fg-muted"> / {g.maxMembers}명</span>
            </p>
            <span className="mb-4 block h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden>
              <span className={full ? "block h-full bg-gray-400" : "block h-full bg-point"} style={{ width: `${Math.min(100, Math.round((g.memberCount / Math.max(1, g.maxMembers)) * 100))}%` }} />
            </span>
            <ActionArea
              g={g}
              loggedIn={loggedIn}
              busy={busy}
              onApply={() => (g.joinPolicy === "APPROVAL" ? setApplyOpen(true) : void act("join", () => joinGroup(g.id)))}
              onLeave={() => (g.myStatus === "APPROVED" ? setConfirm("leave") : void act("leave", () => leaveGroup(g.id)))}
              onClose={() => setConfirm("close")}
              onComplete={() => setConfirm("complete")}
            />
          </section>

          {/* ── 모임장: 신청자 관리 ── */}
          {g.isOwner && g.applicants.length > 0 && (
            <section className="rounded-2xl bg-gray-50 p-5" aria-labelledby="applicants-title">
              <h2 id="applicants-title" className="mb-3 text-h4">
                승인 대기 {g.applicants.length}명
              </h2>
              <ul className="flex flex-col gap-3">
                {g.applicants.map((a) => (
                  <li key={a.id} className="flex flex-col gap-2 border-b border-divider pb-3 last:border-0 last:pb-0">
                    <div className="flex items-center gap-2">
                      <Avatar name={a.nickname} src={a.profileImageUrl ?? undefined} size={28} />
                      <strong className="min-w-0 flex-1 truncate text-body-sm">{a.nickname}</strong>
                      <RelativeTime iso={a.appliedAt} className="text-caption text-fg-muted" />
                    </div>
                    {a.message && <p className="rounded-sm bg-surface px-2.5 py-1.5 text-body-sm break-words">{a.message}</p>}
                    <div className="flex gap-1.5">
                      <Button size="sm" fullWidth loading={busy === `ok${a.id}`} disabled={!!busy || full} onClick={() => void act(`ok${a.id}`, () => approveMember(g.id, a.id))}>
                        수락
                      </Button>
                      <Button size="sm" variant="secondary" fullWidth loading={busy === `no${a.id}`} disabled={!!busy} onClick={() => void act(`no${a.id}`, () => rejectMember(g.id, a.id))}>
                        거절
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {full && <p className="mt-2 text-caption text-warning">정원이 가득 차서 더 수락할 수 없어요.</p>}
            </section>
          )}

          {/* ── 멤버 ── */}
          <section className="rounded-2xl bg-gray-50 p-5" aria-labelledby="members-title">
            <h2 id="members-title" className="mb-3 text-h4">
              참여 멤버 {g.memberCount}명
            </h2>
            <ul className="flex flex-col gap-2">
              {g.members.map((m) => (
                <li key={m.id} className="flex items-center gap-2">
                  <Avatar name={m.nickname} src={m.profileImageUrl ?? undefined} size={28} />
                  <span className="min-w-0 flex-1 truncate text-body-sm">{m.nickname}</span>
                  {m.role === "OWNER" && (
                    <span className="inline-flex items-center gap-0.5 text-caption font-semibold text-fg-muted">
                      <Crown size={12} aria-hidden />
                      모임장
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      <Modal
        open={applyOpen}
        onClose={() => !busy && setApplyOpen(false)}
        title="참여 신청"
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={() => setApplyOpen(false)} disabled={!!busy}>
              취소
            </Button>
            <Button
              fullWidth
              loading={busy === "join"}
              onClick={async () => {
                if (await act("join", () => joinGroup(g.id, message.trim() || undefined))) {
                  setApplyOpen(false);
                  setMessage("");
                }
              }}
            >
              신청하기
            </Button>
          </>
        }
      >
        <p className="mb-3 text-body-sm text-fg-muted">모임장이 수락하면 참여가 확정돼요.</p>
        <Textarea label="신청 한마디 (선택)" maxLength={300} showCount rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="간단한 자기소개나 참여 이유를 남겨 주세요." />
      </Modal>

      <ConfirmModal
        open={confirm !== null}
        onClose={() => !busy && setConfirm(null)}
        loading={!!busy}
        danger={confirm !== "close"}
        title={confirm === "leave" ? "모임에서 나갈까요?" : confirm === "close" ? "모집을 마감할까요?" : "모임을 종료할까요?"}
        description={confirm === "leave" ? "나간 뒤 다시 참여하려면 다시 신청해야 해요." : "대기 중인 신청은 모두 거절 처리돼요."}
        confirmText={confirm === "leave" ? "나가기" : confirm === "close" ? "마감" : "종료"}
        onConfirm={async () => {
          const c = confirm;
          await act(c ?? "", () => (c === "leave" ? leaveGroup(g.id) : c === "close" ? closeGroup(g.id) : completeGroup(g.id)));
          setConfirm(null);
        }}
      />
    </div>
    </div>
  );
}

const CLOSED_REASON: Record<GroupDetail["status"], string> = {
  RECRUITING: "정원이 가득 찼어요.",
  CLOSED: "모집이 마감된 모임이에요.",
  IN_PROGRESS: "이미 진행 중인 모임이에요.",
  COMPLETED: "종료된 모임이에요.",
  CANCELLED: "취소된 모임이에요.",
};

function Info({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 text-fg-muted" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-caption text-fg-muted">{label}</dt>
        <dd className="break-words">{value}</dd>
      </div>
    </div>
  );
}

function ActionArea({
  g,
  loggedIn,
  busy,
  onApply,
  onLeave,
  onClose,
  onComplete,
}: {
  g: GroupDetail;
  loggedIn: boolean;
  busy: string | null;
  onApply: () => void;
  onLeave: () => void;
  onClose: () => void;
  onComplete: () => void;
}) {
  const ended = g.status === "COMPLETED" || g.status === "CANCELLED";
  if (!loggedIn) {
    return (
      <>
        <p className="mb-3 text-body-sm text-fg-muted">로그인하면 모임에 참여할 수 있어요.</p>
        <Button href={`/login?next=${encodeURIComponent(`/community/groups/${g.id}`)}`} fullWidth>
          로그인하고 참여하기
        </Button>
      </>
    );
  }
  if (g.myStatus === "OWNER") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-body-sm font-semibold">내가 만든 모임이에요</p>
        {g.status === "RECRUITING" && (
          <Button variant="outline" fullWidth onClick={onClose} disabled={!!busy}>
            모집 마감
          </Button>
        )}
        {!ended && (
          <Button variant="danger" fullWidth onClick={onComplete} disabled={!!busy}>
            모임 종료
          </Button>
        )}
        {ended && <p className="text-body-sm text-fg-muted">종료된 모임이에요.</p>}
      </div>
    );
  }
  if (g.myStatus === "APPROVED") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-body-sm font-semibold text-success">참여 중인 모임이에요</p>
        {!ended && (
          <Button variant="secondary" fullWidth onClick={onLeave} disabled={!!busy}>
            모임 나가기
          </Button>
        )}
      </div>
    );
  }
  if (g.myStatus === "PENDING") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-body-sm font-semibold">모임장의 승인을 기다리고 있어요</p>
        <Button variant="secondary" fullWidth onClick={onLeave} loading={busy === "leave"} disabled={!!busy}>
          신청 취소
        </Button>
      </div>
    );
  }
  if (g.myStatus === "REJECTED") return <p className="text-body-sm text-fg-muted">이 모임의 참여 신청이 거절되었어요.</p>;
  return (
    <div className="flex flex-col gap-2">
      <Button fullWidth onClick={onApply} loading={busy === "join"} disabled={!g.recruiting || !!busy}>
        {g.joinPolicy === "INSTANT" ? "바로 참여하기" : "참여 신청하기"}
      </Button>
      {!g.recruiting && (
        <p className="text-caption text-fg-muted">{CLOSED_REASON[g.status]}</p>
      )}
    </div>
  );
}
