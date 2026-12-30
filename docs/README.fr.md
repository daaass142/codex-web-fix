# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | **Français** | [Deutsch](README.de.md) | [Русский](README.ru.md)

Un userscript léger qui corrige [openai/codex#68363](https://github.com/openai/codex/issues/68363) : démarrer une nouvelle discussion depuis un projet Remote Control connecté dans Codex Web (`chatgpt.com`) est bloqué par **"Select a project to continue"**.

## Installation

1. Installez [Tampermonkey](https://www.tampermonkey.net/) ou [Violentmonkey](https://violentmonkey.github.io/).
2. Cliquez pour installer : **[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. Rechargez `https://chatgpt.com/`.

## Fonctionnement

Lors du clic sur **New chat** sur un projet distant dans la barre latérale, Codex Web navigue vers `/` sans renseigner `prefillRemoteExecutionHostId` et `prefillExecutionRootPaths` dans `history.state.usr`.

Ce script lit votre catalogue de projets distants depuis `codex-browser-host` (IndexedDB), complète ces deux champs officiels lors de `history.pushState` / `replaceState`, puis recharge la page une seule fois afin d'initialiser normalement l'espace de travail natif.

## Performance

- Aucun polling, aucun `MutationObserver`, aucun parcours du DOM.
- Exécuté avec `@grant none` à `document-start` et préchargement IndexedDB via `requestIdleCallback`.
- S'active uniquement lors d'une navigation défectueuse de projet distant.

## Tests

```bash
node --test test/fix-logic.test.mjs
```
