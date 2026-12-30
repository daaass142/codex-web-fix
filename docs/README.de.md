# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | **Deutsch** | [Русский](README.ru.md)

Ein leichtgewichtiges Userscript zur Behebung von [openai/codex#68363](https://github.com/openai/codex/issues/68363): Beim Starten eines neuen Chats aus einem verbundenen Remote-Control-Projekt in Codex Web (`chatgpt.com`) wird das Senden mit **"Select a project to continue"** blockiert.

## Installation

1. Installiere [Tampermonkey](https://www.tampermonkey.net/) oder [Violentmonkey](https://violentmonkey.github.io/).
2. Klicke zum Installieren: **[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. Lade `https://chatgpt.com/` neu.

## Funktionsweise

Beim Klick auf **New chat** bei einem Remote-Projekt in der Seitenleiste navigiert Codex Web zu `/`, ohne `prefillRemoteExecutionHostId` und `prefillExecutionRootPaths` in `history.state.usr` zu übergeben.

Dieses Skript liest deinen vorhandenen Remote-Projektkatalog aus `codex-browser-host` (IndexedDB), ergänzt beide fehlenden offiziellen Felder bei `history.pushState` / `replaceState` und lädt einmalig neu, damit der native Composer mit dem Projekt-Workspace startet.

## Leistung

- Kein Polling, kein `MutationObserver`, kein DOM-Scanning.
- Läuft mit `@grant none` bei `document-start` und lädt IndexedDB per `requestIdleCallback` vor.
- Wird nur bei einer fehlerhaften Remote-Projekt-Navigation aktiv.

## Tests

```bash
node --test test/fix-logic.test.mjs
```
