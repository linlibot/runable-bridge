import { ADMIN_SCENE_SCRIPT } from './adminScene.js';

export function renderAdminHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Runable Bridge · 3D PaperCraft Atelier</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='18' fill='%23C84B31'/><circle cx='32' cy='32' r='19' fill='none' stroke='%23FFF8EB' stroke-width='2.2' stroke-opacity='0.85'/><path d='M32 15L36 28L49 32L36 36L32 49L28 36L15 32L28 28Z' fill='%23FFF8EB'/></svg>" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Serif+SC:wght@600;700;900&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --gold: #D4AF6A;
      --terracotta: #C84B31;
      --jade: #2F8F83;
      --jade-bright: #4CC9B0;
      --amber: #F59E0B;
      --rose: #FB7185;
      --hud-bg: rgba(21, 25, 33, 0.84);
      --hud-text: #F6F1E7;
      --hud-border: rgba(212, 175, 106, 0.36);
      --hud-hover: rgba(255, 255, 255, 0.13);
      --panel-bg:
        radial-gradient(circle at 12% 0%, rgba(212, 175, 106, 0.15), transparent 46%),
        radial-gradient(circle at 92% 100%, rgba(47, 143, 131, 0.15), transparent 46%),
        rgba(22, 24, 30, 0.94);
    }

    html[data-phase="day"] {
      --hud-bg: rgba(255, 249, 238, 0.90);
      --hud-text: #231F1B;
      --hud-border: rgba(182, 155, 109, 0.56);
      --hud-hover: rgba(35, 31, 27, 0.09);
    }

    html[data-phase="darkroom"] {
      --hud-bg: rgba(34, 15, 20, 0.86);
      --hud-text: #FFE8E5;
      --hud-border: rgba(244, 63, 94, 0.42);
      --hud-hover: rgba(255, 180, 180, 0.14);
    }

    * { box-sizing: border-box; }
    ::selection { background: rgba(212, 175, 106, 0.28); color: inherit; }

    html, body {
      margin: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #10192B;
      color: #F6F1E7;
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    .serif { font-family: 'Noto Serif SC', Georgia, serif; }
    .mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace; }
    .hidden { display: none !important; }

    /* Fullscreen 3D PaperCraft Stage */
    #stageHost {
      position: fixed;
      inset: 0;
      z-index: 1;
      width: 100vw;
      height: 100dvh;
      cursor: grab;
    }
    #stageHost:active { cursor: grabbing; }

    /* Paper fallback if WebGL/CDN unavailable */
    #paperFallback {
      position: fixed;
      inset: 0;
      z-index: 2;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      text-align: center;
      padding: 24px;
      color: #493D30;
      background:
        radial-gradient(ellipse at 72% 15%, #FFF6DB, transparent 56%),
        repeating-linear-gradient(-35deg, #EEE3CC 0px, #EEE3CC 2px, #EAE0CB 3px);
    }
    #paperFallback h2 { margin: 0; font-size: clamp(22px, 4vw, 34px); color: #813F32; }

    /* Hover Tooltip for 3D Landmarks */
    #hoverTip {
      position: fixed;
      z-index: 35;
      pointer-events: none;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(21, 25, 33, 0.92);
      color: #FFF6E6;
      border: 1px solid rgba(212, 175, 106, 0.5);
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.35);
      transform: translate(14px, -12px);
      white-space: nowrap;
    }

    /* Atelier Floating HUD */
    #hudLayer {
      position: fixed;
      inset: 0;
      z-index: 25;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 14px 16px;
      user-select: none;
    }

    .hud-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    .hud-col {
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 100%;
    }

    .glass-bar {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 11px;
      border-radius: 18px;
      background: var(--hud-bg);
      color: var(--hud-text);
      border: 1px solid var(--hud-border);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.24);
      flex-wrap: wrap;
    }

    .brand-btn {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      background: transparent;
      border: 0;
      color: inherit;
      cursor: pointer;
      padding: 0;
      text-align: left;
    }
    .seal {
      width: 30px;
      height: 30px;
      border-radius: 10px;
      background: linear-gradient(135deg, #C84B31, #983623);
      color: #FFF8EB;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 14px;
      box-shadow: 0 4px 10px rgba(200, 75, 49, 0.35);
      flex-shrink: 0;
    }
    .brand-name { font-size: 14px; font-weight: 800; line-height: 1.1; }
    .brand-tag { font-size: 9px; letter-spacing: 0.18em; opacity: 0.68; text-transform: uppercase; margin-top: 2px; }

    .divider { width: 1px; height: 20px; background: currentColor; opacity: 0.16; margin: 0 2px; }

    .hud-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 11px;
      border-radius: 11px;
      border: 0;
      background: transparent;
      color: inherit;
      font-size: 12px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      transition: all 0.16s ease;
      white-space: nowrap;
    }
    .hud-btn:hover { background: var(--hud-hover); }
    .hud-btn.active-red { background: var(--terracotta); color: #FFF8EB; box-shadow: 0 4px 12px rgba(200, 75, 49, 0.34); }
    .hud-btn.active-jade { background: var(--jade); color: #FFF8EB; box-shadow: 0 4px 12px rgba(47, 143, 131, 0.34); }
    .hud-btn.active-gold { background: rgba(212, 175, 106, 0.22); color: var(--gold); }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      display: inline-block;
    }
    .dot-pulse { animation: pulse 2s infinite; }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

    .hud-bottom {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .whisper {
      pointer-events: auto;
      font-size: 12px;
      padding: 8px 14px;
      border-radius: 999px;
      background: var(--hud-bg);
      color: var(--hud-text);
      border: 1px solid var(--hud-border);
      backdrop-filter: blur(12px);
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22);
    }

    /* Slide-out Right-Side PaperCraft Console Drawer (WorksDrawer style) */
    #drawerWrap {
      position: fixed;
      inset: 0;
      z-index: 40;
      pointer-events: none;
      display: flex;
      justify-content: flex-end;
      align-items: center;
      padding: 16px;
    }
    #drawerBackdrop {
      position: fixed;
      inset: 0;
      pointer-events: auto;
      background: rgba(6, 9, 16, 0.22);
    }
    #drawerPanel {
      pointer-events: auto;
      position: relative;
      z-index: 2;
      width: min(560px, calc(100vw - 24px));
      max-height: calc(100dvh - 32px);
      display: flex;
      flex-direction: column;
      border-radius: 26px;
      background: var(--panel-bg);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid rgba(212, 175, 106, 0.36);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.56);
      color: #F6F1E7;
      overflow: hidden;
      animation: drawerIn 0.24s cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes drawerIn {
      from { opacity: 0; transform: translateX(22px) scale(0.985); }
      to { opacity: 1; transform: translateX(0) scale(1); }
    }

    .drawer-head {
      padding: 16px 20px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(24, 22, 27, 0.92);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .drawer-eyebrow {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 10px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: var(--gold);
    }
    .drawer-title { margin: 3px 0 0; font-size: 18px; font-weight: 800; color: #F6F1E7; }

    .close-btn {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(255, 255, 255, 0.08);
      color: #F6F1E7;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      display: grid;
      place-items: center;
    }
    .close-btn:hover { background: rgba(255, 255, 255, 0.18); }

    .drawer-tabs {
      padding: 10px 16px;
      background: rgba(18, 17, 22, 0.92);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
    }
    .d-tab {
      border: 0;
      border-radius: 11px;
      padding: 8px 6px;
      font-size: 12px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.05);
      color: #C7BFA9;
      transition: all 0.16s ease;
    }
    .d-tab:hover { background: rgba(255, 255, 255, 0.1); color: #FFF8EB; }
    .d-tab.active { background: var(--terracotta); color: #FFF8EB; box-shadow: 0 4px 12px rgba(200, 75, 49, 0.36); }

    .drawer-body {
      padding: 18px 20px 22px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .card-box {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 16px;
      padding: 14px 16px;
    }
    .card-title { margin: 0 0 10px; font-size: 14px; font-weight: 700; color: #FFF6E6; display: flex; align-items: center; justify-content: space-between; gap: 8px; }

    .field-label { display: block; font-size: 11.5px; font-weight: 600; color: #C7BFA9; margin-bottom: 6px; }
    input[type="text"], input[type="password"], input[type="url"], textarea, select {
      width: 100%;
      background: rgba(10, 12, 17, 0.78);
      color: #F6F1E7;
      border: 1px solid rgba(212, 175, 106, 0.26);
      border-radius: 11px;
      padding: 9px 12px;
      font-size: 13px;
      font-family: inherit;
      outline: none;
    }
    input:focus, textarea:focus, select:focus {
      border-color: var(--gold);
      box-shadow: 0 0 0 3px rgba(212, 175, 106, 0.16);
    }
    textarea { resize: vertical; min-height: 82px; line-height: 1.5; }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.13);
      background: rgba(255, 255, 255, 0.08);
      color: #F6F1E7;
      padding: 8px 13px;
      font-size: 12.5px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      transition: all 0.16s ease;
      white-space: nowrap;
    }
    .btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.16); border-color: rgba(212, 175, 106, 0.42); }
    .btn:disabled { opacity: 0.52; cursor: not-allowed; }
    .btn-sm { padding: 5px 10px; font-size: 11.5px; border-radius: 8px; }
    .btn-brass {
      background: linear-gradient(145deg, #E5C787 0%, #C69B4B 55%, #B38536 100%);
      color: #16120B;
      border-color: rgba(255, 244, 214, 0.5);
      font-weight: 700;
    }
    .btn-brass:hover:not(:disabled) { filter: brightness(1.06); }
    .btn-red { background: var(--terracotta); border-color: rgba(255, 224, 208, 0.25); color: #FFF8EB; }
    .btn-red:hover:not(:disabled) { filter: brightness(1.08); }
    .btn-danger { color: #FDA4AF; border-color: rgba(251, 113, 133, 0.3); }
    .btn-jade { color: var(--jade-bright); border-color: rgba(76, 201, 176, 0.35); }

    .kv-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 9px 11px;
      border-radius: 11px;
      background: rgba(10, 12, 17, 0.65);
      border: 1px solid rgba(255, 255, 255, 0.06);
      margin-bottom: 8px;
    }
    .kv-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #9CA2B0; font-weight: 700; }
    .kv-val { font-size: 12px; color: var(--gold); word-break: break-all; margin-top: 2px; }

    .acc-item {
      padding: 12px 13px;
      border-radius: 13px;
      background: rgba(10, 12, 17, 0.62);
      border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 10px;
    }
    .acc-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }
    .pill-jade { background: rgba(76, 201, 176, 0.16); color: #4CC9B0; }
    .pill-amber { background: rgba(245, 158, 11, 0.18); color: #FBBF24; }
    .pill-rose { background: rgba(251, 113, 133, 0.18); color: #FDA4AF; }
    .pill-muted { background: rgba(148, 163, 184, 0.16); color: #CBD5E1; }
    .pill-gold { background: rgba(212, 175, 106, 0.18); color: var(--gold); }

    .quota-bar {
      width: 100%;
      height: 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .quota-fill {
      height: 100%;
      border-radius: 999px;
      transition: width 0.28s ease;
    }
    .quota-editor {
      margin-top: 6px;
      padding: 10px;
      border-radius: 10px;
      background: rgba(15, 18, 25, 0.85);
      border: 1px solid rgba(212, 175, 106, 0.25);
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .tasks-box {
      margin-top: 6px;
      padding: 9px 10px;
      border-radius: 10px;
      background: rgba(8, 10, 15, 0.82);
      border: 1px solid rgba(76, 201, 176, 0.24);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11.5px;
    }
    .task-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .task-row a { color: var(--gold); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .task-row a:hover { text-decoration: underline; }

    .ratio-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .ratio-chip {
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(10, 12, 17, 0.6);
      color: #C7BFA9;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .ratio-chip.active { background: var(--jade); color: #FFF8EB; border-color: transparent; }

    .dropzone {
      border: 1.5px dashed rgba(212, 175, 106, 0.42);
      border-radius: 13px;
      padding: 12px;
      text-align: center;
      cursor: pointer;
      background: rgba(10, 12, 17, 0.55);
      transition: border-color 0.2s ease, background 0.2s ease;
    }
    .dropzone:hover, .dropzone.dragover { border-color: var(--gold); background: rgba(212, 175, 106, 0.12); }

    .thumbs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .thumb {
      position: relative;
      width: 64px;
      height: 64px;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid rgba(212, 175, 106, 0.48);
    }
    .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .thumb button {
      position: absolute;
      top: 2px;
      right: 2px;
      width: 19px;
      height: 19px;
      border-radius: 50%;
      border: 0;
      background: rgba(0, 0, 0, 0.8);
      color: #fff;
      font-size: 12px;
      cursor: pointer;
    }

    .art-card {
      background: rgba(10, 12, 17, 0.72);
      border: 1px solid rgba(212, 175, 106, 0.28);
      border-radius: 14px;
      padding: 10px;
      margin-top: 12px;
    }
    .art-card img { width: 100%; border-radius: 10px; display: block; }

    .cache-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .cache-tile {
      background: rgba(10, 12, 17, 0.72);
      border: 1px solid rgba(212, 175, 106, 0.24);
      border-radius: 11px;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .cache-tile img {
      width: 100%;
      aspect-ratio: 1 / 1;
      object-fit: cover;
      border-radius: 7px;
      display: block;
    }

    pre.code-box {
      margin: 0;
      padding: 12px;
      border-radius: 12px;
      background: rgba(8, 10, 15, 0.86);
      border: 1px solid rgba(255, 255, 255, 0.08);
      max-height: 280px;
      overflow: auto;
      font-size: 11.5px;
      line-height: 1.5;
      color: #CBD5E1;
    }

    /* Login Floating Vault over 3D Island */
    #loginModal {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: grid;
      place-items: center;
      padding: 16px;
      background: rgba(8, 12, 20, 0.42);
      backdrop-filter: blur(4px);
    }
    .vault-card {
      width: min(410px, 100%);
      border-radius: 26px;
      padding: 26px 24px;
      background: var(--panel-bg);
      border: 1px solid rgba(212, 175, 106, 0.42);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.62);
      color: #F6F1E7;
    }

    #toast {
      position: fixed;
      left: 50%;
      bottom: 22px;
      z-index: 70;
      transform: translate(-50%, 16px);
      opacity: 0;
      pointer-events: none;
      padding: 9px 16px;
      border-radius: 999px;
      background: rgba(21, 25, 33, 0.94);
      color: #FFF6E6;
      border: 1px solid rgba(212, 175, 106, 0.5);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      font-size: 12.5px;
      font-weight: 600;
      transition: all 0.22s ease;
    }
    #toast.show { opacity: 1; transform: translate(-50%, 0); }

    @media (max-width: 720px) {
      .desktop-only { display: none !important; }
      #drawerWrap { padding: 8px; align-items: flex-end; }
      #drawerPanel { width: 100%; max-height: 82dvh; border-radius: 22px; }
    }
  </style>
</head>
<body>
  <!-- Live Interactive 3D PaperCraft Floating Island -->
  <div id="stageHost" aria-label="Runable Bridge 3D 纸艺浮空岛"></div>
  <div id="paperFallback" class="hidden">
    <div class="mono" style="font-size:11px;letter-spacing:0.25em">RUNABLE / PAPER ATELIER</div>
    <h2 class="serif">纸艺工坊浮岛</h2>
    <p style="font-size:13px;max-width:30em;margin:0">当前浏览器未启用 WebGL 或离线无法加载 3D 引擎，您仍可通过顶部导航打开全部管理抽屉。</p>
  </div>
  <div id="hoverTip" class="hidden"></div>

  <!-- Login Vault -->
  <div id="loginModal" class="hidden">
    <div class="vault-card">
      <div style="display:flex;align-items:center;gap:11px;margin-bottom:18px">
        <div class="seal serif">R</div>
        <div>
          <div class="mono" style="font-size:10px;letter-spacing:0.22em;color:var(--gold)">PAPERCRAFT BRIDGE · VAULT</div>
          <h1 class="serif" style="margin:2px 0 0;font-size:20px">Runable Bridge 工坊</h1>
        </div>
      </div>
      <form id="loginForm" style="display:flex;flex-direction:column;gap:12px">
        <div>
          <label class="field-label" for="pwInput">管理员密码 (Admin Password)</label>
          <input id="pwInput" type="password" autocomplete="current-password" placeholder="输入部署生成的 Admin Password" />
        </div>
        <div id="loginErr" class="hidden" style="font-size:12px;color:#FDA4AF"></div>
        <button class="btn btn-brass" type="submit" style="width:100%;padding:10px">登岛进入控制台</button>
      </form>
    </div>
  </div>

  <!-- Floating Atelier HUD -->
  <div id="hudLayer" class="hidden">
    <header class="hud-top">
      <!-- Top-Left Brand, Nav & Atmosphere Controls -->
      <div class="hud-col">
        <div class="glass-bar">
          <button type="button" class="brand-btn" id="navHome" title="回到浮岛全景">
            <span class="seal serif">R</span>
            <span>
              <span class="brand-name serif" style="display:block">Runable</span>
              <span class="brand-tag mono desktop-only" style="display:block">IMAGE DARKROOM · BRIDGE</span>
            </span>
          </button>
          <span class="divider desktop-only"></span>
          <button type="button" class="hud-btn active-red" data-shot="home" id="btnHome">浮岛</button>
          <button type="button" class="hud-btn" data-shot="overview" id="btnOverview">接入邮筒</button>
          <button type="button" class="hud-btn" data-shot="pool" id="btnPool">账号灯塔</button>
          <button type="button" class="hud-btn" data-shot="studio" id="btnStudio">生图工坊</button>
          <button type="button" class="hud-btn" data-shot="system" id="btnSystem">归档工具</button>
        </div>

        <div class="glass-bar" style="padding:5px 8px">
          <button type="button" class="hud-btn active-gold" id="phaseBtn" title="切换深夜 / 暗房红光 / 白昼画室">☾ 深夜</button>
          <span class="mono" style="font-size:11px;padding:0 5px;display:inline-flex;align-items:center;gap:6px">
            <span class="dot dot-pulse" style="color:var(--jade-bright)"></span>
            <span id="clockText">--:--</span>
          </span>
          <span class="divider"></span>
          <button type="button" class="hud-btn active-jade" data-weather="sun">晴</button>
          <button type="button" class="hud-btn" data-weather="snow">雪</button>
          <button type="button" class="hud-btn" data-weather="rain">雨</button>
          <span class="divider"></span>
          <button type="button" class="hud-btn" id="lampBtn" title="开关工坊街灯">街灯</button>
        </div>
      </div>

      <!-- Top-Right Live Telemetry & Actions -->
      <div class="hud-col" style="align-items:flex-end">
        <div class="glass-bar">
          <span id="healthChip" class="mono" style="font-size:11.5px;display:inline-flex;align-items:center;gap:6px;padding:0 6px">
            <span class="dot dot-pulse" style="color:var(--jade-bright)"></span>
            <span id="healthText">账号池 -/- · 缓存 - 张</span>
          </span>
          <span class="divider"></span>
          <button type="button" class="hud-btn" id="refreshBtn">刷新</button>
          <button type="button" class="hud-btn" id="logoutBtn" style="color:#FB7185">退出</button>
        </div>
      </div>
    </header>

    <footer class="hud-bottom">
      <div class="whisper" id="whisperText">
        拖拽环视 3D 显影浮岛 · 最新出图实时挂上 3D 画架与拍立得晾衣绳 · 点击任意地标展开抽屉
      </div>
    </footer>
  </div>

  <!-- Right-Side Slide-out PaperCraft Drawer -->
  <div id="drawerWrap" class="hidden" role="dialog" aria-modal="true">
    <div id="drawerBackdrop"></div>
    <aside id="drawerPanel">
      <div class="drawer-head">
        <div>
          <div class="drawer-eyebrow mono">
            <span class="dot dot-pulse" style="color:var(--jade-bright)"></span>
            <span id="drawerEyebrow">RUNABLE ATELIER · CONSOLE</span>
          </div>
          <h2 class="drawer-title serif" id="drawerTitle">控制台抽屉</h2>
        </div>
        <button type="button" class="close-btn" id="drawerClose" aria-label="关闭抽屉">×</button>
      </div>

      <div class="drawer-tabs">
        <button type="button" class="d-tab" data-tab="overview">接入邮筒</button>
        <button type="button" class="d-tab" data-tab="pool">账号灯塔</button>
        <button type="button" class="d-tab" data-tab="studio">生图工坊</button>
        <button type="button" class="d-tab" data-tab="system">归档工具</button>
      </div>

      <div class="drawer-body">
        <!-- Tab 1: Overview & OAuth -->
        <div id="pane-overview" class="hidden" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-box">
            <h3 class="card-title serif">
              <span>接入凭据与端点</span>
              <button type="button" class="btn btn-sm" id="toggleKeyBtn">显示密钥</button>
            </h3>
            <div class="kv-row">
              <div><div class="kv-label">MCP Streamable HTTP</div><div class="kv-val mono" id="mcpUrl">-</div></div>
              <button type="button" class="btn btn-sm" data-copy="mcpUrl">复制</button>
            </div>
            <div class="kv-row">
              <div><div class="kv-label">OpenAI / New API Base URL</div><div class="kv-val mono" id="oaiUrl">-</div></div>
              <button type="button" class="btn btn-sm" data-copy="oaiUrl">复制</button>
            </div>
            <div class="kv-row" style="margin-bottom:0">
              <div><div class="kv-label">Gateway API Key</div><div class="kv-val mono" id="apiKeyDisplay">-</div></div>
              <button type="button" class="btn btn-sm" id="copyKeyBtn">复制</button>
            </div>
          </div>

          <div class="card-box">
            <h3 class="card-title serif">连接 Runable 账号 (OAuth 2.1)</h3>
            <div style="display:flex;flex-direction:column;gap:10px">
              <div>
                <label class="field-label" for="aliasInput">账号别名（留空自动编号）</label>
                <input id="aliasInput" type="text" placeholder="例如 runable-2" />
              </div>
              <button type="button" class="btn btn-brass" id="startOAuthBtn">打开 Runable 授权页面</button>
              <div id="oauthHint" class="hidden" style="font-size:12px;padding:9px 11px;border-radius:10px;background:rgba(10,12,17,0.7);border:1px solid rgba(212,175,106,0.3)"></div>
              <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:10px">
                <label class="field-label" for="cbUrlInput">手动回调补救（未自动跳转时粘贴回调 URL）</label>
                <div style="display:flex;gap:8px">
                  <input id="cbUrlInput" type="url" placeholder="https://.../oauth/callback?code=...&state=..." />
                  <button type="button" class="btn" id="completeOAuthBtn">完成</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab 2: Account Pool -->
        <div id="pane-pool" class="hidden" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-box">
            <h3 class="card-title serif"><span>账号池用量与预估额度</span><span class="pill pill-gold mono" id="poolSummaryTag">-</span></h3>
            <div class="kv-row" style="margin-bottom:0;flex-wrap:wrap">
              <div><div class="kv-label">今日出图</div><div class="kv-val mono" id="sumToday">-</div></div>
              <div><div class="kv-label">本月出图</div><div class="kv-val mono" id="sumMonth">-</div></div>
              <div><div class="kv-label">预估可用积分</div><div class="kv-val mono" id="sumRemain">-</div></div>
              <div><div class="kv-label">已耗尽(402)</div><div class="kv-val mono" id="sumExhausted">-</div></div>
            </div>
          </div>
          <div class="card-box">
            <h3 class="card-title serif">
              <span>路由调度策略</span>
              <button type="button" class="btn btn-sm" id="resetAllCdBtn">解除全部冷却</button>
            </h3>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <button type="button" class="btn" id="stratRR">均衡轮询 (round_robin)</button>
              <button type="button" class="btn" id="stratDrain">顺序耗尽 (sequential_drain)</button>
            </div>
          </div>
          <div class="card-box">
            <h3 class="card-title serif">已连接账号池</h3>
            <div id="accList"></div>
          </div>
        </div>

        <!-- Tab 3: Studio Playground -->
        <div id="pane-studio" class="hidden" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-box" style="display:flex;flex-direction:column;gap:12px">
            <div>
              <label class="field-label" for="modelSelect">选择模型（全部 23 个网关模型）</label>
              <select id="modelSelect"></select>
            </div>
            <div>
              <label class="field-label">纵横比 (Aspect Ratio)</label>
              <div class="ratio-row" id="ratioRow"></div>
            </div>
            <div>
              <label class="field-label" for="promptInput">提示词 / 图改图指令</label>
              <textarea id="promptInput" placeholder="输入画面描述；若附加了参考图，可直接写改图指令，例如：保留主体，加入热茶蒸汽与抹茶马卡龙"></textarea>
            </div>
            <div>
              <label class="field-label">图改图参考图（可选，支持多图拖拽或粘贴 URL）</label>
              <div class="dropzone" id="dropzone">
                <div style="font-size:12.5px;font-weight:700;color:var(--gold)">点击选择或拖拽参考图到此处</div>
                <div style="font-size:11px;color:#9CA2B0;margin-top:3px">自动缓存为 HTTPS 地址喂给 Runable 沙箱</div>
                <input id="refFileInput" type="file" accept="image/*" multiple class="hidden" />
              </div>
              <div style="display:flex;gap:7px;margin-top:8px">
                <input id="refUrlInput" type="url" placeholder="或粘贴 https://... 图片 URL" />
                <button type="button" class="btn btn-sm" id="addRefUrlBtn">添加</button>
                <button type="button" class="btn btn-sm" id="clearRefsBtn">清空</button>
              </div>
              <div class="thumbs" id="refThumbs"></div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <button type="button" class="btn btn-brass" id="runStudioBtn">启动工坊机 · 生成 / 改图</button>
              <span id="studioStatus" style="font-size:12px;color:#C7BFA9"></span>
            </div>
            <div id="studioGallery"></div>
            <details id="studioRawWrap" class="hidden">
              <summary style="cursor:pointer;font-size:12px;color:#C7BFA9;margin-bottom:6px">查看原始返回 JSON</summary>
              <pre class="code-box mono" id="studioRaw"></pre>
            </details>
          </div>
        </div>

        <!-- Tab 4: System & Cache -->
        <div id="pane-system" class="hidden" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-box">
            <h3 class="card-title serif">
              <span>本地图床缓存 &amp; 近期出图墙</span>
              <span style="display:flex;gap:6px">
                <button type="button" class="btn btn-sm" id="pruneExpiredBtn">清理过期</button>
                <button type="button" class="btn btn-sm btn-danger" id="clearAllCacheBtn">清空全部</button>
              </span>
            </h3>
            <div class="kv-row" style="margin-bottom:0;flex-wrap:wrap">
              <div><div class="kv-label">已缓存</div><div class="kv-val mono" id="sysCacheCount">-</div></div>
              <div><div class="kv-label">总占用</div><div class="kv-val mono" id="sysCacheBytes">-</div></div>
              <div><div class="kv-label">过期时间</div><div class="kv-val mono" id="sysCacheTtl">-</div></div>
              <div><div class="kv-label">上限</div><div class="kv-val mono" id="sysCacheMax">-</div></div>
            </div>
            <div class="cache-grid" id="recentGallery"></div>
          </div>

          <div class="card-box">
            <h3 class="card-title serif">
              <span>上游 Runable MCP Tools (<span id="toolCount">0</span>)</span>
              <button type="button" class="btn btn-sm" id="refreshToolsBtn">重新拉取</button>
            </h3>
            <pre class="code-box mono" id="toolsPre">[]</pre>
          </div>
        </div>
      </div>
    </aside>
  </div>

  <div id="toast"></div>

  <script type="module">
    ${ADMIN_SCENE_SCRIPT}

    const $ = (id) => document.getElementById(id);
    const state = {
      data: null,
      scene: null,
      phase: localStorage.getItem('rmb_phase') || 'night',
      weather: 'sun',
      activeTab: null,
      keyRevealed: false,
      selectedRatio: '',
      refImages: []
    };

    const DRAWER_META = {
      overview: { eyebrow: 'RUNABLE ATELIER · POSTBOX', title: '接入邮筒 · 凭据与 OAuth 2.1' },
      pool:     { eyebrow: 'RUNABLE ATELIER · LIGHTHOUSE', title: '账号灯塔 · 账号池与调度策略' },
      studio:   { eyebrow: 'RUNABLE ATELIER · IMAGE PRESS', title: '自动生图工坊 · 文生图 & 图改图' },
      system:   { eyebrow: 'RUNABLE ATELIER · ARCHIVE', title: '归档工具台 · 缓存与上游 MCP' }
    };

    function showToast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.remove('show'), 2500);
    }

    function updateClock() {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      $('clockText').textContent = hh + ':' + mm;
    }
    updateClock();
    setInterval(updateClock, 15000);

    function applyPhaseUi() {
      document.documentElement.dataset.phase = state.phase;
      $('phaseBtn').textContent = state.phase === 'darkroom' ? '◉ 暗房' : state.phase === 'day' ? '☀ 白昼' : '☾ 深夜';
      if (state.scene) state.scene.setPhase(state.phase);
    }

    function setNavActive(shot) {
      document.querySelectorAll('.hud-btn[data-shot]').forEach((b) => {
        b.classList.toggle('active-red', b.dataset.shot === shot);
      });
    }

    function openDrawer(tab) {
      if (!DRAWER_META[tab]) return;
      state.activeTab = tab;
      setNavActive(tab);
      $('drawerEyebrow').textContent = DRAWER_META[tab].eyebrow;
      $('drawerTitle').textContent = DRAWER_META[tab].title;
      document.querySelectorAll('.d-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      ['overview', 'pool', 'studio', 'system'].forEach((k) => {
        $('pane-' + k).classList.toggle('hidden', k !== tab);
      });
      $('drawerWrap').classList.remove('hidden');
      if (state.scene) state.scene.focus(tab);
    }

    function closeDrawer() {
      state.activeTab = null;
      $('drawerWrap').classList.add('hidden');
      setNavActive('home');
      if (state.scene) state.scene.focus('home');
    }

    // Boot 3D PaperCraft Island
    (async () => {
      try {
        state.scene = await mountPaperCraftAdmin($('stageHost'), {
          onSelect(target) {
            if (!state.data) return;
            openDrawer(target);
          },
          onLampToggle(isOn) {
            showToast(isOn ? '已点亮工坊街灯' : '已熄灭工坊街灯');
          },
          onHover(info) {
            const tip = $('hoverTip');
            if (!info) {
              tip.classList.add('hidden');
              return;
            }
            tip.textContent = info.label;
            tip.style.left = info.x + 'px';
            tip.style.top = info.y + 'px';
            tip.classList.remove('hidden');
          }
        });
        applyPhaseUi();
        if (state.data) {
          state.scene.updateAccounts(state.data.pool.accounts);
          if (state.data.recentImages?.length) {
            state.scene.setGalleryImages(state.data.recentImages.map((x) => x.url));
          }
        }
      } catch {
        $('paperFallback').classList.remove('hidden');
      }
    })();

    async function api(url, method = 'GET', body = null) {
      const opts = { method, headers: {} };
      if (body !== null) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      const res = await fetch(url, opts);
      let data = {};
      try { data = await res.json(); } catch {}
      return { status: res.status, data };
    }

    function fmtBytes(n) {
      if (!n) return '0 B';
      if (n < 1024) return n + ' B';
      if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1048576).toFixed(2) + ' MB';
    }

    function renderKey() {
      const key = state.data ? state.data.gatewayApiKey : '';
      if (!key) { $('apiKeyDisplay').textContent = '-'; return; }
      $('apiKeyDisplay').textContent = state.keyRevealed ? key : (key.slice(0, 8) + '••••••••••••' + key.slice(-4));
      $('toggleKeyBtn').textContent = state.keyRevealed ? '隐藏密钥' : '显示密钥';
    }

    function renderRefThumbs() {
      const wrap = $('refThumbs');
      wrap.textContent = '';
      state.refImages.forEach((item, idx) => {
        const box = document.createElement('div');
        box.className = 'thumb';
        const img = document.createElement('img');
        img.src = item.src;
        img.alt = item.label || ('ref-' + (idx + 1));
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '×';
        btn.addEventListener('click', () => { state.refImages.splice(idx, 1); renderRefThumbs(); });
        box.appendChild(img);
        box.appendChild(btn);
        wrap.appendChild(box);
      });
    }

    function renderState() {
      const d = state.data;
      if (!d) return;

      const healthy = d.pool.healthy || 0;
      const total = d.pool.total || 0;
      const cacheCount = d.cache ? d.cache.count : 0;
      const sum = d.pool.summary || { todayRequests: 0, monthRequests: 0, totalEstimatedRemaining: 0, exhaustedCount: 0 };
      $('healthText').textContent = '账号 ' + healthy + '/' + total + ' · 今日 ' + sum.todayRequests + ' 次 · 预估余 ' + sum.totalEstimatedRemaining + ' · 缓存 ' + cacheCount;
      $('sumToday').textContent = sum.todayRequests + ' 次';
      $('sumMonth').textContent = sum.monthRequests + ' 次';
      $('sumRemain').textContent = String(sum.totalEstimatedRemaining);
      $('sumExhausted').textContent = sum.exhaustedCount + ' 个';
      $('poolSummaryTag').textContent = d.pool.strategy === 'sequential_drain' ? '顺序耗尽' : '均衡轮询';

      $('mcpUrl').textContent = d.baseUrl + '/mcp';
      $('oaiUrl').textContent = d.baseUrl + '/v1';
      renderKey();

      $('stratRR').classList.toggle('btn-red', d.pool.strategy !== 'sequential_drain');
      $('stratDrain').classList.toggle('btn-red', d.pool.strategy === 'sequential_drain');

      if (state.scene) {
        state.scene.updateAccounts(d.pool.accounts);
        if (d.recentImages?.length) {
          state.scene.setGalleryImages(d.recentImages.map((x) => x.url));
        }
      }

      const list = $('accList');
      list.textContent = '';
      if (!d.pool.accounts.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'font-size:12.5px;color:#9CA2B0;text-align:center;padding:14px 0';
        empty.textContent = '暂无账号，请先在「接入邮筒」完成 Runable OAuth 2.1 授权';
        list.appendChild(empty);
      } else {
        for (const a of d.pool.accounts) {
          const item = document.createElement('div');
          item.className = 'acc-item';

          const top = document.createElement('div');
          top.className = 'acc-top';
          const left = document.createElement('div');
          const aliasEl = document.createElement('strong');
          aliasEl.className = 'mono';
          aliasEl.textContent = a.alias;
          left.appendChild(aliasEl);
          if (a.email) {
            const em = document.createElement('span');
            em.style.cssText = 'font-size:12px;color:#C7BFA9;margin-left:8px';
            em.textContent = a.email;
            left.appendChild(em);
          }

          const pill = document.createElement('span');
          const cls = a.status === 'HEALTHY' ? 'pill-jade' : a.status === 'COOLDOWN' ? 'pill-amber' : a.status === 'NEEDS_REAUTH' ? 'pill-rose' : 'pill-muted';
          pill.className = 'pill ' + cls;
          pill.textContent = a.quota?.exhausted ? 'EXHAUSTED (402)' : a.status;
          const badges = document.createElement('div');
          badges.style.cssText = 'display:flex;gap:5px;align-items:center';
          const tierBadge = document.createElement('span');
          tierBadge.className = 'pill pill-gold mono';
          tierBadge.textContent = (a.quota?.tier || 'free').toUpperCase();
          badges.appendChild(tierBadge);
          badges.appendChild(pill);
          top.appendChild(left);
          top.appendChild(badges);
          item.appendChild(top);

          const q = a.quota || { effectiveBudget: 1500, estimatedRemaining: 1500, usedPercent: 0, tier: 'free', dailyLimit: 1500, monthlyLimit: 15000, estCreditsPerImage: 100 };
          const u = a.usage || { todayRequests: 0, monthRequests: 0, todayEstimatedCredits: 0 };

          const quotaRow = document.createElement('div');
          quotaRow.className = 'mono';
          quotaRow.style.cssText = 'display:flex;justify-content:space-between;font-size:11.5px;color:#E5DFD3';
          const qLeft = document.createElement('span');
          qLeft.textContent = '今日 ' + u.todayRequests + ' 次 / 本月 ' + u.monthRequests + ' 次';
          const qRight = document.createElement('span');
          qRight.style.color = q.usedPercent >= 90 ? '#FDA4AF' : q.usedPercent >= 65 ? '#FBBF24' : '#4CC9B0';
          qRight.textContent = q.estimatedRemaining !== null
            ? ('预估余 ' + q.estimatedRemaining + (q.effectiveBudget > 0 ? ' / ' + q.effectiveBudget : ''))
            : '自定义无上限';
          quotaRow.appendChild(qLeft);
          quotaRow.appendChild(qRight);
          item.appendChild(quotaRow);

          const bar = document.createElement('div');
          bar.className = 'quota-bar';
          const fill = document.createElement('div');
          fill.className = 'quota-fill';
          const pct = Math.max(0, Math.min(100, q.usedPercent || 0));
          fill.style.width = pct + '%';
          fill.style.background = pct >= 90 ? '#FB7185' : pct >= 65 ? '#F59E0B' : '#4CC9B0';
          bar.appendChild(fill);
          item.appendChild(bar);

          const meta = document.createElement('div');
          meta.className = 'mono';
          meta.style.cssText = 'font-size:11px;color:#9CA2B0';
          let metaText = '累计成功/失败: ' + a.successCount + '/' + a.errorCount + ' · ' + (a.hasRefreshToken ? 'Refresh ✓' : '无 Refresh') + (a.expiresInSec !== null ? ' · Token ' + Math.round(a.expiresInSec / 60) + 'm' : '');
          if (q.exhausted && q.nextResetAt) {
            metaText += ' · 预计恢复: ' + new Date(q.nextResetAt).toLocaleString();
          }
          meta.textContent = metaText;
          item.appendChild(meta);

          const ops = document.createElement('div');
          ops.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
          const toggleBtn = document.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'btn btn-sm ' + (a.status === 'DISABLED' ? 'btn-jade' : '');
          toggleBtn.textContent = a.status === 'DISABLED' ? '启用' : '禁用';
          toggleBtn.addEventListener('click', () => poolControl(a.status === 'DISABLED' ? 'enable_account' : 'disable_account', a.alias));
          ops.appendChild(toggleBtn);

          if (a.status === 'COOLDOWN') {
            const cdBtn = document.createElement('button');
            cdBtn.type = 'button';
            cdBtn.className = 'btn btn-sm';
            cdBtn.textContent = '解冷却';
            cdBtn.addEventListener('click', () => poolControl('reset_cooldown', a.alias));
            ops.appendChild(cdBtn);
          }

          const calBtn = document.createElement('button');
          calBtn.type = 'button';
          calBtn.className = 'btn btn-sm';
          calBtn.textContent = '校准额度';
          ops.appendChild(calBtn);

          const tasksBtn = document.createElement('button');
          tasksBtn.type = 'button';
          tasksBtn.className = 'btn btn-sm';
          tasksBtn.textContent = '查远端任务';
          ops.appendChild(tasksBtn);

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-sm btn-danger';
          delBtn.textContent = '删除';
          delBtn.addEventListener('click', () => deleteAccount(a.alias));
          ops.appendChild(delBtn);

          item.appendChild(ops);

          // Inline Quota Calibration Editor (hidden by default)
          const editor = document.createElement('div');
          editor.className = 'quota-editor hidden';

          const tierWrap = document.createElement('div');
          const tierLbl = document.createElement('label');
          tierLbl.className = 'field-label';
          tierLbl.textContent = '套餐档位';
          const tierSel = document.createElement('select');
          for (const [val, txt] of [['free', 'Free (1500/日)'], ['pro', 'Pro (20000/月)'], ['max', 'Max (100000/月)'], ['custom', '自定义']]) {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = txt;
            if ((q.tier || 'free') === val) opt.selected = true;
            tierSel.appendChild(opt);
          }
          tierWrap.appendChild(tierLbl);
          tierWrap.appendChild(tierSel);

          const remWrap = document.createElement('div');
          const remLbl = document.createElement('label');
          remLbl.className = 'field-label';
          remLbl.textContent = '校准当前剩余积分（可选）';
          const remInp = document.createElement('input');
          remInp.type = 'text';
          remInp.placeholder = '留空按预算自动估算';
          remInp.value = q.estimatedRemaining !== null ? String(q.estimatedRemaining) : '';
          remWrap.appendChild(remLbl);
          remWrap.appendChild(remInp);

          const costWrap = document.createElement('div');
          const costLbl = document.createElement('label');
          costLbl.className = 'field-label';
          costLbl.textContent = '单次生图预估消耗';
          const costInp = document.createElement('input');
          costInp.type = 'text';
          costInp.value = String(q.estCreditsPerImage ?? 100);
          costWrap.appendChild(costLbl);
          costWrap.appendChild(costInp);

          const saveWrap = document.createElement('div');
          saveWrap.style.cssText = 'display:flex;align-items:flex-end;gap:6px';
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'btn btn-sm btn-brass';
          saveBtn.style.flex = '1';
          saveBtn.textContent = '保存校准';
          saveBtn.addEventListener('click', async () => {
            const payload = {
              alias: a.alias,
              tier: tierSel.value,
              estCreditsPerImage: Number(costInp.value || 100)
            };
            const trimmedRem = remInp.value.trim();
            payload.remainingCredits = trimmedRem === '' ? null : Number(trimmedRem);
            const r = await api('/admin/api/account/quota', 'POST', payload);
            if (r.data.ok) { showToast('已更新 ' + a.alias + ' 额度配置'); await refreshState(); }
            else showToast('保存失败：' + (r.data.error || r.status));
          });
          saveWrap.appendChild(saveBtn);

          editor.appendChild(tierWrap);
          editor.appendChild(remWrap);
          editor.appendChild(costWrap);
          editor.appendChild(saveWrap);
          item.appendChild(editor);

          calBtn.addEventListener('click', () => editor.classList.toggle('hidden'));

          // Inline Remote Tasks Inspector Box (on-demand via official runable_list_tasks)
          const tasksBox = document.createElement('div');
          tasksBox.className = 'tasks-box hidden';
          item.appendChild(tasksBox);

          tasksBtn.addEventListener('click', async () => {
            tasksBox.classList.remove('hidden');
            tasksBox.textContent = '正在向 Runable 查询最近任务记录…';
            const r = await api('/admin/api/account/tasks', 'POST', { alias: a.alias, limit: 8 });
            tasksBox.textContent = '';
            if (!r.data.ok) {
              tasksBox.textContent = '查询失败：' + (r.data.error || r.status);
              return;
            }
            const tasks = r.data.tasks || [];
            if (!tasks.length) {
              tasksBox.textContent = '该账号暂无最近远端任务记录。';
              return;
            }
            for (const tk of tasks) {
              const row = document.createElement('div');
              row.className = 'task-row';
              if (tk.url) {
                const link = document.createElement('a');
                link.href = tk.url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = tk.title || tk.taskId;
                row.appendChild(link);
              } else {
                const sp = document.createElement('span');
                sp.textContent = tk.title || tk.taskId;
                row.appendChild(sp);
              }
              const st = document.createElement('span');
              st.className = 'mono';
              st.style.color = tk.status === 'completed' ? '#4CC9B0' : '#FBBF24';
              st.textContent = tk.status || '-';
              row.appendChild(st);
              tasksBox.appendChild(row);
            }
          });

          list.appendChild(item);
        }
      }

      // Studio models & ratios
      const sel = $('modelSelect');
      if (sel.options.length === 0 && d.models) {
        const autoOpt = document.createElement('option');
        autoOpt.value = 'runable-image';
        autoOpt.textContent = 'runable-image（自动选择）';
        sel.appendChild(autoOpt);
        for (const spec of d.models.specs) {
          const opt = document.createElement('option');
          opt.value = spec.id;
          opt.textContent = spec.id + ' — ' + spec.displayName + (spec.resolution ? ' [' + spec.resolution + ']' : '') + (spec.isEdit ? ' (图改图)' : '');
          sel.appendChild(opt);
        }
      }

      const ratioRow = $('ratioRow');
      if (ratioRow.childElementCount === 0 && d.models) {
        for (const r of [''].concat(d.models.aspectRatios || [])) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'ratio-chip' + (r === state.selectedRatio ? ' active' : '');
          chip.textContent = r || '自动';
          chip.addEventListener('click', () => {
            state.selectedRatio = r;
            ratioRow.querySelectorAll('.ratio-chip').forEach((c) => c.classList.remove('active'));
            chip.classList.add('active');
          });
          ratioRow.appendChild(chip);
        }
      }

      if (d.cache) {
        $('sysCacheCount').textContent = d.cache.count + ' 张';
        $('sysCacheBytes').textContent = fmtBytes(d.cache.totalBytes);
        $('sysCacheTtl').textContent = d.cache.ttlHours > 0 ? d.cache.ttlHours + 'h' : '不限';
        $('sysCacheMax').textContent = d.cache.maxCount > 0 ? d.cache.maxCount + ' 张' : '不限';
      }
      const recentWrap = $('recentGallery');
      recentWrap.textContent = '';
      for (const rec of (d.recentImages || [])) {
        const tile = document.createElement('div');
        tile.className = 'cache-tile';
        const img = document.createElement('img');
        img.src = rec.url;
        img.alt = rec.id;
        img.loading = 'lazy';
        tile.appendChild(img);
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:4px';
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'btn btn-sm btn-brass';
        useBtn.style.flex = '1';
        useBtn.textContent = '改图';
        useBtn.addEventListener('click', () => {
          state.refImages = [{ src: rec.url, label: rec.id }];
          renderRefThumbs();
          openDrawer('studio');
          showToast('已载入至工坊参考图');
        });
        const cpBtn = document.createElement('button');
        cpBtn.type = 'button';
        cpBtn.className = 'btn btn-sm';
        cpBtn.textContent = '链';
        cpBtn.title = '复制图片 URL';
        cpBtn.addEventListener('click', async () => {
          await navigator.clipboard.writeText(rec.url);
          showToast('已复制图片 URL');
        });
        row.appendChild(useBtn);
        row.appendChild(cpBtn);
        tile.appendChild(row);
        recentWrap.appendChild(tile);
      }
      $('toolCount').textContent = String((d.upstreamTools || []).length);
      $('toolsPre').textContent = JSON.stringify(d.upstreamTools || [], null, 2);
    }

    async function refreshState() {
      const r = await api('/admin/api/state');
      if (r.status === 401) {
        state.data = null;
        $('loginModal').classList.remove('hidden');
        $('hudLayer').classList.add('hidden');
        $('drawerWrap').classList.add('hidden');
        return;
      }
      $('loginModal').classList.add('hidden');
      $('hudLayer').classList.remove('hidden');
      state.data = r.data;
      renderState();
    }

    async function poolControl(action, alias, strategy) {
      const payload = { action };
      if (alias) payload.alias = alias;
      if (strategy) payload.strategy = strategy;
      const r = await api('/admin/api/pool/control', 'POST', payload);
      if (r.data.ok) { showToast('账号池设置已更新'); await refreshState(); }
      else showToast('失败：' + (r.data.error || r.status));
    }

    async function deleteAccount(alias) {
      if (!confirm('确认删除账号 ' + alias + '？')) return;
      const r = await api('/admin/api/account/delete', 'POST', { alias });
      if (r.data.ok) { showToast('已删除 ' + alias); await refreshState(); }
    }

    function addFiles(files) {
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            state.refImages.push({ src: reader.result, label: file.name });
            renderRefThumbs();
          }
        };
        reader.readAsDataURL(file);
      }
    }

    // Bindings
    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('loginErr').classList.add('hidden');
      const r = await api('/admin/api/login', 'POST', { password: $('pwInput').value });
      if (r.data.ok) { $('pwInput').value = ''; await refreshState(); showToast('欢迎回到 Runable 纸艺浮岛'); }
      else { $('loginErr').textContent = r.data.error || '密码错误'; $('loginErr').classList.remove('hidden'); }
    });

    $('navHome').addEventListener('click', closeDrawer);
    $('btnHome').addEventListener('click', closeDrawer);
    ['overview', 'pool', 'studio', 'system'].forEach((k) => {
      $('btn' + k[0].toUpperCase() + k.slice(1)).addEventListener('click', () => openDrawer(k));
    });
    document.querySelectorAll('.d-tab').forEach((b) => b.addEventListener('click', () => openDrawer(b.dataset.tab)));
    $('drawerClose').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);

    $('phaseBtn').addEventListener('click', () => {
      const order = ['night', 'darkroom', 'day'];
      state.phase = order[(order.indexOf(state.phase) + 1) % order.length];
      localStorage.setItem('rmb_phase', state.phase);
      applyPhaseUi();
      showToast(state.phase === 'darkroom' ? '已切换至胶片暗房红光' : state.phase === 'day' ? '已切换至白昼画室' : '已切换至深夜月色');
    });

    document.querySelectorAll('.hud-btn[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.weather = btn.dataset.weather;
        document.querySelectorAll('.hud-btn[data-weather]').forEach((b) => b.classList.toggle('active-jade', b === btn));
        if (state.scene) state.scene.setWeather(state.weather);
      });
    });

    $('lampBtn').addEventListener('click', () => {
      if (!state.scene) return;
      const on = state.scene.toggleLamp();
      showToast(on ? '街灯已点亮' : '街灯已熄灭');
    });

    $('refreshBtn').addEventListener('click', async () => { await refreshState(); showToast('状态已同步'); });
    $('logoutBtn').addEventListener('click', async () => { await api('/admin/api/logout', 'POST', {}); await refreshState(); });

    $('toggleKeyBtn').addEventListener('click', () => { state.keyRevealed = !state.keyRevealed; renderKey(); });
    $('copyKeyBtn').addEventListener('click', async () => {
      if (!state.data?.gatewayApiKey) return;
      await navigator.clipboard.writeText(state.data.gatewayApiKey);
      showToast('已复制 Gateway API Key');
    });
    document.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const text = $(btn.dataset.copy).textContent;
        if (!text || text === '-') return;
        await navigator.clipboard.writeText(text);
        showToast('已复制到剪贴板');
      });
    });

    $('startOAuthBtn').addEventListener('click', async () => {
      const r = await api('/admin/api/oauth/start', 'POST', { alias: $('aliasInput').value });
      if (!r.data.ok) return showToast('启动失败：' + r.data.error);
      const box = $('oauthHint');
      box.textContent = '';
      box.appendChild(document.createTextNode('已生成授权链接：'));
      const a = document.createElement('a');
      a.href = r.data.authorizeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.cssText = 'color:var(--gold);font-weight:700';
      a.textContent = '点击打开 Runable 授权页面';
      box.appendChild(a);
      box.classList.remove('hidden');
      window.open(r.data.authorizeUrl, '_blank', 'noopener');
    });

    $('completeOAuthBtn').addEventListener('click', async () => {
      const url = $('cbUrlInput').value.trim();
      if (!url) return showToast('请先粘贴回调 URL');
      const r = await api('/admin/api/oauth/complete', 'POST', { callbackUrl: url });
      if (r.data.ok) { $('cbUrlInput').value = ''; showToast('授权成功：' + r.data.account.alias); await refreshState(); }
      else showToast('回调失败：' + r.data.error);
    });

    $('stratRR').addEventListener('click', () => poolControl('set_strategy', undefined, 'round_robin'));
    $('stratDrain').addEventListener('click', () => poolControl('set_strategy', undefined, 'sequential_drain'));
    $('resetAllCdBtn').addEventListener('click', () => poolControl('reset_cooldown'));

    $('dropzone').addEventListener('click', () => $('refFileInput').click());
    $('refFileInput').addEventListener('change', (e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; });
    $('dropzone').addEventListener('dragover', (e) => { e.preventDefault(); $('dropzone').classList.add('dragover'); });
    $('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('dragover'));
    $('dropzone').addEventListener('drop', (e) => {
      e.preventDefault();
      $('dropzone').classList.remove('dragover');
      if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
    });
    $('addRefUrlBtn').addEventListener('click', () => {
      const u = $('refUrlInput').value.trim();
      if (!/^https?:\\/\\//i.test(u)) return showToast('请输入有效的 http(s) 图片 URL');
      state.refImages.push({ src: u, label: u });
      $('refUrlInput').value = '';
      renderRefThumbs();
    });
    $('clearRefsBtn').addEventListener('click', () => { state.refImages = []; renderRefThumbs(); showToast('已清空参考图'); });

    $('runStudioBtn').addEventListener('click', async () => {
      const prompt = $('promptInput').value.trim();
      if (!prompt) return showToast('请先输入提示词或改图指令');
      const btn = $('runStudioBtn');
      btn.disabled = true;
      if (state.scene) state.scene.setBusy(true);
      $('studioStatus').textContent = '工坊机运转中（Runable 云端沙箱通常耗时 25~60 秒）…';
      $('studioGallery').textContent = '';
      try {
        const r = await api('/admin/api/test-image', 'POST', {
          prompt,
          model: $('modelSelect').value,
          aspectRatio: state.selectedRatio || undefined,
          referenceImages: state.refImages.map((x) => x.src)
        });
        $('studioRawWrap').classList.remove('hidden');
        $('studioRaw').textContent = JSON.stringify(r.data, null, 2);
        if (!r.data.ok) {
          $('studioStatus').textContent = '失败：' + (r.data.error || '未知错误');
          return showToast('生成失败');
        }
        const imgs = r.data.result?.images || [];
        $('studioStatus').textContent = '出图完成，共 ' + imgs.length + ' 张（账号：' + (r.data.result?.routedAccount || '-') + '）';
        const gallery = $('studioGallery');
        for (const imgRec of imgs) {
          const card = document.createElement('div');
          card.className = 'art-card';
          const img = document.createElement('img');
          img.src = imgRec.url;
          img.alt = 'Generated Image';
          card.appendChild(img);
          const acts = document.createElement('div');
          acts.style.cssText = 'display:flex;gap:7px;flex-wrap:wrap;margin-top:9px';
          const cp = document.createElement('button');
          cp.type = 'button';
          cp.className = 'btn btn-sm';
          cp.textContent = '复制图片 URL';
          cp.addEventListener('click', async () => { await navigator.clipboard.writeText(imgRec.url); showToast('已复制图片 URL'); });
          const reuse = document.createElement('button');
          reuse.type = 'button';
          reuse.className = 'btn btn-sm btn-brass';
          reuse.textContent = '设为参考图继续改';
          reuse.addEventListener('click', () => {
            state.refImages = [{ src: imgRec.url, label: 'output' }];
            renderRefThumbs();
            showToast('已加入参考图，可直接输入下一轮修改指令');
          });
          acts.appendChild(cp);
          acts.appendChild(reuse);
          card.appendChild(acts);
          gallery.appendChild(card);
        }
        await refreshState();
      } finally {
        btn.disabled = false;
        if (state.scene) state.scene.setBusy(false);
      }
    });

    $('pruneExpiredBtn').addEventListener('click', async () => {
      const r = await api('/admin/api/cache/prune', 'POST', { clearAll: false });
      if (r.data.ok) { showToast('已清理过期缓存 ' + r.data.removed + ' 张'); await refreshState(); }
    });
    $('clearAllCacheBtn').addEventListener('click', async () => {
      if (!confirm('确认清空全部已缓存图片？清空后旧链接将失效。')) return;
      const r = await api('/admin/api/cache/prune', 'POST', { clearAll: true });
      if (r.data.ok) { showToast('已清空 ' + r.data.removed + ' 张缓存'); await refreshState(); }
    });
    $('refreshToolsBtn').addEventListener('click', async () => {
      const r = await api('/admin/api/tools/refresh', 'POST', {});
      if (r.data.ok) { showToast('上游工具列表已刷新'); await refreshState(); }
      else showToast('刷新失败：' + r.data.error);
    });

    refreshState();
  </script>
</body>
</html>`;
}
