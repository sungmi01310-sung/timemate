"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Skeleton } from "@/components/common";
import { LineReveal } from "@/components/home/motion";
import { TimeOrbit } from "@/components/home/TimeOrbit";
import { useAuthStore } from "@/store/authStore";

/**
 * SECTION 07. Final CTA — 전체 폭 블루 그라데이션 (페이지에서 그라데이션을 면으로 쓰는 유일한 곳)
 * 재능 찾기 + 로그인 상태에 맞는 시작 버튼 (비회원: 회원가입·로그인 / 회원: 재능 등록·마이페이지).
 */
export function FinalCta() {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);

  return (
    <section aria-labelledby="final-title" className="relative isolate overflow-hidden bg-[linear-gradient(125deg,#2a51cc_0%,#3867ed_48%,#4a8fe8_100%)] py-28 text-white md:py-44">
      <TimeOrbit className="absolute top-1/2 right-[-40%] -z-10 w-[120vw] max-w-[900px] -translate-y-1/2 opacity-60 md:right-[-12%] md:w-[60vw]" />
      <div aria-hidden className="absolute -bottom-40 -left-40 -z-10 size-[520px] rounded-full bg-[radial-gradient(circle,rgb(255_255_255/0.18),transparent_65%)]" />

      <div className="page-container">
        <LineReveal id="final-title" className="text-statement" lines={["당신의 시간으로", "새로운 가능성을", "시작하세요."]} />
        <p className="mt-6 max-w-md text-body-lg text-white/85">한 시간이면 충분해요. 나누고 싶은 재능도, 배우고 싶은 재능도 지금 바로 찾을 수 있어요.</p>

        <div className="mt-12 flex flex-wrap items-center gap-3">
          <Link
            href="/talents"
            className="group inline-flex h-14 items-center gap-3 rounded-full bg-white pr-2 pl-7 text-body-lg font-bold text-point-strong transition-colors hover:bg-navy hover:text-white"
          >
            재능 찾기
            <span className="flex size-10 items-center justify-center rounded-full bg-point text-white transition-transform duration-300 group-hover:translate-x-0.5">
              <ArrowRight size={18} aria-hidden />
            </span>
          </Link>

          {status === "loading" ? (
            <Skeleton inverse className="h-14 w-40 rounded-full" />
          ) : user ? (
            <>
              <Link href="/talents/new" className="inline-flex h-14 items-center rounded-full border border-white/50 px-7 text-body-lg font-bold transition-colors hover:border-white hover:bg-white/10">
                내 재능 등록하기
              </Link>
              <Link href="/my" className="ml-2 rounded-sm text-body-md font-semibold text-white/85 underline-offset-4 hover:text-white hover:underline">
                마이페이지로
              </Link>
            </>
          ) : (
            <>
              <Link href="/signup" className="inline-flex h-14 items-center rounded-full border border-white/50 px-7 text-body-lg font-bold transition-colors hover:border-white hover:bg-white/10">
                회원가입하고 시작하기
              </Link>
              <Link href="/login" className="ml-2 rounded-sm text-body-md font-semibold text-white/85 underline-offset-4 hover:text-white hover:underline">
                이미 계정이 있다면 로그인
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
