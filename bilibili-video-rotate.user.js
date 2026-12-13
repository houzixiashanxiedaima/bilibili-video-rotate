// ==UserScript==
// @name         B 站视频旋转
// @namespace    local.bilibili.video.rotate
// @version      1.2.0
// @description  在 B 站播放器外侧旋转视频画面，支持任意角度与复位。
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
  const host = document.createElement('div');
  host.id = 'local-bili-rotation-tools';
  const shadow = host.attachShadow({ mode: 'open' });
  let angle = 0;
  let activeVideo;
  let resizeObserver;
  let player;
  let frame = 0;

  GM_addStyle(`
    video[${rotationAttribute}] {
      object-fit: contain !important;
      rotate: var(--local-bili-angle);
      scale: var(--local-bili-scale);
    }
  `);

  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v6h-6M20 10a8 8 0 1 0-.6 6"/></svg>';
  shadow.innerHTML = `
    <style>
      :host {
        all: initial; position: fixed; width: max-content; z-index: 10001; display: block;
        font: 500 13px/1.4 system-ui, sans-serif; color-scheme: light;
        --paper: #fff; --ink: #263342; --line: #dce3e9; --soft: #f2f6f9; --blue: #006d97;
        color: var(--ink); font-variant-numeric: tabular-nums;
      }
      @media (prefers-color-scheme: dark) {
        :host { color-scheme: dark; --paper: #232932; --ink: #edf3f8; --line: #424c59; --soft: #333e49; --blue: #83ddff; }
      }
      :host([hidden]), [hidden] { display: none !important; }
      * { box-sizing: border-box; }
      button, input { font: inherit; color: inherit; border: 0; background: transparent; padding: 0; }
      button { cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 32px; min-width: 30px; border-radius: 7px; }
      button:hover { color: var(--blue); background: var(--soft); }
      :focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
      svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      #left svg { transform: scaleX(-1); }
      #toggle, #panel { background: var(--paper); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 2px 8px #162d4217; }
      #toggle { width: 40px; height: 40px; color: var(--blue); }
      #toggle svg { width: 21px; height: 21px; }
      #toggle:hover { background: var(--soft); border-color: var(--blue); }
      #panel { display: flex; align-items: center; gap: 4px; padding: 5px; }
      #angle-form { display: flex; align-items: center; gap: 4px; }
      label { display: flex; align-items: center; padding: 0 6px; height: 32px; background: var(--soft); border-radius: 7px; }
      input { width: 48px; text-align: center; appearance: textfield; }
      input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { appearance: none; }
      #apply { background: #006d97; color: white; }
      #apply:hover { background: #00587b; }
      #reset { padding: 0 5px; color: var(--blue); }
      #close { border-radius: 50%; }
    </style>
    <button id="toggle" title="视频旋转" aria-label="视频旋转" aria-controls="panel" aria-expanded="false">${arrow}</button>
    <div id="panel" role="group" aria-label="视频旋转" hidden>
      <button id="left" title="逆时针 90°" aria-label="逆时针 90°">${arrow}</button>
      <button id="right" title="顺时针 90°" aria-label="顺时针 90°">${arrow}</button>
      <form id="angle-form">
        <label title="正数顺时针，负数逆时针"><input id="angle" aria-label="旋转角度" type="number" step="any" value="0" required>°</label>
        <button id="apply" title="应用角度" aria-label="应用角度"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></button>
      </form>
      <button id="reset" title="恢复原方向">复位</button>
      <button id="close" title="收起" aria-label="收起"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
  `;

  const toggle = shadow.getElementById('toggle');
  const panel = shadow.getElementById('panel');
  const angleInput = shadow.getElementById('angle');
  const playerSize = new ResizeObserver(scheduleLayout);
  host.hidden = true;
  document.body.append(host);

  function findPlayer() {
    return document.querySelector('.bpx-player-container') ?? document.getElementById('bilibili-player');
  }

  function place() {
    frame = 0;
    if (!player || document.fullscreenElement) {
      host.hidden = true;
      return;
    }
    const rect = player.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= height || rect.left >= width || rect.right <= 0) {
      host.hidden = true;
      return;
    }
    host.hidden = false;
    const w = host.offsetWidth;
    const h = host.offsetHeight;
    const gap = 12;
    const x = Math.max(gap, Math.min(rect.right - w, width - w - gap));
    const y = Math.max(gap, Math.min(rect.top, height - h - gap));
    const slots = [
      [Math.ceil(rect.right) + gap, y],
      [Math.floor(rect.left) - gap - w, y],
      [x, Math.floor(rect.top) - gap - h],
      [x, Math.ceil(rect.bottom) + gap]
    ];
    const slot = slots.find(([left, top]) => left >= gap && top >= gap && left + w <= width - gap && top + h <= height - gap);
    if (!slot) {
      if (!panel.hidden) {
        showPanel(false);
        return;
      }
      host.hidden = true;
      return;
    }
    host.style.left = slot[0] + 'px';
    host.style.top = slot[1] + 'px';
  }

  function scheduleLayout() {
    if (!frame) frame = requestAnimationFrame(place);
  }

  function mountControls() {
    const next = findPlayer();
    if (next !== player) {
      playerSize.disconnect();
      player = next;
      if (player) playerSize.observe(player);
    }
    if (frame) cancelAnimationFrame(frame);
    place();
  }

  function showPanel(open) {
    panel.hidden = !open;
    toggle.hidden = open;
    toggle.setAttribute('aria-expanded', String(open));
    if (frame) cancelAnimationFrame(frame);
    place();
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
      window.alert('请等播放器加载后再试。');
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
    updateView();
  }

  const turnLeft = () => rotateTo(angle - 90);
  const turnRight = () => rotateTo(angle + 90);

  function enterAngle() {
    const input = window.prompt('旋转角度（正数顺时针，负数逆时针）', String(angle));
    if (input?.trim() && Number.isFinite(Number(input))) rotateTo(Number(input));
  }

  toggle.addEventListener('click', () => {
    showPanel(true);
    if (panel.hidden) enterAngle();
  });
  shadow.getElementById('close').addEventListener('click', () => {
    showPanel(false);
    toggle.focus();
  });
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
    if (host.hidden || panel.hidden) return enterAngle();
    angleInput.focus();
    angleInput.select();
  });
  GM_registerMenuCommand('视频：恢复原方向', resetView);

  new MutationObserver(() => {
    if (activeVideo && !activeVideo.isConnected) resetView();
    if (!player?.isConnected || (player.id === 'bilibili-player' && player.querySelector('.bpx-player-container'))) mountControls();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('scroll', scheduleLayout, { passive: true, capture: true });
  window.addEventListener('resize', scheduleLayout);
  mountControls();
})();
