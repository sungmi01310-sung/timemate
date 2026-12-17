/**
 * 공통 성공 응답 형식 (학원 threetier 의 ApiResponse 재사용)
 * { success, message, data? }
 *
 * 실패 응답은 NestJS 기본 예외 형식을 그대로 사용한다.
 * { statusCode, message, error }
 */
export class ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;

  constructor(success: boolean, message: string, data?: T) {
    this.success = success;
    this.message = message;
    this.data = data;
  }
}
