import { MemberStatus } from '@prisma/client';

export const WITHDRAWN_NICKNAME = '탈퇴한 회원';

/** 거래·채팅·원장에 남는 상대방 이름 — 탈퇴한 회원은 비식별 닉네임 대신 "탈퇴한 회원" 으로 표시 */
export function displayNickname(m: { memberNickname: string; memberStatus?: MemberStatus }) {
  return m.memberStatus === MemberStatus.WITHDRAWN ? WITHDRAWN_NICKNAME : m.memberNickname;
}
