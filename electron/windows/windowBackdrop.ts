import os from 'node:os';
import { WINDOW_DEFAULTS, type WindowSpec } from '@shared/config/window';

export type WindowBackdropMaterial = NonNullable<WindowSpec['backgroundMaterial']>;

export interface ResolveWindowBackdropOptions {
    backgroundMaterial?: WindowSpec['backgroundMaterial'];
    backgroundColor: string;
    transparent: boolean;
    shouldUseDarkColors: boolean;
    platform?: NodeJS.Platform;
    release?: string;
}

export interface ResolvedWindowBackdrop {
    backgroundMaterial?: WindowSpec['backgroundMaterial'];
    backgroundColor: string;
    /** 实际生效的原生材质（透传给渲染层用于切换毛玻璃/纯色样式）；未生效时为 null */
    activeBackdrop: WindowBackdropMaterial | null;
}

/**
 * 判断当前系统是否支持 Electron 的原生窗口背景材质（`backgroundMaterial` / DWMWA_SYSTEMBACKDROP_TYPE）。
 *
 * 微软仅在 Windows 11 22H2（build 22621）及以上提供该 DWM API；
 * Windows 10（build 1904x）与 Windows 11 21H2（build 22000）不支持，强行开启不会产生毛玻璃效果。
 */
export function supportsWindowBackgroundMaterial(
    platform: NodeJS.Platform = process.platform,
    release: string = os.release(),
): boolean {
    if (platform !== 'win32') return false;
    const parts = release.split('.');
    const major = Number.parseInt(parts[0] ?? '0', 10);
    const build = Number.parseInt(parts[2] ?? '0', 10);
    if (Number.isNaN(major)) return false;
    if (major > 10) return true;
    return major === 10 && !Number.isNaN(build) && build >= WINDOW_DEFAULTS.minBackdropWindowsBuild;
}

/**
 * 解析窗口实际生效的背景材质与窗口底色。
 *
 * - 支持原生材质（Win11 22H2+）：保留声明的 `backgroundMaterial` 与透明底色，渲染层据此开启磨砂玻璃。
 * - 不支持原生材质（Win10 等）：剥离 `backgroundMaterial`，并将不透明窗口上的 `#00000000` 底色
 *   回退为纯色（防止 DWM 露出黑底），渲染层随之走纯色侧边栏样式。
 */
export function resolveWindowBackdrop(options: ResolveWindowBackdropOptions): ResolvedWindowBackdrop {
    const {
        backgroundMaterial,
        backgroundColor,
        transparent,
        shouldUseDarkColors,
        platform,
        release,
    } = options;

    const wantsMaterial = Boolean(backgroundMaterial && backgroundMaterial !== 'none');
    if (wantsMaterial && supportsWindowBackgroundMaterial(platform, release)) {
        return {
            backgroundMaterial,
            backgroundColor,
            activeBackdrop: backgroundMaterial!,
        };
    }

    const needsOpaqueFallback = wantsMaterial
        && !transparent
        && backgroundColor.toLowerCase() === '#00000000';

    return {
        backgroundMaterial: undefined,
        backgroundColor: needsOpaqueFallback
            ? (shouldUseDarkColors
                ? WINDOW_DEFAULTS.opaqueDarkBackgroundColor
                : WINDOW_DEFAULTS.opaqueLightBackgroundColor)
            : backgroundColor,
        activeBackdrop: null,
    };
}
