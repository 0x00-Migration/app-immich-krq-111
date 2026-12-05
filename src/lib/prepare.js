/**
 * Turns a picked File into the parts the backend stores: the original, a
 * thumbnail, and (for video) a poster frame.
 *
 * Upstream Immich renders thumbnails on the server with `sharp`/`ffmpeg`. Those
 * are native binaries that cannot ship inside the package here, so the same job
 * is done where the decoder already exists — the browser: `createImageBitmap`
 * for photos, a `<video>` seek plus canvas for the poster frame. The backend
 * still owns the files, the metadata and the EXIF, so nothing depends on the
 * page after the upload returns.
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

function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    const done = (value) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.onloadedmetadata = () => {
      const at = Math.min(Math.max(0.1, (video.duration || 1) * 0.25), 3);
      video.onseeked = () => {
        const canvas = document.createElement('canvas');
        const { width, height } = scaledSize(video.videoWidth || 1280, video.videoHeight || 720, 900);
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(video, 0, 0, width, height);
        canvasToJpeg(canvas, 0.8).then((poster) =>
          done({
            poster,
            width: video.videoWidth || width,
            height: video.videoHeight || height,
            durationMs: Math.round((video.duration || 0) * 1000),
          }),
        );
      };
      video.currentTime = at;
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('这个视频格式浏览器无法解码'));
    };
  });
}

async function prepareVideo(file) {
  try {
    const info = await loadVideo(file);
    return {
      poster: info.poster,
      thumb: info.poster,
      meta: {
        kind: 'video',
        width: info.width,
        height: info.height,
        durationMs: info.durationMs,
      },
    };
  } catch (error) {
    console.warn('[immich] could not render a poster frame', error);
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
