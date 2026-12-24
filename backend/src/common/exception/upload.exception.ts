import { HttpException, HttpStatus } from '@nestjs/common';

/** 업로드·외부 저장소 오류 코드 (응답 본문 code). 메시지는 사용자용 한국어 — AWS 내부 오류·키·버킷 이름은 넣지 않는다 */
export type UploadErrorCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'INVALID_IMAGE'
  | 'IMAGE_DIMENSION_INVALID'
  | 'INVALID_UPLOAD_REQUEST'
  | 'UPLOAD_NOT_FOUND'
  | 'UPLOAD_EXPIRED'
  | 'UPLOAD_IN_PROGRESS'
  | 'FILE_NOT_FOUND'
  | 'FILE_IN_USE'
  | 'FILE_NOT_USABLE'
  | 'TOO_MANY_UPLOADS'
  | 'STORAGE_UNAVAILABLE';

const SPEC: Record<UploadErrorCode, [HttpStatus, boolean]> = {
  UNSUPPORTED_FILE_TYPE: [HttpStatus.BAD_REQUEST, false],
  FILE_TOO_LARGE: [HttpStatus.PAYLOAD_TOO_LARGE, false],
  INVALID_IMAGE: [HttpStatus.UNPROCESSABLE_ENTITY, false],
  IMAGE_DIMENSION_INVALID: [HttpStatus.UNPROCESSABLE_ENTITY, false],
  INVALID_UPLOAD_REQUEST: [HttpStatus.BAD_REQUEST, false],
  /** 완료 요청을 받았는데 저장소에 아직 파일이 없음 — 업로드를 다시 하고 완료 요청 */
  UPLOAD_NOT_FOUND: [HttpStatus.CONFLICT, true],
  UPLOAD_EXPIRED: [HttpStatus.GONE, false],
  UPLOAD_IN_PROGRESS: [HttpStatus.CONFLICT, true],
  FILE_NOT_FOUND: [HttpStatus.NOT_FOUND, false],
  FILE_IN_USE: [HttpStatus.CONFLICT, false],
  FILE_NOT_USABLE: [HttpStatus.CONFLICT, false],
  TOO_MANY_UPLOADS: [HttpStatus.TOO_MANY_REQUESTS, true],
  STORAGE_UNAVAILABLE: [HttpStatus.SERVICE_UNAVAILABLE, true],
};

/** 기존 오류 형식({ statusCode, message, error })에 code·retryable 을 더한다 (STEP 15 PaymentException 과 같은 모양) */
export class UploadException extends HttpException {
  constructor(
    readonly code: UploadErrorCode,
    message: string,
  ) {
    const [status, retryable] = SPEC[code];
    super(
      {
        statusCode: status,
        message,
        error: HttpStatus[status],
        code,
        retryable,
      },
      status,
    );
  }
}
