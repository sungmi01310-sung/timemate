"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/common";
import { chatApi } from "@/lib/api/chat";
import { ApiError } from "@/lib/api/client";
import { toast } from "@/store/toastStore";

/** 예약 → 그 예약의 채팅방으로 이동 (방은 예약 신청 때 서버가 이미 만들어 둔다) */
export function ChatLinkButton({ bookingId, variant = "outline", size = "sm" }: { bookingId: number; variant?: ButtonVariant; size?: ButtonSize }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      const room = await chatApi.byBooking(bookingId);
      router.push(`/chat/${room.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "채팅방을 열지 못했어요. 잠시 후 다시 시도해 주세요.");
      setBusy(false);
    }
  };

  return (
    <Button variant={variant} size={size} leftIcon={<MessageCircle size={16} />} loading={busy} onClick={() => void go()}>
      채팅하기
    </Button>
  );
}
