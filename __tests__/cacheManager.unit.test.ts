jest.mock('../electron/windows/windowManager', () => ({
  windowManager: {
    broadcastMessage: jest.fn(),
  },
}));

jest.mock('@shared/config/storage', () => {
  const actual = jest.requireActual('@shared/config/storage');
  return {
    ...actual,
    CACHE_CONFIG: {
      ...actual.CACHE_CONFIG,
      maxItems: 100,
      expirationMs: 60000,
    },
  };
});

jest.mock('../electron/db', () => ({
  userStore: {
    get: jest.fn(async () => null),
    getMany: jest.fn(async (ids: number[]) => ({ found: [], missing: ids })),
    set: jest.fn(async () => {}),
    setMany: jest.fn(async () => {}),
    delete: jest.fn(async () => {}),
    deleteExpired: jest.fn(async () => {}),
  },
  groupStore: {
    get: jest.fn(async () => null),
    getMany: jest.fn(async (ids: number[]) => ({ found: [], missing: ids })),
    set: jest.fn(async () => {}),
    setMany: jest.fn(async () => {}),
    delete: jest.fn(async () => {}),
    deleteExpired: jest.fn(async () => {}),
  },
  groupMemberStore: {
    getByGroup: jest.fn(async () => []),
    upsertMany: jest.fn(async () => {}),
    deleteByGroup: jest.fn(async () => {}),
    deleteMany: jest.fn(async () => {}),
    replaceGroup: jest.fn(async () => {}),
    deleteExpired: jest.fn(async () => {}),
  },
  kvCache: {
    get: jest.fn(async () => null),
    getMany: jest.fn(async (ids: number[]) => ({ found: [], missing: ids })),
    set: jest.fn(async () => {}),
    setMany: jest.fn(async () => {}),
    delete: jest.fn(async () => {}),
    clear: jest.fn(async () => {}),
    getAllIds: jest.fn(async () => []),
    deleteExpired: jest.fn(async () => {}),
  },
  openSharedDb: jest.fn(async () => {}),
  openDb: jest.fn(async () => {}),
}));

import { cacheManager } from '../electron/resource/cacheManager';
import { ResourceType, IpcChannels } from '@shared/types';
import { windowManager } from '../electron/windows/windowManager';
import { userStore, openSharedDb } from '../electron/db';

describe('CacheManager', () => {
  beforeAll(async () => {
    await cacheManager.init();
  });

  beforeEach(() => {
    cacheManager.clearMemory();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('init 应该打开共享数据库', () => {
    expect(openSharedDb).toHaveBeenCalledTimes(1);
  });

  it('setItem 和 getItem 应该命中内存缓存并写入 SQLite', async () => {
    const mockUser = { user_id: 1, name: 'Test User' };

    await cacheManager.setItem(ResourceType.USER, mockUser);
    const user = await cacheManager.getItem(ResourceType.USER, 1);

    expect(user).toEqual(mockUser);
    expect(userStore.set).toHaveBeenCalledWith(mockUser, expect.any(Number));
    expect(userStore.get).not.toHaveBeenCalled();
  });

  it('内存未命中时应该回退读取 SQLite 并回填内存', async () => {
    const mockUser = { user_id: 10, name: 'Disk User' };
    (userStore.get as jest.Mock).mockResolvedValueOnce(mockUser);

    const first = await cacheManager.getItem(ResourceType.USER, 10);
    const second = await cacheManager.getItem(ResourceType.USER, 10);

    expect(first).toEqual(mockUser);
    expect(second).toEqual(mockUser);
    expect(userStore.get).toHaveBeenCalledTimes(1);
    expect(userStore.get).toHaveBeenCalledWith(10);
  });

  it('getItems 应该返回内存命中项和缺失的 ID', async () => {
    const user2 = { user_id: 2, name: 'Alice' };
    await cacheManager.setItem(ResourceType.USER, user2);

    const result = await cacheManager.getItems(ResourceType.USER, [2, 3]);

    expect(result).toEqual({
      items: [user2],
      missingIds: [3],
    });
    expect(userStore.getMany).toHaveBeenCalledWith([3]);
  });

  it('setItemsAndBroadcast 应该写入 SQLite 并触发窗口 IPC 广播', async () => {
    const mockUsers = [{ user_id: 2, name: 'Bob' }];

    await cacheManager.setItemsAndBroadcast(ResourceType.USER, mockUsers);

    expect(userStore.setMany).toHaveBeenCalledWith(mockUsers, expect.any(Number));
    expect(windowManager.broadcastMessage).toHaveBeenCalledWith(
      IpcChannels.RESOURCE_UPDATE,
      { type: ResourceType.USER, items: mockUsers }
    );
  });

  it('setItemsAndBroadcast 传入空数组时不应该写入或广播', async () => {
    await cacheManager.setItemsAndBroadcast(ResourceType.USER, []);

    expect(userStore.setMany).not.toHaveBeenCalled();
    expect(windowManager.broadcastMessage).not.toHaveBeenCalled();
  });
});
