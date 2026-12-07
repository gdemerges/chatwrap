/**
 * The furniture both pages (`app.js`, `dashboard.js`) carry: framing guard,
 * service worker, theme toggle, language picker. The only per-page difference
 * is `onThemeChange` (the deck re-tints its charts).
 */
import { t, LOCALES, getLocale, setLocale } from '../i18n.js';
import { escapeHtml } from '../utils.js';

const $ = (sel) => document.querySelector(sel);

/**
 * Refuse to be shown inside another site's frame.
 *
 * `frame-ancestors` is the real defence, but it is ignored in a `<meta>` CSP
 * and GitHub Pages cannot send it as a header — so any page could frame the
 * app and steer clicks onto Share or Pin. Framed, the page hides itself.
 * A frame sandboxed without scripts never gets here, but then the app does
 * not run at all, and there is nothing left to click.
 *
 * @param {Window} [win=window]
 * @returns {boolean} true when the page is framed (and now hidden)
 */
export function refuseFraming(win = window) {
    let framed;
    try { framed = win.self !== win.top; } catch { framed = true; }
    if (framed) win.document.documentElement.classList.add('is-framed');
    return framed;
}

/** Register the service worker, if this browser has one. */
export function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js')
            .catch((err) => console.warn('[sw] registration failed:', err));
    });
}

/**
 * Name the theme button for what it will *do*, not what is showing — a button
 * labelled "dark mode" while dark mode is on reads as a status, not a control.
 *
 * @param {HTMLElement|null} btn
 * @param {string|undefined} theme
 */
export function labelThemeButton(btn, theme) {
    if (!btn) return;
    btn.setAttribute('aria-label', t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark'));
    btn.setAttribute('title', t(theme === 'dark' ? 'theme.light' : 'theme.dark'));
}

/** Page backgrounds per theme — `--bg-dark` in css/base.css (dark) and css/slides.css (light). */
export const THEME_COLORS = { dark: '#0a0a0a', light: '#f7f7f9' };

/**
 * Tint the browser's own chrome (address bar, installed app's title bar) to
 * match the page. The theme is a saved choice, not `prefers-color-scheme`, so
 * a `media` attribute on the tag could not follow it.
 *
 * @param {string} theme
 */
export function syncThemeColor(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.dark);
}

/**
 * Apply the saved theme and wire the toggle.
 *
 * @param {{ onThemeChange?: () => void }} [options] run after each flip — the
 *   deck uses it to re-tint charts, which are painted on canvas and cannot
 *   follow a CSS custom property.
 */
export function initTheme({ onThemeChange } = {}) {
    const saved = localStorage.getItem('theme') || 'dark';
    document.documentElement.dataset.theme = saved;
    syncThemeColor(saved);
    const btn = $('#theme-toggle');
    if (!btn) return;
    labelThemeButton(btn, saved);
    btn.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        localStorage.setItem('theme', next);
        syncThemeColor(next);
        labelThemeButton(btn, next);
        onThemeChange?.();
    });
}

/**
 * The language picker.
 *
 * Options are built from `LOCALES` rather than written in the HTML, so a new
 * dictionary shows up in the menu the moment it is registered.
 */
export function initLangPicker() {
    const select = $('#lang-select');
    if (!select) return;
    select.innerHTML = Object.values(LOCALES)
        .map(l => `<option value="${l.code}">${escapeHtml(l.label)}</option>`).join('');
    select.value = getLocale();
    select.addEventListener('change', () => setLocale(select.value));
}

/**
 * Re-sync the chrome after a language change: the theme button's labels and
 * the picker's own selected value. Both pages do exactly this much before
 * going on to repaint whatever else they own.
 */
export function syncChromeLocale() {
    labelThemeButton($('#theme-toggle'), document.documentElement.dataset.theme);
    const picker = $('#lang-select');
    if (picker) picker.value = getLocale();
}
