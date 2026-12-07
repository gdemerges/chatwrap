/**
 * The page's journeys, end to end, under jsdom.
 *
 * jsdom has no Web Worker, so `app.js` gets a stand-in that speaks the same
 * protocol (see the header of `js/worker.js`) and answers with the *real*
 * parser and stats — what is faked is the thread, not the analysis. The
 * Playwright suite covers the real worker; this covers the page's branches:
 * demo, file intake, errors, cancel, period, pin, reset, dashboard hand-off.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parse } from '../js/parser.js';
import { compute } from '../js/stats.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'index.html'), 'utf-8');
const fixture = (name) => readFileSync(resolve(root, 'tests/fixtures', name), 'utf-8');

/** What the next `load` should do: parse for real, fail, or never answer. */
let mode = 'ok';
const posted = [];

class FakeWorker {
    constructor() { this.listeners = { message: new Set(), error: new Set() }; this.terminated = false; }
    addEventListener(type, fn) { this.listeners[type]?.add(fn); }
    removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
    terminate() { this.terminated = true; }
    emit(data) {
        if (this.terminated) return;
        for (const fn of [...this.listeners.message]) fn({ data });
    }
    async postMessage(msg) {
        posted.push(msg.kind);
        await Promise.resolve();
        if (msg.kind === 'load') {
            if (mode === 'hang') return;
            this.emit({ kind: 'progress', code: 'parsing' });
            if (mode === 'error') {
                this.emit({
                    kind: 'error', message: 'none', code: 'noMessages',
                    diagnostics: { lines: 3, detected: false, matched: 0, samples: ['hello'] },
                });
                return;
            }
            this.messages = parse(await msg.blob.text());
            const yearCounts = {};
            for (const m of this.messages) {
                const y = m.datetime.getFullYear();
                yearCounts[y] = (yearCounts[y] || 0) + 1;
            }
            this.emit({
                kind: 'years',
                years: Object.keys(yearCounts).map(Number).sort((a, b) => b - a),
                yearCounts,
                bounds: {
                    from: this.messages[0].datetime.toISOString(),
                    to: this.messages.at(-1).datetime.toISOString(),
                },
            });
        } else if (msg.kind === 'stats') {
            const selection = msg.year == null
                ? this.messages
                : this.messages.filter(m => m.datetime.getFullYear() === msg.year);
            const stats = compute(selection);
            stats.sentiment = null;
            this.emit({ kind: 'stats', stats, comparison: null, cached: false });
        }
    }
}

const $ = (sel) => document.querySelector(sel);
const active = () => document.querySelector('.screen.active')?.id;
const settle = () => vi.waitFor(() => { if (active() === 'loading-screen') throw new Error('still loading'); }, { timeout: 5000 });
const fileOf = (text, name) => new File([text], name, { type: 'text/plain' });
const pick = async (file) => {
    Object.defineProperty($('#file-input'), 'files', { value: [file], configurable: true });
    $('#file-input').dispatchEvent(new window.Event('change'));
    await settle();
};

beforeAll(async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    Object.defineProperty(window.navigator, 'languages', { value: ['fr-FR'], configurable: true });
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {} });
    window.HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
    window.Worker = FakeWorker;
    window.scrollTo = () => {};
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await import('../js/app.js');
});

beforeEach(async () => {
    mode = 'ok';
    // Back to a clean upload screen between journeys.
    if (active() === 'wrapped-screen') $('#reset-btn').click();
    if (active() === 'error-screen') $('#error-retry').click();
    localStorage.clear();
});

describe('app journeys', () => {
    it('analyses a picked file and opens the deck', async () => {
        await pick(fileOf(fixture('ios_fr.txt'), 'chat.txt'));
        expect(active()).toBe('wrapped-screen');
        expect(document.querySelectorAll('.slide').length).toBeGreaterThan(3);
        expect(posted).toContain('stats');
        expect($('#period-btn').hidden).toBe(false);
        expect($('#pin-btn').hidden).toBe(false);
    });

    it('opens the demo on its whole history, without the multi-year toast', async () => {
        $('#demo-btn').click();
        await settle();
        expect(active()).toBe('wrapped-screen');
        expect($('#period-label').textContent).not.toMatch(/^\d{4}$/);
    });

    it('refuses a file with the wrong extension before reading it', async () => {
        const before = posted.length;
        await pick(fileOf('x', 'photo.png'));
        expect(active()).toBe('error-screen');
        expect(posted.length).toBe(before);
    });

    it('shows what was read when nothing could be parsed', async () => {
        mode = 'error';
        await pick(fileOf('hello\nworld\n!', 'chat.txt'));
        expect(active()).toBe('error-screen');
        expect($('#error-diagnostics').hidden).toBe(false);
        expect($('#error-diagnostics').textContent).toContain('hello');
    });

    it('can be cancelled while the worker is busy', async () => {
        mode = 'hang';
        $('#demo-btn').click();
        await vi.waitFor(() => expect(active()).toBe('loading-screen'));
        $('#loading-cancel').click();
        expect(active()).toBe('upload-screen');
    });

    it('toggles auto-play from the toolbar', async () => {
        await pick(fileOf(fixture('ios_fr.txt'), 'chat.txt'));
        $('#story-toggle').click();
        expect($('#story-toggle').getAttribute('aria-pressed')).toBe('true');
        $('#story-toggle').click();
        expect($('#story-toggle').getAttribute('aria-pressed')).toBe('false');
    });

    it('pins the conversation, then unpins it', async () => {
        await pick(fileOf(fixture('ios_fr.txt'), 'chat.txt'));
        $('#pin-btn').click();
        expect($('#pin-btn').getAttribute('aria-pressed')).toBe('true');
        expect($('#pin-btn').title).not.toBe('');
        $('#pin-btn').click();
        expect($('#pin-btn').getAttribute('aria-pressed')).toBe('false');
    });

    it('hands the stats to the dashboard through sessionStorage', async () => {
        await pick(fileOf(fixture('ios_fr.txt'), 'chat.txt'));
        // jsdom cannot navigate; the hand-off is what matters.
        try { $('#summary-btn').click(); } catch { /* navigation not implemented */ }
        const saved = JSON.parse(sessionStorage.getItem('ww-stats'));
        expect(saved.stats.totalMessages).toBeGreaterThan(0);
    });

    it('goes back to an empty upload screen on reset', async () => {
        await pick(fileOf(fixture('ios_fr.txt'), 'chat.txt'));
        $('#reset-btn').click();
        expect(active()).toBe('upload-screen');
        expect($('#pin-btn').hidden).toBe(true);
        expect(posted.at(-1)).toBe('reset');
    });

    it('re-slices the same file when another period is picked', async () => {
        $('#demo-btn').click();
        await settle();
        const before = posted.filter(k => k === 'stats').length;

        $('#period-btn').click();
        const year = await vi.waitFor(() => {
            const btn = document.querySelector('.period-option[data-year="2024"]');
            if (!btn) throw new Error('no dialog yet');
            return btn;
        });
        year.click();
        await vi.waitFor(() => expect($('#period-label').textContent).toBe('2024'));
        await settle();

        expect(active()).toBe('wrapped-screen');
        expect(posted.filter(k => k === 'stats').length).toBe(before + 1);
        expect(posted.filter(k => k === 'load').length).toBeGreaterThan(0);
    });
});
