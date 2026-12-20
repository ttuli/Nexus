import { h, render, ComponentPublicInstance } from 'vue';
import CusInputDialogComponent from './CusInputDialog.vue';
import { InputDialogOptions } from './types';

interface CusInputDialogInstance extends ComponentPublicInstance {
    open: () => Promise<string | undefined>;
}

const CusInputDialog = {
    open(options: InputDialogOptions) {
        // Create container
        const container = document.createElement('div');

        const onClosed = () => {
            render(null, container);
            container.remove();
        };
        const vnode = h(CusInputDialogComponent, { ...options, onClosed });

        // Mount to DOM
        render(vnode, container);
        document.body.appendChild(container);

        // Call open method on component instance
        const instance = vnode.component?.exposed as CusInputDialogInstance;

        if (!instance) {
            throw new Error('CusInputDialog component instance not found');
        }

        return instance.open();
    }
};

export default CusInputDialog;
