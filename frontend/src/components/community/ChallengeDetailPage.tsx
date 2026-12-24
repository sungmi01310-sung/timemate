"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, CalendarDays, CheckCircle2, FileX2, Flag, ImagePlus, ListChecks, Users, X } from "lucide-react";
import { Avatar, Badge, Button, ConfirmModal, EmptyState, ErrorState, LoadingRegion, RelativeTime, Skeleton, Textarea, UploadProgress } from "@/components/common";
import { TalentImage } from "@/components/domain";
import { ApiError } from "@/lib/api/client";
import { deletePendingImage, uploadPostImage } from "@/lib/api/community";
import { useImageUpload } from "@/lib/useImageUpload";
import {
  checkInChallenge,
  getChallenge,
  getCheckIns,
  joinChallenge,
  PHASE_LABEL,
  withdrawChallenge,
  type ChallengeDetail,
  type CheckIn,
} from "@/lib/community/challenges";
import { useAsync } from "@/lib/useAsync";
import { useCommunityEvents } from "@/lib/community/socket";
import { categoryLabel } from "@/types";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { PHASE_TONE } from "./ChallengeCard";

const errMsg = (e: unknown) => (e instanceof ApiError && e.status !== 0 ? e.message : "요청을 처리하지 못했어요. 다시 시도해 주세요.");
const fmt = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;

/** 챌린지 상세 — 참여·그만두기·오늘 인증. 날짜·진행률은 모두 서버 값 */
export function ChallengeDetailPage() {
  const { challengeId } = useParams<{ challengeId: string }>();
  const id = Number(challengeId);
  const detail = useAsync(() => getChallenge(id), [id]);
  const [feedVersion, setFeedVersion] = useState(0);
  const loggedIn = useAuthStore((s) => s.status === "authenticated");
  const [busy, setBusy] = useState<null | "join" | "withdraw">(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  // 다른 탭·기기에서 참여·인증하면 내 user 방으로 신호가 온다 → 진행률·피드를 서버에서 다시 읽음
  useCommunityEvents({
    "challenge:updated": (e) => {
      if (e.challengeId !== id || busy) return;
      detail.reload();
      setFeedVersion((v) => v + 1);
    },
  });

  const act = async (key: "join" | "withdraw", fn: () => Promise<unknown>, okMsg: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      toast.success(okMsg);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
      detail.reload();
    }
  };

  if (detail.loading && !detail.data) {
    return (
      <div className="page-container max-w-4xl">
        <LoadingRegion label="챌린지를 불러오는 중">
          <Skeleton className="mb-4 aspect-[21/9] rounded-lg" />
          <Skeleton className="h-64 rounded-lg" />
        </LoadingRegion>
      </div>
    );
  }
  if (!detail.data) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <div className="page-container max-w-4xl">
        <div className="rounded-lg border border-divider bg-surface">
          {notFound ? (
            <EmptyState icon={<FileX2 size={24} />} title="챌린지를 찾을 수 없어요" action={<Button href="/community/challenges">챌린지 목록</Button>} />
          ) : (
            <ErrorState title="챌린지를 불러오지 못했어요" onRetry={detail.reload} />
          )}
        </div>
      </div>
    );
  }

  const c: ChallengeDetail = detail.data;

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
    <div className="page-container max-w-6xl pt-8 md:pt-10">
      <Link href="/community/challenges" className="mb-5 inline-flex items-center gap-1 text-body-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeft size={16} aria-hidden />
        챌린지 목록
      </Link>

      <div className="mb-8 aspect-[21/9] overflow-hidden rounded-2xl bg-pastel! md:mb-10">
        <TalentImage src={c.imageUrl ?? undefined} category={c.category} seed={c.id} className="size-full bg-pastel!" />
      </div>

      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
        <div className="flex min-w-0 flex-col gap-8">
          <article>
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone={PHASE_TONE[c.phase]} dot>
                  {PHASE_LABEL[c.phase]}
                </Badge>
                {c.isSample && <Badge>예시</Badge>}
                <span className="text-caption font-bold text-point-strong">{categoryLabel(c.category)}</span>
              </div>
              <h1 className="mt-1 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-[1.2] font-bold tracking-tight wrap-break-word">{c.title}</h1>
              <p className="mt-2 text-caption text-fg-muted">만든 사람 {c.creator.nickname}</p>

              <dl className="mt-8 grid gap-4 rounded-2xl bg-sky-tint p-5 text-body-sm sm:grid-cols-2">
                <Info icon={<CalendarDays size={16} />} label="기간" value={`${fmt(c.startDate)} ~ ${fmt(c.endDate)}`} />
                <Info icon={<Users size={16} />} label="참여" value={`${c.participantCount}명`} />
                <Info icon={<Flag size={16} />} label="목표" value={`${c.goal} (목표 ${c.targetCount}회)`} />
                <Info icon={<ListChecks size={16} />} label="인증 방법" value={c.certMethod} />
              </dl>

              <section className="mt-10 border-t border-divider pt-10">
                <h2 className="mb-3 text-[1.25rem] font-bold tracking-tight">챌린지 소개</h2>
                <p className="leading-relaxed break-words whitespace-pre-wrap">{c.description}</p>
              </section>
            </div>
          </article>

          {c.progress?.canCheckIn && <CheckInForm challengeId={c.id} onDone={() => (detail.reload(), setFeedVersion((v) => v + 1))} />}

          <CheckInFeed key={`${c.id}:${feedVersion}`} challengeId={c.id} />
        </div>

        <aside className="order-first flex flex-col gap-4 md:order-none md:sticky md:top-[calc(var(--header-h)+24px)] md:self-start">
          <section className="rounded-2xl border border-point/20 bg-surface p-5 shadow-[0_8px_30px_rgb(56_103_237/0.10)]" aria-label="참여">
            <p className="mb-3 flex items-baseline justify-between text-caption text-fg-muted">
              <span className="font-semibold">함께하는 메이트</span>
              <span>
                <strong className="text-[1.25rem] text-fg">{c.participantCount}</strong>명
              </span>
            </p>
            {!loggedIn ? (
              <>
                <p className="mb-3 text-body-sm text-fg-muted">로그인하면 챌린지에 참여할 수 있어요.</p>
                <Button href={`/login?next=${encodeURIComponent(`/community/challenges/${c.id}`)}`} fullWidth>
                  로그인하고 참여하기
                </Button>
              </>
            ) : c.joined && c.progress ? (
              <div className="flex flex-col gap-3">
                <p className="text-body-sm font-semibold text-success">참여 중인 챌린지예요</p>
                <Progress p={c.progress} />
                <p className="text-caption text-fg-muted" aria-live="polite">
                  {c.progress.checkedInToday
                    ? "오늘 인증을 마쳤어요. 내일 또 만나요!"
                    : c.phase === "UPCOMING"
                      ? `${fmt(c.startDate)}부터 인증할 수 있어요.`
                      : c.phase === "ENDED"
                        ? "종료된 챌린지예요."
                        : "오늘의 인증을 남겨 주세요."}
                </p>
                {c.phase !== "ENDED" && (
                  <Button variant="secondary" fullWidth onClick={() => setConfirmWithdraw(true)} disabled={!!busy}>
                    챌린지 그만두기
                  </Button>
                )}
              </div>
            ) : c.phase === "ENDED" ? (
              <p className="text-body-sm text-fg-muted">종료된 챌린지예요.</p>
            ) : (
              <Button fullWidth loading={busy === "join"} disabled={!!busy} onClick={() => void act("join", () => joinChallenge(c.id), "챌린지에 참여했어요.")}>
                챌린지 참여하기
              </Button>
            )}
          </section>
          <p className="px-1 text-caption text-fg-muted">인증은 하루 한 번, 기간 안에서만 할 수 있어요. 날짜는 한국 시간 기준이에요. (오늘 {fmt(c.today)})</p>
        </aside>
      </div>

      <ConfirmModal
        open={confirmWithdraw}
        onClose={() => !busy && setConfirmWithdraw(false)}
        loading={busy === "withdraw"}
        danger
        title="챌린지를 그만둘까요?"
        description="지금까지의 인증 기록은 남아 있어요. 다시 참여하면 이어서 인증할 수 있어요."
        confirmText="그만두기"
        onConfirm={async () => {
          await act("withdraw", () => withdrawChallenge(c.id), "챌린지를 그만두었어요.");
          setConfirmWithdraw(false);
        }}
      />
    </div>
    </div>
  );
}

function Progress({ p }: { p: NonNullable<ChallengeDetail["progress"]> }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-body-sm">
        <span>
          <strong className="text-h4">{p.checkInCount}</strong> / {p.targetCount}회
        </span>
        <span className="font-semibold">{p.percent}%</span>
      </div>
      <div role="progressbar" aria-label="내 진행률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent} className="h-2 overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full bg-tab-active transition-[width]" style={{ width: `${p.percent}%` }} />
      </div>
    </div>
  );
}

function CheckInForm({ challengeId, onDone }: { challengeId: number; onDone: () => void }) {
  const [content, setContent] = useState("");
  const [image, setImage] = useState<{ id: number; url: string } | null>(null);
  // 업로드 → 서버 검사 → 첨부 대기 이미지 등록 (진행률·취소·재시도는 useImageUpload)
  const up = useImageUpload("CHALLENGE", (file, opts) => uploadPostImage(file, "CHALLENGE", opts));
  const uploading = up.busy;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  const accept = (img: { id: number; url: string } | null) => {
    if (!img) return; // 실패·취소 — 안내는 UploadProgress 가 보여 준다
    if (image) void deletePendingImage(image.id).catch(() => undefined);
    setImage(img);
    up.reset();
  };
  const pickImage = async (file?: File) => {
    if (file) accept(await up.start(file));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    if (!content.trim()) return setError("인증 내용을 입력해 주세요.");
    lock.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await checkInChallenge(challengeId, content.trim(), image?.id);
      toast.success("오늘의 인증을 남겼어요.");
      onDone(); // 성공했을 때만 진행률을 서버에서 다시 읽는다
    } catch (err) {
      setError(errMsg(err));
      lock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl bg-sky-tint p-5 md:p-6" aria-labelledby="checkin-title">
      <h2 id="checkin-title" className="mb-3 inline-flex items-center gap-1.5 text-h4">
        <CheckCircle2 size={18} aria-hidden />
        오늘의 인증
      </h2>
      <Textarea aria-label="인증 내용" rows={3} maxLength={500} showCount value={content} error={error ?? undefined} onChange={(e) => setContent(e.target.value)} placeholder="오늘 어떤 실천을 했는지 남겨 주세요." />
      <div className="mt-3 flex items-center gap-2">
        {image ? (
          <div className="relative h-16 w-24 overflow-hidden rounded-md border border-divider">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.url} alt="인증 사진" className="size-full object-cover" />
            <button type="button" aria-label="인증 사진 삭제" onClick={() => (void deletePendingImage(image.id).catch(() => undefined), setImage(null))} className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-black/60 text-white">
              <X size={12} />
            </button>
          </div>
        ) : (
          <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-divider px-3 text-body-sm text-fg-muted hover:border-navy has-focus-visible:ring-2 has-focus-visible:ring-navy">
            <ImagePlus size={16} aria-hidden />
            {uploading ? "올리는 중…" : "사진 (선택)"}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => (void pickImage(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
        )}
        <Button type="submit" className="ml-auto" loading={submitting} disabled={submitting || uploading}>
          인증하기
        </Button>
      </div>
      <UploadProgress state={up.state} onCancel={up.cancel} onRetry={() => void up.retry().then(accept)} className="mt-2" />
    </form>
  );
}

function CheckInFeed({ challengeId }: { challengeId: number }) {
  const first = useAsync(() => getCheckIns(challengeId, 1), [challengeId]);
  const [more, setMore] = useState<CheckIn[]>([]);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await getCheckIns(challengeId, page + 1);
      setMore((m) => [...m, ...next.items]);
      setPage(next.page);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const items = [...(first.data?.items ?? []), ...more];
  return (
    <section className="rounded-2xl bg-gray-50 p-5 md:p-6" aria-labelledby="feed-title">
      <h2 id="feed-title" className="mb-3 text-h4">
        인증 피드 {first.data ? <span className="text-fg-muted">{first.data.total}</span> : null}
      </h2>
      {first.loading ? (
        <LoadingRegion label="인증 피드를 불러오는 중">
          <Skeleton className="h-24 rounded-md" />
        </LoadingRegion>
      ) : first.error ? (
        <ErrorState title="인증 피드를 불러오지 못했어요" onRetry={first.reload} />
      ) : !items.length ? (
        <p className="py-6 text-center text-body-sm text-fg-muted">아직 인증이 없어요. 첫 인증을 남겨 보세요!</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-divider">
            {items.map((ci) => (
              <li key={ci.id} className="flex gap-3 py-3">
                <Avatar name={ci.author.nickname} src={ci.author.profileImageUrl ?? undefined} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-body-sm">
                    <strong>{ci.author.nickname}</strong>
                    <span className="text-caption text-fg-muted">{fmt(ci.date)} 인증</span>
                    <RelativeTime iso={ci.createdAt} className="text-caption text-fg-muted" />
                  </p>
                  <p className="mt-1 break-words whitespace-pre-wrap">{ci.content}</p>
                  {ci.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={ci.imageUrl} alt="" className="mt-2 max-h-60 rounded-md border border-divider object-cover" />
                  )}
                </div>
              </li>
            ))}
          </ul>
          {first.data && page < first.data.totalPages && (
            <Button variant="secondary" fullWidth className="mt-3" loading={loadingMore} onClick={() => void loadMore()}>
              더 보기
            </Button>
          )}
        </>
      )}
    </section>
  );
}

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
