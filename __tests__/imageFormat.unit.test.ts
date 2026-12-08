import { describe, it, expect } from '@jest/globals';
import { detectAnimatedByBytes } from '../src/utils/imageFormat';

describe('imageFormat.detectAnimatedByBytes', () => {
    it('detects multi-frame GIF as animated and single-frame GIF as static', () => {
        // GIF89a header (13 bytes, no GCT) + 1 Image Descriptor + Trailer
        const singleFrameGif = new Uint8Array([
            0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
            0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, // LSD (no GCT)
            0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // Image Descriptor #1
            0x02, 0x02, 0x4c, 0x01, 0x00, // LZW min code size + 2-byte sub-block + terminator
            0x3b, // Trailer
        ]);
        expect(detectAnimatedByBytes(singleFrameGif)).toBe(false);

        // GIF89a header + 2 Image Descriptors + Trailer
        const multiFrameGif = new Uint8Array([
            0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
            0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, // LSD (no GCT)
            0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // Frame #1
            0x02, 0x01, 0x00, 0x00,
            0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // Frame #2
            0x02, 0x01, 0x00, 0x00,
            0x3b,
        ]);
        expect(detectAnimatedByBytes(multiFrameGif)).toBe(true);
    });

    it('detects animated WebP via VP8X animation flag and static WebP as false', () => {
        // RIFF + size + WEBP + VP8X (10 bytes payload, flag=0x02 animation)
        const animatedWebp = new Uint8Array([
            0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00,
            0x57, 0x45, 0x42, 0x50,
            0x56, 0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00,
            0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        ]);
        expect(detectAnimatedByBytes(animatedWebp)).toBe(true);

        // Same VP8X with alpha flag (0x10) only, no animation flag
        const staticAlphaWebp = new Uint8Array(animatedWebp);
        staticAlphaWebp[20] = 0x10;
        expect(detectAnimatedByBytes(staticAlphaWebp)).toBe(false);
    });

    it('detects APNG via acTL chunk before IDAT and static PNG as false', () => {
        const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        // acTL chunk: length=8, type='acTL', num_frames=3, num_plays=0, crc=0
        const actlChunk = [
            0x00, 0x00, 0x00, 0x08,
            0x61, 0x63, 0x54, 0x4c,
            0x00, 0x00, 0x00, 0x03,
            0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00,
        ];
        const idatChunk = [
            0x00, 0x00, 0x00, 0x00,
            0x49, 0x44, 0x41, 0x54,
            0x00, 0x00, 0x00, 0x00,
        ];
        const apng = new Uint8Array([...pngSig, ...actlChunk, ...idatChunk]);
        expect(detectAnimatedByBytes(apng)).toBe(true);

        const staticPng = new Uint8Array([...pngSig, ...idatChunk]);
        expect(detectAnimatedByBytes(staticPng)).toBe(false);
    });
});
