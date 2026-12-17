import { createHash, randomBytes } from 'node:crypto';

/**
 * "15m", "7d", "3600" → 초 단위 숫자.
 * JWT 만료시간·Redis TTL·쿠키 maxAge 를 같은 값으로 맞추기 위해 사용한다.
 */
export function parseDurationToSeconds(value: string): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec(value.trim());
  if (!match) throw new Error(`잘못된 기간 형식입니다: ${value} (예: 15m, 7d)`);
  const amount = Number(match[1]);
  const unit = match[2] || 's';
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[unit as 's' | 'm' | 'h' | 'd'];
  return amount * multiplier;
}

/** 토큰 원문 대신 저장할 SHA-256 해시 (Redis 저장용) */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** 추측 불가능한 일회용 토큰 (32바이트 = 256bit) */
export const generateSecureToken = () => randomBytes(32).toString('base64url');
