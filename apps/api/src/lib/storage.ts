import { createWriteStream, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';

// ─── Interface ────────────────────────────────────────────────────────────────

export interface StorageProvider {
  /**
   * Upload a file buffer and return its public URL.
   */
  upload(key: string, buffer: Buffer, contentType: string): Promise<string>;

  /**
   * Delete a file by key.
   */
  delete(key: string): Promise<void>;

  /**
   * Return the public URL for a key without uploading.
   */
  publicUrl(key: string): string;
}

// ─── Local storage (development) ─────────────────────────────────────────────

export class LocalStorage implements StorageProvider {
  private readonly baseDir: string;
  private readonly baseUrl: string;

  constructor(
    baseDir = join(process.cwd(), 'public', 'cards'),
    baseUrl = `http://localhost:${process.env['PORT'] ?? '3001'}/public/cards`,
  ) {
    this.baseDir = baseDir;
    this.baseUrl = baseUrl;
    mkdirSync(baseDir, { recursive: true });
  }

  async upload(key: string, buffer: Buffer, _contentType: string): Promise<string> {
    const filePath = join(this.baseDir, key);
    mkdirSync(dirname(filePath), { recursive: true });
    await Readable.from(buffer).pipe(createWriteStream(filePath));
    // use pipeline for proper error propagation
    const { createReadStream } = await import('fs');
    await pipeline(createReadStream(filePath), createWriteStream(filePath + '.tmp'));
    // Simple write: overwrite
    await new Promise<void>((resolve, reject) => {
      const ws = createWriteStream(filePath);
      ws.write(buffer);
      ws.end();
      ws.on('finish', resolve);
      ws.on('error', reject);
    });
    return this.publicUrl(key);
  }

  async delete(key: string): Promise<void> {
    const { unlink } = await import('fs/promises');
    await unlink(join(this.baseDir, key)).catch(() => undefined);
  }

  publicUrl(key: string): string {
    return `${this.baseUrl}/${key}`;
  }
}

// ─── R2 / S3 storage ─────────────────────────────────────────────────────────

interface S3StorageConfig {
  bucket: string;
  region?: string;
  endpoint?: string;     // Cloudflare R2: https://<accountId>.r2.cloudflarestorage.com
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string; // Custom domain or auto-derived from endpoint
}

export class S3Storage implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBase: string;

  constructor(config: S3StorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region ?? 'auto',
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });

    this.publicBase =
      config.publicBaseUrl ??
      (config.endpoint
        ? `${config.endpoint}/${config.bucket}`
        : `https://${config.bucket}.s3.${config.region ?? 'us-east-1'}.amazonaws.com`);
  }

  async upload(key: string, buffer: Buffer, contentType: string): Promise<string> {
    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      },
    });
    await upload.done();
    return this.publicUrl(key);
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  publicUrl(key: string): string {
    return `${this.publicBase}/${key}`;
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

export function createStorageProvider(): StorageProvider {
  const provider = process.env['STORAGE_PROVIDER'] ?? 'local';

  if (provider === 'r2') {
    const accountId = process.env['R2_ACCOUNT_ID'];
    const accessKeyId = process.env['R2_ACCESS_KEY_ID'];
    const secretAccessKey = process.env['R2_SECRET_ACCESS_KEY'];
    const bucket = process.env['R2_BUCKET'] ?? 'op-table-cards';

    if (!accountId || !accessKeyId || !secretAccessKey) {
      throw new Error('R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required for R2 storage');
    }

    return new S3Storage({
      bucket,
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      accessKeyId,
      secretAccessKey,
    });
  }

  if (provider === 's3') {
    const accessKeyId = process.env['S3_ACCESS_KEY_ID'] ?? process.env['R2_ACCESS_KEY_ID'];
    const secretAccessKey = process.env['S3_SECRET_ACCESS_KEY'] ?? process.env['R2_SECRET_ACCESS_KEY'];
    const bucket = process.env['S3_BUCKET'] ?? process.env['R2_BUCKET'] ?? 'op-table-cards';
    const region = process.env['S3_REGION'] ?? 'us-east-1';

    if (!accessKeyId || !secretAccessKey) {
      throw new Error('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required for S3 storage');
    }

    return new S3Storage({ bucket, region, accessKeyId, secretAccessKey });
  }

  // Default: local
  return new LocalStorage();
}
