import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fix = require('../codex-remote-project-new-chat-fix.user.js');

test('从 globalState 嵌套结构中提取远程项目与当前选中项目', () => {
  fix._resetForTest();
  const snapshot = {
    'remote-projects': [
      { id: 'proj_1', hostId: 'host_linux_1', remotePath: '/home/ubuntu/app' },
      { id: 'proj_invalid', hostId: 'host_linux_1', remotePath: '~' },
    ],
    windowSelectedProject: {
      projectKind: 'remote',
      projectId: 'proj_1',
    },
  };

  fix.syncFromGlobalState(snapshot);

  assert.equal(fix.remoteProjectsById.size, 1);
  assert.deepEqual(fix.remoteProjectsById.get('proj_1'), {
    id: 'proj_1',
    hostId: 'host_linux_1',
    remotePath: '/home/ubuntu/app',
    label: '',
  });
  assert.equal(fix._getLastSelectedId(), 'proj_1');
});

test('从已有对话点击侧边栏远程项目“新建对话”时原地补齐 prefill 字段', () => {
  fix._resetForTest();
  fix.syncFromGlobalState({
    projects: [{ id: 'proj_remote_a', hostId: 'host_a', remotePath: '/srv/repo-a' }],
  });

  const usr = {
    prefillTeam: null,
    prefillComposerMode: 'local',
    project: { projectId: 'proj_remote_a', projectKind: 'remote' },
    focusComposerNonce: 123456,
  };
  const routerState = { usr, key: 'abc', idx: 2 };

  const patched = fix.patchNavigationState(routerState, '/', '/c/existing-thread');

  assert.equal(patched, true);
  // 确认原地修改了同一个 usr 对象引用
  assert.equal(routerState.usr, usr);
  assert.equal(usr.prefillRemoteExecutionHostId, 'host_a');
  assert.deepEqual(usr.prefillExecutionRootPaths, ['/srv/repo-a']);
});

test('已在首页 "/" 点击侧边栏远程项目新建对话（project 已被删除）时通过最近选中项目兜底补齐', () => {
  fix._resetForTest();
  fix.syncFromGlobalState({
    projects: [{ id: 'proj_remote_b', hostId: 'host_b', remotePath: '/work/repo-b' }],
    selected: { projectKind: 'remote', projectId: 'proj_remote_b' },
  });

  const usr = {
    prefillTeam: null,
    prefillComposerMode: 'local',
    focusComposerNonce: 789012,
  };
  const routerState = { usr, key: 'def', idx: 3 };

  const patched = fix.patchNavigationState(routerState, '/', '/');

  assert.equal(patched, true);
  assert.equal(usr.prefillRemoteExecutionHostId, 'host_b');
  assert.deepEqual(usr.prefillExecutionRootPaths, ['/work/repo-b']);
});

test('真实线上场景：globalState 使用 selected-project.type="remote" 且导航 state 为 sidebarProjectChat: true', () => {
  fix._resetForTest();
  fix.syncFromGlobalState({
    'selected-remote-host-id': 'remote-control:env_e_6b18b9763b7483209d5561655fe6a207',
    'selected-project': {
      type: 'remote',
      projectId: '4a1707f0-0e3c-4b38-8f58-e295cd5175f8',
    },
    'remote-projects': [
      {
        id: '4a1707f0-0e3c-4b38-8f58-e295cd5175f8',
        hostId: 'remote-control:env_e_6b18b9763b7483209d5561655fe6a207',
        label: '测试',
        remotePath: '/home/ubuntu/垃圾桶',
      },
    ],
  });

  const usr = {
    focusComposerNonce: 1798643888566,
    sidebarProjectChat: true,
  };
  const routerState = { usr, key: '1jqgctxp', idx: 1 };

  const patched = fix.patchNavigationState(routerState, '/', '/');

  assert.equal(patched, true);
  assert.equal(usr.prefillRemoteExecutionHostId, 'remote-control:env_e_6b18b9763b7483209d5561655fe6a207');
  assert.deepEqual(usr.prefillExecutionRootPaths, ['/home/ubuntu/垃圾桶']);

  assert.deepEqual(fix.resolveActiveRemoteProjectDisplay(routerState, '/'), {
    label: '测试',
    remotePath: '/home/ubuntu/垃圾桶',
  });
  assert.equal(fix.resolveActiveRemoteProjectDisplay(routerState, '/c/thread-1'), null);
});

test('不误伤本地项目、已有完整 prefill 或打开创建项目弹窗的场景', () => {
  fix._resetForTest();
  fix.syncFromGlobalState({
    projects: [{ id: 'proj_remote_c', hostId: 'host_c', remotePath: '/work/repo-c' }],
    selected: { projectKind: 'remote', projectId: 'proj_remote_c' },
  });

  // 1. 本地执行模式
  const localState = {
    usr: { prefillLocalExecution: true, prefillComposerMode: 'local', prefillTeam: null },
  };
  assert.equal(fix.patchNavigationState(localState, '/', '/c/123'), false);
  assert.equal(localState.usr.prefillRemoteExecutionHostId, undefined);

  // 2. 打开创建远程项目弹窗
  const modalState = {
    usr: {
      prefillTeam: null,
      prefillComposerMode: 'local',
      pendingRemoteProjectHostId: 'host_c',
      pendingViewAction: 'open-create-remote-project-modal',
    },
  };
  assert.equal(fix.patchNavigationState(modalState, '/', '/c/123'), false);
  assert.equal(modalState.usr.prefillExecutionRootPaths, undefined);

  // 3. 已经具备完整 prefill 字段
  const completeState = {
    usr: {
      prefillComposerMode: 'local',
      prefillRemoteExecutionHostId: 'host_custom',
      prefillExecutionRootPaths: ['/custom/path'],
    },
  };
  assert.equal(fix.patchNavigationState(completeState, '/', '/c/123'), false);
  assert.equal(completeState.usr.prefillRemoteExecutionHostId, 'host_custom');
  assert.deepEqual(completeState.usr.prefillExecutionRootPaths, ['/custom/path']);

  // 4. 非首页路由不干预
  const threadState = {
    usr: { project: { projectId: 'proj_remote_c', projectKind: 'remote' } },
  };
  assert.equal(fix.patchNavigationState(threadState, '/c/other-thread', '/'), false);
});
