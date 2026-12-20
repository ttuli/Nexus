import { useGroupActions } from '@/src/composables/useGroupActions';
import { DialogResult, type DialogOptions } from '@/src/components/CusDialog/types';

const mockOpen = jest.fn<Promise<DialogResult>, [DialogOptions]>();
const mockLeave = jest.fn().mockResolvedValue({ code: 200 });
const mockDismiss = jest.fn().mockResolvedValue({ code: 200 });

jest.mock('@/src/components/CusDialog', () => ({
    open: (options: DialogOptions) => mockOpen(options),
}));
jest.mock('@/src/services', () => ({
    groupService: {
        leaveGroup: (req: unknown) => mockLeave(req),
        dismissGroup: (req: unknown) => mockDismiss(req),
    },
}));
jest.mock('@/src/components/GlobalLoading', () => ({}));
jest.mock('element-plus', () => ({ ElMessage: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/src/store/group', () => ({
    useGroupStore: () => ({ joinedGroupIds: new Set(), groupMap: new Map() }),
}));
jest.mock('@/src/store/session', () => ({ useSessionStore: () => ({ removeSession: jest.fn() }) }));
jest.mock('@/src/store/message', () => ({ useMessageStore: () => ({ invalidateMessageCache: jest.fn() }) }));
jest.mock('@/src/store/user', () => ({ useUserStore: () => ({}) }));
jest.mock('@/src/utils/sessionUtils', () => ({ generateGroupSessionId: () => 'group_42' }));
jest.mock('@shared/types', () => ({}));
jest.mock('@shared/types/proto', () => ({}));

describe('退出或解散群聊', () => {
    const { Cancel, Close, Confirm, Extra } = DialogResult;
    beforeEach(() => {
        jest.clearAllMocks();
        mockOpen.mockReset();
    });

    it.each([[Cancel], [Close], [Extra, Cancel], [Extra, Close], [Confirm, Cancel], [Confirm, Close]])(
        '群主在任一步取消或关闭都不发请求 (%s, %s)', async (...results) => {
            results.forEach(result => mockOpen.mockResolvedValueOnce(result));
            expect(await useGroupActions().quitOrDismissGroup(42, true)).toBe(false);
            expect(mockOpen).toHaveBeenCalledTimes(results.length);
            expect(mockLeave).not.toHaveBeenCalled();
            expect(mockDismiss).not.toHaveBeenCalled();
        },
    );

    it('只有选择附加操作并确认解散才会解散群聊', async () => {
        mockOpen.mockResolvedValueOnce(Extra).mockResolvedValueOnce(Confirm);
        expect(await useGroupActions().quitOrDismissGroup(42, true)).toBe(true);
        expect(mockOpen.mock.calls[0][0]).toMatchObject({ extraText: '解散群聊', extraDanger: true });
        expect(mockOpen.mock.calls[1][0]).toMatchObject({ status: 'danger', confirmText: '确认解散' });
        expect(mockDismiss).toHaveBeenCalledWith({ group_id: 42 });
        expect(mockLeave).not.toHaveBeenCalled();
    });

    it.each([true, false])('只退出自己的群聊 (群主 %s)', async isOwner => {
        mockOpen.mockResolvedValue(Confirm);
        expect(await useGroupActions().quitOrDismissGroup(42, isOwner)).toBe(true);
        expect(mockOpen).toHaveBeenCalledTimes(isOwner ? 2 : 1);
        expect(mockOpen.mock.lastCall?.[0].extraText).toBeUndefined();
        expect(mockLeave).toHaveBeenCalledWith({ group_id: 42 });
        expect(mockDismiss).not.toHaveBeenCalled();
    });
});
