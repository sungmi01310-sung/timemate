import { BadRequestException } from '@nestjs/common';

/** 회원 관련 잘못된 요청 (학원 MemberException 재사용) */
export default class MemberException extends BadRequestException {
  constructor(message: string) {
    super(message);
  }
}
