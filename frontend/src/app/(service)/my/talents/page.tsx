import type { Metadata } from "next";
import { MyTalents } from "@/components/talents/MyTalents";

export const metadata: Metadata = { title: "내 재능 관리" };

export default function Page() {
  return <MyTalents />;
}
