import type { Component } from 'vue';

export interface MenuOption {
    label: string;
    key: string;
    icon?: string | Component;
    /** 危险操作项（如删除）：高亮告警色 */
    danger?: boolean;
    /** 在此项上方插入一条分割线 */
    dividerBefore?: boolean;
    /** 禁用态 */
    disabled?: boolean;
    /** 选中后的动作回调 */
    onClick?: () => void | Promise<void>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payload?: any;
}

export type ContextMenuAlign = 'left' | 'right';

export interface ContextMenuAnchor {
    x: number;
    y: number;
    align?: ContextMenuAlign;
}

export interface ContextMenuOpenConfig {
    id?: string;
    triggerEl?: HTMLElement | null;
    align?: ContextMenuAlign;
    onSelect?: (option: MenuOption) => void | Promise<void>;
    onClose?: () => void;
}
