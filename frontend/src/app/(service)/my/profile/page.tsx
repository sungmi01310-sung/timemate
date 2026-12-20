import type { Metadata } from "next";
import { ProfileEditor } from "@/components/my/ProfileEditor";

export const metadata: Metadata = { title: "프로필 관리" };

export default function Page() {
  return <ProfileEditor />;
}
