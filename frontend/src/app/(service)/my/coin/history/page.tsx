import type { Metadata } from "next";
import { CoinHistory } from "@/components/coin/CoinHistory";

export const metadata: Metadata = { title: "코인 내역" };

export default function Page() {
  return <CoinHistory />;
}
