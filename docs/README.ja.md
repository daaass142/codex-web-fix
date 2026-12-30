# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | **日本語** | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

[openai/codex#68363](https://github.com/openai/codex/issues/68363) を修正する軽量ユーザースクリプトです。Codex Web（`chatgpt.com`）のサイドバーから接続済み Remote Control プロジェクトの **新しいチャット** を開始すると、**「Select a project to continue」** と表示されて送信できない問題を解消します。

## インストール

1. [Tampermonkey](https://www.tampermonkey.net/) または [Violentmonkey](https://violentmonkey.github.io/) をインストールします。
2. ワンクリックでインストール：**[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. `https://chatgpt.com/` を再読み込みします。

## 仕組み

サイドバーからリモートプロジェクトの新しいチャットを開始すると、Codex Web は `history.state.usr` に `prefillRemoteExecutionHostId` と `prefillExecutionRootPaths` を渡さずに `/` へ遷移します。

このスクリプトは `codex-browser-host` IndexedDB から既存のリモートプロジェクト情報を読み込み、`history.pushState` / `replaceState` 時に不足している2つの公式フィールドを補完して1回だけ再読み込みすることで、ネイティブの入力欄を正常に初期化します。

## パフォーマンス

- ポーリングなし、`MutationObserver` なし、DOM 走査なし。
- `@grant none`・`@run-at document-start` で動作し、`requestIdleCallback` でキャッシュを事前読み込み。
- 該当するリモートプロジェクト遷移時のみ動作します。

## テスト

```bash
node --test test/fix-logic.test.mjs
```
