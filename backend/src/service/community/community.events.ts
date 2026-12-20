import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { CommentResponse } from '../../domain/response/community.response.js';

/** 커뮤니티 실시간 이벤트 (서비스 → CommunityGateway) */
export interface CommunityEventMap {
  /** 글 수정·삭제·좋아요 수 변화 → post:{id} 방 */
  'post.updated': { postId: number; kind: 'edited' | 'deleted' | 'counts'; likeCount?: number; commentCount?: number };
  /** 댓글 — comment 는 보는 사람과 무관한 값 (liked=false, isAuthor=false) */
  'comment.created': { postId: number; comment: CommentResponse; commentCount: number };
  'comment.updated': { postId: number; comment: CommentResponse };
  'comment.deleted': { postId: number; commentId: number; parentId: number | null; commentCount: number };
  /** 모임·챌린지 — 관련 회원의 user:{id} 방에만 (상세 화면이 REST 로 다시 읽는 신호) */
  'group.updated': { groupId: number; memberIds: number[] };
  'challenge.updated': { challengeId: number; memberIds: number[] };
  /** STEP 11 알림 전용 (CommunityGateway 는 구독하지 않음) — 누른 사람·한 일을 알림 서비스에 알려준다 */
  'notify.postLiked': { postId: number; likerId: number };
  'notify.group': { groupId: number; actorId: number; action: 'join' | 'approve' | 'reject' | 'close' | 'complete'; targetId?: number; memberIds?: number[] };
}
export type CommunityEventName = keyof CommunityEventMap;

/**
 * 커뮤니티 이벤트 발행기 (TradeEvents 와 같은 Node 기본 EventEmitter 패턴)
 *
 * 서비스가 MySQL 저장(트랜잭션 커밋)에 성공한 "뒤에만" emit 한다.
 * 실패한 요청은 이벤트를 만들지 않으므로, 저장되지 않은 댓글이 다른 사람 화면에 나타나지 않는다.
 * 전달이 실패해도 저장된 데이터는 그대로이고, 클라이언트는 새로고침·재연결 시 REST 로 다시 맞춘다.
 */
@Injectable()
export class CommunityEvents {
  private readonly emitter = new EventEmitter();

  emit<K extends CommunityEventName>(name: K, payload: CommunityEventMap[K]) {
    this.emitter.emit(name, payload);
  }

  on<K extends CommunityEventName>(name: K, listener: (payload: CommunityEventMap[K]) => void) {
    this.emitter.on(name, listener);
    return () => this.emitter.off(name, listener);
  }
}
