import Image from "next/image";
import { BRAND, type BrandImage } from "@/lib/brandImages";

/**
 * Time Coin 이용 안내 (STEP 18) — /my/coin 하단
 * 정책 설명만 담는 정적 영역이다. 잔액·거래 상태는 위쪽 지갑·내역(서버 데이터)에서만 보여 준다.
 * 카드 대신 한 줄 띠 + 세로 구분선, 그래픽은 장식(alt 없음).
 */
const STEPS: { image: BrandImage; title: string; desc: string }[] = [
  { image: BRAND.coinStack, title: "나눈 시간만큼 쌓여요", desc: "재능을 1시간 나누고 거래가 완료되면 1 TC가 지갑에 들어와요." },
  { image: BRAND.coinLock, title: "확정되면 잠겨요", desc: "거래가 확정되면 필요한 코인이 잠기고, 약속이 끝날 때까지 다른 곳에 쓸 수 없어요." },
  { image: BRAND.coinExchange, title: "완료 후 정산돼요", desc: "양쪽이 완료를 확인하면 제공자에게 정산되고, 취소되면 정책에 따라 돌아와요." },
];

export function CoinGuide() {
  return (
    <section aria-labelledby="coin-guide-title" className="border-t border-divider pt-8">
      <h2 id="coin-guide-title" className="text-h3">Time Coin은 이렇게 움직여요</h2>
      <ol className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-0">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4 sm:flex-col sm:gap-3 sm:border-l sm:border-divider sm:px-6 sm:first:border-l-0 sm:first:pl-0">
            <Image src={s.image.src} alt="" aria-hidden placeholder="blur" sizes="(min-width: 640px) 200px, 112px" className="h-auto w-28 shrink-0 rounded-lg mix-blend-multiply sm:w-full sm:max-w-[200px]" />
            <div>
              <p className="text-body-sm font-bold text-point tabular-nums">0{i + 1}</p>
              <p className="mt-1 text-body-lg font-bold">{s.title}</p>
              <p className="mt-1 text-body-sm text-fg-secondary">{s.desc}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
