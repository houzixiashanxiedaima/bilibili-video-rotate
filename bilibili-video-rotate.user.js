// ==UserScript==
// @name         B 站视频旋转
// @namespace    local.bilibili.video.rotate
// @version      1.1.1
// @description  在 B 站播放器上旋转视频画面，支持任意角度与复位。
// @homepageURL  https://github.com/houzixiashanxiedaima/bilibili-video-rotate
// @updateURL    https://raw.githubusercontent.com/houzixiashanxiedaima/bilibili-video-rotate/main/bilibili-video-rotate.user.js
// @downloadURL  https://raw.githubusercontent.com/houzixiashanxiedaima/bilibili-video-rotate/main/bilibili-video-rotate.user.js
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/bangumi/play/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/medialist/play/*
// @match        https://www.bilibili.com/cheese/play/*
// @noframes
// @run-at       document-idle
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const rotationAttribute = 'data-local-bili-rotation';
  const anchorAttribute = 'data-local-bili-rotation-anchor';
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  let angle = 0;
  let activeVideo;
  let positionedPlayer;
  let resizeObserver;

  GM_addStyle(`
    [${anchorAttribute}] { position: relative; }
    video[${rotationAttribute}] {
      object-fit: contain !important;
      rotate: var(--local-bili-angle);
      scale: var(--local-bili-scale);
    }
  `);

  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        position: absolute;
        inset: 12px 12px auto auto;
        z-index: 100;
        direction: ltr;
        color-scheme: dark;
        color: #f6f7f8;
        font: 14px/1.4 system-ui, sans-serif;
      }
      :host(:not([hidden])) { display: block; }
      button, input { font: inherit; }
      button {
        min-height: 34px;
        padding: 0 10px;
        border: 1px solid #4a5059;
        border-radius: 6px;
        background: #30353d;
        color: inherit;
        cursor: pointer;
      }
      button:hover { background: #424a55; }
      button:focus-visible, input:focus-visible { outline: 2px solid #7dd3fc; outline-offset: 2px; }
      #toggle {
        display: grid;
        place-items: center;
        margin-left: auto;
        width: 36px;
        height: 36px;
        padding: 0;
        border-radius: 50%;
        background: #1d2026f2;
        font-size: 22px;
      }
      #panel {
        position: absolute;
        top: calc(100% + 8px);
        right: 0;
        width: min(216px, calc(100vw - 32px));
        box-sizing: border-box;
        padding: 10px;
        border: 1px solid #4a5059;
        border-radius: 8px;
        background: #1d2026f7;
        box-shadow: 0 6px 20px #0005;
      }
      [hidden] { display: none !important; }
      .turns, .angle-row { display: flex; gap: 6px; }
      .turns button { flex: 1; }
      label { display: block; margin: 9px 0 4px; }
      input {
        width: 0;
        flex: 1;
        min-height: 34px;
        min-width: 0;
        box-sizing: border-box;
        padding: 0 7px;
        border: 1px solid #4a5059;
        border-radius: 6px;
        background: #171a20;
        color: inherit;
      }
      #reset { width: 100%; margin-top: 7px; }
      #message { color: #ffb4a8; margin: 6px 0 0; }
      #message:empty { display: none; }
    </style>
    <button id="toggle" type="button" title="视频旋转" aria-label="视频旋转" aria-controls="panel" aria-expanded="false">↻</button>
    <div id="panel" role="group" aria-label="视频旋转设置" hidden>
      <div class="turns">
        <button id="left" type="button">↶ 逆时针 90°</button>
        <button id="right" type="button">↻ 顺时针 90°</button>
      </div>
      <form id="angle-form">
        <label for="angle">角度（正顺时针，负逆时针）</label>
        <div class="angle-row">
          <input id="angle" type="number" step="any" value="0" required>
          <button type="submit">应用</button>
        </div>
      </form>
      <button id="reset" type="button">恢复原方向</button>
      <p id="message" aria-live="polite"></p>
    </div>
  `;

  const toggle = shadow.getElementById('toggle');
  const panel = shadow.getElementById('panel');
  const angleInput = shadow.getElementById('angle');
  const message = shadow.getElementById('message');

  function findPlayer() {
    return document.querySelector('.bpx-player-container') ?? document.getElementById('bilibili-player');
  }

  function mountControls() {
    const player = findPlayer();
    if (!player) return;

    const fullscreen = document.fullscreenElement;
    const mount = fullscreen && player.contains(fullscreen) && fullscreen.querySelector('video')
      ? fullscreen
      : player;
    if (host.parentElement === mount) return;

    positionedPlayer?.removeAttribute(anchorAttribute);
    positionedPlayer = undefined;
    if (getComputedStyle(mount).position === 'static') {
      mount.setAttribute(anchorAttribute, '');
      positionedPlayer = mount;
    }
    mount.append(host);
  }

  function showPanel(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  function updateView() {
    if (!activeVideo) return;
    const { clientWidth, clientHeight, videoWidth, videoHeight } = activeVideo;
    const fittedWidth = videoWidth && videoHeight
      ? Math.min(clientWidth, clientHeight * videoWidth / videoHeight)
      : clientWidth;
    const fittedHeight = videoWidth && videoHeight
      ? Math.min(clientHeight, clientWidth * videoHeight / videoWidth)
      : clientHeight;
    const radians = angle * Math.PI / 180;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const rotatedWidth = fittedWidth * cos + fittedHeight * sin;
    const rotatedHeight = fittedWidth * sin + fittedHeight * cos;
    const scale = rotatedWidth && rotatedHeight
      ? Math.min(1, clientWidth / rotatedWidth, clientHeight / rotatedHeight)
      : 1;

    activeVideo.style.setProperty('--local-bili-angle', `${angle}deg`);
    activeVideo.style.setProperty('--local-bili-scale', String(scale));
  }

  function clearRotation() {
    if (!activeVideo) return;

    resizeObserver.disconnect();
    activeVideo.removeEventListener('resize', updateView);
    activeVideo.removeAttribute(rotationAttribute);
    activeVideo.style.removeProperty('--local-bili-angle');
    activeVideo.style.removeProperty('--local-bili-scale');
    activeVideo = undefined;
  }

  function resetView() {
    clearRotation();
    angle = 0;
    angleInput.value = '0';
    message.textContent = '';
  }

  function rotateTo(degrees) {
    const nextAngle = degrees % 360;
    if (nextAngle === 0) {
      resetView();
      return;
    }

    const player = findPlayer();
    const videos = Array.from(player?.querySelectorAll('video') ?? []);
    const visible = videos.filter((candidate) => candidate.clientWidth && candidate.clientHeight);
    const video = visible.find((candidate) => !candidate.paused) ?? visible[0];
    if (!video) {
      mountControls();
      showPanel(true);
      message.textContent = '请等播放器加载后再试。';
      return;
    }

    if (video !== activeVideo) {
      clearRotation();
      activeVideo = video;
      resizeObserver ??= new ResizeObserver(updateView);
      video.addEventListener('resize', updateView);
      video.setAttribute(rotationAttribute, '');
      resizeObserver.observe(video);
    }

    angle = nextAngle;
    angleInput.value = String(angle);
    message.textContent = '';
    updateView();
  }

  const turnLeft = () => rotateTo(angle - 90);
  const turnRight = () => rotateTo(angle + 90);

  toggle.addEventListener('click', () => showPanel(panel.hidden));
  shadow.getElementById('left').addEventListener('click', turnLeft);
  shadow.getElementById('right').addEventListener('click', turnRight);
  shadow.getElementById('reset').addEventListener('click', resetView);
  shadow.getElementById('angle-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const degrees = angleInput.valueAsNumber;
    if (Number.isFinite(degrees)) rotateTo(degrees);
  });
  shadow.addEventListener('click', (event) => event.stopPropagation());
  shadow.addEventListener('dblclick', (event) => event.stopPropagation());
  shadow.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      showPanel(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !event.composedPath().includes(host)) showPanel(false);
  }, { capture: true });
  document.addEventListener('fullscreenchange', mountControls);

  GM_registerMenuCommand('视频：顺时针旋转 90°', turnRight);
  GM_registerMenuCommand('视频：逆时针旋转 90°', turnLeft);
  GM_registerMenuCommand('视频：输入旋转角度…', () => {
    mountControls();
    showPanel(true);
    angleInput.focus();
    angleInput.select();
  });
  GM_registerMenuCommand('视频：恢复原方向', resetView);

  new MutationObserver(() => {
    if (activeVideo && !activeVideo.isConnected) resetView();
    if (!host.isConnected) mountControls();
  }).observe(document.body, { childList: true, subtree: true });
  mountControls();
})();
