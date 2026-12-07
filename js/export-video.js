/**
 * A slide as a short video, for stories that favour motion over a still.
 *
 * Drawn from the same card as the PNG (`renderCard`), so the two never
 * disagree: the background comes first, the content is revealed top to bottom
 * over it, then the frame holds with a slow push-in. The canvas is recorded in
 * real time with `MediaRecorder` — nothing is encoded by hand, and nothing
 * leaves the device.
 *
 * MP4 (H.264) when the browser can write it, because that is what every
 * story uploader accepts; WebM otherwise. Browsers that can record neither
 * never see the option (`canRecordVideo`).
 */

import { renderCard, renderCardBackground, downloadBlob } from './export-image.js';
import { t } from './i18n.js';

/** Total length, reveal included. Long enough to read, short enough to loop. */
export const VIDEO_DURATION_MS = 5000;
const REVEAL_START = 0.15;   // seconds of background before the content
const REVEAL_LENGTH = 1.3;   // seconds the top-to-bottom reveal takes
const FPS = 30;
/** How long `stop` may take to hand back the file before it counts as failed. */
const STOP_TIMEOUT_MS = 5000;

/** In order of preference. */
const MIME_TYPES = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
];

/** @returns {string|null} the first container the browser can record. */
export function pickMimeType(recorder = globalThis.MediaRecorder) {
    if (!recorder?.isTypeSupported) return null;
    return MIME_TYPES.find((type) => recorder.isTypeSupported(type)) || null;
}

export function canRecordVideo() {
    const Canvas = globalThis.HTMLCanvasElement;
    return typeof Canvas?.prototype.captureStream === 'function' && pickMimeType() !== null;
}

const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * One frame of the animation, as pure geometry — kept apart from the drawing
 * so the choreography is testable without a canvas.
 *
 * @param {number} seconds since the start
 * @param {number} height frame height in pixels
 * @returns {{ revealY: number, alpha: number, lift: number, zoom: number }}
 *   `revealY`: how far down the content is uncovered; `alpha`: the content's
 *   opacity; `lift`: how far below its resting place it still sits; `zoom`:
 *   the whole frame's slow push-in.
 */
export function frameAt(seconds, height) {
    const p = easeOutCubic(clamp01((seconds - REVEAL_START) / REVEAL_LENGTH));
    const holdStart = REVEAL_START + REVEAL_LENGTH;
    const hold = clamp01((seconds - holdStart) / (VIDEO_DURATION_MS / 1000 - holdStart));
    return {
        revealY: Math.round(height * p),
        alpha: p,
        lift: Math.round((1 - p) * height * 0.02),
        zoom: 1 + 0.025 * hold,
    };
}

/**
 * @param {import('./types.d.ts').SlideCard} card
 * @returns {Promise<{ blob: Blob, extension: string }>}
 */
export async function renderCardVideo(card) {
    const mimeType = pickMimeType();
    if (!mimeType) throw new Error(t('video.unsupported'));

    const full = await renderCard(card);
    const background = renderCardBackground(card);
    const { width, height } = full;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // Safari only records a canvas that is in the document. Off-screen, not
    // `display: none`, which would stop it painting.
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;left:-99999px;top:0;width:1px;height:1px;pointer-events:none';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    const draw = (seconds) => {
        const f = frameAt(seconds, height);
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(f.zoom, f.zoom);
        ctx.translate(-width / 2, -height / 2);
        ctx.drawImage(background, 0, 0);
        if (f.revealY > 0) {
            ctx.globalAlpha = f.alpha;
            ctx.beginPath();
            ctx.rect(0, 0, width, f.revealY);
            ctx.clip();
            ctx.drawImage(full, 0, f.lift);
        }
        ctx.restore();
    };
    draw(0);

    const stream = canvas.captureStream(FPS);
    const recorder = new globalThis.MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = (e) => reject(e.error || new Error('MediaRecorder'));
    });

    try {
        recorder.start(250);
        // A timer, not requestAnimationFrame: rAF stops in a hidden tab and
        // in some headless engines, and the recording would never end. Timers
        // keep firing (throttled at worst, which only lowers the frame rate).
        const start = performance.now();
        await new Promise((resolve) => {
            const tick = () => {
                const elapsed = performance.now() - start;
                draw(elapsed / 1000);
                if (elapsed >= VIDEO_DURATION_MS) resolve();
                else setTimeout(tick, 1000 / FPS);
            };
            tick();
        });
        recorder.stop();
        // An engine that accepts the container but cannot encode it (WebKit
        // without its media plugins) never fires `stop`: fail instead of
        // leaving the share button spinning forever.
        let watchdog;
        await Promise.race([
            stopped,
            new Promise((_, reject) => {
                watchdog = setTimeout(() => reject(new Error(t('video.renderFailed'))), STOP_TIMEOUT_MS);
            }),
        ]).finally(() => clearTimeout(watchdog));
    } finally {
        stream.getTracks().forEach((track) => track.stop());
        canvas.remove();
    }

    const type = mimeType.split(';')[0];
    const blob = new Blob(chunks, { type });
    // A recorder that never got a frame hands back an empty or header-only file.
    if (blob.size < 10_000) throw new Error(t('video.renderFailed'));
    return { blob, extension: type === 'video/mp4' ? 'mp4' : 'webm' };
}

/**
 * Same hand-off as `shareCard`: the OS share sheet when it takes the file,
 * otherwise a download.
 *
 * @param {import('./types.d.ts').SlideCard} card
 * @param {string} basename file name without extension
 * @returns {Promise<'shared' | 'downloaded' | 'cancelled'>}
 */
export async function shareCardVideo(card, basename = 'chatwrap') {
    const { blob, extension } = await renderCardVideo(card);
    const filename = `${basename}.${extension}`;
    const file = new File([blob], filename, { type: blob.type });

    if (navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: t('image.shareTitle') });
            return 'shared';
        } catch (err) {
            if (err && err.name === 'AbortError') return 'cancelled';
        }
    }
    downloadBlob(blob, filename);
    return 'downloaded';
}
