"use client";

import { io, type Socket } from "socket.io-client";
import { API_BASE_URL } from "@/lib/api/client";
import type { ClientToServerEvents, ServerToClientEvents } from "@/lib/chat/types";

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** 소켓 서버 주소 — 기본은 API 서버와 같은 출처 (http://localhost:4000), 경로 /socket.io */
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? new URL(API_BASE_URL).origin;

let socket: ChatSocket | null = null;

/**
 * Socket.IO 싱글톤 (학원 utill/socket.ts 패턴을 보완)
 *
 * - 지연 생성: 모듈을 import 해도 연결하지 않는다 → 서버 렌더링(SSR)에서 안전
 * - autoConnect: false → 로그인 확인 후 ChatConnection 이 connect() 한다. 로그아웃 시 disconnect()
 * - withCredentials: HttpOnly 쿠키(accessToken)를 브라우저가 자동으로 보낸다.
 *   토큰을 JS 로 읽거나 URL Query String 에 넣지 않는다.
 * - React Strict Mode 에서 effect 가 두 번 실행돼도 같은 인스턴스를 쓴다.
 */
export function getSocket(): ChatSocket | null {
  if (typeof window === "undefined") return null;
  socket ??= io(SOCKET_URL, {
    path: "/socket.io",
    autoConnect: false,
    withCredentials: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
  });
  return socket;
}
