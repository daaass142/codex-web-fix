// ==UserScript==
// @name         Codex Web 远程项目新建对话修复 (Issue #68363)
// @namespace    https://github.com/openai/codex/issues/68363
// @version      1.3.2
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
  const MENU_ID = 'codex-remote-project-menu';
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
   * 主动切换到指定的远程项目：更新 history.state.usr 并重载一次使官方草稿生效
   * @param {{ id: string, hostId: string, remotePath: string, label?: string }} proj
   */
  function switchToRemoteProject(proj) {
    if (!proj || typeof history === 'undefined') return;
    lastSelectedRemoteProjectId = proj.id;
    const cur = history.state && typeof history.state === 'object' ? history.state : {};
    const curUsr = cur.usr && typeof cur.usr === 'object' ? cur.usr : {};
    const nextState = {
      ...cur,
      usr: {
        ...curUsr,
        focusComposerNonce: Date.now(),
        sidebarProjectChat: true,
        prefillRemoteExecutionHostId: proj.hostId,
        prefillExecutionRootPaths: [proj.remotePath],
      },
    };
    if (origReplaceState) {
      origReplaceState.call(history, nextState, '', '/');
    } else {
      history.replaceState(nextState, '', '/');
    }
    window.location.reload();
  }

  /**
   * 将项目选择器精准对齐到官方环境选择器（如“默认环境”/“shine”）右侧同行；
   * 若未找到环境按钮，则放到输入框容器正上方偏右，绝不遮挡官方文字。
   * @param {HTMLElement} bar
   */
  function positionProjectBadge(bar) {
    const editor = document.querySelector('[contenteditable="true"], textarea');
    const composerBox = editor?.closest('form') || editor?.parentElement;
    if (composerBox) {
      const boxRect = composerBox.getBoundingClientRect();
      // 查找输入框上方紧邻的官方环境按钮（位于 boxRect.top 上方 60px 以内）
      const buttons = Array.from(document.querySelectorAll('button'));
      const envBtn = buttons.find((b) => {
        if (b.id === BADGE_ID || b.closest(`#${BADGE_ID}`)) return false;
        const r = b.getBoundingClientRect();
        return (
          r.width > 20 &&
          r.height > 14 &&
          r.height < 48 &&
          r.bottom <= boxRect.top + 8 &&
          r.top >= boxRect.top - 64 &&
          r.left >= boxRect.left - 20 &&
          r.right <= boxRect.right
        );
      });
      if (envBtn) {
        const er = envBtn.getBoundingClientRect();
        bar.style.top = `${Math.round(er.top + (er.height - 24) / 2 - 4)}px`;
        bar.style.left = `${Math.round(er.right + 14)}px`;
        bar.style.transform = 'none';
        return;
      }
      if (boxRect.width > 100 && boxRect.top > 70) {
        bar.style.top = `${Math.max(8, Math.round(boxRect.top - 68))}px`;
        bar.style.left = `${Math.round(boxRect.left + 12)}px`;
        bar.style.transform = 'none';
        return;
      }
    }
    bar.style.top = '12px';
    bar.style.left = '50%';
    bar.style.transform = 'translateX(-50%)';
  }

  /**
   * 在首页输入框正上方挂载/更新极简的远程项目选择器（支持点击下拉切换任意远程项目），
   * 非首页时自动移除。仅在加载、路由切换或窗口尺寸变化时按需调用，零后台轮询。
   * @param {number} [retriesLeft=8]
   */
  function syncProjectBadge(retriesLeft = 8) {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById(BADGE_ID);
    const existingMenu = document.getElementById(MENU_ID);
    const isHome = isHomeDraftUrl(null, window.location.pathname);

    if (!isHome || remoteProjectsById.size === 0) {
      if (existing) existing.remove();
      if (existingMenu) existingMenu.remove();
      return;
    }

    if (!document.body) {
      if (retriesLeft > 0) {
        setTimeout(() => syncProjectBadge(retriesLeft - 1), 300);
      }
      return;
    }

    const activeInfo = resolveActiveRemoteProjectDisplay(history.state, window.location.pathname);
    const bar = existing || document.createElement('div');

    if (!existing) {
      bar.id = BADGE_ID;
      bar.style.cssText = [
        'position:fixed',
        'z-index:50',
        'display:inline-flex',
        'align-items:center',
        'max-width:50vw',
        'height:26px',
        'padding:0',
        'background:transparent',
        'color:inherit',
        'font-size:13px',
        'line-height:1.4',
        'user-select:none',
      ].join(';');
      document.body.appendChild(bar);
    }

    bar.textContent = '';

    // 紧贴官方环境按钮右侧的极简项目下拉按钮（无多余边框与遮挡）
    const projBtn = document.createElement('button');
    projBtn.type = 'button';
    projBtn.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:5px',
      'max-width:42vw',
      'height:26px',
      'padding:0 8px',
      'border:none',
      'outline:none',
      'border-radius:8px',
      'background:transparent',
      'color:inherit',
      'opacity:0.8',
      'font-size:13px',
      'font-weight:400',
      'cursor:pointer',
      'white-space:nowrap',
      'overflow:hidden',
      'text-overflow:ellipsis',
    ].join(';');
    const folderSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
    const chevronSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;opacity:0.7"><polyline points="6 9 12 15 18 9"/></svg>';
    const labelSpan = document.createElement('span');
    labelSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    if (activeInfo) {
      projBtn.title = `${activeInfo.label} (${activeInfo.remotePath})`;
      labelSpan.textContent = activeInfo.label;
    } else {
      projBtn.title = '选择远程项目';
      labelSpan.textContent = '选择项目';
    }
    projBtn.insertAdjacentHTML('beforeend', folderSvg);
    projBtn.appendChild(labelSpan);
    projBtn.insertAdjacentHTML('beforeend', chevronSvg);

    projBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const oldMenu = document.getElementById(MENU_ID);
      if (oldMenu) {
        oldMenu.remove();
        return;
      }
      const menu = document.createElement('div');
      menu.id = MENU_ID;
      const rect = bar.getBoundingClientRect();
      menu.style.cssText = [
        'position:fixed',
        `top:${Math.round(rect.bottom + 6)}px`,
        `left:${Math.round(rect.left)}px`,
        'z-index:60',
        'min-width:240px',
        'max-width:380px',
        'max-height:300px',
        'overflow-y:auto',
        'padding:6px',
        'border-radius:12px',
        'border:1px solid color-mix(in srgb, currentColor 15%, transparent)',
        'background:Canvas',
        'color:CanvasText',
        'box-shadow:0 8px 24px rgba(0,0,0,0.16)',
        'font-size:12px',
      ].join(';');

      for (const proj of remoteProjectsById.values()) {
        const item = document.createElement('button');
        item.type = 'button';
        const name = proj.label || proj.remotePath.split('/').filter(Boolean).pop() || proj.remotePath;
        const isCurrent = activeInfo && activeInfo.remotePath === proj.remotePath;
        item.style.cssText = [
          'display:flex',
          'flex-direction:column',
          'align-items:flex-start',
          'width:100%',
          'padding:6px 10px',
          'border:none',
          'border-radius:8px',
          'background:' + (isCurrent ? 'color-mix(in srgb, currentColor 10%, transparent)' : 'transparent'),
          'color:inherit',
          'text-align:left',
          'cursor:pointer',
        ].join(';');
        const titleEl = document.createElement('span');
        titleEl.style.fontWeight = '500';
        titleEl.textContent = `${isCurrent ? '✓ ' : ''}📁 ${name}`;
        const pathEl = document.createElement('span');
        pathEl.style.cssText = 'opacity:0.65;font-size:11px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
        pathEl.textContent = proj.remotePath;
        item.append(titleEl, pathEl);
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          menu.remove();
          switchToRemoteProject(proj);
        });
        menu.appendChild(item);
      }

      // 分隔线 + 重载模式切换选项（双方案自选）
      const divider = document.createElement('div');
      divider.style.cssText = 'height:1px;margin:6px 4px;background:color-mix(in srgb, currentColor 12%, transparent)';
      menu.appendChild(divider);

      const mode = getReloadMode();
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.style.cssText = [
        'display:flex',
        'align-items:center',
        'justify-content:space-between',
        'width:100%',
        'padding:6px 10px',
        'border:none',
        'border-radius:8px',
        'background:transparent',
        'color:inherit',
        'font-size:11px',
        'opacity:0.8',
        'cursor:pointer',
      ].join(';');
      modeBtn.textContent = mode === 'auto'
        ? '模式：自动重载（点击切为手动）'
        : '模式：手动不重载（点击切为自动）';
      modeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setReloadMode(mode === 'auto' ? 'manual' : 'auto');
        menu.remove();
        syncProjectBadge(0);
      });
      menu.appendChild(modeBtn);

      document.body.appendChild(menu);
      const closeMenu = () => {
        menu.remove();
        document.removeEventListener('click', closeMenu);
      };
      setTimeout(() => document.addEventListener('click', closeMenu), 0);
    });
    bar.appendChild(projBtn);

    positionProjectBadge(bar);

    // 若编辑器尚未渲染完成，短暂重试几次以对齐输入框上方
    if (!document.querySelector('[contenteditable="true"], textarea') && retriesLeft > 0) {
      setTimeout(() => syncProjectBadge(retriesLeft - 1), 400);
    }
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
    window.addEventListener('resize', () => {
      const b = document.getElementById(BADGE_ID);
      if (b) positionProjectBadge(b);
    }, { passive: true });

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
