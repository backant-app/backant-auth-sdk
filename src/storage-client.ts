import type { AuthApiResult, AuthEnvironment } from "./client.js";

export type StorageAssetVisibility = "public" | "private" | "restricted";
export type StorageAssetType = "audio" | "image" | "video" | "file" | "custom";

export interface StorageAsset {
  id: string;
  type: StorageAssetType;
  mimeType: string;
  size: number;
  checksum: string;
  visibility: StorageAssetVisibility;
  status: string;
  createdAt: number;
  lastReferencedAt?: number;
  expiresAt?: number;
  createdBy: string;
  env: string;
  metadata: Record<string, unknown>;
  storageProvider: string;
  servePath: string;
}

export interface StorageListOptions {
  type?: StorageAssetType;
  visibility?: StorageAssetVisibility;
  search?: string;
  limit?: number;
  skip?: number;
}

export interface StorageUploadOptions {
  filename?: string;
  mimeType?: string;
  visibility?: StorageAssetVisibility;
  type?: StorageAssetType;
  metadata?: Record<string, unknown>;
  multipartThresholdBytes?: number;
  /**
   * Automatically compute SHA-256 on single-part uploads and reuse an identical
   * active asset owned by the same caller without re-uploading bytes (default: true).
   */
  deduplicate?: boolean;
  /**
   * Optional expiration lifetime in seconds for temporary/ephemeral assets.
   */
  ttlSeconds?: number;
  onProgress?: (percent: number) => void;
}

export interface StorageSignedUrlResult {
  assetId: string;
  url: string;
  mode: "presigned" | "proxy";
  provider: string;
  expiresAt: string;
}

export interface StorageClientConfig {
  baseUrl: string;
  serverId: string;
  env?: AuthEnvironment;
  getAuthHeaders: () => Record<string, string>;
}

const DEFAULT_MULTIPART_THRESHOLD = 10 * 1024 * 1024; // 10 MiB

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/$/, "");
}

function resolveTargetUrl(baseUrl: string, rawUrl: string): string {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return `${trimBaseUrl(baseUrl)}${rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`}`;
}

async function computeBlobSha256Hex(blob: Blob): Promise<string | undefined> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle || typeof blob.arrayBuffer !== "function") {
      return undefined;
    }
    const buffer = await blob.arrayBuffer();
    const digest = await subtle.digest("SHA-256", buffer);
    const bytes = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i]!.toString(16).padStart(2, "0");
    }
    return hex;
  } catch {
    return undefined;
  }
}

export function createStorageClient(config: StorageClientConfig) {
  const baseUrl = trimBaseUrl(config.baseUrl);
  const env = config.env || "dev";
  const storageBase = () =>
    `${baseUrl}/${encodeURIComponent(config.serverId)}/${encodeURIComponent(env)}/storage`;

  async function apiRequest<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<AuthApiResult<T>> {
    const response = await fetch(`${storageBase()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...config.getAuthHeaders(),
        ...(init.headers || {}),
      },
    });
    const payload = await response.json().catch(() => ({}));
    return payload as AuthApiResult<T>;
  }

  return {
    getAssetServeUrl: (assetId: string) =>
      `${baseUrl}/api/assets/${encodeURIComponent(assetId)}`,

    list: (options: StorageListOptions = {}) => {
      const qs = new URLSearchParams();
      if (options.type) qs.set("type", options.type);
      if (options.visibility) qs.set("visibility", options.visibility);
      if (options.search) qs.set("search", options.search);
      if (options.limit !== undefined) qs.set("limit", String(options.limit));
      if (options.skip !== undefined) qs.set("skip", String(options.skip));
      const query = qs.toString();
      return apiRequest<{ items: StorageAsset[]; total: number; totalBytes: number }>(
        query ? `/assets?${query}` : "/assets",
        { method: "GET" }
      );
    },

    get: (assetId: string) =>
      apiRequest<StorageAsset>(`/assets/${encodeURIComponent(assetId)}`, {
        method: "GET",
      }),

    getSignedUrl: (
      assetId: string,
      options?: { download?: boolean; expiresInSeconds?: number }
    ) =>
      apiRequest<StorageSignedUrlResult>(
        `/assets/${encodeURIComponent(assetId)}/signed-url`,
        {
          method: "POST",
          body: JSON.stringify({
            download: Boolean(options?.download),
            ...(options?.expiresInSeconds
              ? { expiresInSeconds: options.expiresInSeconds }
              : {}),
          }),
        }
      ),

    delete: (assetId: string) =>
      apiRequest<{ id: string; deleted: boolean }>(
        `/assets/${encodeURIComponent(assetId)}`,
        { method: "DELETE" }
      ),

    /**
     * Direct-to-R2 (or local dev receiver) upload supporting both single-part
     * presigned PUT and chunked multipart upload for large files.
     */
    upload: async (
      file: Blob,
      options: StorageUploadOptions = {}
    ): Promise<AuthApiResult<StorageAsset>> => {
      const filename =
        options.filename ||
        (typeof (file as File).name === "string" && (file as File).name
          ? (file as File).name
          : "upload.bin");
      const mimeType = options.mimeType || file.type || "application/octet-stream";
      const visibility = options.visibility || "private";
      const threshold =
        options.multipartThresholdBytes ?? DEFAULT_MULTIPART_THRESHOLD;

      if (file.size <= threshold) {
        const shouldDeduplicate = options.deduplicate !== false;
        const checksum = shouldDeduplicate
          ? await computeBlobSha256Hex(file)
          : undefined;

        const presign = await apiRequest<{
          uploadId: string;
          assetId: string;
          mode: "presigned" | "direct_proxy" | "deduplicated";
          uploadUrl: string;
          headers: Record<string, string>;
          asset?: StorageAsset;
        }>("/uploads/presign", {
          method: "POST",
          body: JSON.stringify({
            filename,
            mimeType,
            size: file.size,
            visibility,
            type: options.type,
            metadata: options.metadata,
            ...(checksum ? { checksum } : {}),
            deduplicate: shouldDeduplicate,
            ...(options.ttlSeconds !== undefined
              ? { ttlSeconds: options.ttlSeconds }
              : {}),
          }),
        });

        if (!presign.success || !presign.data) {
          return {
            success: false,
            error: presign.error || "Failed to initialize upload",
          };
        }

        if (presign.data.mode === "deduplicated" && presign.data.asset) {
          options.onProgress?.(100);
          return {
            success: true,
            data: presign.data.asset,
          };
        }

        const putHeaders: Record<string, string> = {
          ...(presign.data.headers || {}),
          ...(presign.data.mode === "direct_proxy" ? config.getAuthHeaders() : {}),
        };

        const putResp = await fetch(
          resolveTargetUrl(baseUrl, presign.data.uploadUrl),
          {
            method: "PUT",
            headers: putHeaders,
            body: file,
          }
        );

        if (!putResp.ok) {
          return {
            success: false,
            error: `Direct storage upload failed (HTTP ${putResp.status})`,
          };
        }

        options.onProgress?.(95);

        const completed = await apiRequest<StorageAsset>(
          `/uploads/${encodeURIComponent(presign.data.uploadId)}/complete`,
          {
            method: "POST",
            body: JSON.stringify(checksum ? { checksum } : {}),
          }
        );
        if (completed.success) options.onProgress?.(100);
        return completed;
      }

      // Multipart upload for large files
      const init = await apiRequest<{
        uploadId: string;
        mode: "presigned" | "direct_proxy";
        partSize: number;
        totalParts: number;
      }>("/uploads/multipart/init", {
        method: "POST",
        body: JSON.stringify({
          filename,
          mimeType,
          size: file.size,
          visibility,
          type: options.type,
          metadata: options.metadata,
        }),
      });

      if (!init.success || !init.data) {
        return {
          success: false,
          error: init.error || "Failed to initialize multipart upload",
        };
      }

      const { uploadId, mode, partSize, totalParts } = init.data;
      const completedParts: Array<{ partNumber: number; etag: string }> = [];

      try {
        for (let start = 1; start <= totalParts; start += 20) {
          const batch: number[] = [];
          for (let n = start; n < start + 20 && n <= totalParts; n++) {
            batch.push(n);
          }

          const signed = await apiRequest<{
            parts: Array<{ partNumber: number; uploadUrl: string }>;
          }>(`/uploads/multipart/${encodeURIComponent(uploadId)}/parts`, {
            method: "POST",
            body: JSON.stringify({ partNumbers: batch }),
          });

          if (!signed.success || !signed.data) {
            throw new Error(signed.error || "Failed to sign multipart chunks");
          }

          for (const part of signed.data.parts) {
            const byteStart = (part.partNumber - 1) * partSize;
            const byteEnd = Math.min(byteStart + partSize, file.size);
            const chunk = file.slice(byteStart, byteEnd);

            const putHeaders: Record<string, string> =
              mode === "direct_proxy"
                ? {
                    ...config.getAuthHeaders(),
                    "Content-Type": "application/octet-stream",
                  }
                : {};

            const putResp = await fetch(
              resolveTargetUrl(baseUrl, part.uploadUrl),
              {
                method: "PUT",
                headers: putHeaders,
                body: chunk,
              }
            );
            if (!putResp.ok) {
              throw new Error(
                `Multipart chunk #${part.partNumber} failed (HTTP ${putResp.status})`
              );
            }

            let etag = putResp.headers.get("etag")?.replace(/^"|"$/g, "") || "";
            if (!etag) {
              const json = (await putResp.json().catch(() => null)) as any;
              etag = json?.data?.etag || "";
            }
            if (!etag) {
              throw new Error(`Missing ETag for part #${part.partNumber}`);
            }
            completedParts.push({ partNumber: part.partNumber, etag });
            options.onProgress?.(
              Math.min(98, Math.round((completedParts.length / totalParts) * 100))
            );
          }
        }

        const completed = await apiRequest<StorageAsset>(
          `/uploads/multipart/${encodeURIComponent(uploadId)}/complete`,
          {
            method: "POST",
            body: JSON.stringify({ parts: completedParts }),
          }
        );
        if (completed.success) options.onProgress?.(100);
        return completed;
      } catch (err: any) {
        await apiRequest(
          `/uploads/multipart/${encodeURIComponent(uploadId)}/abort`,
          { method: "POST", body: JSON.stringify({}) }
        ).catch(() => {});
        return {
          success: false,
          error: err?.message || "Multipart upload failed",
        };
      }
    },
  };
}

export type StorageClient = ReturnType<typeof createStorageClient>;
