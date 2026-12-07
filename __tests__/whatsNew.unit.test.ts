import {
    compareVersions,
    normalizeReleaseNotes,
    resolveStartupWhatsNew,
    type ResolveWhatsNewInput,
} from '@/electron/update/whatsNew';

const SAMPLE_NOTES = '【新增功能】\n- 支持更新后首次启动展示更新说明';

function makeInput(overrides: Partial<ResolveWhatsNewInput> = {}): ResolveWhatsNewInput {
    return {
        isPackaged: true,
        currentVersion: '1.3.2',
        lastVersion: '1.3.1',
        installRecord: null,
        hasLoginHistory: true,
        rawReleaseNotes: SAMPLE_NOTES,
        buildUpdateMode: 'prompt',
        ...overrides,
    };
}

describe('electron/update/whatsNew', () => {
    describe('compareVersions', () => {
        test('正确比较 x.y.z 与 v 前缀及预发布后缀', () => {
            expect(compareVersions('1.3.2', '1.3.1')).toBeGreaterThan(0);
            expect(compareVersions('v1.3.2', '1.3.2-beta.1')).toBe(0);
            expect(compareVersions('1.2.9', '1.3.0')).toBeLessThan(0);
            expect(compareVersions('invalid', '0.0.0')).toBe(0);
        });
    });

    describe('normalizeReleaseNotes', () => {
        test('支持纯文本与数组格式，并清理 HTML 标签与多余空行', () => {
            expect(normalizeReleaseNotes('')).toBeUndefined();
            expect(normalizeReleaseNotes('   \n  ')).toBeUndefined();
            expect(normalizeReleaseNotes('<p>  </p><br/>')).toBeUndefined();
            expect(normalizeReleaseNotes('<p>第一行</p><ul><li>条目一</li></ul>')).toBe('第一行\n条目一');
            expect(
                normalizeReleaseNotes([
                    { note: '【新增功能】' },
                    { note: null },
                    { note: '- 条目 A' },
                ]),
            ).toBe('【新增功能】\n\n- 条目 A');
        });
    });

    describe('resolveStartupWhatsNew', () => {
        test('开发环境直接返回 none，不弹框也不落盘', () => {
            expect(resolveStartupWhatsNew(makeInput({ isPackaged: false }))).toEqual({ action: 'none' });
        });

        test('纯全新安装返回 commit，不弹框', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: null,
                        installRecord: null,
                        hasLoginHistory: false,
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });

        test('同版本正常重启返回 none', () => {
            expect(resolveStartupWhatsNew(makeInput({ lastVersion: '1.3.2' }))).toEqual({ action: 'none' });
        });

        test('版本降级返回 commit 以同步基准版本且不弹框', () => {
            expect(resolveStartupWhatsNew(makeInput({ lastVersion: '1.4.0' }))).toEqual({ action: 'commit' });
        });

        test('弹窗/强制更新升级（silent: false）返回 show 并附带 previousVersion', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        installRecord: { version: '1.3.2', attempts: 1, silent: false },
                        buildUpdateMode: 'prompt',
                    }),
                ),
            ).toEqual({
                action: 'show',
                info: {
                    version: '1.3.2',
                    previousVersion: '1.3.1',
                    releaseNotes: SAMPLE_NOTES,
                },
            });
        });

        test('无感更新升级（silent: true）即使构建模式为 prompt 也返回 commit 不弹窗', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        installRecord: { version: '1.3.2', attempts: 1, silent: true },
                        buildUpdateMode: 'prompt',
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });

        test('构建模式为 silent 但运行时为非静默安装（silent: false）时正常弹窗', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        installRecord: { version: '1.3.2', attempts: 1, silent: false },
                        buildUpdateMode: 'silent',
                    }),
                ),
            ).toEqual({
                action: 'show',
                info: {
                    version: '1.3.2',
                    previousVersion: '1.3.1',
                    releaseNotes: SAMPLE_NOTES,
                },
            });
        });

        test('从旧版本升级（无 lastVersion 且旧格式 installRecord 缺失 silent 字段）按构建模式判定', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: null,
                        installRecord: { version: '1.3.2', attempts: 1 },
                        hasLoginHistory: false,
                        buildUpdateMode: 'prompt',
                    }),
                ),
            ).toEqual({
                action: 'show',
                info: {
                    version: '1.3.2',
                    releaseNotes: SAMPLE_NOTES,
                },
            });

            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: null,
                        installRecord: { version: '1.3.2', attempts: 1 },
                        hasLoginHistory: false,
                        buildUpdateMode: 'silent',
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });

        test('从旧版本手动覆盖升级（无 lastVersion 但有登录历史）按构建模式判定', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: null,
                        installRecord: null,
                        hasLoginHistory: true,
                        buildUpdateMode: 'prompt',
                    }),
                ),
            ).toEqual({
                action: 'show',
                info: {
                    version: '1.3.2',
                    releaseNotes: SAMPLE_NOTES,
                },
            });

            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: null,
                        installRecord: null,
                        hasLoginHistory: true,
                        buildUpdateMode: 'silent',
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });

        test('升级但更新说明为空或仅空白/空 HTML 时返回 commit，不弹空框', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        installRecord: { version: '1.3.2', attempts: 1, silent: false },
                        rawReleaseNotes: '  <p></p>\n ',
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });

        test('已有 lastVersion 且无 installRecord（手动覆盖安装）按构建模式判定', () => {
            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: '1.3.0',
                        installRecord: null,
                        buildUpdateMode: 'prompt',
                    }),
                ),
            ).toEqual({
                action: 'show',
                info: {
                    version: '1.3.2',
                    previousVersion: '1.3.0',
                    releaseNotes: SAMPLE_NOTES,
                },
            });

            expect(
                resolveStartupWhatsNew(
                    makeInput({
                        lastVersion: '1.3.0',
                        installRecord: null,
                        buildUpdateMode: 'silent',
                    }),
                ),
            ).toEqual({ action: 'commit' });
        });
    });
});
