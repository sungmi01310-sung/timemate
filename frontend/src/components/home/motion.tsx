"use client";

import { useEffect, useRef, type ElementType, type ReactNode, type RefObject } from "react";
import { cx } from "@/lib/format";

/**
 * 메인 페이지 전용 인터랙션 도우미 (외부 라이브러리 없이 IntersectionObserver · requestAnimationFrame 사용)
 *
 * 공통 안전 장치 — 기존 Reveal 컴포넌트와 같은 원칙
 * - 서버 렌더링 결과는 항상 '보이는 최종 상태' (JS 실패·검색엔진에도 내용이 보임)
 * - 처음부터 화면 안에 있는 요소는 숨기지 않음
 * - '동작 줄이기(prefers-reduced-motion)' 사용자에게는 효과를 적용하지 않음
 * - React 상태 대신 DOM 클래스·스타일을 직접 바꿔 리렌더를 만들지 않음
 */

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const belowFold = (el: Element) => el.getBoundingClientRect().top > window.innerHeight * 0.92;

/** 화면에 들어오면 onEnter 를 한 번 부른다 */
function observeOnce(el: Element, onEnter: () => void, threshold = 0.2) {
  const io = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      onEnter();
      io.disconnect();
    },
    { threshold, rootMargin: "0px 0px -6% 0px" },
  );
  io.observe(el);
  return () => io.disconnect();
}

/**
 * 줄 단위로 아래에서 위로 '밀려 올라오는' 대형 타이포.
 * lines 의 각 줄을 마스크(overflow-hidden) 안에 넣고, 보이면 순서대로 올린다.
 */
export function LineReveal({
  as: Tag = "h2",
  lines,
  id,
  className,
  lineClassName,
  stagger = 110,
}: {
  as?: ElementType;
  lines: ReactNode[];
  id?: string;
  className?: string;
  lineClassName?: string;
  stagger?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window) || reducedMotion() || !belowFold(el)) return;
    const inner = [...el.querySelectorAll<HTMLElement>("[data-line]")];
    inner.forEach((s, i) => {
      s.style.transform = "translateY(105%)";
      s.style.transitionDelay = `${i * stagger}ms`;
    });
    return observeOnce(el, () => inner.forEach((s) => (s.style.transform = "")), 0.3);
  }, [stagger]);

  return (
    <Tag ref={ref} id={id} className={className}>
      {lines.map((line, i) => (
        <span key={i} className={cx("block overflow-hidden pb-[0.08em]", lineClassName)}>
          <span data-line className="block transition-transform duration-[900ms] ease-[cubic-bezier(0.2,0.7,0.1,1)]">
            {line}
          </span>
        </span>
      ))}
    </Tag>
  );
}

/**
 * 숫자 카운팅. 처음 렌더링은 최종 값(접근성·SEO), 화면 아래에 있을 때만 0으로 바꿔 두었다가
 * 보이는 순간 최종 값까지 올린다. 값 자체는 서버에서 받은 실제 숫자만 넘긴다.
 */
const formatNumber = (n: number) => n.toLocaleString("ko-KR");

/** format 은 모듈 수준 함수처럼 고정된 참조를 넘긴다 (바뀌면 애니메이션이 다시 걸린다) */
export function CountUp({ value, format = formatNumber, duration = 1400, className }: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || value <= 0 || !("IntersectionObserver" in window) || reducedMotion() || !belowFold(el)) return;
    el.textContent = format(0);
    let raf = 0;
    const stop = observeOnce(el, () => {
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / duration);
        const eased = 1 - Math.pow(1 - p, 4);
        el.textContent = format(Math.round(value * eased));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, 0.5);
    return () => {
      stop();
      cancelAnimationFrame(raf);
      el.textContent = format(value);
    };
  }, [value, format, duration]);

  return (
    <span ref={ref} className={cx("tabular-nums", className)}>
      {format(value)}
    </span>
  );
}

/**
 * 스크롤·포인터에 따라 CSS 변수를 갱신한다 (리렌더 없음).
 *   --sy : 요소가 화면을 지나간 정도 (-1 ~ 1)
 *   --mx, --my : 포인터 위치 (-1 ~ 1, 마우스가 있는 기기에서만)
 * 스타일에서 calc(var(--sy) * 40px) 처럼 쓴다.
 */
export function useParallax(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const progress = (r.top + r.height / 2 - window.innerHeight / 2) / (window.innerHeight / 2 + r.height / 2);
      el.style.setProperty("--sy", Math.max(-1, Math.min(1, progress)).toFixed(3));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      el.style.setProperty("--my", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    if (finePointer) el.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      el.removeEventListener("pointermove", onMove);
    };
  }, [ref]);
}
