import { Suspense } from "react";
import type { Metadata } from "next";
import { TradeDetail } from "@/components/bookings/TradeDetail";

export const metadata: Metadata = { title: "거래 상세" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
      <TradeDetail />
    </Suspense>
  );
}
