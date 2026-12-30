# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | **Русский**

Лёгкий юзерскрипт для исправления [openai/codex#68363](https://github.com/openai/codex/issues/68363): при создании нового чата из подключённого проекта Remote Control в Codex Web (`chatgpt.com`) отправка блокируется с ошибкой **"Select a project to continue"**.

## Установка

1. Установите [Tampermonkey](https://www.tampermonkey.net/) или [Violentmonkey](https://violentmonkey.github.io/).
2. Нажмите для установки: **[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. Обновите `https://chatgpt.com/`.

## Как это работает

При нажатии **New chat** у удалённого проекта на боковой панели Codex Web переходит на `/`, не передавая `prefillRemoteExecutionHostId` и `prefillExecutionRootPaths` в `history.state.usr`.

Скрипт читает каталог удалённых проектов из IndexedDB (`codex-browser-host`), заполняет эти два официальных поля во время `history.pushState` / `replaceState` и один раз перезагружает страницу, чтобы встроенный редактор корректно подключил рабочую область проекта.

## Производительность

- Без опросов, без `MutationObserver`, без обхода DOM.
- Работает с `@grant none` на `document-start` и предзагружает IndexedDB через `requestIdleCallback`.
- Срабатывает только при некорректном переходе для удалённого проекта.

## Тесты

```bash
node --test test/fix-logic.test.mjs
```
