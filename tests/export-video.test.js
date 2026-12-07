/**
 * The video export's decisions, without a canvas: which container to record,
 * whether to offer the option at all, and the choreography frame by frame.
 * The recording itself runs in Playwright, where MediaRecorder exists.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The card itself is export-image.js's business (and its own tests'): here it
// is a plain canvas, so what is exercised is the recording around it.
vi.mock('../js/export-image.js', () => {
    const canvas = () => Object.assign(document.createElement('canvas'), { width: 1080, height: 1920 });
    return {
        renderCard: vi.fn(async () => canvas()),
        renderCardBackground: vi.fn(() => canvas()),
        downloadBlob: (blob, name) => { URL.createObjectURL(blob); return name; },
    };
});

import {
    pickMimeType, canRecordVideo, frameAt, VIDEO_DURATION_MS, renderCardVideo, shareCardVideo,
} from '../js/export-video.js';

const recorder = (supported) => ({ isTypeSupported: (type) => supported.includes(type) });

describe('pickMimeType', () => {
    it('prefers MP4, which every story uploader takes', () => {
        expect(pickMimeType(recorder(['video/webm', 'video/mp4']))).toBe('video/mp4');
    });

    it('falls back to WebM, and to nothing at all', () => {
        expect(pickMimeType(recorder(['video/webm;codecs=vp9', 'video/webm']))).toBe('video/webm;codecs=vp9');
        expect(pickMimeType(recorder([]))).toBeNull();
        expect(pickMimeType(undefined)).toBeNull();
    });
});

describe('canRecordVideo', () => {
    it('is false where there is no MediaRecorder (jsdom, old browsers)', () => {
        expect(canRecordVideo()).toBe(false);
    });
});

describe('frameAt', () => {
    const H = 1920;

    it('starts on the bare background', () => {
        expect(frameAt(0, H)).toMatchObject({ revealY: 0, alpha: 0, zoom: 1 });
    });

    it('uncovers the content top to bottom, rising into place', () => {
        const early = frameAt(0.5, H);
        const later = frameAt(1, H);
        expect(early.revealY).toBeGreaterThan(0);
        expect(later.revealY).toBeGreaterThan(early.revealY);
        expect(later.lift).toBeLessThan(early.lift);
    });

    it('is fully revealed by the hold, then only pushes in', () => {
        const held = frameAt(2, H);
        expect(held).toMatchObject({ revealY: H, alpha: 1, lift: 0 });
        const end = frameAt(VIDEO_DURATION_MS / 1000, H);
        expect(end.zoom).toBeGreaterThan(held.zoom);
        expect(end.zoom).toBeLessThanOrEqual(1.03);
    });
});

describe('renderCardVideo / shareCardVideo, with a stand-in recorder', () => {
    let chunkSize;
    let shared;

    beforeEach(async () => {
        chunkSize = 50_000;
        shared = null;
        const ctx = new Proxy({}, { get: () => () => {} });
        window.HTMLCanvasElement.prototype.getContext = () => ctx;
        window.HTMLCanvasElement.prototype.captureStream = () => ({ getTracks: () => [{ stop() {} }] });
        globalThis.MediaRecorder = class {
            static isTypeSupported(type) { return type === 'video/webm'; }
            constructor(stream, opts) { this.opts = opts; }
            start() {}
            stop() {
                this.ondataavailable({ data: new Blob([new Uint8Array(chunkSize)]) });
                Promise.resolve().then(() => this.onstop());
            }
        };
        // Time runs fast: the first frame is already past the end.
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => (now += VIDEO_DURATION_MS));
        window.URL.createObjectURL = vi.fn(() => 'blob:x');
        window.URL.revokeObjectURL = vi.fn();
        navigator.canShare = undefined;
        navigator.share = undefined;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete globalThis.MediaRecorder;
        delete window.HTMLCanvasElement.prototype.captureStream;
    });

    const card = { tag: 'Tag', big: { value: '12', label: 'messages' }, gradient: 'slide-gradient-2' };

    it('offers the option once the browser can record', () => {
        expect(canRecordVideo()).toBe(true);
    });

    it('records the chosen container and cleans its canvas up', async () => {
        const { blob, extension } = await renderCardVideo(card);
        expect(extension).toBe('webm');
        expect(blob.type).toBe('video/webm');
        expect(blob.size).toBe(chunkSize);
        expect(document.querySelectorAll('canvas').length).toBe(0);
    });

    it('treats a near-empty recording as the failure it is', async () => {
        chunkSize = 100;
        await expect(renderCardVideo(card)).rejects.toThrow();
        expect(document.querySelectorAll('canvas').length).toBe(0);
    });

    it('gives up, with an error, on a recorder that never stops', async () => {
        const proto = globalThis.MediaRecorder.prototype;
        proto.stop = function stop() {};
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const result = renderCardVideo(card).catch((err) => err);
        await vi.runAllTimersAsync();
        vi.useRealTimers();
        expect(await result).toBeInstanceOf(Error);
        expect(document.querySelectorAll('canvas').length).toBe(0);
    });

    it('downloads when there is no share sheet', async () => {
        expect(await shareCardVideo(card, 'chatwrap-x')).toBe('downloaded');
        expect(window.URL.createObjectURL).toHaveBeenCalled();
    });

    it('hands the file to the share sheet when it takes it, and hears a dismissal', async () => {
        navigator.canShare = () => true;
        navigator.share = vi.fn(async ({ files }) => { shared = files[0]; });
        expect(await shareCardVideo(card, 'chatwrap-x')).toBe('shared');
        expect(shared.name).toBe('chatwrap-x.webm');

        navigator.share = vi.fn(async () => { throw Object.assign(new Error('no'), { name: 'AbortError' }); });
        expect(await shareCardVideo(card, 'chatwrap-x')).toBe('cancelled');
    });
});
