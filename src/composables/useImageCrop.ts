import { computed, onBeforeUnmount, onMounted, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';

export interface UseImageCropOptions {
    /** 裁剪视口容器引用 */
    stageRef: Ref<HTMLElement | null | undefined>;
    /** 预览图片元素引用 */
    imageRef: Ref<HTMLImageElement | null | undefined>;
    /** 最大缩放倍数（相对于刚好铺满视口的 minScale） */
    maxScaleMultiplier?: number;
    /** 滚轮单步缩放比例 */
    zoomSpeed?: number;
    /** 是否禁用交互（如动图直传或上传中） */
    disabled?: MaybeRefOrGetter<boolean>;
    /** 固定视口兜底尺寸（未测量前使用） */
    fallbackStageSize?: { width: number; height: number };
}

/**
 * 通用图片裁剪交互状态与变换计算（拖拽平移、滚轮缩放、90°旋转、重置、Canvas 导出）
 */
export function useImageCrop(options: UseImageCropOptions) {
    const maxScaleMultiplier = options.maxScaleMultiplier ?? 4;
    const zoomSpeed = options.zoomSpeed ?? 0.08;

    const stageSize = ref(
        options.fallbackStageSize
            ? { ...options.fallbackStageSize }
            : { width: 0, height: 0 },
    );
    const naturalSize = ref({ width: 0, height: 0 });
    const imageReady = ref(false);
    const cropInitialized = ref(false);

    const scale = ref(1);
    const position = ref({ x: 0, y: 0 });
    /** 顺时针旋转角度（标准化为 0 / 90 / 180 / 270） */
    const rotation = ref(0);

    const isDragging = ref(false);
    const dragStart = ref({ x: 0, y: 0 });
    const initialPosition = ref({ x: 0, y: 0 });

    let stageObserver: ResizeObserver | null = null;

    const effectiveNaturalSize = computed(() => {
        const swapped = rotation.value % 180 !== 0;
        return {
            width: swapped ? naturalSize.value.height : naturalSize.value.width,
            height: swapped ? naturalSize.value.width : naturalSize.value.height,
        };
    });

    const getMinScale = (
        effW = effectiveNaturalSize.value.width,
        effH = effectiveNaturalSize.value.height,
    ): number => {
        const { width: stageW, height: stageH } = stageSize.value;
        if (!effW || !effH || !stageW || !stageH) {
            return 1;
        }
        return Math.max(stageW / effW, stageH / effH);
    };

    const updatePosition = (x: number, y: number) => {
        const { width: stageW, height: stageH } = stageSize.value;
        const { width: effW, height: effH } = effectiveNaturalSize.value;
        if (!effW || !effH || !stageW || !stageH) return;

        const minX = stageW - effW * scale.value;
        const minY = stageH - effH * scale.value;

        position.value = {
            x: Math.min(Math.max(x, minX), 0),
            y: Math.min(Math.max(y, minY), 0),
        };
    };

    const updateScale = (newScale: number, anchorX?: number, anchorY?: number) => {
        const { width: stageW, height: stageH } = stageSize.value;
        if (!stageW || !stageH || !imageReady.value) return;

        const minS = getMinScale();
        const maxS = minS * maxScaleMultiplier;
        const oldScale = scale.value || minS;
        const clampedScale = Math.min(Math.max(newScale, minS), maxS);

        const cx = anchorX ?? stageW / 2;
        const cy = anchorY ?? stageH / 2;
        const ratio = clampedScale / oldScale;

        const nextX = cx - (cx - position.value.x) * ratio;
        const nextY = cy - (cy - position.value.y) * ratio;

        scale.value = clampedScale;
        updatePosition(nextX, nextY);
    };

    const initCropState = () => {
        const { width: stageW, height: stageH } = stageSize.value;
        const { width: effW, height: effH } = effectiveNaturalSize.value;
        if (!effW || !effH || !stageW || !stageH) return;

        const minS = getMinScale(effW, effH);
        scale.value = minS;
        position.value = {
            x: (stageW - effW * minS) / 2,
            y: (stageH - effH * minS) / 2,
        };
        cropInitialized.value = true;
    };

    const syncStageSize = () => {
        const el = options.stageRef.value;
        if (!el) return;
        // 使用 clientWidth/clientHeight 避免弹窗进场 scale(0.95) 动画期间读到失真的边界矩形
        const nextW = el.clientWidth || options.fallbackStageSize?.width || 0;
        const nextH = el.clientHeight || options.fallbackStageSize?.height || 0;
        if (nextW <= 0 || nextH <= 0) return;

        const prevW = stageSize.value.width;
        stageSize.value = { width: nextW, height: nextH };

        if (!cropInitialized.value) {
            if (imageReady.value) {
                initCropState();
            }
            return;
        }

        if (prevW > 0 && Math.abs(nextW - prevW) > 0.5) {
            const ratio = nextW / prevW;
            const minS = getMinScale();
            const maxS = minS * maxScaleMultiplier;
            scale.value = Math.min(Math.max(scale.value * ratio, minS), maxS);
            updatePosition(position.value.x * ratio, position.value.y * ratio);
        } else {
            updatePosition(position.value.x, position.value.y);
        }
    };

    const onImageLoad = () => {
        const img = options.imageRef.value;
        if (!img || !img.naturalWidth || !img.naturalHeight) return;
        naturalSize.value = {
            width: img.naturalWidth,
            height: img.naturalHeight,
        };
        imageReady.value = true;
        if (toValue(options.disabled)) return;
        syncStageSize();
        if (!cropInitialized.value) {
            initCropState();
        }
    };

    const rotateBy = (deltaDeg: 90 | -90) => {
        if (!cropInitialized.value || toValue(options.disabled)) return;
        const { width: stageW, height: stageH } = stageSize.value;
        if (!stageW || !stageH) return;

        const oldEffW = effectiveNaturalSize.value.width;
        const oldEffH = effectiveNaturalSize.value.height;
        const oldScale = scale.value;
        const oldMinScale = getMinScale(oldEffW, oldEffH);

        const cx = stageW / 2;
        const cy = stageH / 2;
        const oldCenterX = position.value.x + (oldEffW * oldScale) / 2;
        const oldCenterY = position.value.y + (oldEffH * oldScale) / 2;
        const vx = oldCenterX - cx;
        const vy = oldCenterY - cy;

        const nextRot = ((rotation.value + deltaDeg) % 360 + 360) % 360;
        rotation.value = nextRot;

        const swapped = nextRot % 180 !== 0;
        const newEffW = swapped ? naturalSize.value.height : naturalSize.value.width;
        const newEffH = swapped ? naturalSize.value.width : naturalSize.value.height;

        const newMinScale = getMinScale(newEffW, newEffH);
        const newMaxScale = newMinScale * maxScaleMultiplier;
        const zoomRatio = oldMinScale > 0 ? oldScale / oldMinScale : 1;
        const newScale = Math.min(Math.max(zoomRatio * newMinScale, newMinScale), newMaxScale);
        const scaleRatio = oldScale > 0 ? newScale / oldScale : 1;

        const newVx = deltaDeg === 90 ? -vy * scaleRatio : vy * scaleRatio;
        const newVy = deltaDeg === 90 ? vx * scaleRatio : -vx * scaleRatio;

        const newCenterX = cx + newVx;
        const newCenterY = cy + newVy;

        scale.value = newScale;
        updatePosition(
            newCenterX - (newEffW * newScale) / 2,
            newCenterY - (newEffH * newScale) / 2,
        );
    };

    const rotateLeft = () => rotateBy(-90);
    const rotateRight = () => rotateBy(90);

    const resetCrop = () => {
        if (!imageReady.value || toValue(options.disabled)) return;
        rotation.value = 0;
        initCropState();
    };

    const resetForNewImage = () => {
        stopDrag();
        imageReady.value = false;
        cropInitialized.value = false;
        naturalSize.value = { width: 0, height: 0 };
        rotation.value = 0;
        scale.value = 1;
        position.value = { x: 0, y: 0 };
    };

    const isModified = computed(() => {
        if (!cropInitialized.value) return false;
        if (rotation.value !== 0) return true;

        const { width: stageW, height: stageH } = stageSize.value;
        const { width: rawW, height: rawH } = naturalSize.value;
        if (!stageW || !stageH || !rawW || !rawH) return false;

        const initScale = Math.max(stageW / rawW, stageH / rawH);
        const initX = (stageW - rawW * initScale) / 2;
        const initY = (stageH - rawH * initScale) / 2;

        return (
            Math.abs(scale.value - initScale) > 1e-4
            || Math.abs(position.value.x - initX) > 0.5
            || Math.abs(position.value.y - initY) > 0.5
        );
    });

    const imageStyle = computed(() => {
        const { width: rawW, height: rawH } = naturalSize.value;
        const { width: effW, height: effH } = effectiveNaturalSize.value;
        if (!rawW || !rawH) return {};

        const centerX = position.value.x + (effW * scale.value) / 2;
        const centerY = position.value.y + (effH * scale.value) / 2;

        return {
            transform: `translate3d(${centerX}px, ${centerY}px, 0) rotate(${rotation.value}deg) scale(${scale.value}) translate(${-rawW / 2}px, ${-rawH / 2}px)`,
        };
    });

    const onDrag = (e: MouseEvent | TouchEvent) => {
        if (!isDragging.value) return;
        e.preventDefault();

        const clientX = e instanceof MouseEvent ? e.clientX : e.touches[0].clientX;
        const clientY = e instanceof MouseEvent ? e.clientY : e.touches[0].clientY;

        updatePosition(
            initialPosition.value.x + (clientX - dragStart.value.x),
            initialPosition.value.y + (clientY - dragStart.value.y),
        );
    };

    const stopDrag = () => {
        if (!isDragging.value) return;
        isDragging.value = false;
        window.removeEventListener('mousemove', onDrag);
        window.removeEventListener('mouseup', stopDrag);
        window.removeEventListener('touchmove', onDrag);
        window.removeEventListener('touchend', stopDrag);
    };

    const startDrag = (e: MouseEvent | TouchEvent) => {
        if (!cropInitialized.value || toValue(options.disabled)) return;
        isDragging.value = true;
        const clientX = e instanceof MouseEvent ? e.clientX : e.touches[0].clientX;
        const clientY = e instanceof MouseEvent ? e.clientY : e.touches[0].clientY;

        dragStart.value = { x: clientX, y: clientY };
        initialPosition.value = { ...position.value };

        window.addEventListener('mousemove', onDrag);
        window.addEventListener('mouseup', stopDrag);
        window.addEventListener('touchmove', onDrag, { passive: false });
        window.addEventListener('touchend', stopDrag);
    };

    const handleWheel = (e: WheelEvent) => {
        if (!cropInitialized.value || toValue(options.disabled)) return;
        const el = options.stageRef.value;
        let anchorX: number | undefined;
        let anchorY: number | undefined;
        if (el) {
            const rect = el.getBoundingClientRect();
            const scaleX = rect.width > 0 ? stageSize.value.width / rect.width : 1;
            const scaleY = rect.height > 0 ? stageSize.value.height / rect.height : 1;
            anchorX = (e.clientX - rect.left) * scaleX;
            anchorY = (e.clientY - rect.top) * scaleY;
        }
        const factor = e.deltaY > 0 ? 1 - zoomSpeed : 1 + zoomSpeed;
        updateScale(scale.value * factor, anchorX, anchorY);
    };

    const drawToCanvas = (ctx: CanvasRenderingContext2D, outputW: number, outputH: number) => {
        const img = options.imageRef.value;
        const { width: rawW, height: rawH } = naturalSize.value;
        const { width: effW, height: effH } = effectiveNaturalSize.value;
        const { width: stageW, height: stageH } = stageSize.value;
        if (!img || !rawW || !rawH || !stageW || !stageH) return;

        const centerX = position.value.x + (effW * scale.value) / 2;
        const centerY = position.value.y + (effH * scale.value) / 2;

        ctx.save();
        ctx.scale(outputW / stageW, outputH / stageH);
        ctx.translate(centerX, centerY);
        ctx.rotate((rotation.value * Math.PI) / 180);
        ctx.scale(scale.value, scale.value);
        ctx.drawImage(img, -rawW / 2, -rawH / 2);
        ctx.restore();
    };

    const attachObserver = (el: HTMLElement | null | undefined) => {
        stageObserver?.disconnect();
        stageObserver = null;
        if (!el || typeof ResizeObserver === 'undefined') return;
        stageObserver = new ResizeObserver(() => {
            syncStageSize();
        });
        stageObserver.observe(el);
        syncStageSize();
    };

    watch(options.stageRef, (el) => {
        attachObserver(el);
    });

    onMounted(() => {
        attachObserver(options.stageRef.value);
    });

    onBeforeUnmount(() => {
        stopDrag();
        stageObserver?.disconnect();
        stageObserver = null;
    });

    return {
        stageSize,
        imageReady,
        cropInitialized,
        rotation,
        scale,
        isDragging,
        isModified,
        imageStyle,
        onImageLoad,
        startDrag,
        stopDrag,
        handleWheel,
        rotateLeft,
        rotateRight,
        resetCrop,
        resetForNewImage,
        drawToCanvas,
    };
}
