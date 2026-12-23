"use client";

import { useEffect, useRef } from "react";
import type { Socket } from "socket.io-client";
import { getSocket } from "@/lib/socket";
import { createPaymentEventFilter, type PaymentEventMeta } from "@/lib/realtime/payment-events";

/**
 * 마이페이지 실시간 갱신 — 채팅·커뮤니티와 같은 Socket.IO 연결(싱글톤)을 그대로 쓴다. 새 이벤트를 만들지 않는다.
 *
 * 서버는 DB 트랜잭션이 끝난 뒤에만 아래 이벤트를 보낸다. 이벤트에 담긴 값을 화면 숫자로 쓰지 않고,
 * "바뀌었다"는 신호로만 받아 REST 로 다시 조회한다 (서버가 최종 원본).
 *
 *   trade:updated   거래 상태 변경 (수락·확정·완료·취소·분쟁)
 *   wallet:updated  코인 잔액 변경
 *   group:updated / challenge:updated  모임·챌린지 변경 (같은 방에 있을 때만 옴)
 *
 * 여러 이벤트가 한꺼번에 와도(예: 확정 = trade + wallet) 0.4초 안의 신호는 한 번만 조회한다.
 * 재연결하면 끊긴 동안 놓친 변경을 맞추기 위해 한 번 다시 조회한다.
 * 거래·지갑 이벤트는 중복(eventId)·오래된 version 을 걸러낸다 (STEP 15, 서버는 최소 1회 전달).
 */
const EVENTS = ["trade:updated", "wallet:updated", "group:updated", "challenge:updated"] as const;
export type MyRealtimeEvent = (typeof EVENTS)[number];

export function useMyRealtime(onChange: () => void, events: readonly MyRealtimeEvent[] = EVENTS) {
  const ref = useRef(onChange);
  useEffect(() => {
    ref.current = onChange;
  });
  const key = events.join(",");

  useEffect(() => {
    const s = getSocket() as unknown as Socket | null;
    if (!s) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ref.current(), 400);
    };
    const fresh = createPaymentEventFilter();
    const names = key.split(",");
    const handlers = names.map((n) => {
      const h = (e?: PaymentEventMeta) => {
        if ((n === "trade:updated" || n === "wallet:updated") && !fresh(n, e)) return;
        fire();
      };
      s.on(n, h);
      return [n, h] as const;
    });
    let first = !s.connected;
    const onConnect = () => {
      if (!first) fire();
      first = false;
    };
    s.on("connect", onConnect);
    return () => {
      clearTimeout(timer);
      for (const [n, h] of handlers) s.off(n, h);
      s.off("connect", onConnect);
    };
  }, [key]);
}
