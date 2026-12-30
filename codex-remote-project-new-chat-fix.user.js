// ==UserScript==
// @name         Codex Web 远程项目新建对话修复 (Issue #68363)
// @namespace    https://github.com/openai/codex/issues/68363
// @version      1.4.1
// @description  修复 Codex Web Remote Control 从已连接项目侧边栏点击“新建对话”时因缺少 prefillRemoteExecutionHostId/prefillExecutionRootPaths 导致提示“Select a project to continue”的问题。零轮询、零 MutationObserver，不影响浏览器性能。
// @author       codex-web-fix
// @match        https://chatgpt.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const IDB_NAME = 'codex-browser-host';
  const IDB_STORE = 'records';
  const GLOBAL_STATE_KEY = 'codex.browser.globalState';
  const PATCH_FLAG = '__codexRemoteProjectFixInstalled__';
  const BADGE_ID = 'codex-remote-project-indicator';
  const MODE_STORAGE_KEY = 'codex_web_fix_reload_mode'; // 'auto' | 'manual'

  /**
   * 读取用户选择的修复模式：'auto'（自动单次重载，默认）或 'manual'（不自动重载）
   * @returns {'auto' | 'manual'}
   */
  function getReloadMode() {
    try {
      return window.localStorage.getItem(MODE_STORAGE_KEY) === 'manual' ? 'manual' : 'auto';
    } catch {
      return 'auto';
    }
  }

  /**
   * 保存用户选择的修复模式
   * @param {'auto' | 'manual'} mode
   */
  function setReloadMode(mode) {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode === 'manual' ? 'manual' : 'auto');
    } catch {
      // 忽略存储异常
    }
  }

  // 防止重复注入
  if (typeof window !== 'undefined' && window[PATCH_FLAG]) {
    return;
  }

  /**
   * 远程项目缓存：projectId -> { id, hostId, remotePath }
   * @type {Map<string, { id: string, hostId: string, remotePath: string }>}
   */
  const remoteProjectsById = new Map();

  /**
   * 记录最近一次在全局状态中观测到的已选远程项目 ID（用于已在 "/" 首页时兜底）
   * @type {string | null}
   */
  let lastSelectedRemoteProjectId = null;

  /**
   * 判断字符串是否为有效的非空路径（排除无效占位符 "~" 和 "/"）
   * @param {unknown} value
   * @returns {value is string}
   */
  function isValidRemotePath(value) {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    return trimmed.length > 0 && trimmed !== '~' && trimmed !== '/';
  }

  /**
   * 从任意嵌套的 globalState 快照中提取远程项目映射与当前选中远程项目 ID。
   * 采用结构特征匹配（id + hostId + remotePath），避免硬编码易变的混淆键名。
   * @param {unknown} root
   * @param {Map<string, { id: string, hostId: string, remotePath: string }>} targetMap
   * @returns {string | null} 解析出的选中远程项目 ID（若有）
   */
  function extractRemoteProjects(root, targetMap) {
    if (!root || typeof root !== 'object') return null;

    let selectedId = null;
    const visited = new WeakSet();
    const stack = [root];

    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== 'object' || visited.has(node)) {
        continue;
      }
      visited.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const item = node[i];
          if (item && typeof item === 'object') {
            stack.push(item);
          }
        }
        continue;
      }

      // 识别远程项目记录：{ id, hostId, remotePath, label? }
      if (
        typeof node.id === 'string' &&
        node.id.length > 0 &&
        typeof node.hostId === 'string' &&
        node.hostId.length > 0 &&
        isValidRemotePath(node.remotePath)
      ) {
        targetMap.set(node.id, {
          id: node.id,
          hostId: node.hostId,
          remotePath: node.remotePath,
          label: typeof node.label === 'string' ? node.label : '',
        });
      }

      // 识别选中项目记录：真实 globalState 为 { type: "remote", projectId: "..." }，同时兼容 projectKind: "remote"
      if (
        (node.type === 'remote' || node.projectKind === 'remote') &&
        typeof node.projectId === 'string' &&
        node.projectId.length > 0
      ) {
        selectedId = node.projectId;
      }

      const values = Object.values(node);
      for (let i = 0; i < values.length; i++) {
        const val = values[i];
        if (val && typeof val === 'object') {
          stack.push(val);
        }
      }
    }

    return selectedId;
  }

  /**
   * 同步更新内存中的远程项目缓存
   * @param {unknown} snapshot
   */
  function syncFromGlobalState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    // 优先直接同步已知的顶层键，再递归兜底未知结构
    if (Array.isArray(snapshot['remote-projects'])) {
      extractRemoteProjects(snapshot['remote-projects'], remoteProjectsById);
    }
    const foundSelectedId = extractRemoteProjects(snapshot, remoteProjectsById);
    const directSelected = snapshot['selected-project'];
    if (directSelected === null) {
      lastSelectedRemoteProjectId = null;
    } else if (
      directSelected &&
      typeof directSelected === 'object' &&
      (directSelected.type === 'remote' || directSelected.projectKind === 'remote') &&
      typeof directSelected.projectId === 'string' &&
      remoteProjectsById.has(directSelected.projectId)
    ) {
      lastSelectedRemoteProjectId = directSelected.projectId;
    } else if (foundSelectedId && remoteProjectsById.has(foundSelectedId)) {
      lastSelectedRemoteProjectId = foundSelectedId;
    }
  }

  /**
   * 判断目标 URL 是否指向 Codex/ChatGPT 首页草稿路由
   * @param {string | URL | null | undefined} url
   * @param {string} fallbackPathname
   * @returns {boolean}
   */
  function isHomeDraftUrl(url, fallbackPathname) {
    if (url == null || url === '') {
      return fallbackPathname === '/' || fallbackPathname === '/codex';
    }
    try {
      const parsed = new URL(String(url), 'https://chatgpt.com');
      return parsed.pathname === '/' || parsed.pathname === '/codex';
    } catch {
      return false;
    }
  }

  /**
   * 原地补齐 React Router 导航 state（即 history.state.usr）中缺失的远程执行上下文。
   * 仅在命中远程项目新建对话场景且缺失 prefill 字段时修改，绝不干扰本地项目或正常流程。
   * @param {unknown} historyState
   * @param {string | URL | null | undefined} url
   * @param {string} currentPathname
   * @returns {boolean} 是否执行了原地补齐
   */
  function patchNavigationState(historyState, url, currentPathname) {
    if (!historyState || typeof historyState !== 'object') return false;
    if (!isHomeDraftUrl(url, currentPathname)) return false;

    // React Router v6/v7 将路由状态包裹在 { usr, key, idx } 中，同时兼容直接传入 state 对象
    const usr =
      historyState.usr && typeof historyState.usr === 'object'
        ? historyState.usr
        : historyState;

    // 明确跳过非本地/远程执行模式、本地执行模式或待打开创建项目弹窗的场景
    if (usr.prefillLocalExecution === true) return false;
    if (usr.pendingViewAction) return false;

    const hasHostId =
      typeof usr.prefillRemoteExecutionHostId === 'string' &&
      usr.prefillRemoteExecutionHostId.length > 0;
    const hasRootPaths =
      Array.isArray(usr.prefillExecutionRootPaths) &&
      usr.prefillExecutionRootPaths.some(isValidRemotePath);

    // 已经具备完整的远程执行上下文，无需干预
    if (hasHostId && hasRootPaths) return false;

    let projectId = null;

    // 优先从导航 state.project 读取（从已有对话点击侧边栏“新建对话”时存在）
    if (
      usr.project &&
      typeof usr.project === 'object' &&
      (usr.project.projectKind === 'remote' || usr.project.type === 'remote') &&
      typeof usr.project.projectId === 'string'
    ) {
      projectId = usr.project.projectId;
    } else if (
      lastSelectedRemoteProjectId &&
      (usr.sidebarProjectChat === true ||
        (usr.prefillComposerMode === 'local' && usr.prefillTeam === null && !('project' in usr)))
    ) {
      // 真实侧边栏远程项目点击“新建对话”时，state.usr 为 { focusComposerNonce, sidebarProjectChat: true }
      // 或在 "/" 首页时 startNewConversation 先设置 selected-project 再 delete K.project
      projectId = lastSelectedRemoteProjectId;
    }

    if (!projectId) return false;

    const remoteProject = remoteProjectsById.get(projectId);
    if (!remoteProject) return false;

    // 原地修改 usr，确保 React Router 内存引用与浏览器 history.state 同步生效
    if (!hasHostId) {
      usr.prefillRemoteExecutionHostId = remoteProject.hostId;
    }
    if (!hasRootPaths) {
      usr.prefillExecutionRootPaths = [remoteProject.remotePath];
    }

    return true;
  }

  /**
   * 根据当前 history.state.usr 解析正在使用的远程项目展示信息（用于渲染当前项目胶囊）
   * @param {unknown} historyState
   * @param {string} pathname
   * @returns {{ label: string, remotePath: string } | null}
   */
  function resolveActiveRemoteProjectDisplay(historyState, pathname) {
    if (!isHomeDraftUrl(null, pathname)) return null;
    if (!historyState || typeof historyState !== 'object') return null;

    const usr =
      historyState.usr && typeof historyState.usr === 'object'
        ? historyState.usr
        : historyState;

    const hostId = usr.prefillRemoteExecutionHostId;
    const rootPaths = usr.prefillExecutionRootPaths;
    if (
      typeof hostId !== 'string' ||
      !hostId ||
      !Array.isArray(rootPaths) ||
      !isValidRemotePath(rootPaths[0])
    ) {
      return null;
    }

    const remotePath = rootPaths[0];
    for (const proj of remoteProjectsById.values()) {
      if (proj.hostId === hostId && proj.remotePath === remotePath) {
        return {
          label: proj.label || remotePath.split('/').filter(Boolean).pop() || remotePath,
          remotePath,
        };
      }
    }

    return {
      label: remotePath.split('/').filter(Boolean).pop() || remotePath,
      remotePath,
    };
  }

  /**
   * 独立的极简悬浮提示组件：仅在首页新建远程项目消息时在右下角显示当前项目名与路径，
   * 切到已有对话或非远程项目时自动隐藏。不侵入官方 DOM，零后台轮询。
   */
  function createProjectOverlayWidget() {
    let el = null;

    function ensureElement() {
      if (el && el.isConnected) return el;
      const existing = document.getElementById(BADGE_ID);
      if (existing) {
        el = existing;
        return el;
      }
      if (!document.body) return null;

      el = document.createElement('div');
      el.id = BADGE_ID;
      el.style.cssText = [
        'position:fixed',
        'top:10px',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:50',
        'display:inline-flex',
        'align-items:center',
        'gap:6px',
        'max-width:60vw',
        'padding:4px 12px',
        'border-radius:9999px',
        'border:1px solid color-mix(in srgb, currentColor 14%, transparent)',
        'background:color-mix(in srgb, Canvas 90%, currentColor 4%)',
        'backdrop-filter:blur(8px)',
        'color:CanvasText',
        'font-size:12px',
        'line-height:1.4',
        'opacity:0.88',
        'user-select:none',
        'pointer-events:none',
        'white-space:nowrap',
        'overflow:hidden',
        'text-overflow:ellipsis',
        'box-shadow:0 2px 10px rgba(0,0,0,0.08)',
      ].join(';');
      document.body.appendChild(el);
      return el;
    }

    function hide() {
      const node = el || document.getElementById(BADGE_ID);
      if (node) node.remove();
      el = null;
    }

    function render(retriesLeft = 6) {
      if (typeof document === 'undefined') return;
      const info = resolveActiveRemoteProjectDisplay(history.state, window.location.pathname);
      if (!info) {
        hide();
        return;
      }
      const node = ensureElement();
      if (!node) {
        if (retriesLeft > 0) {
          setTimeout(() => render(retriesLeft - 1), 300);
        }
        return;
      }
      node.title = `${info.label} (${info.remotePath})`;
      node.textContent = `📁 ${info.label} · ${info.remotePath}`;
    }

    return { render, hide };
  }

  const projectOverlay = createProjectOverlayWidget();

  function syncProjectBadge(retriesLeft = 6) {
    projectOverlay.render(retriesLeft);
  }

  /**
   * 异步读取一次 IndexedDB 中的 codex.browser.globalState 以预热缓存
   */
  function loadInitialGlobalState() {
    if (typeof indexedDB === 'undefined') return;
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.close();
            return;
          }
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const getReq = store.get(GLOBAL_STATE_KEY);
          getReq.onsuccess = () => {
            syncFromGlobalState(getReq.result);
            // 若当前页面加载时已处于受损的远程项目首页草稿态，尝试原地修复当前 history.state
            if (typeof history !== 'undefined' && history.state) {
              const patched = patchNavigationState(
                history.state,
                window.location.href,
                window.location.pathname
              );
              if (patched) {
                origReplaceState.call(history, history.state, '', window.location.href);
              }
            }
            syncProjectBadge();
          };
          tx.oncomplete = () => db.close();
          tx.onerror = () => db.close();
        } catch {
          try {
            db.close();
          } catch {
            // 忽略关闭异常
          }
        }
      };
    } catch {
      // 忽略无权访问 IndexedDB 的场景
    }
  }

  // 仅在浏览器环境中安装轻量级钩子
  let origPushState = null;
  let origReplaceState = null;

  if (typeof window !== 'undefined' && typeof history !== 'undefined') {
    window[PATCH_FLAG] = true;

    origPushState = history.pushState;
    origReplaceState = history.replaceState;

    let reloadScheduled = false;

    /**
     * 补齐 history.state.usr 后触发一次页面重载，使 ChatGPT 前端从完整的
     * prefillRemoteExecutionHostId / prefillExecutionRootPaths 初始化首页草稿。
     * 重载后 state 已完整，不会再次触发，避免循环刷新。
     */
    function triggerOneTimeReload() {
      if (getReloadMode() === 'manual') {
        queueMicrotask(() => syncProjectBadge(2));
        return;
      }
      if (reloadScheduled) return;
      reloadScheduled = true;
      queueMicrotask(() => {
        window.location.reload();
      });
    }

    // 1. 包装 History API：仅在路由切换瞬间执行 O(1) 检查，零后台开销
    history.pushState = function patchedPushState(state, unused, url) {
      let patched = false;
      try {
        patched = patchNavigationState(state, url, window.location.pathname);
      } catch {
        // 绝不阻断原页面导航
      }
      const result = origPushState.apply(this, arguments);
      if (patched) {
        triggerOneTimeReload();
      } else {
        queueMicrotask(() => syncProjectBadge(2));
      }
      return result;
    };

    history.replaceState = function patchedReplaceState(state, unused, url) {
      let patched = false;
      try {
        patched = patchNavigationState(state, url, window.location.pathname);
      } catch {
        // 绝不阻断原页面导航
      }
      const result = origReplaceState.apply(this, arguments);
      if (patched) {
        triggerOneTimeReload();
      } else {
        queueMicrotask(() => syncProjectBadge(2));
      }
      return result;
    };

    window.addEventListener('popstate', () => syncProjectBadge(4));
    window.addEventListener('load', () => syncProjectBadge(12));

    // 2. 被动监听 IndexedDB 写入：仅当写入 codex.browser.globalState 时增量更新缓存
    if (typeof IDBObjectStore !== 'undefined' && IDBObjectStore.prototype.put) {
      const origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function patchedIdbPut(value, key) {
        try {
          if (this.name === IDB_STORE && key === GLOBAL_STATE_KEY) {
            syncFromGlobalState(value);
          }
        } catch {
          // 忽略同步异常，不影响原生写入
        }
        return origPut.apply(this, arguments);
      };
    }

    // 3. 在浏览器空闲时预热一次 IndexedDB 缓存，不阻塞首屏渲染
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(loadInitialGlobalState, { timeout: 2000 });
    } else {
      setTimeout(loadInitialGlobalState, 0);
    }
  }

  // 供 Node 单元测试导入内部纯逻辑（浏览器中无 module.exports，零影响）
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      remoteProjectsById,
      extractRemoteProjects,
      syncFromGlobalState,
      isHomeDraftUrl,
      patchNavigationState,
      resolveActiveRemoteProjectDisplay,
      _resetForTest() {
        remoteProjectsById.clear();
        lastSelectedRemoteProjectId = null;
      },
      _getLastSelectedId() {
        return lastSelectedRemoteProjectId;
      },
    };
  }
})();
