"use client";

import type { ReactNode } from "react";
import { useParams } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { EmptyState } from "@/components/common";
import { cx } from "@/lib/format";
import { ChatRoomList } from "./ChatRoomList";

/**
 * 채팅 화면 틀
 * - 데스크톱(xl): 목록 | 메시지 | 거래 패널 3단
 * - 태블릿(md~xl): 목록 | 메시지 2단, 거래 패널은 오른쪽 drawer
 * - 모바일(md 미만): /chat 은 목록만, /chat/:id 는 메시지만 (거래 패널은 하단 시트)
 */
export function ChatShell({ children }: { children: ReactNode }) {
  const params = useParams<{ roomId?: string }>();
  const activeRoomId = params.roomId && /^\d+$/.test(params.roomId) ? Number(params.roomId) : null;
  const inRoom = params.roomId !== undefined;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 border-divider 2xl:border-x">
      <ChatRoomList
        activeRoomId={activeRoomId}
        className={cx("w-full border-r border-divider md:w-[300px] lg:w-[340px] md:shrink-0", inRoom && "max-md:hidden")}
      />
      <div className={cx("flex min-w-0 flex-1 flex-col", !inRoom && "max-md:hidden")}>{children}</div>
    </div>
  );
}

/** 방을 고르지 않았을 때 (태블릿·데스크톱 오른쪽 영역) */
export function ChatEmpty() {
  return (
    <div className="flex flex-1 items-center justify-center bg-bg p-6">
      <EmptyState
        icon={<MessageCircle size={28} />}
        illustration="chat"
        title="채팅방을 선택해 주세요"
        description="예약을 신청하거나 받으면 거래 채팅방이 자동으로 만들어져요. 거래 진행 상황도 채팅방에서 함께 확인할 수 있어요."
      />
    </div>
  );
}
