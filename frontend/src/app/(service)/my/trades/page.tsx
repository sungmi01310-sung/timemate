import type { Metadata } from "next";
import { BookingManager } from "@/components/bookings/BookingManager";

export const metadata: Metadata = { title: "거래 관리" };

export default function Page() {
  return <BookingManager />;
}
