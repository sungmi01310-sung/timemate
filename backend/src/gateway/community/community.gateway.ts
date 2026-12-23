import { HttpException, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayInit,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { PostService } from '../../service/community/post.service.js';
import { CommunityEvents } from '../../service/community/community.events.js';
import {
  RETRYABLE,
  type ChatAck,
  type ChatErrorCode,
  type SocketData,
} from '../../type/chat.type.js';
import type {
  CommunityClientToServerEvents,
  CommunityServerToClientEvents,
} from '../../type/community-socket.type.js';

type CommunityServer = Server<
  CommunityClientToServerEvents,
  CommunityServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type CommunitySocket = Socket<
  CommunityClientToServerEvents,
  CommunityServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const postRoom = (postId: number) => `post:${postId}`;
const userRoom = (memberId: number) => `user:${memberId}`;

function postIdOf(payload: unknown): number | null {
  const id = (payload as { postId?: unknown } | null)?.postId;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * 커뮤니티 Gateway — 기존 채팅과 같은 Socket.IO 서버·연결·쿠키 인증을 그대로 쓴다.
 * (연결 인증 미들웨어는 ChatGateway 가 등록하고, socket.data.memberId 는 서버가 넣은 값만 쓴다)
 *
 * - community:join / leave: 게시글 방(post:{id}) 입장·퇴장. 한 연결은 게시글 방 1개만 (이동하면 이전 방에서 나감)
 * - DB 저장은 REST(서비스)에서 끝나고, 여기서는 CommunityEvents 를 받아 해당 방에만 전달한다.
 *   → 전체 broadcast 없음. 모임·챌린지는 관련 회원 user:{id} 방에만.
 * - 소켓 이벤트로 글·댓글을 저장하지 않는다 (게이트웨이에 비즈니스 로직 없음)
 */
@WebSocketGateway()
export class CommunityGateway implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() server: CommunityServer;

  private readonly logger = new Logger('CommunityGateway');
  private readonly unsubscribers: (() => void)[] = [];

  constructor(
    private readonly postService: PostService,
    private readonly events: CommunityEvents,
  ) {}

  afterInit() {
    const on = this.unsubscribers;
    on.push(
      this.events.on('post.updated', (e) =>
        this.server.to(postRoom(e.postId)).emit('post:updated', e),
      ),
    );
    on.push(
      this.events.on('comment.created', (e) =>
        this.server.to(postRoom(e.postId)).emit('comment:created', e),
      ),
    );
    on.push(
      this.events.on('comment.updated', (e) =>
        this.server.to(postRoom(e.postId)).emit('comment:updated', e),
      ),
    );
    on.push(
      this.events.on('comment.deleted', (e) =>
        this.server.to(postRoom(e.postId)).emit('comment:deleted', e),
      ),
    );
    on.push(
      this.events.on('group.updated', (e) => {
        if (e.memberIds.length)
          this.server
            .to([...new Set(e.memberIds)].map(userRoom))
            .emit('group:updated', { groupId: e.groupId });
      }),
    );
    on.push(
      this.events.on('challenge.updated', (e) => {
        if (e.memberIds.length)
          this.server
            .to([...new Set(e.memberIds)].map(userRoom))
            .emit('challenge:updated', { challengeId: e.challengeId });
      }),
    );
  }

  onModuleDestroy() {
    for (const off of this.unsubscribers) off();
  }

  /** 인증·만료 확인 후 처리 — 예외는 ack 실패로 (연결은 유지) */
  private async guard<T>(
    client: CommunitySocket,
    fn: () => Promise<T>,
  ): Promise<ChatAck<T>> {
    const fail = (code: ChatErrorCode, message: string) => ({
      ok: false as const,
      code,
      message,
      retryable: RETRYABLE[code],
    });
    if (!client.data.memberId)
      return fail('UNAUTHENTICATED', '로그인이 필요해요.');
    if (Date.now() >= client.data.exp * 1000)
      return fail('AUTH_EXPIRED', '로그인이 만료되었습니다.');
    try {
      return { ok: true, data: await fn() };
    } catch (e) {
      if (e instanceof HttpException) {
        const s = e.getStatus();
        return fail(s === 400 ? 'VALIDATION' : 'NOT_FOUND', e.message);
      }
      this.logger.error(
        e instanceof Error ? (e.stack ?? e.message) : String(e),
      );
      return fail('INTERNAL', '일시적인 오류가 발생했어요.');
    }
  }

  @SubscribeMessage('community:join')
  join(
    @ConnectedSocket() client: CommunitySocket,
    @MessageBody() payload: unknown,
  ) {
    return this.guard(client, async () => {
      const postId = postIdOf(payload);
      if (!postId)
        throw new HttpException('게시글 정보가 올바르지 않아요.', 400);
      await this.postService.assertReadable(postId); // 없거나 삭제된 글이면 404/410
      for (const room of client.rooms)
        if (room.startsWith('post:') && room !== postRoom(postId))
          await client.leave(room);
      await client.join(postRoom(postId));
      return { postId };
    });
  }

  @SubscribeMessage('community:leave')
  leave(
    @ConnectedSocket() client: CommunitySocket,
    @MessageBody() payload: unknown,
  ) {
    return this.guard(client, async () => {
      const postId = postIdOf(payload);
      if (!postId)
        throw new HttpException('게시글 정보가 올바르지 않아요.', 400);
      await client.leave(postRoom(postId));
      return { postId };
    });
  }
}
