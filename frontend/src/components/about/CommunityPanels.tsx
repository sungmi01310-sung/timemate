"use client";

import Link from "next/link";
import { ArrowUpRight, Flag, MessagesSquare, Users, type LucideIcon } from "lucide-react";
import { LineReveal } from "@/components/home/motion";
import { Photo } from "./Photo";
import type { AboutPhotoKey, AboutPhotoSrc } from "./photos";

const PANELS: { photo: AboutPhotoKey; icon: LucideIcon; title: string; desc: string; tags: string[]; href: string; cta: string; tone: "blue" | "sky" | "ink" }[] = [
  {
    photo: "community",
    icon: MessagesSquare,
    title: "커뮤니티",
    desc: "교환 후기, 배움 팁, 궁금한 점을 자유롭게 나누며 관심사가 비슷한 메이트와 이어져요.",
    tags: ["교환 후기", "재능 이야기", "질문"],
    href: "/community",
    cta: "커뮤니티 둘러보기",
    tone: "blue",
  },
  {
    photo: "group",
    icon: Users,
    title: "스터디 모임",
    desc: "같은 목표를 가진 사람들과 모임을 만들고, 정해진 기간 동안 함께 배우며 결과를 만들어요.",
    tags: ["온라인", "오프라인", "승인제·자유 참여"],
    href: "/community/groups",
    cta: "모임 찾아보기",
    tone: "ink",
  },
  {
    photo: "challenge",
    icon: Flag,
    title: "성장 챌린지",
    desc: "매일 조금씩 인증하며 습관을 만들어요. 서로의 인증을 보며 끝까지 해내도록 응원해요.",
    tags: ["매일 인증", "목표 달성", "함께 응원"],
    href: "/community/challenges",
    cta: "챌린지 참여하기",
    tone: "sky",
  },
];

/**
 * SECTION 06. Community — "함께 배우고, 함께 성장합니다."
 * PC: 세 장의 세로 사진 패널이 나란히 있고, 마우스를 올리거나 키보드로 들어간 패널이 넓게 펼쳐진다.
 * 태블릿·모바일: 패널을 위아래로 쌓아 모두 펼친 상태로 보여 준다.
 */
export function CommunityPanels({ photos }: { photos: AboutPhotoSrc }) {
  return (
    <section aria-labelledby="together-title" className="bg-gray-100 py-24 md:py-40">
      <div className="page-container">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <LineReveal id="together-title" className="text-section" lines={["함께 배우고,", "함께 성장합니다."]} />
          <p className="max-w-sm text-body-lg text-fg-secondary md:text-right">혼자 하기 어려운 배움도 함께라면 오래 갑니다. TIMEMATE의 세 가지 함께하는 방법이에요.</p>
        </div>

        <ul className="mt-14 flex flex-col gap-3 md:mt-20 lg:h-[600px] lg:flex-row">
          {PANELS.map((p, i) => {
            const Icon = p.icon;
            return (
              <li
                key={p.photo}
                className="group/photo relative h-[440px] overflow-hidden rounded-3xl transition-[flex-grow] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)] lg:h-auto lg:flex-[1_1_0] lg:hover:flex-[2.2_1_0] lg:focus-within:flex-[2.2_1_0] motion-reduce:transition-none"
              >
                <Photo name={p.photo} src={photos[p.photo]} icon={Icon} tone={p.tone} className="absolute inset-0 size-full rounded-3xl" delay={i * 120} />
                <span aria-hidden className="pointer-events-none absolute inset-0 rounded-3xl bg-[linear-gradient(to_top,rgb(14_18_28/0.82)_0%,rgb(14_18_28/0.25)_55%,transparent_80%)]" />

                <div className="absolute inset-x-0 bottom-0 flex flex-col p-6 text-white md:p-8">
                  <span className="text-body-sm font-semibold text-white/70 tabular-nums">0{i + 1}</span>
                  <h3 className="mt-2 text-[28px] font-extrabold tracking-[-0.03em] whitespace-nowrap md:text-[34px]">{p.title}</h3>
                  {/* 설명: 모바일은 항상, PC 는 펼쳐질 때 */}
                  <div className="grid transition-[grid-template-rows,opacity] duration-500 lg:grid-rows-[0fr] lg:opacity-0 lg:group-hover/photo:grid-rows-[1fr] lg:group-hover/photo:opacity-100 lg:group-focus-within/photo:grid-rows-[1fr] lg:group-focus-within/photo:opacity-100">
                    <div className="min-h-0 overflow-hidden">
                      <p className="mt-3 max-w-md text-body-md text-white/85">{p.desc}</p>
                      <ul className="mt-4 flex flex-wrap gap-1.5">
                        {p.tags.map((t) => (
                          <li key={t} className="rounded-full bg-white/15 px-3 py-1 text-caption font-semibold backdrop-blur">
                            {t}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <Link
                    href={p.href}
                    className="mt-5 inline-flex items-center gap-2 self-start rounded-full bg-white px-5 py-2.5 text-body-sm font-bold text-fg transition-colors hover:bg-point hover:text-white"
                  >
                    {p.cta}
                    <ArrowUpRight size={16} aria-hidden />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
