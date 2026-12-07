/**
 * The video export's decisions, without a canvas: which container to record,
 * whether to offer the option at all, and the choreography frame by frame.
 * The recording itself runs in Playwright, where MediaRecorder exists.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { pickMimeType, canRecordVideo, frameAt, VIDEO_DURATION_MS } from '../js/export-video.js';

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
