# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Español** | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

Un userscript ligero que corrige [openai/codex#68363](https://github.com/openai/codex/issues/68363): al iniciar un nuevo chat desde un proyecto Remote Control conectado en Codex Web (`chatgpt.com`), el envío queda bloqueado con **"Select a project to continue"**.

## Instalación

1. Instala [Tampermonkey](https://www.tampermonkey.net/) o [Violentmonkey](https://violentmonkey.github.io/).
2. Haz clic para instalar: **[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. Recarga `https://chatgpt.com/`.

## Cómo funciona

Al hacer clic en **New chat** en un proyecto remoto de la barra lateral, Codex Web navega a `/` sin incluir `prefillRemoteExecutionHostId` ni `prefillExecutionRootPaths` en `history.state.usr`.

Este script lee tu catálogo de proyectos remotos desde `codex-browser-host` en IndexedDB, completa ambos campos oficiales en `history.pushState` / `replaceState` y recarga una sola vez para que el compositor nativo se inicialice correctamente.

## Rendimiento

- Sin sondeos, sin `MutationObserver`, sin recorrido del DOM.
- Se ejecuta con `@grant none` en `document-start` y precarga IndexedDB con `requestIdleCallback`.
- Solo actúa cuando ocurre una navegación incompleta de proyecto remoto.

## Pruebas

```bash
node --test test/fix-logic.test.mjs
```
