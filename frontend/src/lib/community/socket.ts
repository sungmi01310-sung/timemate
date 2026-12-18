"use client";

import { useEffect, useRef } from "react";
import type { Socket } from "socket.io-client";
import { getSocket } from "@/lib/socket";
import type { Comment } from "./types";

/**
 * 커뮤니티 실시간 이벤트 — 채팅과 같은 Socket.IO 연결(싱글톤)을 그대로 쓴다.
 * 로그인한 회원만 연결되므로, 비회원은 실시간 없이 REST 로만 본다.
 * 서버는 REST 저장이 끝난 뒤에만 이벤트를 보낸다 (docs/socket-events.md).
 */
export interface CommunityServerEvents {
  "post:updated": (e: { postId: number; kind: "edited" | "deleted" | "counts"; likeCount?: number; commentCount?: number }) => void;
  "comment:created": (e: { postId: number; comment: Comment; commentCount: number }) => void;
  "comment:updated": (e: { postId: number; comment: Comment }) => void;
  "comment:deleted": (e: { postId: number; commentId: number; parentId: number | null; commentCount: number }) => void;
  "group:updated": (e: { groupId: number }) => void;
  "challenge:updated": (e: { challengeId: number }) => void;
}
type Ack = { ok: boolean };
interface CommunityClientEvents {
  "community:join": (p: { postId: number }, ack: (r: Ack) => void) => void;
  "community:leave": (p: { postId: number }, ack: (r: Ack) => void) => void;
}
type CommunitySocket = Socket<CommunityServerEvents, CommunityClientEvents>;
const socketOf = () => getSocket() as unknown as CommunitySocket | null;

type Handlers = { [K in keyof CommunityServerEvents]?: CommunityServerEvents[K] } & {
  /** 재연결됨 — 끊겨 있는 동안 놓친 변경을 REST 로 다시 맞춘다 */
  resync?: () => void;
};

/** 이벤트 구독 — handlers 는 매 렌더 최신 값을 쓰고, 구독은 한 번만 한다 */
export function useCommunityEvents(handlers: Handlers, room?: { postId: number } | null) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });
  const postId = room?.postId ?? null;

  useEffect(() => {
    const s = socketOf();
    if (!s) return;
    const names = ["post:updated", "comment:created", "comment:updated", "comment:deleted", "group:updated", "challenge:updated"] as const;
    const raw = s as unknown as Socket; // 이벤트 이름별 핸들러를 한 번에 등록하기 위해 느슨한 타입으로
    const listeners = names.map((n) => {
      const fn = (e: unknown) => (ref.current[n] as ((e: unknown) => void) | undefined)?.(e);
      raw.on(n, fn);
      return [n, fn] as const;
    });
    const join = () => {
      if (postId && s.connected) s.timeout(5000).emit("community:join", { postId }, () => undefined);
    };
    let firstConnect = true;
    const onConnect = () => {
      join(); // 재연결 시 방에 다시 들어간다 (서버는 연결마다 방이 비어 있음)
      if (!firstConnect) ref.current.resync?.();
      firstConnect = false;
    };
    if (s.connected) firstConnect = false;
    join();
    s.on("connect", onConnect);
    return () => {
      for (const [n, fn] of listeners) raw.off(n, fn);
      s.off("connect", onConnect);
      if (postId && s.connected) s.timeout(5000).emit("community:leave", { postId }, () => undefined);
    };
  }, [postId]);
}
