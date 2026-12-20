import type { Metadata } from "next";
import { AccountSettings } from "@/components/my/AccountSettings";

export const metadata: Metadata = { title: "계정 설정" };

export default function Page() {
  return <AccountSettings />;
}
