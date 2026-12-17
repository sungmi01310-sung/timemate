import type { Metadata } from "next";
import { CoinDashboard } from "@/components/coin/CoinDashboard";

export const metadata: Metadata = { title: "Time Coin" };

export default function Page() {
  return <CoinDashboard />;
}
