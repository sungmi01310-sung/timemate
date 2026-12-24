import { createHash } from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { UploadException } from '../../common/exception/upload.exception.js';
import {
  UPLOAD_MAX_DIMENSION,
  UPLOAD_MAX_PIXELS,
  UPLOAD_MIN_DIMENSION,
} from '../../config/upload.constants.js';

// 메모리 사용 제한: 변환 결과 캐시를 쓰지 않고, 동시에 디코딩하는 스레드 수를 줄인다
sharp.cache(false);
sharp.concurrency(2);

/**
 * 파일 내용의 앞부분(매직 바이트)으로 실제 형식을 판별한다 (STEP 6 TalentImageStorage 에서 옮김).
 * 확장자·Content-Type 은 클라이언트가 바꿀 수 있으므로 믿지 않는다.
 */
export function detectImageType(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return 'jpg';
  if (
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'png';
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

const SHARP_FORMAT = { jpg: 'jpeg', png: 'png', webp: 'webp' } as const;

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
  sha256: string;
  sourceFormat: 'jpg' | 'png' | 'webp';
}

/**
 * 업로드 이미지 검증 + 재인코딩
 *
 * 1. 매직 바이트로 실제 형식 확인 (확장자·Content-Type 은 믿지 않음) — SVG·HTML·실행 파일은 여기서 걸린다
 * 2. 디코더가 읽은 형식이 매직 바이트와 같은지, 해상도가 범위 안인지 (픽셀 폭탄 방지: limitInputPixels)
 * 3. 전체 디코딩 → 방향 보정 → 긴 변 축소 → WEBP 로 다시 저장
 *    재인코딩 결과에는 EXIF(촬영 위치·기기 정보)·ICC 외 메타데이터가 들어가지 않는다.
 *    이미지 뒤에 덧붙인 다른 데이터(polyglot)도 버려진다.
 */
export async function processImage(
  buf: Buffer,
  maxEdge: number,
): Promise<ProcessedImage> {
  const magic = detectImageType(buf);
  if (!magic)
    throw new UploadException(
      'UNSUPPORTED_FILE_TYPE',
      'JPG, PNG, WEBP 이미지만 올릴 수 있어요.',
    );

  const options = {
    limitInputPixels: UPLOAD_MAX_PIXELS,
    failOn: 'error' as const,
    animated: false,
  };
  let meta: Metadata;
  try {
    meta = await sharp(buf, options).metadata();
  } catch {
    throw new UploadException(
      'INVALID_IMAGE',
      '이미지 파일을 읽을 수 없어요. 손상되지 않은 이미지를 올려 주세요.',
    );
  }
  if (meta.format !== SHARP_FORMAT[magic]) {
    throw new UploadException(
      'INVALID_IMAGE',
      '이미지 파일을 읽을 수 없어요. 손상되지 않은 이미지를 올려 주세요.',
    );
  }
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (
    w < UPLOAD_MIN_DIMENSION ||
    h < UPLOAD_MIN_DIMENSION ||
    w > UPLOAD_MAX_DIMENSION ||
    h > UPLOAD_MAX_DIMENSION ||
    w * h > UPLOAD_MAX_PIXELS
  ) {
    throw new UploadException(
      'IMAGE_DIMENSION_INVALID',
      `이미지 크기는 가로·세로 ${UPLOAD_MIN_DIMENSION}~${UPLOAD_MAX_DIMENSION}px 사이여야 해요.`,
    );
  }

  try {
    const { data, info } = await sharp(buf, options)
      .rotate()
      .resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return {
      data,
      width: info.width,
      height: info.height,
      sha256: createHash('sha256').update(data).digest('hex'),
      sourceFormat: magic,
    };
  } catch {
    throw new UploadException(
      'INVALID_IMAGE',
      '이미지 파일을 읽을 수 없어요. 손상되지 않은 이미지를 올려 주세요.',
    );
  }
}
