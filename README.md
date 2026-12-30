# Codex Web Fix

**English** | [简体中文](docs/README.zh-CN.md) | [繁體中文](docs/README.zh-TW.md) | [日本語](docs/README.ja.md) | [한국어](docs/README.ko.md) | [Español](docs/README.es.md) | [Français](docs/README.fr.md) | [Deutsch](docs/README.de.md) | [Русский](docs/README.ru.md)

A lightweight userscript that fixes [openai/codex#68363](https://github.com/openai/codex/issues/68363): starting a new chat from a connected Remote Control project in Codex Web (`chatgpt.com`) gets blocked with **"Select a project to continue"**.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click to install: **[codex-remote-project-new-chat-fix.user.js](codex-remote-project-new-chat-fix.user.js)**
3. Reload `https://chatgpt.com/`.

## How It Works

When clicking **New chat** on a remote project in the sidebar, Codex Web navigates to `/` without passing `prefillRemoteExecutionHostId` and `prefillExecutionRootPaths` in `history.state.usr`.

This script reads your existing remote project catalog from `codex-browser-host` IndexedDB, fills in those two missing official fields during `history.pushState` / `replaceState`, and reloads once so the native composer initializes with the project workspace.

## Performance

- Zero polling, zero `MutationObserver`, zero DOM scanning.
- Runs with `@grant none` at `document-start` and preloads IndexedDB via `requestIdleCallback`.
- Only activates when a broken remote-project navigation occurs.

## Test

```bash
node --test test/fix-logic.test.mjs
```
