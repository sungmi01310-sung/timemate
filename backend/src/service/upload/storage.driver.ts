import type { Readable } from 'node:stream';

/** 클라이언트가 저장소에 직접 올릴 때 쓰는 정보 — multipart/form-data 로 fields 를 먼저, 파일(file)을 마지막에 보낸다 */
export interface UploadTarget {
  method: 'POST';
  url: string;
  fields: Record<string, string>;
}

/**
 * 저장소 오류 — 사용자에게는 "잠시 후 다시" 만 알리고, 로그에는 오류 이름·HTTP 상태만 남긴다 (키·버킷·서명 X)
 * transient: 네트워크·시간 초과·요청 한도·5xx (제한적으로 재시도 가능)
 * permanent: 권한·인증 정보·버킷 설정 오류 (재시도해도 안 됨 — 운영자가 설정을 고쳐야 함)
 */
export class StorageError extends Error {
  constructor(
    readonly kind: 'transient' | 'permanent',
    readonly detail: string,
  ) {
    super(`storage ${kind}: ${detail}`);
    this.name = 'StorageError';
  }
}

export interface StoredObjectInfo {
  size: number;
}

/**
 * 저장소 드라이버 — S3 와 로컬 디스크가 같은 업로드 흐름을 쓰도록 하는 경계
 * (서비스 코드는 어느 저장소인지 모른다)
 */
export interface StorageDriver {
  readonly name: 'local' | 's3';
  readonly bucket: string | null;
  /** 정해진 key 에만, 정해진 형식·크기 이하로만 올릴 수 있는 짧은 업로드 대상 */
  createUploadTarget(
    key: string,
    contentType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<UploadTarget>;
  /** 없으면 null */
  headObject(key: string): Promise<StoredObjectInfo | null>;
  /** maxBytes 를 넘으면 읽지 않고 null 대신 오류 — 없으면 null */
  getObject(key: string, maxBytes: number): Promise<Buffer | null>;
  /** 서버가 만든 최종 객체 저장 — 같은 key 가 이미 있으면 덮어쓰지 않는다 */
  putObject(
    key: string,
    body: Buffer,
    contentType: string,
    sha256Hex: string,
  ): Promise<void>;
  /** 없어도 성공 (멱등) */
  deleteObject(key: string): Promise<void>;
  /** 짧게 유효한 조회 URL */
  createDownloadUrl(key: string, expiresInSeconds: number): Promise<string>;
  /** 로컬 드라이버만: 서버가 직접 내려주는 스트림 */
  openStream?(key: string): Readable | null;
}

export const STORAGE_DRIVER = Symbol('STORAGE_DRIVER');

/** 저장 경로 검사 — 서버가 만든 형식만 (경로 조작 차단) */
export const OBJECT_KEY_REGEX =
  /^(staging\/[a-z]+|profiles|talents|community|groups|challenges|chats)\/(?:\d{4}\/\d{2}\/)?[0-9a-f-]{36}(\.webp)?$/;
