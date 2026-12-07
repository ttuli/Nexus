import { CALL_WINDOW_LAYOUT } from '@shared/config/window';
import {
    EXPANDED_WIN_HEIGHT,
    EXPANDED_WIN_WIDTH,
    computeClampedExpandedBounds,
} from '@/electron/windows/callWindowGeometry';

describe('callWindowGeometry', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const pad = CALL_WINDOW_LAYOUT.shadowPadding;
    const margin = CALL_WINDOW_LAYOUT.screenMargin;

    it('keeps x and y unchanged when the expanded window is already inside workArea', () => {
        const current = { x: 600, y: 300, width: EXPANDED_WIN_WIDTH, height: EXPANDED_WIN_HEIGHT };
        const clamped = computeClampedExpandedBounds(current, workArea);

        expect(clamped).toEqual(current);
    });

    it('clamps x back inside workArea when overflowing the right edge while preserving dimensions', () => {
        const current = {
            x: workArea.width - 150,
            y: 220,
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        };
        const clamped = computeClampedExpandedBounds(current, workArea);

        expect(clamped).toEqual({
            x: workArea.width - EXPANDED_WIN_WIDTH + pad - margin,
            y: 220,
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        });
    });

    it('clamps both x and y back inside workArea near the bottom-right corner', () => {
        const current = {
            x: workArea.width - 120,
            y: workArea.height - 80,
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        };
        const clamped = computeClampedExpandedBounds(current, workArea);

        expect(clamped).toEqual({
            x: workArea.width - EXPANDED_WIN_WIDTH + pad - margin,
            y: workArea.height - EXPANDED_WIN_HEIGHT + pad - margin,
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        });
    });

    it('clamps bounds when dragged past the top-left workArea boundary', () => {
        const current = { x: -60, y: -50, width: EXPANDED_WIN_WIDTH, height: EXPANDED_WIN_HEIGHT };
        const clamped = computeClampedExpandedBounds(current, workArea);

        expect(clamped).toEqual({
            x: workArea.x - pad + margin,
            y: workArea.y - pad + margin,
            width: EXPANDED_WIN_WIDTH,
            height: EXPANDED_WIN_HEIGHT,
        });
    });
});
