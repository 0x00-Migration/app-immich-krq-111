import { h, icon } from './dom.js';
import { t } from '../i18n.js';

/**
 * 运行时的媒体能力探测。Dopame 的内嵌 webview 在实测中不带视频解码器
 * （canPlayType 对 webm/mp4 全空），所以凡是碰到视频的地方都要先问一次，
 * 再决定是播放还是给出说明。探测一次、缓存住，所有视图共用同一个结论。
 */
let videoSupport = null;

export function canPlayVideo() {
  if (videoSupport === null) {
    const probe = document.createElement('video');
    videoSupport = !!(probe.canPlayType('video/webm') || probe.canPlayType('video/mp4'));
  }
  return videoSupport;
}

/** 本地日期 `YYYY-MM-DD`；时间线分组按本地日期，格子上的标签也要按本地日期。 */
export function localDateLabel(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * 时长标签。只有确实知道时长时才给（后端存的秒数）；不知道就返回 null，
 * 调用方不要显示任何数字——写死的 `0:12` 会让一个 3 秒的视频看起来像 12 秒。
 */
export function durationLabel(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const total = Math.round(value);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

/**
 * 没有缩略图的视频用的中性占位块。它明确表示「这里是一段视频，但没有画面」，
 * 而不是拿一张程序化画出来的风景照冒充视频内容。
 */
export function videoPlaceholder({ label = '', width = 0 } = {}) {
  const box = h('div', {
    class: 'video-blank',
    role: 'img',
    'aria-label': label || t('viewer.video'),
  }, icon('play'));
  if (width) box.style.width = `${width}px`;
  return box;
}
