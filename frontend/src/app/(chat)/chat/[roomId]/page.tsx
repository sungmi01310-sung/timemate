import { Suspense } from "react";
import { ChatRoomView } from "@/components/chat/ChatRoomView";

export const metadata = { title: "채팅방" };

export default function Page() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <ChatRoomView />
    </Suspense>
  );
}
