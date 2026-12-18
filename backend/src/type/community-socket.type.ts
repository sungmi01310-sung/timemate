import type { CommentResponse } from '../domain/response/community.response.js';
import type { ChatAck } from './chat.type.js';

/** 커뮤니티 Socket.IO 이벤트 (기존 채팅 소켓 연결을 그대로 사용) — docs/socket-events.md */
export interface PostRoomPayload {
  postId: number;
}

export interface CommunityServerToClientEvents {
  'post:updated': (e: { postId: number; kind: 'edited' | 'deleted' | 'counts'; likeCount?: number; commentCount?: number }) => void;
  'comment:created': (e: { postId: number; comment: CommentResponse; commentCount: number }) => void;
  'comment:updated': (e: { postId: number; comment: CommentResponse }) => void;
  'comment:deleted': (e: { postId: number; commentId: number; parentId: number | null; commentCount: number }) => void;
  'group:updated': (e: { groupId: number }) => void;
  'challenge:updated': (e: { challengeId: number }) => void;
}

export interface CommunityClientToServerEvents {
  'community:join': (p: PostRoomPayload, ack: (r: ChatAck<{ postId: number }>) => void) => void;
  'community:leave': (p: PostRoomPayload, ack: (r: ChatAck<{ postId: number }>) => void) => void;
}
