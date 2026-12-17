/**
 * multer(메모리 저장)가 넘겨주는 업로드 파일 중 사용하는 필드만 정의
 * (@types/multer 를 추가 설치하지 않기 위해 필요한 부분만 직접 선언)
 */
export interface UploadedImageFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}
