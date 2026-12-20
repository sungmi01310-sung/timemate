import { redirect } from "next/navigation";

/** 예전 주소 — 커뮤니티 활동은 /my/community 로 옮겼다 (STEP 10) */
export default function Page() {
  redirect("/my/community");
}
