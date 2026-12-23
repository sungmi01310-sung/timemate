"use client";

import { useEffect, useRef, type RefObject } from "react";
import { cx } from "@/lib/format";

/**
 * 서비스 소개 페이지 스크롤 연출 도우미 (라이브러리 없이 requestAnimationFrame 으로 스크롤 진행도만 계산)
 *
 * 원칙
 * - 리렌더 없이 CSS 변수(--p)·인라인 스타일만 바꾼다. 콜백이 필요한 곳(단계 전환)만 React 상태를 쓴다.
 * - 동작 줄이기 사용자: 진행도를 끝값(1)으로 고정 → 모든 내용이 처음부터 다 보인다.
 */

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * 요소의 스크롤 진행도(0~1)를 --p 로 넣는다.
 *  - "through": 요소 윗변이 화면 아래(start 비율)에 닿을 때 0 → 아랫변이 화면 위로 나갈 때 1
 *  - "sticky" : 요소 윗변이 화면 맨 위에 닿을 때 0 → 아랫변이 화면 맨 아래에 닿을 때 1 (스티키 장면용)
 */
export function useScrollProgress(
  ref: RefObject<HTMLElement | null>,
  { mode = "through", start = 1, end = 0, onProgress }: { mode?: "through" | "sticky"; start?: number; end?: number; onProgress?: (p: number) => void } = {},
) {
  const cb = useRef(onProgress);
  useEffect(() => {
    cb.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) {
      el.style.setProperty("--p", "1");
      cb.current?.(1);
      return;
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p =
        mode === "sticky"
          ? clamp01(-r.top / Math.max(1, r.height - vh))
          : clamp01((vh * start - r.top) / Math.max(1, r.height + vh * (start - end)));
      el.style.setProperty("--p", p.toFixed(4));
      cb.current?.(p);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, mode, start, end]);
}

/**
 * 스크롤할수록 단어가 회색에서 진한 글자로 차오르는 문단.
 * 서버 렌더링은 '다 차오른 상태'(가독성·SEO), 동작 줄이기면 효과 없음.
 */
export function ScrollFillText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(" ");

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    const spans = [...el.querySelectorAll<HTMLElement>("[data-w]")];
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 문단이 화면 85% 지점에 들어올 때 시작 → 35% 지점에 닿을 때 끝
      const p = clamp01((vh * 0.85 - r.top) / Math.max(1, vh * 0.5 + r.height * 0.6));
      const lit = p * spans.length;
      spans.forEach((s, i) => (s.style.opacity = String(Math.min(1, Math.max(0.16, lit - i + 0.16)))));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      spans.forEach((s) => (s.style.opacity = ""));
    };
  }, []);

  return (
    <p ref={ref} className={className}>
      {words.map((w, i) => (
        <span key={i} data-w className="transition-opacity duration-300">
          {w}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </p>
  );
}

/**
 * 화면에 들어오면 이미지가 아래에서 위로 '벗겨지며' 드러나는 마스크.
 * 처음부터 보이는 영역·동작 줄이기·JS 실패 시에는 그대로 보인다.
 */
export function MaskReveal({ className, children, delay = 0 }: { className?: string; children: React.ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window) || reduced()) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    el.dataset.hidden = "true";
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        el.style.transitionDelay = `${delay}ms`;
        delete el.dataset.hidden;
        io.disconnect();
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [delay]);

  return (
    // 바깥: 모서리 둥글기·크기(부모 className) / 가운데: 마스크 / 안쪽: 살짝 확대됐다가 제자리
    <div ref={ref} className={cx("group/mask overflow-hidden", className)}>
      <div className="size-full [clip-path:inset(0_0_0_0)] transition-[clip-path] duration-[1100ms] ease-[cubic-bezier(0.2,0.7,0.1,1)] group-data-[hidden]/mask:[clip-path:inset(100%_0_0_0)]">
        <div className="size-full scale-100 transition-transform duration-[1400ms] ease-[cubic-bezier(0.2,0.7,0.1,1)] group-data-[hidden]/mask:scale-[1.18]">{children}</div>
      </div>
    </div>
  );
}
