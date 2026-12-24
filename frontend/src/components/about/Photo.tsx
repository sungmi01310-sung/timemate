import Image from "next/image";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/lib/format";
import { ABOUT_PHOTOS, type AboutPhotoKey } from "./photos";
import { MaskReveal } from "./scroll";

const TONE = {
  blue: "bg-[linear-gradient(150deg,#dfe8ff_0%,#c9dcfd_45%,#a9cdf8_100%)]",
  sky: "bg-[linear-gradient(150deg,#e8f5fe_0%,#cde9fc_50%,#a5d6f8_100%)]",
  ink: "bg-[linear-gradient(150deg,#2b3140_0%,#1d2230_60%,#17191d_100%)]",
} as const;

/**
 * 실사 사진 프레임 (마스크 등장 + 확대 전환 + 마우스 올리면 살짝 확대).
 * src 가 없으면 같은 자리에 브랜드 그래픽(그라데이션 구 + 분야 아이콘)을 보여 준다 — 가짜 인물 사진을 만들지 않는다.
 */
export function Photo({
  name,
  src,
  icon: Icon,
  tone = "blue",
  className,
  delay,
  priority,
}: {
  name: AboutPhotoKey;
  src: string | null;
  icon?: LucideIcon;
  tone?: keyof typeof TONE;
  className?: string;
  delay?: number;
  priority?: boolean;
}) {
  return (
    <MaskReveal className={cx("rounded-3xl", className)} delay={delay}>
      {src ? (
        // 원본 760×504 — 크기를 알려 주어 레이아웃 이동 없이 화면 폭에 맞는 크기로 받는다
        <Image
          src={src}
          alt={ABOUT_PHOTOS[name].alt}
          width={760}
          height={504}
          sizes="(min-width: 1024px) 45vw, 100vw"
          loading={priority ? "eager" : "lazy"}
          style={{ objectPosition: ABOUT_PHOTOS[name].position }}
          className="size-full object-cover transition-transform duration-[1200ms] ease-out group-hover/photo:scale-[1.05]"
        />
      ) : (
        <div aria-hidden className={cx("relative size-full overflow-hidden", TONE[tone])}>
          <span
            className={cx(
              "absolute -top-[12%] -right-[10%] aspect-square w-[70%] rounded-full blur-[2px]",
              tone === "ink"
                ? "bg-[radial-gradient(circle_at_32%_28%,#8fc9f7,#3867ed_55%,#1c2f7a_100%)] opacity-80"
                : "bg-[radial-gradient(circle_at_32%_28%,#ffffff,#9fd2f8_40%,#3867ed_95%)] opacity-90",
            )}
          />
          <span className="absolute -bottom-[16%] -left-[12%] aspect-square w-[56%] rounded-full bg-[radial-gradient(circle_at_32%_28%,#ffffff,#c9e8fc_45%,#60b8f2_100%)] opacity-80" />
          {Icon && (
            <Icon
              strokeWidth={1.2}
              className={cx("absolute bottom-[10%] right-[10%] size-[22%] transition-transform duration-700 group-hover/photo:-translate-y-1.5", tone === "ink" ? "text-white/70" : "text-white")}
            />
          )}
        </div>
      )}
    </MaskReveal>
  );
}
