"use client";

import { useEffect, useState } from "react";
import { Button, ErrorState, Modal, Skeleton } from "@/components/common";
import { FormAlert } from "@/components/auth/AuthUI";
import { ProviderLogo, useSocialError } from "@/components/auth/SocialButtons";
import { LOGIN_METHOD_LABEL, SOCIAL_LABEL, socialApi, socialStartUrl, type SocialAccounts as Accounts, type SocialProvider } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { toast } from "@/store/toastStore";

/**
 * 소셜 계정 관리 (STEP 13) — GET /auth/social-accounts 의 실제 DB 조회 결과로만 그린다.
 * - 연결: 백엔드 시작 주소로 이동(mode=link). 공급자 인증 → 서버가 지금 로그인한 회원에 연결 → ?social=linked 로 돌아온다.
 * - 해제: 마지막 로그인 수단이면 서버가 409 로 막는다. 화면도 미리 버튼을 막고 이유를 보여 준다.
 */
export function SocialAccounts() {
  const res = useAsync(() => socialApi.accounts().then((r) => r.data), []);
  const [data, setData] = useState<Accounts | null>(null);
  const [socialError] = useSocialError();
  const [going, setGoing] = useState<SocialProvider | null>(null);
  const [confirm, setConfirm] = useState<SocialProvider | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const view = data ?? res.data;

  // 연결을 마치고 돌아온 경우 (?social=linked&provider=) — 한 번 알리고 주소창에서 지운다
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("social") !== "linked") return;
    const label = SOCIAL_LABEL[url.searchParams.get("provider") as SocialProvider] ?? "소셜";
    toast.success(`${label} 계정을 연결했어요. 다음부터 ${label}로도 로그인할 수 있어요.`);
    url.searchParams.delete("social");
    url.searchParams.delete("provider");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setGoing(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  if (res.loading)
    return (
      <div className="flex flex-col gap-2" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  if (res.error || !view) return <ErrorState title="연결 정보를 불러오지 못했어요" onRetry={res.reload} />;

  const isLast = view.loginMethodCount <= 1;

  const link = (p: SocialProvider) => {
    if (going) return;
    setGoing(p);
    window.location.assign(socialStartUrl(p, { mode: "link" }));
  };

  const unlink = async () => {
    if (!confirm) return;
    setUnlinking(true);
    try {
      const { data: next } = await socialApi.unlink(confirm);
      setData(next);
      toast.success(`${SOCIAL_LABEL[confirm]} 연결을 해제했어요.`);
      setConfirm(null);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "연결을 해제하지 못했어요. 잠시 후 다시 시도해 주세요.");
      // 다른 기기에서 바뀌었을 수 있으니 서버 상태로 다시 그린다
      setData(null);
      res.reload();
      setConfirm(null);
    } finally {
      setUnlinking(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {socialError && <FormAlert>{socialError}</FormAlert>}

      <dl className="grid gap-2 rounded-xl bg-gray-100 px-4 py-3 text-body-sm sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="text-fg-muted">지금 로그인한 방식</dt>
          <dd className="font-semibold">{LOGIN_METHOD_LABEL[view.currentLoginMethod] ?? view.currentLoginMethod}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-fg-muted">이메일 로그인</dt>
          <dd className="font-semibold">{view.hasPassword ? `사용 중${view.memberEmail ? ` · ${view.memberEmail}` : ""}` : "없음"}</dd>
        </div>
      </dl>

      <ul className="flex flex-col gap-2">
        {view.accounts.map((a) => {
          const label = SOCIAL_LABEL[a.provider];
          return (
            <li key={a.provider} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-divider px-4 py-3">
              <span className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-gray-100 text-[#03C75A]">
                  <ProviderLogo provider={a.provider} />
                </span>
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="text-caption text-fg-muted">
                    {a.connected ? `연결됨${a.linkedAt ? ` · ${formatDate(a.linkedAt)}` : ""}` : a.available ? "연결 안 됨" : "연결 안 됨 · 서버 설정 전"}
                  </span>
                </span>
              </span>
              {a.connected ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isLast}
                  title={isLast ? "마지막 로그인 수단은 해제할 수 없어요" : undefined}
                  onClick={() => setConfirm(a.provider)}
                >
                  연결 해제
                </Button>
              ) : (
                <Button size="sm" variant="secondary" disabled={!a.available || (going !== null && going !== a.provider)} loading={going === a.provider} onClick={() => link(a.provider)}>
                  {a.available ? "연결하기" : "설정 전"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      {isLast && view.accounts.some((a) => a.connected) && (
        <p className="text-caption text-fg-muted">마지막 로그인 수단은 해제할 수 없어요. 다른 소셜 계정을 먼저 연결한 뒤 해제해 주세요.</p>
      )}

      <Modal
        open={confirm !== null}
        onClose={() => !unlinking && setConfirm(null)}
        title={confirm ? `${SOCIAL_LABEL[confirm]} 연결을 해제할까요?` : ""}
        description="해제하면 이 소셜 계정으로는 더 이상 로그인할 수 없어요. 코인·거래·채팅 기록은 그대로 유지돼요."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={unlinking}>
              취소
            </Button>
            <Button variant="danger" onClick={unlink} loading={unlinking}>
              연결 해제
            </Button>
          </>
        }
      >
        <></>
      </Modal>
    </div>
  );
}
