/**
 * 图片格式探测工具（动图识别、透明通道检测）
 */

interface ImageDecoderLike {
    tracks: {
        ready: Promise<void>;
        selectedTrack: {
            animated: boolean;
            frameCount: number;
        } | null;
    };
    close(): void;
}

interface ImageDecoderCtor {
    new (init: { data: ArrayBuffer | Uint8Array; type: string }): ImageDecoderLike;
    isTypeSupported(type: string): Promise<boolean>;
}

/** 一定不含动画帧的常见静态图片 MIME */
const ALWAYS_STATIC_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/bmp',
    'image/x-icon',
    'image/vnd.microsoft.icon',
]);

function readAscii(bytes: Uint8Array, start: number, length: number): string {
    if (start + length > bytes.length) return '';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += String.fromCharCode(bytes[start + i]);
    }
    return result;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
    return (
        ((bytes[offset] << 24) |
            (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) |
            bytes[offset + 3]) >>> 0
    );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
    return (
        (bytes[offset] |
            (bytes[offset + 1] << 8) |
            (bytes[offset + 2] << 16) |
            (bytes[offset + 3] << 24)) >>> 0
    );
}

/** 解析 GIF 块结构，判断帧数是否 > 1 */
function isAnimatedGif(bytes: Uint8Array): boolean {
    if (bytes.length < 14) return false;
    const header = readAscii(bytes, 0, 6);
    if (header !== 'GIF87a' && header !== 'GIF89a') return false;

    let offset = 13;
    const packed = bytes[10];
    // Global Color Table Flag (bit 7)
    if ((packed & 0x80) !== 0) {
        const gctSize = 3 * (1 << ((packed & 0x07) + 1));
        offset += gctSize;
    }

    let frameCount = 0;
    while (offset < bytes.length) {
        const introducer = bytes[offset++];
        if (introducer === 0x3b) {
            // Trailer
            break;
        }
        if (introducer === 0x21) {
            // Extension block: skip label + data sub-blocks
            if (offset >= bytes.length) break;
            offset++; // label
            while (offset < bytes.length) {
                const blockSize = bytes[offset++];
                if (blockSize === 0) break;
                offset += blockSize;
            }
        } else if (introducer === 0x2c) {
            // Image Descriptor
            frameCount++;
            if (frameCount > 1) return true;
            if (offset + 9 > bytes.length) break;
            const localPacked = bytes[offset + 8];
            offset += 9;
            // Local Color Table
            if ((localPacked & 0x80) !== 0) {
                const lctSize = 3 * (1 << ((localPacked & 0x07) + 1));
                offset += lctSize;
            }
            // LZW Minimum Code Size
            if (offset >= bytes.length) break;
            offset++;
            // Image Data sub-blocks
            while (offset < bytes.length) {
                const blockSize = bytes[offset++];
                if (blockSize === 0) break;
                offset += blockSize;
            }
        } else {
            break;
        }
    }

    return frameCount > 1;
}

/** 解析 WebP RIFF 块结构，判断是否含 ANIM 块或 VP8X 动画标记 */
function isAnimatedWebp(bytes: Uint8Array): boolean {
    if (bytes.length < 16) return false;
    if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WEBP') return false;

    let offset = 12;
    while (offset + 8 <= bytes.length) {
        const chunkType = readAscii(bytes, offset, 4);
        const chunkSize = readUint32LE(bytes, offset + 4);
        if (chunkType === 'ANIM') return true;
        if (chunkType === 'VP8X' && offset + 9 <= bytes.length) {
            // VP8X flags 的第 1 位 (0x02) 表示 Animation
            if ((bytes[offset + 8] & 0x02) !== 0) return true;
        }
        // RIFF chunk 按偶数字节对齐
        offset += 8 + chunkSize + (chunkSize & 1);
    }
    return false;
}

/** 解析 PNG 块结构，判断是否含多帧 APNG acTL 块 */
function isAnimatedPng(bytes: Uint8Array): boolean {
    if (bytes.length < 33) return false;
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] !== 0x89 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x4e ||
        bytes[3] !== 0x47 ||
        bytes[4] !== 0x0d ||
        bytes[5] !== 0x0a ||
        bytes[6] !== 0x1a ||
        bytes[7] !== 0x0a
    ) {
        return false;
    }

    let offset = 8;
    while (offset + 12 <= bytes.length) {
        const chunkLength = readUint32BE(bytes, offset);
        const chunkType = readAscii(bytes, offset + 4, 4);
        if (chunkType === 'acTL' && chunkLength >= 8 && offset + 12 <= bytes.length) {
            const numFrames = readUint32BE(bytes, offset + 8);
            return numFrames > 1;
        }
        // APNG 规范要求 acTL 出现在首个 IDAT 之前
        if (chunkType === 'IDAT' || chunkType === 'IEND') {
            return false;
        }
        offset += 12 + chunkLength;
    }
    return false;
}

/** 基于文件二进制结构判断是否为多帧动图（支持 GIF / 动态 WebP / APNG） */
export function detectAnimatedByBytes(bytes: Uint8Array): boolean {
    return isAnimatedGif(bytes) || isAnimatedWebp(bytes) || isAnimatedPng(bytes);
}

/**
 * 判断图片文件是否为多帧动态图像（GIF / 动态 WebP / APNG / 动态 AVIF）
 * 优先使用 Chromium 内置 ImageDecoder 精确读取帧数，失败或不支持时退回二进制头解析
 */
export async function isAnimatedImageFile(file: File): Promise<boolean> {
    const mime = file.type.toLowerCase();
    if (mime && ALWAYS_STATIC_MIMES.has(mime)) {
        return false;
    }

    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);

    const DecoderCtor = (globalThis as unknown as { ImageDecoder?: ImageDecoderCtor }).ImageDecoder;
    if (DecoderCtor && mime) {
        try {
            const supported = await DecoderCtor.isTypeSupported(mime);
            if (supported) {
                const decoder = new DecoderCtor({ data: bytes, type: mime });
                try {
                    await decoder.tracks.ready;
                    const track = decoder.tracks.selectedTrack;
                    if (track) {
                        return track.animated || track.frameCount > 1;
                    }
                } finally {
                    decoder.close();
                }
            }
        } catch {
            // ImageDecoder 解码失败时退回二进制块探测
        }
    }

    return detectAnimatedByBytes(bytes);
}

/**
 * 检测 canvas 输出区域是否存在透明像素（alpha < 255）
 */
export function hasCanvasTransparency(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
): boolean {
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 255) {
            return true;
        }
    }
    return false;
}
