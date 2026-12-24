import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ChatService } from './chat.service.js';
import { ChatError } from '../../type/chat.type.js';

const room = (status = 'CONFIRMED') => ({
  id: 4,
  bookingId: 31,
  lastMessageId: 100,
  booking: {
    id: 31,
    status,
    talentTitle: '영상 편집',
    startAt: new Date('2026-12-22T10:00:00Z'),
    endAt: new Date('2026-12-22T12:00:00Z'),
    requiredTimeCoin: 2,
    meetingType: 'ONLINE',
    requesterId: 20,
    providerId: 10,
    requester: { id: 20, memberNickname: '신청자', memberProfile: null },
    provider: { id: 10, memberNickname: '제공자', memberProfile: null },
  },
  participants: [
    { memberId: 20, lastReadMessageId: 90 },
    { memberId: 10, lastReadMessageId: 100 },
  ],
});

const msg = (
  id: number,
  senderId: number | null,
  clientMessageId: string | null = null,
) => ({
  id,
  roomId: 4,
  type: senderId === null ? 'SYSTEM' : 'TEXT',
  senderId,
  content: 'hi',
  clientMessageId,
  systemPayload: null,
  createdAt: new Date('2026-12-18T01:00:00Z'),
});

const CID = 'client-0001';

function setup(status = 'CONFIRMED') {
  const repo = {
    findRoomForMember: vi.fn((roomId: number, memberId: number) =>
      Promise.resolve(
        roomId === 4 && (memberId === 10 || memberId === 20)
          ? room(status)
          : null,
      ),
    ),
    findOwnMessageByClientId: vi.fn().mockResolvedValue(null),
    createTextMessage: vi.fn((_r: number, s: number, _c: string, cid: string) =>
      Promise.resolve(msg(101, s, cid)),
    ),
    messageInRoom: vi.fn().mockResolvedValue({ id: 1 }),
    moveReadForward: vi.fn().mockResolvedValue(true),
    findParticipant: vi.fn().mockResolvedValue({ lastReadMessageId: 100 }),
    unreadByRoom: vi.fn().mockResolvedValue(new Map([[4, 0]])),
    findMessages: vi.fn(),
    findMessagesByIds: vi.fn().mockResolvedValue([]),
  };
  const redis = { increment: vi.fn().mockResolvedValue(1) };
  const presence = {
    onlineMap: vi.fn().mockResolvedValue(new Map()),
    lastSeen: vi.fn().mockResolvedValue(null),
  };
  const service = new ChatService(
    repo as never,
    redis as never,
    presence as never,
  );
  return { repo, redis, service };
}

describe('ChatService.send', () => {
  it('저장된 메시지를 돌려준다 (내용은 앞뒤 공백 제거, 보낸 사람은 인증 정보의 id)', async () => {
    const { repo, service } = setup();
    const r = await service.send(20, 4, '  안녕하세요  ', CID);
    expect(repo.createTextMessage).toHaveBeenCalledWith(
      4,
      20,
      '안녕하세요',
      CID,
      undefined,
    );
    expect(r.duplicate).toBe(false);
    expect(r.message.senderId).toBe(20);
  });

  it.each([
    ['빈 문자열', '   '],
    ['문자열이 아님', 123],
  ])('%s → 400', async (_n, content) => {
    const { repo, service } = setup();
    await expect(service.send(20, 4, content, CID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('1000자 초과 → MESSAGE_TOO_LONG (재시도 불가), 저장하지 않음', async () => {
    const { repo, service } = setup();
    await expect(
      service.send(20, 4, 'a'.repeat(1001), CID),
    ).rejects.toMatchObject({ code: 'MESSAGE_TOO_LONG' });
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('같은 clientMessageId 에 다른 내용 → MESSAGE_CONFLICT', async () => {
    const { repo, service } = setup();
    repo.findOwnMessageByClientId.mockResolvedValue(msg(77, 20, CID)); // 저장된 내용은 "hi"
    const err = await service
      .send(20, 4, '다른 내용', CID)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChatError);
    expect(err).toMatchObject({ code: 'MESSAGE_CONFLICT' });
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('같은 clientMessageId 를 다른 방에 → MESSAGE_CONFLICT', async () => {
    const { repo, service } = setup();
    repo.findOwnMessageByClientId.mockResolvedValue({
      ...msg(77, 20, CID),
      roomId: 5,
    });
    await expect(service.send(20, 4, 'hi', CID)).rejects.toMatchObject({
      code: 'MESSAGE_CONFLICT',
    });
  });

  it('동시 요청에서 진 쪽(P2002)이 다른 내용이면 MESSAGE_CONFLICT', async () => {
    const { repo, service } = setup();
    repo.createTextMessage.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      }),
    );
    repo.findOwnMessageByClientId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(msg(88, 20, CID));
    await expect(service.send(20, 4, '다른 내용', CID)).rejects.toMatchObject({
      code: 'MESSAGE_CONFLICT',
    });
  });

  it('Prisma 저장 오류 → DATABASE_ERROR (재시도 가능, 내부 정보 없음)', async () => {
    const { repo, service } = setup();
    repo.createTextMessage.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Deadlock found', {
        code: 'P2034',
        clientVersion: 'x',
      }),
    );
    const err = await service.send(20, 4, 'hi', CID).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'DATABASE_ERROR' });
    expect((err as Error).message).not.toContain('Deadlock');
  });

  it('Redis 장애 시에도 전송 제한은 서버 메모리로 계속 동작 (채팅은 계속)', async () => {
    const { repo, redis, service } = setup();
    redis.increment.mockRejectedValue(new Error('redis down'));
    for (let i = 0; i < 10; i++)
      await service.send(20, 4, 'hi', `client-00${10 + i}`);
    expect(repo.createTextMessage).toHaveBeenCalledTimes(10);
    const err = await service
      .send(20, 4, 'hi', 'client-0099')
      .catch((e: unknown) => e);
    expect((err as HttpException).getStatus()).toBe(429);
  });

  it('1000자는 허용', async () => {
    const { service } = setup();
    await expect(
      service.send(20, 4, 'a'.repeat(1000), CID),
    ).resolves.toBeTruthy();
  });

  it('clientMessageId 형식 오류 → 400', async () => {
    const { service } = setup();
    await expect(service.send(20, 4, 'hi', 'bad id!')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('참여자가 아니면 404 (방 존재 여부를 알려주지 않음)', async () => {
    const { repo, service } = setup();
    await expect(service.send(99, 4, 'hi', CID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('같은 clientMessageId 재전송 → 새로 저장하지 않고 기존 메시지 반환', async () => {
    const { repo, redis, service } = setup();
    repo.findOwnMessageByClientId.mockResolvedValue(msg(77, 20, CID));
    const r = await service.send(20, 4, 'hi', CID);
    expect(r.duplicate).toBe(true);
    expect(r.message.id).toBe(77);
    expect(repo.createTextMessage).not.toHaveBeenCalled();
    expect(redis.increment).not.toHaveBeenCalled(); // 재전송은 전송 제한에 세지 않는다
  });

  it('동시에 같은 clientMessageId 저장 (P2002) → 먼저 저장된 메시지 반환', async () => {
    const { repo, service } = setup();
    repo.createTextMessage.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      }),
    );
    repo.findOwnMessageByClientId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(msg(88, 20, CID));
    const r = await service.send(20, 4, 'hi', CID);
    expect(r).toMatchObject({ duplicate: true, message: { id: 88 } });
  });

  it('연속 전송 제한 초과 → 429, 저장하지 않음', async () => {
    const { repo, redis, service } = setup();
    redis.increment.mockResolvedValue(11);
    const err = await service.send(20, 4, 'hi', CID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(429);
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it.each(['REJECTED', 'CANCELLED'])(
    '%s 거래 채팅방은 읽기 전용 → 409',
    async (status) => {
      const { repo, service } = setup(status);
      await expect(service.send(20, 4, 'hi', CID)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repo.createTextMessage).not.toHaveBeenCalled();
    },
  );

  it('DB 저장 실패는 그대로 실패 (성공으로 돌려주지 않음)', async () => {
    const { repo, service } = setup();
    repo.createTextMessage.mockRejectedValue(new Error('db down'));
    await expect(service.send(20, 4, 'hi', CID)).rejects.toThrow('db down');
  });
});

describe('ChatService.read', () => {
  it('다른 방의 메시지 id → 400', async () => {
    const { repo, service } = setup();
    repo.messageInRoom.mockResolvedValue(null);
    await expect(service.read(20, 4, 500)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(repo.moveReadForward).not.toHaveBeenCalled();
  });

  it('뒤로 가는 요청은 changed=false (저장된 위치 유지)', async () => {
    const { repo, service } = setup();
    repo.moveReadForward.mockResolvedValue(false);
    const r = await service.read(20, 4, 50);
    expect(r).toMatchObject({ changed: false, lastReadMessageId: 100 });
  });

  it('id 형식 오류 → 400', async () => {
    const { service } = setup();
    await expect(service.read(20, 4, '5')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('ChatService.toMessage', () => {
  it('다른 사람의 clientMessageId 는 노출하지 않는다', () => {
    const { service } = setup();
    expect(
      service.toMessage(msg(1, 20, CID) as never, 10).clientMessageId,
    ).toBeNull();
    expect(
      service.toMessage(msg(1, 20, CID) as never, 20).clientMessageId,
    ).toBe(CID);
  });
});

// ── STEP 16 — 채팅 이미지 첨부 ──
describe('ChatService.send — 이미지 첨부', () => {
  const FILE = '3f2c9a4e-1b7d-4c55-9e1a-6f1c2b3d4e5f';

  it('파일 ID 만 받고, 설명 없이 이미지만 보낼 수 있다', async () => {
    const { repo, service } = setup();
    await service.send(20, 4, '', CID, FILE);
    expect(repo.createTextMessage).toHaveBeenCalledWith(4, 20, '', CID, FILE);
  });

  it.each([
    ['UUID 형식 아님', 'not-a-uuid'],
    ['숫자', 123],
    ['Base64 이미지', 'data:image/png;base64,iVBORw0KGgo='],
  ])('잘못된 첨부 값(%s) → ATTACHMENT_INVALID, 저장하지 않음', async (_n, value) => {
    const { repo, service } = setup();
    await expect(service.send(20, 4, '사진', CID, value)).rejects.toMatchObject({ code: 'ATTACHMENT_INVALID' });
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('재전송인데 첨부가 다르면 MESSAGE_CONFLICT', async () => {
    const { repo, service } = setup();
    repo.findOwnMessageByClientId.mockResolvedValueOnce({ ...msg(101, 20, CID), content: '', attachment: { publicId: FILE, width: 10, height: 10 } });
    await expect(service.send(20, 4, '', CID, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).rejects.toMatchObject({ code: 'MESSAGE_CONFLICT' });
  });

  it('재전송이고 첨부가 같으면 저장된 메시지를 그대로 돌려준다', async () => {
    const { repo, service } = setup();
    repo.findOwnMessageByClientId.mockResolvedValueOnce({ ...msg(101, 20, CID), content: '', attachment: { publicId: FILE, width: 10, height: 10 } });
    const r = await service.send(20, 4, '', CID, FILE);
    expect(r.duplicate).toBe(true);
    expect(repo.createTextMessage).not.toHaveBeenCalled();
  });

  it('응답에는 파일 ID·크기만 (서명 URL·저장 경로 없음)', () => {
    const { service } = setup();
    const m = service.toMessage({ ...msg(5, 20), type: 'IMAGE', attachment: { publicId: FILE, width: 640, height: 480 } } as never, 10);
    expect(m.attachment).toEqual({ id: FILE, width: 640, height: 480 });
    expect(JSON.stringify(m)).not.toMatch(/staging|chats\//);
  });
});
