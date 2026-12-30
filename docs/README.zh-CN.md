# Codex Web Fix

[English](../README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

轻量级油猴脚本，用于修复 [openai/codex#68363](https://github.com/openai/codex/issues/68363)：在 Codex Web（`chatgpt.com`）中从已连接的 Remote Control 项目侧边栏点击 **新建对话** 时，被拦截并提示 **“选择一个项目以继续”** 的问题。

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 点击一键安装：**[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. 刷新 `https://chatgpt.com/` 即可生效。

## 原理

点击侧边栏远程项目的 **新建对话** 时，Codex Web 跳转到 `/` 时遗漏了 `history.state.usr` 中的 `prefillRemoteExecutionHostId` 和 `prefillExecutionRootPaths`。

本脚本从本地 `codex-browser-host` IndexedDB 读取官方已保存的远程项目信息，在 `history.pushState` / `replaceState` 瞬间补齐这两个原生字段并单次重载，让官方输入框正常识别项目工作区。

## 性能

- 零轮询、零 `MutationObserver`、零 DOM 遍历。
- 使用 `@grant none` 与 `@run-at document-start`，并通过 `requestIdleCallback` 空闲预热缓存。
- 仅在命中受损的远程项目新建对话跳转时触发，平时无任何开销。

## 测试

```bash
node --test test/fix-logic.test.mjs
```
