/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initTheme, THEME_COLORS } from '../js/ui/chrome.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = ['base', 'slides'].map((f) => readFileSync(resolve(root, `css/${f}.css`), 'utf8')).join('\n');

describe('theme-color', () => {
    beforeEach(() => {
        localStorage.clear();
        document.head.innerHTML = '<meta name="theme-color" content="#0a0a0a">';
        document.body.innerHTML = '<button id="theme-toggle"></button>';
    });

    const color = () => document.querySelector('meta[name="theme-color"]').getAttribute('content');

    it('follows the saved theme on load and on every flip', () => {
        localStorage.setItem('theme', 'light');
        initTheme();
        expect(color()).toBe(THEME_COLORS.light);

        document.querySelector('#theme-toggle').click();
        expect(color()).toBe(THEME_COLORS.dark);
    });

    it('matches the page background declared in the stylesheet', () => {
        expect(css).toContain(`--bg-dark: ${THEME_COLORS.dark};`);
        const light = css.slice(css.indexOf(':root[data-theme="light"] {'));
        expect(light.slice(0, 200)).toContain(`--bg-dark: ${THEME_COLORS.light};`);
    });
});
