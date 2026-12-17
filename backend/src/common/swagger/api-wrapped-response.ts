import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse as SwaggerResponse, getSchemaPath } from '@nestjs/swagger';

/**
 * Swagger 문서에 { success, message, data } 래핑 응답을 표시한다.
 * model 을 생략하면 data 없는 응답.
 */
export function ApiWrappedResponse(status: number, description: string, model?: Type<unknown>, message = '요청이 완료되었습니다.') {
  const properties: Record<string, object> = {
    success: { type: 'boolean', example: true },
    message: { type: 'string', example: message },
  };
  if (model) properties.data = { $ref: getSchemaPath(model) };

  return applyDecorators(
    ...(model ? [ApiExtraModels(model)] : []),
    SwaggerResponse({ status, description, schema: { type: 'object', properties } }),
  );
}

/** NestJS 기본 오류 응답 스키마 */
export function ApiErrorResponse(status: number, description: string, example = description) {
  return SwaggerResponse({
    status,
    description,
    schema: {
      type: 'object',
      properties: {
        statusCode: { type: 'number', example: status },
        message: { type: 'string', example },
        error: { type: 'string' },
      },
    },
  });
}
