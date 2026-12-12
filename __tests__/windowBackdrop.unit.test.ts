import { WINDOW_DEFAULTS } from '@shared/config/window';
import {
    resolveWindowBackdrop,
    supportsWindowBackgroundMaterial,
} from '@/electron/windows/windowBackdrop';

describe('windowBackdrop', () => {
    describe('supportsWindowBackgroundMaterial', () => {
        it('returns false on Windows 10 builds', () => {
            expect(supportsWindowBackgroundMaterial('win32', '10.0.19045')).toBe(false);
            expect(supportsWindowBackgroundMaterial('win32', '10.0.18363')).toBe(false);
        });

        it('returns false on Windows 11 21H2 (build 22000)', () => {
            expect(supportsWindowBackgroundMaterial('win32', '10.0.22000')).toBe(false);
        });

        it('returns true on Windows 11 22H2+ (build 22621 and newer)', () => {
            expect(supportsWindowBackgroundMaterial('win32', '10.0.22621')).toBe(true);
            expect(supportsWindowBackgroundMaterial('win32', '10.0.26100')).toBe(true);
            expect(supportsWindowBackgroundMaterial('win32', '11.0.1000')).toBe(true);
        });

        it('returns false on non-Windows platforms', () => {
            expect(supportsWindowBackgroundMaterial('darwin', '23.0.0')).toBe(false);
            expect(supportsWindowBackgroundMaterial('linux', '6.8.0')).toBe(false);
        });
    });

    describe('resolveWindowBackdrop', () => {
        it('preserves acrylic material and transparent background on Windows 11 22H2+', () => {
            const result = resolveWindowBackdrop({
                backgroundMaterial: 'acrylic',
                backgroundColor: '#00000000',
                transparent: false,
                shouldUseDarkColors: false,
                platform: 'win32',
                release: '10.0.22621',
            });

            expect(result).toEqual({
                backgroundMaterial: 'acrylic',
                backgroundColor: '#00000000',
                activeBackdrop: 'acrylic',
            });
        });

        it('falls back to opaque light background without material on Windows 10', () => {
            const result = resolveWindowBackdrop({
                backgroundMaterial: 'acrylic',
                backgroundColor: '#00000000',
                transparent: false,
                shouldUseDarkColors: false,
                platform: 'win32',
                release: '10.0.19045',
            });

            expect(result).toEqual({
                backgroundMaterial: undefined,
                backgroundColor: WINDOW_DEFAULTS.opaqueLightBackgroundColor,
                activeBackdrop: null,
            });
        });

        it('falls back to opaque dark background when system prefers dark theme on Windows 10', () => {
            const result = resolveWindowBackdrop({
                backgroundMaterial: 'acrylic',
                backgroundColor: '#00000000',
                transparent: false,
                shouldUseDarkColors: true,
                platform: 'win32',
                release: '10.0.19045',
            });

            expect(result).toEqual({
                backgroundMaterial: undefined,
                backgroundColor: WINDOW_DEFAULTS.opaqueDarkBackgroundColor,
                activeBackdrop: null,
            });
        });

        it('keeps transparent background untouched for transparent overlay windows without material', () => {
            const result = resolveWindowBackdrop({
                backgroundMaterial: undefined,
                backgroundColor: '#00000000',
                transparent: true,
                shouldUseDarkColors: false,
                platform: 'win32',
                release: '10.0.19045',
            });

            expect(result).toEqual({
                backgroundMaterial: undefined,
                backgroundColor: '#00000000',
                activeBackdrop: null,
            });
        });
    });
});
