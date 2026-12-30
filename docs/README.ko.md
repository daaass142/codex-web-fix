# Codex Web Fix

[English](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **한국어** | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

[openai/codex#68363](https://github.com/openai/codex/issues/68363) 문제를 해결하는 경량 유저스크립트입니다. Codex Web(`chatgpt.com`) 사이드바에서 연결된 Remote Control 프로젝트의 **새 채팅**을 시작할 때 **"Select a project to continue"** 오류로 메시지가 차단되는 문제를 수정합니다.

## 설치

1. [Tampermonkey](https://www.tampermonkey.net/) 또는 [Violentmonkey](https://violentmonkey.github.io/)를 설치합니다.
2. 원클릭 설치: **[codex-remote-project-new-chat-fix.user.js](../codex-remote-project-new-chat-fix.user.js)**
3. `https://chatgpt.com/` 페이지를 새로고침합니다.

## 동작 방식

사이드바에서 원격 프로젝트의 새 채팅을 클릭하면 Codex Web은 `history.state.usr`에 `prefillRemoteExecutionHostId`와 `prefillExecutionRootPaths`를 누락한 채 `/`로 이동합니다.

이 스크립트는 `codex-browser-host` IndexedDB에서 기존 원격 프로젝트 정보를 읽어 `history.pushState` / `replaceState` 시점에 누락된 두 공식 필드를 채우고 한 번 새로고침하여 기본 입력창이 프로젝트 워크스페이스를 정상적으로 인식하도록 합니다.

## 성능

- 폴링 없음, `MutationObserver` 없음, DOM 스캔 없음.
- `@grant none` 및 `@run-at document-start`로 실행되며 `requestIdleCallback`으로 IndexedDB 캐시를 미리 로드합니다.
- 문제가 발생하는 원격 프로젝트 이동 시에만 동작합니다.

## 테스트

```bash
node --test test/fix-logic.test.mjs
```
