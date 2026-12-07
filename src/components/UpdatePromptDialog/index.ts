import { h, render, type ComponentPublicInstance } from 'vue'
import UpdatePromptDialogComponent from './UpdatePromptDialog.vue'
import type { UpdatePromptDialogOptions, UpdatePromptDialogResult } from './types'

interface UpdatePromptDialogInstance extends ComponentPublicInstance {
    open: () => Promise<UpdatePromptDialogResult>
}

const UpdatePromptDialog = {
    open(options: UpdatePromptDialogOptions): Promise<UpdatePromptDialogResult> {
        const container = document.createElement('div')

        const vnode = h(UpdatePromptDialogComponent, {
            mode: options.mode,
            version: options.version,
            currentVersion: options.currentVersion,
            previousVersion: options.previousVersion,
            releaseNotes: options.releaseNotes,
        })

        render(vnode, container)
        document.body.appendChild(container)

        const instance = vnode.component?.exposed as UpdatePromptDialogInstance | undefined
        if (!instance) {
            render(null, container)
            container.remove()
            throw new Error('UpdatePromptDialog component instance not found')
        }

        return instance.open().finally(() => {
            setTimeout(() => {
                render(null, container)
                container.remove()
            }, 350)
        })
    },
}

export * from './types'
export default UpdatePromptDialog
