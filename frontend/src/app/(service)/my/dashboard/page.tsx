import { redirect } from "next/navigation";

/** 예전 주소 — 대시보드는 /my 로 옮겼다 (STEP 10) */
export default function Page() {
  redirect("/my");
}
