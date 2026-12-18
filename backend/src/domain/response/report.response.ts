import { ApiProperty } from '@nestjs/swagger';

/** 신고 접수 결과 — 처리 결과·다른 신고자 정보는 돌려주지 않는다 */
export class ReportResultResponse {
  @ApiProperty({ example: 3 })
  id: number;

  @ApiProperty({ example: 'OPEN', description: '접수됨 (관리자 처리 기능은 이후 단계)' })
  status: string;
}
