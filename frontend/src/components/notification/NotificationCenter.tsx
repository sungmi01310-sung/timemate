"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BellOff, Settings2 } from "lucide-react";
import { Button, Chip, EmptyState, ErrorState, LoadingRegion, Pagination, Skeleton } from "@/components/common";
import { NotificationItem } from "@/components/domain";
import { NOTIFICATION_FILTERS, notificationApi, toAppNotification, type NotificationFilter, type ServerNotification } from "@/lib/api/notifications";
import { ApiError } from "@/lib/api/client";
import { useRefreshable } from "@/lib/useRefreshable";
import { useNotificationStore, useUnreadCount } from "@/store/notificationStore";
import { toast } from "@/store/toastStore";

const PAGE_SIZE = 20;
const FILTER_VALUES = new Set<string>(NOTIFICATION_FILTERS.map((f) => f.value));

/** KST 날짜 키 (createdAt 은 서버가 +09:00 으로 준다) */
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const kstYesterday = () => new Date(Date.now() + 9 * 3600_000 - 86_400_000).toISOString().slice(0, 10);

function groupByDay(items: ServerNotification[]) {
  const today = kstToday();
  const yesterday = kstYesterday();
  const groups: { label: string; items: ServerNotification[] }[] = [
    { label: "오늘", items: [] },
    { label: "어제", items: [] },
    { label: "이전", items: [] },
  ];
  for (const n of items) {
    const day = n.createdAt.slice(0, 10);
    groups[day === today ? 0 : day === yesterday ? 1 : 2].items.push(n);
  }
  return groups.filter((g) => g.items.length);
}

/**
 * 알림 센터 (STEP 11) — /notifications
 * 필터·페이지는 URL 에 남긴다. 새 알림·읽음·삭제가 일어나면(소켓 또는 내 조작) 서버에서 조용히 다시 받는다.
 */
export function NotificationCenter() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const f = sp.get("filter") ?? "ALL";
  const filter: NotificationFilter = FILTER_VALUES.has(f) ? (f as NotificationFilter) : "ALL";
  const n = Number(sp.get("page"));
  const page = Number.isInteger(n) && n > 1 ? n : 1;
  const unread = useUnreadCount();
  const version = useNotificationStore((s) => s.version);
  const [busy, setBusy] = useState(false);

  const list = useRefreshable(() => notificationApi.list(filter, page, PAGE_SIZE), [filter, page]);
  const { refresh } = list;
  // 새 알림·읽음·삭제(소켓 또는 내 조작) → 지금 화면을 지우지 않고 서버에서 다시 받는다
  const refreshRef = useRef(refresh);
  const seenRef = useRef(version);
  useEffect(() => {
    refreshRef.current = refresh;
  });
  useEffect(() => {
    if (version === seenRef.current) return;
    seenRef.current = version;
    refreshRef.current();
  }, [version]);

  const go = (next: { filter?: NotificationFilter; page?: number }) => {
    const s = new URLSearchParams();
    const nf = next.filter ?? filter;
    if (nf !== "ALL") s.set("filter", nf);
    if ((next.page ?? 1) > 1) s.set("page", String(next.page));
    router.replace(s.size ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : "처리하지 못했어요. 잠시 후 다시 시도해 주세요.");

  const readAll = async () => {
    setBusy(true);
    try {
      const updated = await useNotificationStore.getState().markAllRead();
      toast.show(updated ? `알림 ${updated}개를 읽음 처리했어요.` : "이미 모두 읽었어요.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onRead = (id: string) => {
    const item = list.data?.items.find((x) => String(x.id) === id);
    if (item && !item.read) void useNotificationStore.getState().markRead(item.id).catch(fail);
  };

  const onRemove = async (id: string) => {
    try {
      await useNotificationStore.getState().remove(Number(id));
      toast.show("알림을 삭제했어요.");
    } catch (e) {
      fail(e);
    }
  };

  const data = list.data;
  // 마지막 페이지의 알림을 모두 지운 경우 → 앞 페이지로
  const overflow = data && page > 1 && data.items.length === 0 && data.total > 0;
  useEffect(() => {
    if (overflow) go({ page: Math.max(1, data.totalPages) });
  });

  return (
    <div className="-mt-6 -mb-16 bg-surface pb-16 md:-mt-8 lg:-mt-10">
    <div className="page-container max-w-[860px] pt-8 md:pt-12">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-caption font-bold tracking-[0.16em] text-point uppercase">Notifications</p>
          <h1 className="mt-2 text-[clamp(1.75rem,3.6vw,2.5rem)] leading-tight font-bold tracking-tight">나의 새로운 소식</h1>
          <p className="mt-2 text-body-md text-fg-muted">재능 교환부터 성장 활동까지, 중요한 소식을 확인해 보세요.</p>
        </div>
        <p className="rounded-full bg-point-soft px-4 py-2 text-body-sm font-semibold text-point-strong" aria-live="polite">
          읽지 않은 알림 <b className="text-body-md">{unread > 99 ? "99+" : unread}</b>개
        </p>
      </header>

      <div className="mb-4 flex flex-col gap-3">
        <div role="group" aria-label="알림 분류" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
          {NOTIFICATION_FILTERS.map((x) => (
            <Chip key={x.value} selected={filter === x.value} className={filter === x.value ? "border-transparent! bg-tab-active! text-white!" : undefined} onClick={() => go({ filter: x.value })}>
              {x.label}
              {x.value === "UNREAD" && unread > 0 && <span className="text-caption font-bold">{unread > 99 ? "99+" : unread}</span>}
            </Chip>
          ))}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          <Button size="sm" variant="ghost" href="/my/settings#notifications" leftIcon={<Settings2 size={16} />}>
            알림 설정
          </Button>
          <Button size="sm" variant="outline" onClick={readAll} disabled={unread === 0 || busy}>
            모두 읽음
          </Button>
        </div>
      </div>

      {list.stale && (
        <p role="status" className="mb-3 rounded-md bg-warning-soft px-3 py-2 text-body-sm text-fg-secondary">
          최신 알림을 불러오지 못했어요. 표시된 목록은 이전에 받은 내용이에요.{" "}
          <button type="button" className="font-semibold underline" onClick={refresh}>
            다시 불러오기
          </button>
        </p>
      )}

      {list.loading ? (
        <LoadingRegion label="알림 불러오는 중">
          <div className="flex flex-col gap-2 rounded-2xl bg-gray-50 p-3">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex gap-3 p-2">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3.5 w-5/6" />
                </div>
              </div>
            ))}
          </div>
        </LoadingRegion>
      ) : list.error || !data ? (
        <div className="rounded-2xl bg-gray-50">
          <ErrorState title="알림을 불러오지 못했어요" onRetry={list.reload} />
        </div>
      ) : data.items.length === 0 ? (
        <div className="rounded-2xl bg-gray-50">
          <EmptyState
            icon={<BellOff size={24} />}
            title="아직 새로운 알림이 없어요."
            description={filter === "ALL" ? "재능 교환을 신청하거나 커뮤니티에 참여하면 소식이 여기에 모여요." : "이 분류에는 알림이 없어요."}
            action={
              filter === "ALL" ? (
                <Button href="/talents">재능 둘러보기</Button>
              ) : (
                <Button variant="outline" onClick={() => go({ filter: "ALL" })}>
                  전체 알림 보기
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groupByDay(data.items).map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="mb-2 flex items-center gap-2 px-1 text-body-sm font-bold text-fg">
                {g.label}
                <span className="text-caption font-semibold text-fg-muted">{g.items.length}</span>
                <span className="h-px flex-1 bg-divider" aria-hidden />
              </h2>
              <div className="flex flex-col gap-1">
                {g.items.map((x) => (
                  <NotificationItem key={x.id} item={toAppNotification(x)} onRead={onRead} onRemove={onRemove} />
                ))}
              </div>
            </section>
          ))}
          {data.totalPages > 1 && <Pagination page={page} totalPages={data.totalPages} onChange={(p) => go({ page: p })} />}
          <p className="text-center text-caption text-fg-muted">
            알림 설정은 <Link href="/my/settings#notifications" className="underline">계정 설정</Link>에서 바꿀 수 있어요.
          </p>
        </div>
      )}
    </div>
    </div>
  );
}
