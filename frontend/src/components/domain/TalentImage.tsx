"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/format";
import type { CategoryId } from "@/types";
import { CATEGORY_ICON } from "./meta";

/**
 * 카테고리별 기본 사진 후보 — 이미지를 등록하지 않은 재능·모임·챌린지에만 쓴다 (AI 생성 예시 사진, 실제 제공자 사진이 아님).
 * 같은 카테고리 카드가 나란히 있어도 같은 사진이 반복되지 않도록 여러 장 중 seed(재능·모임·챌린지 id)로 고른다.
 * 같은 항목은 어느 화면에서든 같은 사진이 나온다.
 * STEP 18: Blue & White 패키지(timemate-blue)를 앞에 두고, 반복을 줄이려고 기존 패키지(timemate) 사진도 후보로 남긴다.
 */
const BLUE = (p: string) => `/images/timemate-blue/${p}.webp`;
const IMG = (p: string) => `/images/timemate/${p}.webp`;
const CATEGORY_POOL: Record<CategoryId, string[]> = {
  dev: [...["category/dev", "talent/react-lesson", "community/coding-study"].map(BLUE), ...["talent/react-mentoring", "study/coding", "talent/spreadsheet"].map(IMG)],
  design: [...["category/design", "talent/ui-design", "about/creative-exchange"].map(BLUE), ...["talent/uiux-design", "study/design"].map(IMG)],
  video: [...["category/video", "talent/video-production", "talent/photography", "community/photo-walk"].map(BLUE), IMG("talent/video-editing")],
  music: [...["category/music", "talent/guitar-lesson"].map(BLUE), IMG("talent/guitar")],
  language: [...["category/language", "talent/english-conversation", "study/language-club"].map(BLUE), IMG("study/english")],
  hobby: [...["category/hobby", "talent/baking", "community/pottery-club", "challenge/project-complete"].map(BLUE), ...["talent/watercolor", "talent/sewing"].map(IMG)],
  sports: [...["category/sports", "talent/yoga", "study/running-club"].map(BLUE), IMG("challenge/exercise")],
  etc: ["category/etc", "about/learn-together", "about/time-sharing", "about/community-connection"].map(BLUE),
};

export function categoryDefaultImage(category: CategoryId, seed: number | string = 0) {
  const pool = CATEGORY_POOL[category] ?? CATEGORY_POOL.etc;
  const n = typeof seed === "number" ? seed : [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);
  return pool[Math.abs(Math.trunc(n)) % pool.length];
}

/**
 * 재능 대표 이미지.
 * - 업로드한 이미지가 있으면 그 이미지 (절대 덮어쓰지 않음)
 * - 이미지 없음·로딩 실패 → 카테고리 기본 사진 → 그것도 실패하면 카테고리 아이콘 (더 이상 요청하지 않음 — 무한 재시도 없음)
 * - 로딩 중 → 아이콘 + 은은한 shimmer
 * 크기·비율은 부모(className)가 정한다.
 */
export function TalentImage({
  src,
  category,
  seed,
  alt = "",
  className,
  iconClassName = "size-11",
}: {
  src?: string;
  category: CategoryId;
  /** 기본 사진 선택용 (항목 id). 없으면 카테고리 대표 사진 */
  seed?: number | string;
  alt?: string;
  className?: string;
  iconClassName?: string;
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  /** 0 = 업로드 이미지, 1 = 카테고리 기본 사진 */
  const [stage, setStage] = useState(src ? 0 : 1);
  // src·카테고리가 바뀌면 상태 초기화 (렌더 중 상태 조정 패턴)
  const [last, setLast] = useState({ src, category });
  if (last.src !== src || last.category !== category) {
    setLast({ src, category });
    setStatus("loading");
    setStage(src ? 0 : 1);
  }
  const current = stage === 0 ? src : categoryDefaultImage(category, seed);
  const fail = () => {
    if (stage === 0) {
      setStage(1);
      setStatus("loading");
    } else setStatus("error");
  };

  // 서버 렌더링된 <img> 는 React 가 이벤트를 연결하기 전에 로딩이 끝날 수 있다(onLoad/onError 유실).
  // 마운트 직후 이미 끝난 상태인지 직접 확인해서 반영한다.
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (!img || !img.complete) return;
    // 외부(DOM) 상태를 React 상태로 동기화하는 1회성 보정
    if (img.naturalWidth > 0) setStatus("loaded");
    else fail();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 이미지가 바뀔 때만 확인
  }, [current]);

  const Icon = CATEGORY_ICON[category];
  const showImage = !!current && status !== "error";

  return (
    <div className={cx("relative flex items-center justify-center overflow-hidden bg-secondary text-white/80", className)}>
      {(!showImage || status === "loading") && <Icon className={iconClassName} strokeWidth={1.5} aria-hidden />}
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          key={current}
          src={current}
          alt={stage === 0 ? alt : ""}
          loading="lazy"
          onLoad={() => setStatus("loaded")}
          onError={fail}
          className={cx(
            "absolute inset-0 size-full object-cover transition-[opacity,transform] duration-300 group-hover:scale-[1.03]",
            status === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
      {showImage && status === "loading" && <span className="absolute inset-0 animate-shimmer bg-white/5" aria-hidden />}
    </div>
  );
}
