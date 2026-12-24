"use client";

import { create } from "zustand";
import { chatApi } from "@/lib/api/chat";
import { ApiError, refreshSession } from "@/lib/api/client";
import { getSocket, type ChatSocket } from "@/lib/socket";
import { kstNowIso } from "@/lib/chat/format";
import { CHAT_PAGE_SIZE, SEND_TIMEOUT_MS, TYPING_EXPIRE_MS } from "@/lib/chat/policy";
import type { ChatAck, ChatAttachment, ChatErrorCode, ChatJoinedEvent, ChatMessage, ChatRoomDetail, ChatRoomFilter, ChatRoomSummary, UiMessage } from "@/lib/chat/types";
import { refreshWallet } from "./walletStore";
import { createPaymentEventFilter } from "@/lib/realtime/payment-events";
import { expireSession, useAuthStore } from "./authStore";

/**
 * 채팅 상태 (Zustand)
 *
 * 원칙
 * - 서버(MySQL)가 원본. 메시지·안 읽은 수·예약 상태는 서버 응답으로만 바꾼다. localStorage 에 저장하지 않는다.
 * - 메시지는 id 기준으로 합친다 → 실시간 수신과 REST 조회가 겹쳐도 중복되지 않는다.
 * - 방 입장 순서: chat:join(ack) → REST 최신 조회 → id 로 합치기
 *   입장 이후 도착한 실시간 메시지는 이미 합쳐져 있고, 그 전 메시지는 REST 결과에 들어 있어 누락이 없다.
 * - 재연결: 방 다시 입장 → 마지막 id 이후 메시지(after) 조회 → 목록·안 읽은 수·지갑·거래 다시 조회
 */

/**
 * 연결 상태 (STEP 14)
 * idle 로그인 전·로그아웃 / connecting 첫 연결 중 / connected / reconnecting 끊겨서 자동 재연결 중
 * disconnected 브라우저가 오프라인 / auth_failed 인증 실패(다시 로그인 필요) / error 서버가 연결을 거절(동시 접속 초과 등)
 */
export type ConnectionState = "idle" | "connecting" | "connected" | "reconnecting" | "disconnected" | "auth_failed" | "error";

export interface RoomMessages {
  items: UiMessage[];
  hasMoreBefore: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error: string | null;
}

interface ChatState {
  connection: ConnectionState;
  /** error·auth_failed 일 때 화면에 보여 줄 이유 */
  connectionError: string | null;
  memberId: number | null;

  rooms: ChatRoomSummary[];
  roomsStatus: "idle" | "loading" | "ready" | "error";
  roomsQuery: { filter: ChatRoomFilter; q: string };
  unreadTotal: number;

  activeRoomId: number | null;
  details: Record<number, ChatRoomDetail>;
  /** 방 조회 실패 (404 = 없음·권한 없음) */
  detailError: Record<number, { status: number; message: string }>;
  messages: Record<number, RoomMessages>;
  myLastRead: Record<number, number | null>;
  counterpartRead: Record<number, number | null>;
  presence: Record<number, boolean>;
  /** 상대 마지막 접속 종료 시각 (오프라인일 때) */
  lastSeen: Record<number, string | null>;
  /** 방별 지금 입력 중인 상대 memberId */
  typing: Record<number, number | null>;
  /** 거래 이벤트를 받을 때마다 증가 → 거래 패널이 서버에서 다시 조회 */
  tradeVersion: Record<number, number>;
}

const initial: ChatState = {
  connection: "idle",
  connectionError: null,
  lastSeen: {},
  memberId: null,
  rooms: [],
  roomsStatus: "idle",
  roomsQuery: { filter: "all", q: "" },
  unreadTotal: 0,
  activeRoomId: null,
  details: {},
  detailError: {},
  messages: {},
  myLastRead: {},
  counterpartRead: {},
  presence: {},
  typing: {},
  tradeVersion: {},
};

export const useChatStore = create<ChatState>()(() => initial);
const set = useChatStore.setState;
const get = useChatStore.getState;

// ───────────────────────── 메시지 합치기 ─────────────────────────

const omit = <T,>(rec: Record<number, T>, key: number) => Object.fromEntries(Object.entries(rec).filter(([k]) => Number(k) !== key)) as Record<number, T>;

const toUi = (m: ChatMessage): UiMessage => ({ ...m, key: `m${m.id}`, sendState: "sent" });

/** id 로 합치고 정렬. 저장 전(전송 중·실패) 메시지는 맨 뒤에 유지 */
export function mergeMessages(current: UiMessage[], incoming: ChatMessage[]): UiMessage[] {
  const byId = new Map<number, UiMessage>();
  const pending: UiMessage[] = [];
  for (const m of current) {
    if (m.id === null) pending.push(m);
    else byId.set(m.id, m);
  }
  for (const m of incoming) byId.set(m.id, toUi(m));
  // 서버에 저장된 내 메시지와 같은 clientMessageId 를 가진 임시 메시지는 제거
  const savedClientIds = new Set([...byId.values()].map((m) => m.clientMessageId).filter(Boolean));
  const stillPending = pending.filter((p) => !savedClientIds.has(p.clientMessageId));
  return [...[...byId.values()].sort((a, b) => (a.id ?? 0) - (b.id ?? 0)), ...stillPending];
}

const EMPTY_ROOM: RoomMessages = { items: [], hasMoreBefore: false, loading: false, loadingOlder: false, error: null };

function patchRoom(roomId: number, patch: Partial<RoomMessages>) {
  set((s) => ({ messages: { ...s.messages, [roomId]: { ...EMPTY_ROOM, ...s.messages[roomId], ...patch } } }));
}

function addMessages(roomId: number, incoming: ChatMessage[]) {
  const cur = get().messages[roomId]?.items ?? [];
  patchRoom(roomId, { items: mergeMessages(cur, incoming) });
}

const lastSavedId = (roomId: number) => {
  const items = get().messages[roomId]?.items ?? [];
  for (let i = items.length - 1; i >= 0; i--) if (items[i].id !== null) return items[i].id;
  return null;
};

// ───────────────────────── 소켓 연결 ─────────────────────────

let bound = false;
let everConnected = false;
let lastServerError: ChatErrorCode | null = null;
let refreshingAuth = false;
let authRetries = 0;
let errorRetryTimer: ReturnType<typeof setTimeout> | null = null;
const typingTimers = new Map<number, ReturnType<typeof setTimeout>>();

/** ack 를 기다리는 emit — 연결이 없거나 시간 초과면 실패 결과로 바꾼다 (예외를 던지지 않음) */
function emitAck<T>(socket: ChatSocket, emitter: (s: ChatSocket) => Promise<unknown>): Promise<ChatAck<T>> {
  if (!socket.connected) return Promise.resolve({ ok: false, code: "OFFLINE", message: "연결이 끊겨 있어요. 다시 연결되면 자동으로 보내요.", retryable: true });
  return emitter(socket).then(
    (r) => {
      const ack = r as ChatAck<T>;
      // 이전 서버(STEP 7)는 retryable 을 보내지 않았다 → 코드로 판단
      if (!ack.ok && ack.retryable === undefined) return { ...ack, retryable: ["RATE_LIMITED", "INTERNAL", "DATABASE_ERROR", "AUTH_EXPIRED"].includes(ack.code) };
      return ack;
    },
    // 시간 초과 = 결과를 모름 (서버에 저장됐을 수도 있음). 같은 clientMessageId 로 다시 보내면 서버가 중복 없이 처리한다
    () => ({ ok: false, code: "TIMEOUT", message: "서버 응답을 확인하지 못했어요. 다시 연결되면 자동으로 확인해요.", retryable: true }),
  );
}

/** 토큰 만료 → refresh 1회 후 재연결. 서버가 거절하면 로그인 상태를 정리하고, 서버에 닿지 못하면 로그인은 유지한다 */
async function recoverAuth(socket: ChatSocket) {
  if (refreshingAuth) return;
  // refresh 는 성공하는데 소켓 인증이 계속 실패하면(계정 제한 등) 무한 재시도하지 않는다
  if (++authRetries > 2) {
    set({ connection: "auth_failed", connectionError: "실시간 연결 인증에 실패했어요. 다시 로그인해 주세요." });
    return;
  }
  refreshingAuth = true;
  try {
    const refreshed = await refreshSession();
    if (refreshed === "ok") socket.connect();
    else if (refreshed === "expired") {
      set({ connection: "auth_failed", connectionError: "로그인이 만료되었어요." });
      expireSession();
    } else {
      // 서버에 닿지 못함 → 로그인은 유지하고 잠시 뒤 다시 시도
      set({ connection: "reconnecting" });
      authRetries--;
      setTimeout(() => get().memberId !== null && !socket.connected && socket.connect(), 5000);
    }
  } finally {
    refreshingAuth = false;
  }
}

function bindSocket(socket: ChatSocket) {
  if (bound) return; // Strict Mode 에서 두 번 호출돼도 리스너는 한 번만
  bound = true;

  socket.on("connect", () => {
    const reconnect = everConnected;
    everConnected = true;
    lastServerError = null;
    authRetries = 0;
    set({ connection: "connected", connectionError: null });
    void resync(reconnect);
  });

  // 브라우저 네트워크 상태 — 오프라인이면 "재연결 중" 대신 사실대로 보여 주고, 돌아오면 바로 다시 연결
  if (typeof window !== "undefined") {
    window.addEventListener("offline", () => {
      if (get().memberId !== null) set({ connection: "disconnected" });
    });
    window.addEventListener("online", () => {
      if (get().memberId === null) return;
      if (!socket.connected) {
        set({ connection: "reconnecting" });
        if (!socket.active) socket.connect();
      }
    });
  }

  socket.on("disconnect", (reason) => {
    if (get().memberId === null) return set({ connection: "idle" });
    set({ connection: typeof navigator !== "undefined" && !navigator.onLine ? "disconnected" : "reconnecting", typing: {} });
    // 서버가 끊은 경우(만료·로그아웃)는 자동 재연결되지 않는다
    if (reason === "io server disconnect") {
      if (lastServerError === "AUTH_EXPIRED") void recoverAuth(socket);
      else void useAuthStore.getState().restore().then(() => useAuthStore.getState().isLoggedIn && socket.connect());
    }
  });

  socket.on("connect_error", (err) => {
    const code = (err as Error & { data?: { code?: ChatErrorCode } }).data?.code;
    if (code === "AUTH_EXPIRED" || code === "UNAUTHENTICATED") return void recoverAuth(socket);
    if (socket.active) return set({ connection: typeof navigator !== "undefined" && !navigator.onLine ? "disconnected" : "reconnecting" }); // 서버 미기동·네트워크 → socket.io 가 자동 재시도
    // 서버 미들웨어가 거절(동시 접속 초과 등) → socket.io 는 자동 재시도하지 않는다. 이유를 보여 주고 30초 뒤 한 번 더
    set({ connection: "error", connectionError: err.message || "실시간 연결을 할 수 없어요." });
    if (errorRetryTimer) clearTimeout(errorRetryTimer);
    errorRetryTimer = setTimeout(() => get().memberId !== null && !socket.connected && socket.connect(), 30_000);
  });

  socket.on("chat:error", (e) => {
    lastServerError = e.code;
  });

  socket.on("message:new", (m) => {
    addMessages(m.roomId, [m]);
    if (m.senderId !== null) clearTyping(m.roomId);
  });

  socket.on("chat:updated", ({ room, unreadTotal }) => {
    set((s) => {
      const { filter, q } = s.roomsQuery;
      const exists = s.rooms.some((r) => r.id === room.id);
      const fits = exists || (filter === "all" && !q);
      const rooms = fits ? sortRooms([room, ...s.rooms.filter((r) => r.id !== room.id)]) : s.rooms;
      const detail = s.details[room.id];
      return {
        rooms,
        unreadTotal,
        details: detail ? { ...s.details, [room.id]: { ...detail, ...room } } : s.details,
        myLastRead: { ...s.myLastRead, [room.id]: Math.max(room.lastReadMessageId ?? 0, s.myLastRead[room.id] ?? 0) || null },
      };
    });
  });

  socket.on("message:read", ({ roomId, memberId, lastReadMessageId }) => {
    if (memberId === get().memberId) {
      set((s) => ({ myLastRead: { ...s.myLastRead, [roomId]: Math.max(lastReadMessageId, s.myLastRead[roomId] ?? 0) } }));
    } else {
      set((s) => ({ counterpartRead: { ...s.counterpartRead, [roomId]: Math.max(lastReadMessageId, s.counterpartRead[roomId] ?? 0) } }));
    }
  });

  socket.on("typing:updated", ({ roomId, memberId, typing }) => {
    if (memberId === get().memberId) return;
    if (!typing) return clearTyping(roomId);
    set((s) => ({ typing: { ...s.typing, [roomId]: memberId } }));
    clearTimeout(typingTimers.get(roomId));
    // 상대가 stop 을 못 보내고 나가도 5초 뒤 자동으로 사라진다
    typingTimers.set(roomId, setTimeout(() => clearTyping(roomId), TYPING_EXPIRE_MS));
  });

  socket.on("presence:updated", ({ memberId, online, lastSeenAt }) => {
    set((s) => ({
      presence: { ...s.presence, [memberId]: online },
      lastSeen: { ...s.lastSeen, [memberId]: online ? null : (lastSeenAt ?? s.lastSeen[memberId] ?? null) },
      rooms: s.rooms.map((r) => (r.counterpart.id === memberId ? { ...r, counterpartOnline: online } : r)),
    }));
  });

  const fresh = createPaymentEventFilter();
  socket.on("trade:updated", (e) => {
    if (!fresh("trade", e)) return;
    const { bookingId } = e;
    set((s) => ({ tradeVersion: { ...s.tradeVersion, [bookingId]: (s.tradeVersion[bookingId] ?? 0) + 1 } }));
  });

  socket.on("wallet:updated", (e) => {
    if (fresh("wallet", e)) refreshWallet();
  });
}

function clearTyping(roomId: number) {
  clearTimeout(typingTimers.get(roomId));
  typingTimers.delete(roomId);
  set((s) => ({ typing: { ...s.typing, [roomId]: null } }));
}

const sortRooms = (rooms: ChatRoomSummary[]) =>
  [...rooms].sort((a, b) => (b.lastMessage?.id ?? 0) - (a.lastMessage?.id ?? 0) || b.id - a.id);

/** 로그인 확인 후 호출 (ChatConnection) */
export function connectChat(memberId: number) {
  const socket = getSocket();
  if (!socket) return;
  if (get().memberId !== null && get().memberId !== memberId) disconnectChat(); // 다른 계정으로 바뀜
  bindSocket(socket);
  set({ memberId, connection: socket.connected ? "connected" : "connecting" });
  if (!socket.connected && !socket.active) socket.connect();
  void loadUnread();
}

/** 로그아웃·세션 만료 시 — 소켓을 끊고 채팅 상태를 모두 비운다 */
export function disconnectChat() {
  const socket = getSocket();
  everConnected = false;
  authRetries = 0;
  if (errorRetryTimer) clearTimeout(errorRetryTimer);
  set({ ...initial });
  socket?.disconnect();
  for (const t of typingTimers.values()) clearTimeout(t);
  typingTimers.clear();
}

/** (재)연결 직후: 열려 있는 방 다시 입장 + 누락 복구 */
async function resync(reconnect: boolean) {
  const roomId = get().activeRoomId;
  if (roomId !== null) {
    await joinRoom(roomId);
    if (reconnect) await catchUp(roomId);
  }
  if (reconnect) resendUncertain();
  if (reconnect) {
    void loadUnread();
    if (get().roomsStatus !== "idle") void loadRooms(get().roomsQuery.filter, get().roomsQuery.q);
    refreshWallet();
    // 끊긴 동안 거래 상태가 바뀌었을 수 있으므로 열린 거래 패널을 다시 조회
    const bookingId = roomId !== null ? get().details[roomId]?.bookingId : undefined;
    if (bookingId) set((s) => ({ tradeVersion: { ...s.tradeVersion, [bookingId]: (s.tradeVersion[bookingId] ?? 0) + 1 } }));
  }
}

async function joinRoom(roomId: number) {
  const socket = getSocket();
  if (!socket?.connected) return;
  const ack = await emitAck<ChatJoinedEvent>(socket, (s) => s.timeout(SEND_TIMEOUT_MS).emitWithAck("chat:join", { roomId }));
  if (ack.ok) {
    set((s) => ({
      counterpartRead: { ...s.counterpartRead, [roomId]: Math.max(ack.data.counterpartLastReadMessageId ?? 0, s.counterpartRead[roomId] ?? 0) || null },
      details: s.details[roomId]
        ? { ...s.details, [roomId]: { ...s.details[roomId], counterpartOnline: ack.data.counterpartOnline, counterpartLastSeenAt: ack.data.counterpartLastSeenAt ?? null } }
        : s.details,
    }));
  }
}

/** 마지막으로 받은 id 이후 메시지 조회 (재연결 시 누락분) */
async function catchUp(roomId: number) {
  const after = lastSavedId(roomId);
  if (after === null) return void loadLatest(roomId);
  try {
    let cursor = after;
    for (let i = 0; i < 5; i++) {
      const page = await chatApi.messages(roomId, { after: cursor, limit: 50 });
      addMessages(roomId, page.items);
      if (!page.hasMoreAfter || page.items.length === 0) return;
      cursor = page.items[page.items.length - 1].id;
    }
    // 너무 많이 밀렸으면 최신부터 다시 보여준다
    await loadLatest(roomId, true);
  } catch {
    // 다음 재연결·새로고침 때 다시 맞춘다
  }
}

// ───────────────────────── 조회 ─────────────────────────

export async function loadRooms(filter: ChatRoomFilter = "all", q = "") {
  set({ roomsQuery: { filter, q }, roomsStatus: get().rooms.length ? get().roomsStatus : "loading" });
  try {
    const rooms = await chatApi.rooms(filter, q);
    const cur = get().roomsQuery;
    if (cur.filter !== filter || cur.q !== q) return; // 늦게 도착한 이전 검색 결과는 버린다
    set((s) => ({ rooms, roomsStatus: "ready", presence: { ...s.presence, ...Object.fromEntries(rooms.map((r) => [r.counterpart.id, r.counterpartOnline])) } }));
  } catch {
    set({ roomsStatus: "error" });
  }
}

export async function loadUnread() {
  try {
    set({ unreadTotal: await chatApi.unreadCount() });
  } catch {
    // 배지는 표시만 생략
  }
}

async function loadLatest(roomId: number, replace = false) {
  const page = await chatApi.messages(roomId, { limit: CHAT_PAGE_SIZE });
  const cur = replace ? (get().messages[roomId]?.items ?? []).filter((m) => m.id === null) : (get().messages[roomId]?.items ?? []);
  patchRoom(roomId, { items: mergeMessages(cur, page.items), hasMoreBefore: page.hasMoreBefore, loading: false, error: null });
}

/** 방 열기: 입장 → 상세·최신 메시지 조회 → 합치기 */
export async function openRoom(roomId: number) {
  set({ activeRoomId: roomId });
  const had = get().messages[roomId]?.items.length;
  patchRoom(roomId, { loading: !had, error: null });
  await joinRoom(roomId); // 소켓이 아직 없으면 connect 시 resync 에서 입장
  try {
    const [detail] = await Promise.all([chatApi.room(roomId), loadLatest(roomId)]);
    if (get().activeRoomId !== roomId) return;
    set((s) => ({
      details: { ...s.details, [roomId]: detail },
      detailError: omit(s.detailError, roomId),
      myLastRead: { ...s.myLastRead, [roomId]: Math.max(detail.lastReadMessageId ?? 0, s.myLastRead[roomId] ?? 0) || null },
      counterpartRead: { ...s.counterpartRead, [roomId]: Math.max(detail.counterpartLastReadMessageId ?? 0, s.counterpartRead[roomId] ?? 0) || null },
      presence: { ...s.presence, [detail.counterpart.id]: s.presence[detail.counterpart.id] ?? detail.counterpartOnline },
      lastSeen: { ...s.lastSeen, [detail.counterpart.id]: s.lastSeen[detail.counterpart.id] ?? detail.counterpartLastSeenAt ?? null },
    }));
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    const message = e instanceof ApiError ? e.message : "채팅을 불러오지 못했어요.";
    set((s) => ({ detailError: { ...s.detailError, [roomId]: { status, message } } }));
    patchRoom(roomId, { loading: false, error: message });
  }
}

export function closeRoom(roomId: number) {
  if (get().activeRoomId !== roomId) return;
  set({ activeRoomId: null });
  const socket = getSocket();
  if (socket?.connected) socket.emit("typing:stop", { roomId });
  // chat:leave 는 ack 를 기다리지 않는다 (화면 이동을 막지 않음)
  if (socket?.connected) void socket.timeout(SEND_TIMEOUT_MS).emitWithAck("chat:leave", { roomId }).catch(() => undefined);
}

/** 위로 스크롤 — 가장 오래된 id 이전 메시지 */
export async function loadOlder(roomId: number) {
  const room = get().messages[roomId];
  if (!room || room.loadingOlder || !room.hasMoreBefore) return;
  const first = room.items.find((m) => m.id !== null)?.id;
  if (!first) return;
  patchRoom(roomId, { loadingOlder: true });
  try {
    const page = await chatApi.messages(roomId, { before: first, limit: CHAT_PAGE_SIZE });
    patchRoom(roomId, { items: mergeMessages(get().messages[roomId]?.items ?? [], page.items), hasMoreBefore: page.hasMoreBefore, loadingOlder: false });
  } catch {
    patchRoom(roomId, { loadingOlder: false });
    throw new Error("이전 메시지를 불러오지 못했어요.");
  }
}

// ───────────────────────── 전송 ─────────────────────────

const newClientId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * 전송 — 화면에 "전송 중"으로 먼저 보이고, 서버 ack 로 완료/실패를 바꾼다
 * 이미지: 파일은 저장소에 먼저 올리고(uploadFile) 여기에는 파일 ID 만 보낸다. Socket.IO 로 파일 내용(Base64·바이너리)을 보내지 않는다.
 */
export function sendMessage(roomId: number, content: string, image?: { attachment: ChatAttachment; localPreviewUrl?: string }) {
  const memberId = get().memberId;
  if (memberId === null) return;
  const clientMessageId = newClientId();
  const temp: UiMessage = {
    id: null,
    key: clientMessageId,
    roomId,
    type: image ? "IMAGE" : "TEXT",
    senderId: memberId,
    content,
    clientMessageId,
    attachment: image?.attachment ?? null,
    localPreviewUrl: image?.localPreviewUrl,
    systemPayload: null,
    createdAt: kstNowIso(),
    sendState: "sending",
  };
  patchRoom(roomId, { items: [...(get().messages[roomId]?.items ?? []), temp] });
  void deliver(roomId, clientMessageId, content, image?.attachment.id);
}

/** 실패한 메시지 다시 보내기 — 같은 clientMessageId 를 쓰므로 서버에 두 번 저장되지 않는다 */
export function retryMessage(roomId: number, clientMessageId: string) {
  const msg = get().messages[roomId]?.items.find((m) => m.key === clientMessageId);
  if (!msg || msg.sendState !== "failed" || msg.retryable === false) return;
  updatePending(roomId, clientMessageId, { sendState: "sending", error: undefined, uncertain: false });
  void deliver(roomId, clientMessageId, msg.content, msg.attachment?.id);
}

export function discardMessage(roomId: number, clientMessageId: string) {
  patchRoom(roomId, { items: (get().messages[roomId]?.items ?? []).filter((m) => m.key !== clientMessageId || m.id !== null) });
}

function updatePending(roomId: number, key: string, patch: Partial<UiMessage>) {
  patchRoom(roomId, { items: (get().messages[roomId]?.items ?? []).map((m) => (m.key === key && m.id === null ? { ...m, ...patch } : m)) });
}

async function deliver(roomId: number, clientMessageId: string, content: string, attachmentId?: string) {
  const socket = getSocket();
  if (!socket) return;
  const ack = await emitAck<{ message: ChatMessage; duplicate: boolean }>(socket, (s) => s.timeout(SEND_TIMEOUT_MS).emitWithAck("message:send", attachmentId ? { roomId, content, clientMessageId, attachmentId } : { roomId, content, clientMessageId }));
  if (ack.ok) {
    addMessages(roomId, [ack.data.message]); // 같은 clientMessageId 임시 메시지는 mergeMessages 가 교체
    set((s) => ({ myLastRead: { ...s.myLastRead, [roomId]: Math.max(ack.data.message.id, s.myLastRead[roomId] ?? 0) } }));
  } else {
    const uncertain = ack.code === "TIMEOUT" || ack.code === "OFFLINE" || ack.code === "AUTH_EXPIRED";
    updatePending(roomId, clientMessageId, { sendState: "failed", error: ack.message, retryable: ack.retryable, uncertain });
    if (ack.code === "AUTH_EXPIRED") lastServerError = "AUTH_EXPIRED";
  }
}

/**
 * 재연결 직후: 결과를 모르는 메시지(시간 초과·연결 끊김)를 같은 clientMessageId 로 다시 보낸다.
 * 이미 저장됐으면 서버가 저장된 메시지를 돌려주고(duplicate), 아니면 이번에 저장된다 → 어느 쪽이든 1건.
 */
function resendUncertain() {
  for (const [roomId, room] of Object.entries(get().messages)) {
    for (const m of room.items) {
      if (m.id === null && m.sendState === "failed" && m.uncertain && m.clientMessageId) {
        updatePending(Number(roomId), m.key, { sendState: "sending", error: undefined, uncertain: false });
        void deliver(Number(roomId), m.clientMessageId, m.content, m.attachment?.id);
      }
    }
  }
}

// ───────────────────────── 읽음·입력 중 ─────────────────────────

/** 화면에 보이는 마지막 메시지까지 읽음 (앞으로만, 서버가 최종 판단) */
export function markRead(roomId: number) {
  const last = lastSavedId(roomId);
  const mine = get().myLastRead[roomId] ?? 0;
  if (last === null || last <= mine) return;
  const socket = getSocket();
  if (!socket?.connected) return; // 재연결 후 화면이 다시 호출한다
  set((s) => ({ myLastRead: { ...s.myLastRead, [roomId]: last } }));
  void emitAck<{ lastReadMessageId: number | null; unreadTotal: number }>(socket, (s) => s.timeout(SEND_TIMEOUT_MS).emitWithAck("message:read", { roomId, lastReadMessageId: last })).then((ack) => {
    if (ack.ok) set({ unreadTotal: ack.data.unreadTotal });
    else set((s) => ({ myLastRead: { ...s.myLastRead, [roomId]: mine || null } })); // 실패 → 다음에 다시 시도
  });
}

export function sendTyping(roomId: number, typing: boolean) {
  const socket = getSocket();
  if (socket?.connected) socket.emit(typing ? "typing:start" : "typing:stop", { roomId });
}
