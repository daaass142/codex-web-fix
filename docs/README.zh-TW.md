# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

輕量級使用者腳本，用於修復 [openai/codex#68363](https://github.com/openai/codex/issues/68363)：在 Codex Web（`chatgpt.com`）從已連線的 Remote Control 專案側邊欄點擊 **開始新聊天** 時，遭到攔截並提示 **「Select a project to continue」** 的問題。

## 安裝

1. 安裝 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 點擊一鍵安裝：**[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. 重新整理 `https://chatgpt.com/` 即可生效。

## 原理

點擊側邊欄遠端專案的 **開始新聊天** 時，Codex Web 導覽至 `/` 時遺漏了 `history.state.usr` 中的 `prefillRemoteExecutionHostId` 與 `prefillExecutionRootPaths`。

本腳本會從本機 `codex-browser-host` IndexedDB 讀取遠端專案目錄，在 `history.pushState` / `replaceState` 瞬間補齊這兩個官方欄位並單次重新載入，讓原生輸入框正常初始化專案工作區。

## 效能

- 零輪詢、零 `MutationObserver`、零 DOM 遍歷。
- 使用 `@grant none` 與 `@run-at document-start`，並透過 `requestIdleCallback` 在閒置時預載快取。
- 僅在觸發異常的遠端專案新建對話跳轉時執行。

## 測試

```bash
node --test test/fix-logic.test.mjs
```
