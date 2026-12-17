import type { Metadata } from "next";
import { BookingManager } from "@/components/bookings/BookingManager";

export const metadata: Metadata = { title: "신청 관리" };

export default function Page() {
  return <BookingManager />;
}
