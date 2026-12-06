/**
 * Turns a picked File into the parts the backend stores: the original, a
 * thumbnail, and (for video) the metadata the library needs.
 *
 * Upstream Immich renders thumbnails on the server with `sharp`/`ffmpeg`. Here
 * photos are rendered where the decoder already exists — the page
 * (`createImageBitmap` plus a canvas). Videos are the opposite case: Dopame's
 * webview plays H.264 but hands a black frame to `canvas.drawImage` and throws
 * NotSupported on `createImageBitmap(video)` (measured on the Dopame OS guest,
 * 2026-12-06), so the poster frame is extracted by the backend with ffmpeg
 * (`src/backend/video.ts`). The page only reports what `<video>` can tell it:
 * the pixel size and the duration.
 */

const MAX_EDGE = 1600;

/** 缩略图与预览都在页面里画，页面解不开的格式就等于没法入图库。 */
const UNREADABLE = '这个格式浏览器解不开（例如 HEIC），先转成 JPEG 再上传';

async function canvasToJpeg(canvas, quality = 0.82) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}

function scaledSize(width, height, edge = MAX_EDGE) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function preparePhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  // A synthetic drop (a test harness, a clipboard paste) can hand over a file
  // that decodes to 0×0. Treat that as "cannot decode" rather than storing a
  // 1×1 thumbnail and claiming the photo is zero pixels wide.
  if (!bitmap || !bitmap.width || !bitmap.height) {
    bitmap?.close?.();
    // Without a decoder there is no thumbnail and no preview — the library would
    // hold a file it can never show. Say so here instead of importing it.
    throw Object.assign(new Error(UNREADABLE), { code: 'unreadable' });
  }

  const rawWidth = bitmap.width;
  const rawHeight = bitmap.height;
  const { width, height } = scaledSize(rawWidth, rawHeight);
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(width * 0.5));
  thumbCanvas.height = Math.max(1, Math.round(height * 0.5));
  const thumbCtx = thumbCanvas.getContext('2d');
  thumbCtx.imageSmoothingQuality = 'high';
  thumbCtx.drawImage(bitmap, 0, 0, thumbCanvas.width, thumbCanvas.height);

  // The viewer wants something better than a thumbnail, but not the 12MP original.
  const viewCanvas = document.createElement('canvas');
  viewCanvas.width = width;
  viewCanvas.height = height;
  viewCanvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);

  const thumb = await canvasToJpeg(thumbCanvas, 0.8);
  const preview = await canvasToJpeg(viewCanvas, 0.9);
  // close() zeroes width/height, so the numbers are read before it.
  bitmap.close?.();

  return {
    thumb,
    preview,
    width: rawWidth,
    height: rawHeight,
    meta: { kind: 'photo', width: rawWidth, height: rawHeight },
  };
}

/**
 * 只读元数据，不碰画面：这个 webview 里 `drawImage(video)` 得到全黑、
 * `createImageBitmap(video)` 直接报 NotSupported，截出来的「封面帧」是一张黑图。
 * 封面帧交给后端 ffmpeg（src/backend/video.ts）。
 */
function loadVideoMeta(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve({
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        durationMs: Math.round((video.duration || 0) * 1000),
      });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('这个视频格式浏览器无法解码'));
    };
    video.src = url;
  });
}

async function prepareVideo(file) {
  try {
    const info = await loadVideoMeta(file);
    return {
      meta: {
        kind: 'video',
        width: info.width,
        height: info.height,
        durationMs: info.durationMs,
      },
    };
  } catch (error) {
    // 读不出元数据也照样收下文件：尺寸和时长留空，播放与封面帧都在后端。
    console.warn('[immich] could not read the video metadata', error);
    return { meta: { kind: 'video' } };
  }
}

function checksumOf(file) {
  // A cheap identity for duplicate detection: name + size + lastModified.
  let hash = 0;
  const seed = `${file.name}|${file.size}|${file.lastModified}`;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return `local-${(hash >>> 0).toString(36)}`;
}

export async function prepareUpload(file, extra = {}) {
  const isVideo = file.type.startsWith('video/');
  const prepared = isVideo ? await prepareVideo(file) : await preparePhoto(file);

  const form = new FormData();
  form.append('file', file, file.name);
  if (prepared.thumb) form.append('thumb', prepared.thumb, 'thumb.jpg');
  if (prepared.poster) form.append('poster', prepared.poster, 'poster.jpg');
  const payload = {
    ...prepared.meta,
    checksum: checksumOf(file),
    takenAt: file.lastModified || Date.now(),
    ...extra,
  };
  form.append('meta', JSON.stringify(payload));

  return form;
}
