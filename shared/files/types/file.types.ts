export interface StoredFileReference {
  id: number;
  storedName: string;
  url: string;
}

export interface UploadedFileReference extends StoredFileReference {
  originalName?: string;
  mimeType?: string;
  size?: number;
}

export interface FileUploadResponse {
  success: boolean;
  id: number;
  storedName: string;
  url: string;
  sampleFiles?: unknown[];
}

export interface FileUploadProgress {
  loaded: number;
  total: number;
  percentage: number;
}

export type FileUploadItemStatus = 'queued' | 'uploading' | 'success' | 'error';

export interface FileUploadItemState {
  clientId: string;
  fileName: string;
  size: number;
  mimeType: string;
  status: FileUploadItemStatus;
  progress: number;
  error: string | null;
  fileRef: UploadedFileReference | null;
}

export type FileValidationErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_TYPE'
  | 'MAX_FILES_EXCEEDED'
  | 'INVALID_FILENAME';

export interface FileValidationError {
  code: FileValidationErrorCode;
  fileName: string;
  message: string;
  fileIndex?: number;
}

export interface FileValidationOptions {
  maxSizeBytes?: number;
  maxFiles?: number;
  allowedMimeTypes?: readonly string[];
  allowedExtensions?: readonly string[];
}

export type FileAttachmentResourceType = 'billing' | 'vehicle' | 'member' | 'insurance';

export type FilePreviewKind = 'image' | 'pdf' | 'other';

export type UploadFileMode = 'multipart' | 'binary';

export interface UploadFileOptions {
  onProgress?: (progress: FileUploadProgress) => void;
  signal?: AbortSignal;
  validation?: FileValidationOptions;
  skipValidation?: boolean;
  mode?: UploadFileMode;
}

export interface UploadMultipleFilesOptions {
  validation?: FileValidationOptions;
  existingCount?: number;
  concurrency?: number;
  signal?: AbortSignal;
  mode?: UploadFileMode;
  onFileProgress?: (file: File, index: number, progress: FileUploadProgress) => void;
  onFileComplete?: (file: File, index: number, result: UploadedFileReference) => void;
  onFileError?: (file: File, index: number, error: Error) => void;
}

export interface UploadMultipleFilesResult {
  uploaded: UploadedFileReference[];
  failed: Array<{ file: File; error: string }>;
}
