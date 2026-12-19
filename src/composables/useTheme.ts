import { computed, ref, onMounted, onUnmounted } from 'vue'
import { windowService } from '../services'
import { IpcChannels } from '@shared/types'

const THEME_KEY = 'app_theme'

export type ColorScheme = 'light' | 'dark'

/**
 * 已注册主题清单（id 需与 src/style/themes/index.scss 中的 $themes 键名一一对应）
 * 新增主题时在此追加条目并在 themes/index.scss 中注册对应样式文件即可。
 */
export const THEME_LIST = [
    {
        id: 'light',
        label: '浅色模式',
        description: '经典清爽浅色界面',
        colorScheme: 'light',
        swatch: '#1890ff',
        swatchSecondary: '#f4f6f8',
    },
    {
        id: 'dark',
        label: '深色模式',
        description: '经典护眼深色界面',
        colorScheme: 'dark',
        swatch: '#177ddc',
        swatchSecondary: '#0f172a',
    },
    {
        id: 'spring',
        label: '春 · 樱风',
        description: '樱花沿枝盛开，浅粉花瓣随风飘落',
        colorScheme: 'light',
        swatch: '#b93e64',
        swatchSecondary: '#fcecf1',
    },
    {
        id: 'summer',
        label: '夏 · 晴海',
        description: '薄荷绿的海面上，白帆驶过晴日',
        colorScheme: 'light',
        swatch: '#097974',
        swatchSecondary: '#e5f7f4',
    },
    {
        id: 'autumn',
        label: '秋 · 枫染',
        description: '橙红枫叶掠过金色山丘',
        colorScheme: 'light',
        swatch: '#b34f1d',
        swatchSecondary: '#fff0e2',
    },
    {
        id: 'winter',
        label: '冬 · 晴雪',
        description: '冰蓝山峰下，细雪落在松林间',
        colorScheme: 'light',
        swatch: '#4169a4',
        swatchSecondary: '#eaf2fd',
    },
] as const

export type ThemeMeta = (typeof THEME_LIST)[number]
export type Theme = ThemeMeta['id']

const THEME_COLOR_SCHEME_MAP: Record<Theme, ColorScheme> = Object.fromEntries(
    THEME_LIST.map((item) => [item.id, item.colorScheme]),
) as Record<Theme, ColorScheme>

export const isValidTheme = (value: unknown): value is Theme =>
    typeof value === 'string' && value in THEME_COLOR_SCHEME_MAP

export const getThemeColorScheme = (t: Theme): ColorScheme => THEME_COLOR_SCHEME_MAP[t] ?? 'light'

const getSystemFallbackTheme = (): Theme => {
    if (typeof window !== 'undefined' && window.matchMedia) {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
    return 'light'
}

const getTheme = (): Theme => {
    const stored = localStorage.getItem(THEME_KEY)
    if (isValidTheme(stored)) {
        return stored
    }
    return getSystemFallbackTheme()
}

/** 仅同步当前窗口 DOM 主题属性（不写 localStorage、不广播 IPC，供初始化与跨窗口同步复用） */
export const applyThemeToDom = (t: Theme) => {
    const resolved: Theme = isValidTheme(t) ? t : 'light'
    document.documentElement.setAttribute('data-theme', resolved)
    document.documentElement.setAttribute('data-color-scheme', getThemeColorScheme(resolved))
}

export const setTheme = (t: Theme) => {
    const resolved: Theme = isValidTheme(t) ? t : 'light'
    localStorage.setItem(THEME_KEY, resolved)
    applyThemeToDom(resolved)
    windowService.publish(IpcChannels.THEME_SYNC, resolved)
}

export const initTheme = () => {
    applyThemeToDom(getTheme())
    const backdrop = typeof window !== 'undefined' ? window.windowEnv?.backdropMaterial : null
    if (backdrop) {
        document.documentElement.setAttribute('data-backdrop', backdrop)
    } else {
        document.documentElement.removeAttribute('data-backdrop')
    }
}

/**
 * 全局响应式主题 ref（单例），可在任意组件中直接 import 使用
 */
export const theme = ref<Theme>(getTheme())

/** 当前主题完整元信息（供设置页等界面展示名称、色板与明暗系） */
export const currentThemeMeta = computed<ThemeMeta>(
    () => THEME_LIST.find((item) => item.id === theme.value) ?? THEME_LIST[0],
)

/** 当前主题是否属于暗色系（多主题扩展时供深浅色判断复用） */
export const isDarkTheme = computed(() => getThemeColorScheme(theme.value) === 'dark')

/**
 * 主题 composable，应在 App.vue 中调用一次
 * 负责初始同步并通过 MutationObserver 监听 data-theme 变化，随窗口生命周期自动清理
 */
export function useTheme() {
    let observer: MutationObserver | null = null
    let mediaQuery: MediaQueryList | null = null
    let handleSystemThemeChange: ((e: MediaQueryListEvent) => void) | null = null

    onMounted(() => {
        const attr = document.documentElement.getAttribute('data-theme')
        theme.value = isValidTheme(attr) ? attr : getTheme()
        observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.attributeName === 'data-theme') {
                    const next = document.documentElement.getAttribute('data-theme')
                    const resolved: Theme = isValidTheme(next) ? next : 'light'
                    theme.value = resolved
                    const scheme = getThemeColorScheme(resolved)
                    if (document.documentElement.getAttribute('data-color-scheme') !== scheme) {
                        document.documentElement.setAttribute('data-color-scheme', scheme)
                    }
                }
            }
        })
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme'],
        })

        // Listen to system theme changes if no theme is saved in localStorage
        if (typeof window !== 'undefined' && window.matchMedia) {
            mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
            handleSystemThemeChange = (e: MediaQueryListEvent) => {
                if (!localStorage.getItem(THEME_KEY)) {
                    const newTheme: Theme = e.matches ? 'dark' : 'light'
                    applyThemeToDom(newTheme)
                    windowService.publish(IpcChannels.THEME_SYNC, newTheme)
                }
            }
            if (mediaQuery.addEventListener) {
                mediaQuery.addEventListener('change', handleSystemThemeChange)
            } else {
                // @ts-ignore
                mediaQuery.addListener(handleSystemThemeChange)
            }
        }
    })

    onUnmounted(() => {
        observer?.disconnect()
        if (mediaQuery && handleSystemThemeChange) {
            if (mediaQuery.removeEventListener) {
                mediaQuery.removeEventListener('change', handleSystemThemeChange)
            } else {
                // @ts-ignore
                mediaQuery.removeListener(handleSystemThemeChange)
            }
        }
    })

    return { theme, currentThemeMeta, isDarkTheme, themes: THEME_LIST, applyTheme: setTheme }
}
