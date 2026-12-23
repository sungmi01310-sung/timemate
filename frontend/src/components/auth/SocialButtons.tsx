"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/common/Spinner";
import { SOCIAL_LABEL, SOCIAL_PROVIDERS, socialApi, socialErrorMessage, socialStartUrl, type SocialProvider } from "@/lib/api/auth";
import { readSearchParam, safeNextPath } from "@/lib/auth/policy";
import { cx } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";

/**
 * 소셜 로그인 버튼 (STEP 13)
 * - 버튼 색·로고는 각 공급자 브랜드 가이드를 따른다 (카카오 #FEE500 · 네이버 #03C75A · Google 흰 배경 + 테두리).
 * - 서버에 설정이 없는 공급자는 비활성화하고 "설정 전"으로 표시한다 — 눌러도 로그인되는 척하지 않는다.
 * - 버튼은 백엔드 시작 주소로 "이동"만 한다. 로그인 성공 여부는 백엔드 콜백이 쿠키를 심은 뒤에만 정해진다.
 */
export function SocialButtons({ title = "간편 로그인", remember }: { title?: string; remember?: boolean }) {
  const res = useAsync(() => socialApi.providers().then((r) => r.data), []);
  const [going, setGoing] = useState<SocialProvider | null>(null);

  // 공급자 화면에서 "뒤로 가기"로 돌아오면(bfcache) 진행 표시를 풀어 준다
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setGoing(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const start = (p: SocialProvider) => {
    if (going) return;
    setGoing(p);
    window.location.assign(socialStartUrl(p, { mode: "login", next: safeNextPath(readSearchParam("next")), remember }));
  };

  const anyEnabled = res.data && SOCIAL_PROVIDERS.some((p) => res.data![p]);
  const note = res.loading
    ? null
    : res.error
      ? "지금은 간편 로그인 설정을 확인하지 못했어요. 잠시 후 다시 시도하거나 이메일로 이용해 주세요."
      : !anyEnabled
        ? "간편 로그인은 아직 서버에 설정되지 않았어요. 지금은 이메일로 이용해 주세요."
        : SOCIAL_PROVIDERS.some((p) => !res.data![p])
          ? "‘설정 전’으로 표시된 서비스는 아직 이용할 수 없어요."
          : null;

  return (
    <section aria-labelledby="social-title" aria-busy={res.loading} className="mt-10">
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-divider" aria-hidden />
        <h2 id="social-title" className="text-caption font-semibold text-fg-muted">
          {title}
        </h2>
        <span className="h-px flex-1 bg-divider" aria-hidden />
      </div>

      <div className="mt-5 flex flex-col gap-2.5">
        {SOCIAL_PROVIDERS.map((p) => {
          const enabled = !!res.data?.[p];
          return (
            <SocialButton
              key={p}
              provider={p}
              disabled={!enabled || (going !== null && going !== p)}
              pending={going === p}
              unconfigured={!res.loading && !enabled}
              onClick={() => start(p)}
              describedBy={note ? "social-note" : undefined}
            />
          );
        })}
      </div>

      {note && (
        <p id="social-note" className="mt-3 text-center text-caption text-fg-muted">
          {note}
        </p>
      )}
    </section>
  );
}

/** 공급자별 공식 색상 (브랜드 가이드) */
const STYLE: Record<SocialProvider, string> = {
  kakao: "bg-[#FEE500] text-black/85 hover:brightness-[.97]",
  naver: "bg-[#03C75A] text-white hover:brightness-[.96]",
  google: "border border-[#747775] bg-white text-[#1F1F1F] hover:bg-[#F8F9FA]",
};

export function SocialButton({
  provider,
  disabled,
  pending,
  unconfigured,
  onClick,
  describedBy,
  label,
}: {
  provider: SocialProvider;
  disabled?: boolean;
  pending?: boolean;
  unconfigured?: boolean;
  onClick: () => void;
  describedBy?: string;
  label?: string;
}) {
  const text = label ?? `${SOCIAL_LABEL[provider]}로 시작하기`;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || pending}
      aria-describedby={describedBy}
      className={cx(
        "relative flex h-12 w-full items-center justify-center gap-2 rounded-[12px] px-4 text-body-md font-semibold transition focus-visible:focus-ring",
        STYLE[provider],
        (disabled || pending) && "cursor-not-allowed",
        disabled && !pending && "opacity-45",
      )}
    >
      <span className="absolute left-4 flex size-5 items-center justify-center" aria-hidden>
        {pending ? <Spinner size={18} /> : <ProviderLogo provider={provider} />}
      </span>
      {pending ? `${SOCIAL_LABEL[provider]}로 이동 중...` : text}
      {unconfigured && <span className="text-caption font-medium opacity-80">· 설정 전</span>}
    </button>
  );
}

export function ProviderLogo({ provider, size = 18 }: { provider: SocialProvider; size?: number }) {
  if (provider === "kakao")
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
        <path fill="#000" d="M12 3.5c-5 0-9 3.1-9 7 0 2.5 1.7 4.7 4.2 6l-.9 3.4c-.1.3.3.6.6.4l4-2.6c.4 0 .7.1 1.1.1 5 0 9-3.1 9-7s-4-7.3-9-7.3Z" />
      </svg>
    );
  if (provider === "naver")
    return (
      <svg viewBox="0 0 24 24" width={size - 4} height={size - 4} aria-hidden>
        <path fill="currentColor" d="M16.27 12.85 7.38 0H0v24h7.73V11.16L16.62 24H24V0h-7.73v12.85Z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8Z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.6-2.8Z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8C6.7 7.3 9.1 5.4 12 5.4Z" />
    </svg>
  );
}

/**
 * 백엔드가 실패 시 붙여 보낸 ?social_error=&provider= 를 한 번 읽어 문구로 바꾸고, 주소창에서는 지운다
 * (새로고침해도 같은 오류가 다시 뜨지 않도록). next 등 다른 쿼리는 남긴다.
 */
export function useSocialError() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("social_error");
    if (!code) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소창(외부 상태)에서 한 번만 읽는다
    setMessage(socialErrorMessage(code, url.searchParams.get("provider")));
    url.searchParams.delete("social_error");
    url.searchParams.delete("provider");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  return [message, setMessage] as const;
}
