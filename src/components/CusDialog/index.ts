import { h, render, ComponentPublicInstance } from 'vue';
import CusDialogComponent from './CusDialog.vue';
import { DialogOptions, DialogResult } from './types';

interface CusDialogInstance extends ComponentPublicInstance {
    open: () => Promise<DialogResult>;
}

const CusDialog = {
    open(options: string | DialogOptions) {
        // Handle overload
        const config: DialogOptions = typeof options === 'string'
            ? { content: options }
            : options;

        // Create container
        const container = document.createElement('div');

        const onClosed = () => {
            render(null, container);
            container.remove();
        };
        const { content, ...props } = config;
        const vnode = h(CusDialogComponent, { ...props, onClosed }, {
            default: () => {
                if (typeof content === 'string') return h('p', { class: 'content' }, content);
                return typeof content === 'function' ? content() : content;
            }
        });

        // Mount to DOM
        render(vnode, container);
        document.body.appendChild(container);

        // Call open method on component instance
        const instance = vnode.component?.exposed as CusDialogInstance;

        if (!instance) {
            throw new Error('CusDialog component instance not found');
        }

        return instance.open();
    }
};

export { DialogResult };
export default CusDialog;
