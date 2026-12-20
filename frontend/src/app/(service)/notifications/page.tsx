import { Suspense } from "react";
import type { Metadata } from "next";
import { NotificationCenter } from "@/components/notification/NotificationCenter";

export const metadata: Metadata = { title: "알림" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[40vh]" aria-busy="true" />}>
      <NotificationCenter />
    </Suspense>
  );
}
