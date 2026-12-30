import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';

const isServerless = Boolean(process.env['NETLIFY'] || process.env['AWS_LAMBDA_FUNCTION_NAME']);
const UPLOAD_ROOT = process.env['STORAGE_DIR']
  ? path.resolve(process.env['STORAGE_DIR'])
  : isServerless
    ? '/tmp/lifehub-uploads'
    : path.resolve(process.cwd(), 'uploads');

export function ensureUploadRoot(): string {
  if (!fs.existsSync(UPLOAD_ROOT)) {
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
  }
  return UPLOAD_ROOT;
}

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export function safeResolveStorageKey(storageKey: string): string {
  const base = ensureUploadRoot();
  const safeName = path.basename(storageKey);
  const resolved = path.resolve(base, safeName);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

export function deleteStoredFile(storageKey: string): void {
  try {
    const filePath = safeResolveStorageKey(storageKey);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.error('Failed to remove stored file:', err);
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, ensureUploadRoot());
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 10);
    const key = `${crypto.randomUUID()}${ext}`;
    cb(null, key);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB limit
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Allowed: images, PDF, TXT, CSV, and Office documents.'));
      return;
    }
    cb(null, true);
  },
});
