export type {
  FileAttachmentResourceType,
  FilePreviewKind,
  FileUploadItemState,
  FileUploadItemStatus,
  FileUploadProgress,
  FileUploadResponse,
  FileValidationError,
  FileValidationErrorCode,
  FileValidationOptions,
  StoredFileReference,
  UploadFileMode,
  UploadFileOptions,
  UploadMultipleFilesOptions,
  UploadMultipleFilesResult,
  UploadedFileReference,
} from './types/file.types';

export {
  fileUploadResponseSchema,
  parseFileUploadResponse,
  parseStoredFileReference,
  parseStoredFileReferences,
  storedFileReferenceSchema,
} from './schemas/file.schema';

export {
  buildPublicFilePath,
  buildPublicUploadPath,
  extractFilenameFromFileUrl,
  formatFileSize,
  getFileDisplayName,
  getFilePreviewKind,
  resolvePublicFileUrl,
  toStoredFileReference,
} from './utils/file-url';

export {
  buildAcceptAttribute,
  DEFAULT_ALLOWED_EXTENSIONS,
  DEFAULT_ALLOWED_MIME_TYPES,
  DEFAULT_MAX_FILES,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  validateFile,
  validateFiles,
} from './utils/file-validation';

export {
  buildMetadataWithAttachments,
  dedupeFileReferences,
  extractResourceAttachments,
  withResourceAttachments,
} from './utils/resource-attachments';

export { uploadFile, uploadFiles } from './api/files.api';

export { useFileUpload, type UseFileUploadOptions } from './hooks/useFileUpload';
export { useFileAttachments, type UseFileAttachmentsOptions } from './hooks/useFileAttachments';

export { FilePreviewCard, type FilePreviewCardProps } from './components/FilePreviewCard';
export { FilePreviewList, type FilePreviewListProps } from './components/FilePreviewList';
export { FilePreviewModal, type FilePreviewModalProps, type PreviewableFile } from './components/FilePreviewModal';
export { FileUploader, type FileUploaderProps } from './components/FileUploader';
