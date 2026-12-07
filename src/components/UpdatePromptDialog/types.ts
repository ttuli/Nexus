import type { UpdatePromptAction } from '@shared/types'

export type UpdatePromptMode = 'prompt' | 'whats-new'

export interface UpdatePromptDialogOptions {
    mode: UpdatePromptMode
    version: string
    currentVersion?: string
    previousVersion?: string
    releaseNotes?: string
}

export type UpdatePromptDialogResult = UpdatePromptAction
