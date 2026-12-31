/**
 * ClassShare AI - Room chat + AI assistant + mini games
 * Static demo app. Data is stored per-room in localStorage.
 * Same-browser tabs/windows sync via BroadcastChannel + storage events.
 */
(() => {
  'use strict';

  // -------------------- Utilities --------------------
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const nowISO = () => new Date().toISOString();

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function timeAgo(iso) {
    const d = new Date(iso);
    const diff = Math.max(0, Date.now() - d.getTime());
    const s = Math.floor(diff / 1000);
    if (s < 10) return 'just now';
    if (s < 60) return `${s}s ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const days = Math.floor(h / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function hashColor(name) {
    const colors = ['#7c6cff', '#2fb67a', '#e07a5f', '#4a90d9', '#d98c3a', '#4bb7b0', '#c05fa0', '#6b8f4e'];
    let h = 0;
    const s = String(name || 'U');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return colors[h % colors.length];
  }

  function initials(name) {
    const parts = String(name || 'You').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'Y';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function makeRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function normalizeRoomCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  }

  function toast(msg) {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.remove(); }, 2800);
  }

  function scrollToBottom(el) {
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }

  function getRoomURL(code) {
    const url = new URL(window.location.href);
    url.hash = `#/r/${code}`;
    return url.toString();
  }

  function bytesToSize(bytes) {
    const b = Number(bytes || 0);
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function fileExt(name) {
    const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  function fileIconLabel(name) {
    const ext = fileExt(name);
    if (!ext) return 'FILE';
    return ext.slice(0, 4).toUpperCase();
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text || '');
      toast('Copied to clipboard');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text || '';
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('Copied to clipboard'); }
      catch { toast('Could not copy'); }
      ta.remove();
    }
  }

  function downloadDataUrl(dataUrl, filename) {
    if (!dataUrl) { toast('No file data available'); return; }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // -------------------- Storage --------------------
  const SETTINGS_KEY = 'classshare_ai_settings';
  const CLIENT_KEY = 'classshare_ai_client_id';

  function getClientId() {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id) {
      id = 'c_' + uid() + Math.random().toString(36).slice(2, 6);
      localStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        clientId: typeof parsed.clientId === 'string' && parsed.clientId ? parsed.clientId : getClientId(),
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 24) : 'You',
        aiApiKey: typeof parsed.aiApiKey === 'string' ? parsed.aiApiKey : '',
        aiEndpoint: typeof parsed.aiEndpoint === 'string' ? parsed.aiEndpoint : '',
        aiModel: typeof parsed.aiModel === 'string' ? parsed.aiModel : '',
      };
    } catch {
      return { clientId: getClientId(), name: 'You', aiApiKey: '', aiEndpoint: '', aiModel: '' };
    }
  }

  function saveSettings(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  }

  function roomKey(code) {
    return `classshare_ai_room_${code}`;
  }

  function defaultRoomData(code, hostId) {
    const welcome = {
      id: uid(),
      type: 'note',
      author: 'ClassShare',
      avatarColor: '#6d5ef6',
      text: `Welcome to room ${code}! Share messages, code, images, files, or folders with your class. Use @ai to ask the AI assistant, or open the Games tab for a quick break.`,
      createdAt: nowISO(),
      likes: 0,
      likedByMe: false,
      system: true,
      attachments: [],
    };
    return {
      code,
      createdAt: nowISO(),
      hostId: hostId || '',
      approvedClientIds: hostId ? [hostId] : [],
      joinRequests: [],
      posts: [welcome],
      aiMessages: [
        {
          id: uid(),
          role: 'assistant',
          text: "Hi! I'm your class AI assistant. Ask me to explain a concept, debug code, summarize notes, or make practice questions. (Tip: add an API key in Settings for live AI answers.)",
          createdAt: nowISO(),
        }
      ],
      tttScore: { x: 0, o: 0, d: 0 },
    };
  }

  function normalizeRoomData(data, code) {
    if (!data || typeof data !== 'object') return defaultRoomData(code, settings.clientId);
    if (!Array.isArray(data.posts)) data.posts = [];
    if (!Array.isArray(data.aiMessages)) data.aiMessages = defaultRoomData(code, settings.clientId).aiMessages;
    if (!Array.isArray(data.joinRequests)) data.joinRequests = [];
    if (!Array.isArray(data.approvedClientIds)) data.approvedClientIds = [];
    if (!data.tttScore) data.tttScore = { x: 0, o: 0, d: 0 };
    if (typeof data.hostId !== 'string') data.hostId = '';
    // normalize posts
    data.posts = data.posts.map(p => ({
      attachments: [],
      likes: 0,
      likedByMe: false,
      ...p,
      attachments: Array.isArray(p.attachments) ? p.attachments : [],
    }));
    return data;
  }

  function loadRoom(code) {
    try {
      const raw = localStorage.getItem(roomKey(code));
      if (!raw) return null;
      return normalizeRoomData(JSON.parse(raw), code);
    } catch {
      return null;
    }
  }

  function saveRoom(code, data) {
    localStorage.setItem(roomKey(code), JSON.stringify(data));
  }
  // -------------------- State --------------------
  let settings = loadSettings();
  let currentCode = null;
  let room = null;
  let activeTab = 'feed';
  let bc = null;
  let aiBusy = false;
  let composeMode = 'text';
  let pendingImageFiles = []; // {id, file, dataUrl, name, size}
  let pendingFiles = [];
  let pendingFolderFiles = [];
  let waitingForCode = null;

  // -------------------- DOM refs --------------------
  const landingView = $('landingView');
  const roomView = $('roomView');
  const waitingView = $('waitingView');
  const waitingRoomCode = $('waitingRoomCode');
  const waitingTitle = $('waitingTitle');
  const waitingMessage = $('waitingMessage');
  const waitingNameDisplay = $('waitingNameDisplay');
  const waitingStatus = $('waitingStatus');
  const waitingStatusText = $('waitingStatusText');
  const waitingChangeNameBtn = $('waitingChangeNameBtn');
  const cancelJoinBtn = $('cancelJoinBtn');

  const createRoomBtn = $('createRoomBtn');
  const joinRoomBtn = $('joinRoomBtn');
  const joinCodeInput = $('joinCodeInput');
  const joinError = $('joinError');
  const backHomeBtn = $('backHomeBtn');
  const roomCodeDisplay = $('roomCodeDisplay');
  const roomMeta = $('roomMeta');
  const copyCodeBtn = $('copyCodeBtn');
  const copyCodeText = $('copyCodeText');
  const settingsBtn = $('settingsBtn');
  const settingsModal = $('settingsModal');
  const closeSettingsBtn = $('closeSettingsBtn');
  const saveSettingsBtn = $('saveSettingsBtn');
  const resetSettingsBtn = $('resetSettingsBtn');
  const displayNameInput = $('displayNameInput');
  const aiApiKeyInput = $('aiApiKeyInput');
  const aiEndpointInput = $('aiEndpointInput');
  const aiModelInput = $('aiModelInput');
  const meNameDisplay = $('meNameDisplay');
  const meAvatar = $('meAvatar');
  const editNameBtn = $('editNameBtn');
  const postInput = $('postInput');
  const postBtn = $('postBtn');
  const postBtnText = $('postBtnText');
  const composerTipText = $('composerTipText');
  const codeInput = $('codeInput');
  const codeLangInput = $('codeLangInput');
  const imageInput = $('imageInput');
  const imagePreviewList = $('imagePreviewList');
  const imageCaptionInput = $('imageCaptionInput');
  const fileInput = $('fileInput');
  const filePreviewList = $('filePreviewList');
  const fileCaptionInput = $('fileCaptionInput');
  const folderInput = $('folderInput');
  const folderPreviewList = $('folderPreviewList');
  const folderCaptionInput = $('folderCaptionInput');
  const feedList = $('feedList');
  const feedEmpty = $('feedEmpty');
  const feedCount = $('feedCount');
  const admissionCard = $('admissionCard');
  const admissionList = $('admissionList');
  const admissionCount = $('admissionCount');

  const aiChat = $('aiChat');
  const aiInput = $('aiInput');
  const askAiBtn = $('askAiBtn');
  const clearAiBtn = $('clearAiBtn');
  const aiModeBadge = $('aiModeBadge');
  const aiModeText = $('aiModeText');

  // -------------------- Rendering: user --------------------
  function renderUser() {
    const name = settings.name || 'You';
    meNameDisplay.textContent = name;
    meAvatar.textContent = initials(name);
    meAvatar.style.setProperty('--av', hashColor(name));
    displayNameInput.value = name;
    waitingNameDisplay.textContent = name;
  }

  function renderAiMode() {
    const live = !!settings.aiApiKey.trim();
    aiModeBadge.classList.toggle('live', live);
    aiModeText.textContent = live ? 'Live AI' : 'Demo mode';
  }

  function isHost(roomData) {
    return !!roomData && roomData.hostId === settings.clientId;
  }

  function isApproved(roomData) {
    if (!roomData) return false;
    if (isHost(roomData)) return true;
    return Array.isArray(roomData.approvedClientIds) && roomData.approvedClientIds.includes(settings.clientId);
  }

  function myJoinRequest(roomData) {
    if (!roomData || !Array.isArray(roomData.joinRequests)) return null;
    return roomData.joinRequests.find(r => r.clientId === settings.clientId) || null;
  }

  // -------------------- Routing / Room lifecycle --------------------
  function showLanding() {
    roomView.classList.add('hidden');
    waitingView.classList.add('hidden');
    landingView.classList.remove('hidden');
    currentCode = null;
    room = null;
    waitingForCode = null;
    closeBroadcast();
    document.title = 'ClassShare AI - Room Chat, AI Help & Games';
  }

  function showWaiting(code, status, message) {
    landingView.classList.add('hidden');
    roomView.classList.add('hidden');
    waitingView.classList.remove('hidden');
    waitingRoomCode.textContent = code;
    waitingNameDisplay.textContent = settings.name || 'You';
    waitingStatus.className = 'waiting-status ' + (status || '');
    waitingStatusText.textContent = message || 'Request pending...';
    if (status === 'denied') {
      waitingTitle.textContent = 'Join request denied';
      waitingMessage.textContent = 'The host denied your request to join this room. You can go back and try another room code.';
    } else if (status === 'approved') {
      waitingTitle.textContent = 'Approved!';
      waitingMessage.textContent = 'The host admitted you. Entering the room...';
    } else {
      waitingTitle.textContent = 'Waiting for host approval';
      waitingMessage.textContent = 'Your request to join this room was sent. The host needs to admit you before you can enter.';
    }
  }

  function enterRoom(code) {
    currentCode = normalizeRoomCode(code);
    room = loadRoom(currentCode);
    if (!room) return showLanding();
    waitingForCode = null;
    landingView.classList.add('hidden');
    waitingView.classList.add('hidden');
    roomView.classList.remove('hidden');
    roomCodeDisplay.textContent = currentCode;
    document.title = `Room ${currentCode} - ClassShare AI`;
    renderUser();
    renderAiMode();
    renderRoomMeta();
    renderAdmissionRequests();
    renderFeed();
    renderAiChat();
    syncTttScoreLabels();
    const desired = `#/r/${currentCode}`;
    if (window.location.hash !== desired) {
      history.replaceState(null, '', desired);
    }
  }

  function renderRoomMeta() {
    if (!room) return;
    const count = room.posts.length;
    const hostLabel = isHost(room) ? 'You are the host • ' : '';
    roomMeta.textContent = `${hostLabel}Share the code so classmates can join • ${count} item${count === 1 ? '' : 's'}`;
  }

  function ensureRoomShell(code) {
    let r = loadRoom(code);
    if (!r) {
      const creatorFlag = sessionStorage.getItem(`classshare_host_${code}`) === '1';
      r = defaultRoomData(code, creatorFlag ? settings.clientId : '');
      if (creatorFlag) {
        r.approvedClientIds = [settings.clientId];
      }
      saveRoom(code, r);
    }
    return r;
  }

  function requestJoin(code) {
    const r = ensureRoomShell(code);
    if (isApproved(r)) {
      enterRoom(code);
      return;
    }
    // make sure room has a host; if none, claim host (prevents orphan room)
    if (!r.hostId) {
      r.hostId = settings.clientId;
      r.approvedClientIds = Array.from(new Set([...(r.approvedClientIds || []), settings.clientId]));
      saveRoom(code, r);
      enterRoom(code);
      return;
    }
    // add/update join request
    const existing = (r.joinRequests || []).find(req => req.clientId === settings.clientId);
    if (existing) {
      existing.name = settings.name || 'Guest';
      existing.color = hashColor(settings.name || 'Guest');
      existing.requestedAt = existing.requestedAt || nowISO();
      existing.status = existing.status === 'denied' ? 'denied' : 'pending';
    } else {
      r.joinRequests = r.joinRequests || [];
      r.joinRequests.push({
        id: uid(),
        clientId: settings.clientId,
        name: settings.name || 'Guest',
        color: hashColor(settings.name || 'Guest'),
        requestedAt: nowISO(),
        status: 'pending',
      });
    }
    saveRoom(code, r);
    room = r;
    waitingForCode = code;
    currentCode = code;
    openBroadcast(code);
    const req = myJoinRequest(r);
    if (req && req.status === 'denied') {
      showWaiting(code, 'denied', 'The host denied your request.');
    } else {
      showWaiting(code, 'pending', 'Request pending...');
    }
    notifyRoomUpdated();
  }

  function showRoom(code) {
    const clean = normalizeRoomCode(code);
    if (!clean) { showLanding(); return; }
    const r = ensureRoomShell(clean);
    openBroadcast(clean);
    // If creator flag is present, make sure they are host/approved.
    if (sessionStorage.getItem(`classshare_host_${clean}`) === '1') {
      if (!r.hostId) r.hostId = settings.clientId;
      if (r.hostId === settings.clientId && !r.approvedClientIds.includes(settings.clientId)) {
        r.approvedClientIds.push(settings.clientId);
      }
      saveRoom(clean, r);
    }
    room = r;
    if (isApproved(r)) {
      enterRoom(clean);
      return;
    }
    requestJoin(clean);
  }

  function handleRoute() {
    const m = (window.location.hash || '').match(/^#\/r\/([A-Za-z0-9]+)$/);
    if (m && m[1]) {
      showRoom(m[1]);
    } else {
      showLanding();
    }
  }

  function openRoom(code) {
    const clean = normalizeRoomCode(code);
    if (!clean) return;
    window.location.hash = `#/r/${clean}`;
  }

  function createRoom() {
    let code = makeRoomCode();
    let tries = 0;
    while (localStorage.getItem(roomKey(code)) && tries < 8) { code = makeRoomCode(); tries++; }
    sessionStorage.setItem(`classshare_host_${code}`, '1');
    openRoom(code);
  }

  function joinRoom() {
    const code = normalizeRoomCode(joinCodeInput.value);
    if (code.length < 4) {
      joinError.textContent = 'Enter a valid room code (at least 4 characters).';
      joinCodeInput.focus();
      return;
    }
    joinError.textContent = '';
    // do not mark as host unless they created it
    sessionStorage.removeItem(`classshare_host_${code}`);
    openRoom(code);
  }
  // -------------------- Broadcast (multi-tab sync) --------------------
  function openBroadcast(code) {
    closeBroadcast();
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      bc = new BroadcastChannel(`classshare_ai_room_${code}`);
      bc.onmessage = (ev) => {
        const msg = ev.data || {};
        if (msg.type === 'room-updated' && msg.code === currentCode) {
          handleRoomUpdatedFromElsewhere();
        }
      };
    } catch {
      bc = null;
    }
  }
  function closeBroadcast() {
    if (bc) { try { bc.close(); } catch {} bc = null; }
  }
  function notifyRoomUpdated() {
    if (bc && currentCode) {
      try { bc.postMessage({ type: 'room-updated', code: currentCode }); } catch {}
    }
    // Also poke storage for listeners in other tabs (BroadcastChannel covers most cases).
    try {
      localStorage.setItem(`classshare_ai_room_ping_${currentCode}`, String(Date.now()));
    } catch {}
  }

  function handleRoomUpdatedFromElsewhere() {
    if (!currentCode) return;
    const latest = loadRoom(currentCode);
    if (!latest) return;
    room = latest;

    // If we are waiting for admission, check status.
    if (waitingForCode === currentCode && !waitingView.classList.contains('hidden')) {
      if (isApproved(room)) {
        showWaiting(currentCode, 'approved', 'Approved! Entering...');
        setTimeout(() => {
          const r2 = loadRoom(currentCode);
          if (r2 && isApproved(r2)) enterRoom(currentCode);
        }, 500);
        return;
      }
      const req = myJoinRequest(room);
      if (req && req.status === 'denied') {
        showWaiting(currentCode, 'denied', 'The host denied your request.');
        return;
      }
      // pending or missing request
      if (!isApproved(room)) {
        if (!req) {
          // request was lost; re-request quietly
          requestJoin(currentCode);
          return;
        }
        showWaiting(currentCode, 'pending', 'Request pending...');
        return;
      }
    }

    // If we're in room view
    if (!roomView.classList.contains('hidden')) {
      // If host somehow lost approval (unlikely), kick out
      if (!isApproved(room)) {
        waitingForCode = currentCode;
        requestJoin(currentCode);
        return;
      }
      renderRoomMeta();
      renderAdmissionRequests();
      renderFeed();
      renderAiChat();
      syncTttScoreLabels();
    }
  }

  function persistRoom() {
    if (!currentCode || !room) return;
    saveRoom(currentCode, room);
    renderRoomMeta();
    notifyRoomUpdated();
  }

  // -------------------- Admission (host) --------------------
  function renderAdmissionRequests() {
    if (!room || !isHost(room)) {
      admissionCard.classList.add('hidden');
      admissionList.innerHTML = '';
      admissionCount.textContent = '0';
      return;
    }
    const pending = (room.joinRequests || []).filter(r => r.status === 'pending');
    admissionCount.textContent = String(pending.length);
    if (pending.length === 0) {
      admissionCard.classList.add('hidden');
      admissionList.innerHTML = '';
      return;
    }
    admissionCard.classList.remove('hidden');
    admissionList.innerHTML = '';
    pending.sort((a,b) => new Date(a.requestedAt) - new Date(b.requestedAt));
    for (const req of pending) {
      const item = document.createElement('div');
      item.className = 'admission-item';
      item.innerHTML = `
        <div class="admission-user">
          <span class="avatar" style="--av:${escapeHTML(req.color || hashColor(req.name || 'U'))}">${escapeHTML(initials(req.name || 'Guest'))}</span>
          <div class="admission-user-meta">
            <div class="admission-name">${escapeHTML(req.name || 'Guest')}</div>
            <div class="admission-time">Wants to join • ${escapeHTML(timeAgo(req.requestedAt))}</div>
          </div>
        </div>
        <div class="admission-actions">
          <button class="btn btn-sm btn-deny" data-admit-action="deny" data-req-id="${escapeHTML(req.id)}">Deny</button>
          <button class="btn btn-sm btn-approve" data-admit-action="approve" data-req-id="${escapeHTML(req.id)}">Admit</button>
        </div>
      `;
      item.querySelector('[data-admit-action="approve"]').addEventListener('click', () => approveRequest(req.id));
      item.querySelector('[data-admit-action="deny"]').addEventListener('click', () => denyRequest(req.id));
      admissionList.appendChild(item);
    }
  }

  function approveRequest(reqId) {
    if (!room || !isHost(room)) return;
    const req = (room.joinRequests || []).find(r => r.id === reqId);
    if (!req) return;
    req.status = 'approved';
    req.respondedAt = nowISO();
    room.approvedClientIds = Array.from(new Set([...(room.approvedClientIds || []), req.clientId]));
    // Add a small system note
    room.posts.push({
      id: uid(),
      type: 'note',
      author: 'ClassShare',
      avatarColor: '#6d5ef6',
      text: `${req.name || 'A guest'} joined the room.`,
      createdAt: nowISO(),
      likes: 0,
      likedByMe: false,
      system: true,
      attachments: [],
    });
    persistRoom();
    renderAdmissionRequests();
    renderFeed();
    toast(`${req.name || 'Guest'} admitted`);
  }

  function denyRequest(reqId) {
    if (!room || !isHost(room)) return;
    const req = (room.joinRequests || []).find(r => r.id === reqId);
    if (!req) return;
    req.status = 'denied';
    req.respondedAt = nowISO();
    persistRoom();
    renderAdmissionRequests();
    toast(`${req.name || 'Guest'} denied`);
  }
  // -------------------- Composer (modes + files) --------------------
  function setComposeMode(mode) {
    composeMode = mode;
    qsa('.mode-btn[data-compose-mode]').forEach(btn => {
      const active = btn.dataset.composeMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    ['text','code','image','file','folder'].forEach(m => {
      const pane = $(`compose-${m}`);
      if (pane) pane.classList.toggle('hidden', m !== mode);
    });
    const tips = {
      text: 'Tip: Chat with friends here. Use <strong>@ai</strong> to ask the AI.',
      code: 'Tip: Share code snippets. Use <strong>@ai</strong> in text to ask for help debugging.',
      image: 'Tip: Share screenshots or photos. Small images work best in this local demo.',
      file: 'Tip: Share files with the room. In this demo, files are stored locally in your browser.',
      folder: 'Tip: Share a folder (file list). Best in Chrome/Edge. Stored locally in this demo.'
    };
    composerTipText.innerHTML = tips[mode] || tips.text;
    postBtnText.textContent = mode === 'text' ? 'Send' : 'Share';
  }

  function clearPendingFiles(kind) {
    if (kind === 'image') { pendingImageFiles = []; renderPendingImages(); imageInput.value = ''; }
    if (kind === 'file') { pendingFiles = []; renderPendingFiles(); fileInput.value = ''; }
    if (kind === 'folder') { pendingFolderFiles = []; renderPendingFolder(); folderInput.value = ''; }
  }

  function renderPendingImages() {
    imagePreviewList.innerHTML = '';
    pendingImageFiles.forEach(item => {
      const row = document.createElement('div');
      row.className = 'file-preview-item';
      row.innerHTML = `
        <div class="file-preview-left">
          <img class="file-preview-thumb" src="${item.dataUrl}" alt="">
          <div class="file-preview-meta">
            <div class="file-preview-name">${escapeHTML(item.name)}</div>
            <div class="file-preview-size">${escapeHTML(bytesToSize(item.size))}</div>
          </div>
        </div>
        <button type="button" class="file-remove-btn" aria-label="Remove image" title="Remove">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      `;
      row.querySelector('.file-remove-btn').addEventListener('click', () => {
        pendingImageFiles = pendingImageFiles.filter(x => x.id !== item.id);
        renderPendingImages();
      });
      imagePreviewList.appendChild(row);
    });
  }

  function renderPendingFiles() {
    filePreviewList.innerHTML = '';
    pendingFiles.forEach(item => {
      const row = document.createElement('div');
      row.className = 'file-preview-item';
      row.innerHTML = `
        <div class="file-preview-left">
          <div class="file-preview-icon"><span style="font-size:10px;font-weight:700;">${escapeHTML(fileIconLabel(item.name))}</span></div>
          <div class="file-preview-meta">
            <div class="file-preview-name">${escapeHTML(item.name)}</div>
            <div class="file-preview-size">${escapeHTML(bytesToSize(item.size))}</div>
          </div>
        </div>
        <button type="button" class="file-remove-btn" aria-label="Remove file" title="Remove">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      `;
      row.querySelector('.file-remove-btn').addEventListener('click', () => {
        pendingFiles = pendingFiles.filter(x => x.id !== item.id);
        renderPendingFiles();
      });
      filePreviewList.appendChild(row);
    });
  }

  function renderPendingFolder() {
    folderPreviewList.innerHTML = '';
    if (!pendingFolderFiles.length) return;
    const totalSize = pendingFolderFiles.reduce((s, f) => s + (f.size || 0), 0);
    const folderName = getFolderNameFromFiles(pendingFolderFiles);
    const summary = document.createElement('div');
    summary.className = 'file-preview-item';
    summary.innerHTML = `
      <div class="file-preview-left">
        <div class="file-preview-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div class="file-preview-meta">
          <div class="file-preview-name">${escapeHTML(folderName)}</div>
          <div class="file-preview-size">${pendingFolderFiles.length} file${pendingFolderFiles.length === 1 ? '' : 's'} • ${escapeHTML(bytesToSize(totalSize))}</div>
        </div>
      </div>
      <button type="button" class="file-remove-btn" aria-label="Remove folder" title="Remove">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    `;
    summary.querySelector('.file-remove-btn').addEventListener('click', () => {
      pendingFolderFiles = [];
      renderPendingFolder();
      folderInput.value = '';
    });
    folderPreviewList.appendChild(summary);

    // show a few files
    pendingFolderFiles.slice(0, 6).forEach(f => {
      const row = document.createElement('div');
      row.className = 'file-preview-item';
      row.innerHTML = `
        <div class="file-preview-left">
          <div class="file-preview-meta">
            <div class="file-preview-name">${escapeHTML(f.relativePath || f.name)}</div>
            <div class="file-preview-size">${escapeHTML(bytesToSize(f.size))}</div>
          </div>
        </div>
      `;
      folderPreviewList.appendChild(row);
    });
    if (pendingFolderFiles.length > 6) {
      const more = document.createElement('div');
      more.className = 'file-preview-size';
      more.style.padding = '4px 4px 0';
      more.textContent = `+ ${pendingFolderFiles.length - 6} more files`;
      folderPreviewList.appendChild(more);
    }
  }

  function getFolderNameFromFiles(files) {
    if (!files.length) return 'Folder';
    const first = files[0].relativePath || files[0].webkitRelativePath || files[0].name;
    const parts = String(first).split(/[\\/]/).filter(Boolean);
    return parts.length > 1 ? parts[0] : 'Selected folder';
  }

  async function handleImageSelection(fileList) {
    const files = Array.from(fileList || []).filter(f => f && f.type.startsWith('image/'));
    if (!files.length) return;
    const maxBytes = 1.5 * 1024 * 1024; // per image for localStorage demo
    for (const file of files.slice(0, 6)) {
      if (file.size > maxBytes) {
        toast(`"${file.name}" is too large for this demo (max 1.5 MB).`);
        continue;
      }
      try {
        const dataUrl = await readFileAsDataURL(file);
        pendingImageFiles.push({ id: uid(), name: file.name, size: file.size, type: file.type, dataUrl });
      } catch {
        toast(`Could not read ${file.name}`);
      }
    }
    renderPendingImages();
  }

  async function handleFileSelection(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const maxBytes = 1.5 * 1024 * 1024;
    for (const file of files.slice(0, 6)) {
      let dataUrl = '';
      let tooBig = file.size > maxBytes;
      if (!tooBig) {
        try { dataUrl = await readFileAsDataURL(file); }
        catch { dataUrl = ''; }
      } else {
        toast(`"${file.name}" is large; sharing name/size only in this demo.`);
      }
      pendingFiles.push({ id: uid(), name: file.name, size: file.size, type: file.type || 'application/octet-stream', dataUrl, tooBig });
    }
    renderPendingFiles();
  }

  async function handleFolderSelection(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const maxBytes = 1.5 * 1024 * 1024;
    pendingFolderFiles = [];
    const limited = files.slice(0, 40); // keep demo manageable
    if (files.length > limited.length) toast(`Folder has many files; sharing first ${limited.length} in this demo.`);
    for (const file of limited) {
      let dataUrl = '';
      if (file.size <= maxBytes) {
        try { dataUrl = await readFileAsDataURL(file); } catch { dataUrl = ''; }
      }
      pendingFolderFiles.push({
        id: uid(),
        name: file.name,
        relativePath: file.webkitRelativePath || file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        dataUrl,
      });
    }
    renderPendingFolder();
  }
  // -------------------- Feed --------------------
  function postTypeLabel(type) {
    switch (type) {
      case 'code': return 'Code';
      case 'question': return 'Question';
      case 'ai': return 'AI';
      case 'game': return 'Game';
      case 'message': return 'Message';
      case 'image': return 'Image';
      case 'file': return 'File';
      case 'folder': return 'Folder';
      default: return 'Note';
    }
  }

  function renderFeed() {
    if (!room) return;
    const posts = Array.isArray(room.posts) ? room.posts.slice() : [];
    posts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    feedList.innerHTML = '';
    feedCount.textContent = String(posts.length);

    if (posts.length === 0) {
      feedEmpty.classList.remove('hidden');
      return;
    }
    feedEmpty.classList.add('hidden');

    for (const post of posts) {
      feedList.appendChild(renderPost(post));
    }
  }

  function attachmentImagesHTML(post) {
    const images = (post.attachments || []).filter(a => a.kind === 'image' && a.dataUrl);
    if (!images.length) return '';
    const gridClass = images.length === 1 ? 'post-image-grid single' : 'post-image-grid';
    return `<div class="post-attachments"><div class="${gridClass}">` + images.map(img => `
      <figure class="post-image-card">
        <img class="post-image" src="${img.dataUrl}" alt="${escapeHTML(img.name || 'Shared image')}" loading="lazy" />
      </figure>
    `).join('') + `</div></div>`;
  }

  function attachmentFilesHTML(post) {
    const files = (post.attachments || []).filter(a => a.kind === 'file');
    if (!files.length) return '';
    return `<div class="post-attachments">` + files.map(f => {
      const hasData = !!f.dataUrl;
      const sub = `${escapeHTML(f.type || 'file')}${f.size ? ' • ' + escapeHTML(bytesToSize(f.size)) : ''}${!hasData ? ' • preview only (too large for local demo)' : ''}`;
      const safeName = escapeHTML(f.name || 'file');
      const dataAttr = hasData ? `data-download-id="${escapeHTML(post.id)}" data-file-id="${escapeHTML(f.id)}"` : '';
      return `
        <div class="file-card">
          <div class="file-card-left">
            <div class="file-card-icon"><span style="font-size:10px;font-weight:700;">${escapeHTML(fileIconLabel(f.name))}</span></div>
            <div class="file-card-meta">
              <div class="file-card-name">${safeName}</div>
              <div class="file-card-sub">${sub}</div>
            </div>
          </div>
          <div class="file-card-actions">
            <button type="button" class="file-download-btn ${hasData ? '' : 'disabled'}" ${dataAttr} ${hasData ? '' : 'disabled'}>Download</button>
          </div>
        </div>`;
    }).join('') + `</div>`;
  }

  function attachmentFolderHTML(post) {
    const folder = (post.attachments || []).find(a => a.kind === 'folder');
    if (!folder) return '';
    const files = Array.isArray(folder.files) ? folder.files : [];
    const totalSize = files.reduce((s, f) => s + (Number(f.size) || 0), 0);
    const rows = files.slice(0, 8).map(f => `
      <div class="folder-file-row">
        <span class="folder-file-name">${escapeHTML(f.relativePath || f.name || 'file')}</span>
        <span class="folder-file-size">${escapeHTML(bytesToSize(f.size || 0))}</span>
      </div>
    `).join('');
    const more = files.length > 8 ? `<div class="folder-file-row"><span class="folder-file-name">+ ${files.length - 8} more files</span><span></span></div>` : '';
    return `
      <div class="post-attachments">
        <div class="file-card" style="align-items:flex-start;flex-direction:column;">
          <div class="file-card-left" style="width:100%;">
            <div class="file-card-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div class="file-card-meta">
              <div class="file-card-name">${escapeHTML(folder.name || 'Folder')}</div>
              <div class="file-card-sub">${files.length} file${files.length === 1 ? '' : 's'} • ${escapeHTML(bytesToSize(totalSize))}</div>
            </div>
          </div>
          ${files.length ? `<div class="folder-files">${rows}${more}</div>` : ''}
        </div>
      </div>`;
  }

  function renderPost(post) {
    const el = document.createElement('article');
    el.className = 'post' + (post.type === 'ai' ? ' ai-post' : '');
    el.dataset.id = post.id;

    const avatarColor = post.avatarColor || hashColor(post.author || 'U');
    const name = escapeHTML(post.author || 'Unknown');
    const time = escapeHTML(timeAgo(post.createdAt));
    const exact = escapeHTML(formatTime(post.createdAt));
    const type = post.type || 'note';
    const badge = postTypeLabel(type);
    const likeCount = Number(post.likes || 0);
    const liked = !!post.likedByMe;
    const isAi = type === 'ai' || post.author === 'Class AI';
    const isSystem = !!post.system;

    let bodyHTML = '';
    if (type === 'code') {
      const lang = post.meta && post.meta.language ? `<div class="post-time" style="margin-bottom:8px;">${escapeHTML(post.meta.language)}</div>` : '';
      bodyHTML = `${lang}<pre class="post-code"><code>${escapeHTML(post.text || '')}</code></pre>`;
    } else if (type === 'image') {
      if (post.text) bodyHTML += `<div class="post-body">${escapeHTML(post.text)}</div>`;
      bodyHTML += attachmentImagesHTML(post);
    } else if (type === 'file') {
      if (post.text) bodyHTML += `<div class="post-body">${escapeHTML(post.text)}</div>`;
      bodyHTML += attachmentFilesHTML(post);
    } else if (type === 'folder') {
      if (post.text) bodyHTML += `<div class="post-body">${escapeHTML(post.text)}</div>`;
      bodyHTML += attachmentFolderHTML(post);
    } else {
      let text = escapeHTML(post.text || '');
      text = text.replace(/(^|[\s])(@ai)\b/gi, '$1<strong>$2</strong>');
      bodyHTML = `<div class="post-body">${text}</div>`;
    }

    el.innerHTML = `
      <div class="post-header">
        <div class="post-author">
          <span class="avatar" style="--av:${escapeHTML(avatarColor)}">${escapeHTML(initials(post.author || 'U'))}</span>
          <div class="post-meta">
            <div class="post-name-row">
              <span class="post-name">${name}</span>
              <span class="post-badge ${escapeHTML(type)}">${escapeHTML(badge)}</span>
            </div>
            <span class="post-time" title="${exact}">${time}</span>
          </div>
        </div>
      </div>
      ${bodyHTML}
      <div class="post-actions">
        <button class="post-action-btn like-btn ${liked ? 'liked' : ''}" data-action="like" aria-label="Like post">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" aria-hidden="true"><path d="M7 10v11H3V10h4zm4 11h7a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-5.28l.72-3.45.02-.22a1 1 0 0 0-.29-.7L10 4 5.59 8.41A2 2 0 0 0 5 9.83V19a2 2 0 0 0 2 2h4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
          <span>${likeCount > 0 ? likeCount : 'Like'}</span>
        </button>
        <button class="post-action-btn" data-action="copy" aria-label="Copy post">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="1.8"/></svg>
          <span>Copy</span>
        </button>
        ${(!isSystem && !isAi) ? `
        <button class="post-action-btn post-delete-btn" data-action="delete" aria-label="Delete post">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M7 6l1 14h8l1-14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span>Delete</span>
        </button>` : ''}
      </div>
    `;

    // Wire actions
    el.querySelector('[data-action="like"]').addEventListener('click', () => toggleLike(post.id));
    el.querySelector('[data-action="copy"]').addEventListener('click', () => copyPost(post.id));
    const del = el.querySelector('[data-action="delete"]');
    if (del) del.addEventListener('click', () => deletePost(post.id));

    // Download handlers
    qsa('[data-download-id]', el).forEach(btn => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-download-id');
        const fid = btn.getAttribute('data-file-id');
        downloadAttachment(pid, fid);
      });
    });

    return el;
  }

  function downloadAttachment(postId, fileId) {
    if (!room) return;
    const post = room.posts.find(p => p.id === postId);
    if (!post) return;
    const file = (post.attachments || []).find(a => a.id === fileId);
    if (!file || !file.dataUrl) { toast('File data not available in this demo.'); return; }
    downloadDataUrl(file.dataUrl, file.name || 'download');
  }

  function addPost({ type, text, author, avatarColor, system = false, attachments = [], meta = null }) {
    if (!room) return null;
    const clean = String(text || '').trim();
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    if (!clean && !hasAttachments) return null;
    const post = {
      id: uid(),
      type: type || 'note',
      author: author || settings.name || 'You',
      avatarColor: avatarColor || hashColor(author || settings.name || 'You'),
      text: clean,
      createdAt: nowISO(),
      likes: 0,
      likedByMe: false,
      system: !!system,
      attachments: hasAttachments ? attachments : [],
      meta: meta || undefined,
    };
    room.posts.push(post);
    persistRoom();
    renderFeed();
    return post;
  }

  function toggleLike(postId) {
    if (!room) return;
    const post = room.posts.find(p => p.id === postId);
    if (!post) return;
    post.likedByMe = !post.likedByMe;
    post.likes = Math.max(0, Number(post.likes || 0) + (post.likedByMe ? 1 : -1));
    persistRoom();
    renderFeed();
  }

  async function copyPost(postId) {
    if (!room) return;
    const post = room.posts.find(p => p.id === postId);
    if (!post) return;
    const text = post.text || (post.attachments || []).map(a => a.name || a.relativePath || '').join('\n');
    await copyText(text);
  }

  function deletePost(postId) {
    if (!room) return;
    const idx = room.posts.findIndex(p => p.id === postId);
    if (idx === -1) return;
    room.posts.splice(idx, 1);
    persistRoom();
    renderFeed();
  }
  async function handlePostSubmit() {
    if (!room) return;
    if (!isApproved(room)) { toast('You need host approval to post.'); return; }

    if (composeMode === 'text') {
      const text = postInput.value.trim();
      if (!text) { postInput.focus(); return; }
      const post = addPost({ type: 'message', text, author: settings.name || 'You', avatarColor: hashColor(settings.name || 'You') });
      postInput.value = '';
      if (post && /(^|\s)@ai\b/i.test(text)) {
        const question = text.replace(/(^|\s)@ai\b/gi, ' ').trim() || text;
        await askAI(question, { postToFeed: true, source: 'feed' });
        setActiveTab('feed');
      }
      return;
    }

    if (composeMode === 'code') {
      const code = codeInput.value.replace(/\s+$/,'');
      if (!code.trim()) { codeInput.focus(); return; }
      const lang = codeLangInput.value.trim().slice(0, 24);
      addPost({
        type: 'code',
        text: code,
        author: settings.name || 'You',
        avatarColor: hashColor(settings.name || 'You'),
        meta: lang ? { language: lang } : null,
      });
      codeInput.value = '';
      // keep language for convenience
      setActiveTab('feed');
      return;
    }

    if (composeMode === 'image') {
      if (!pendingImageFiles.length) { toast('Choose at least one image.'); return; }
      const caption = imageCaptionInput.value.trim();
      const attachments = pendingImageFiles.map(img => ({
        id: uid(),
        kind: 'image',
        name: img.name,
        size: img.size,
        type: img.type,
        dataUrl: img.dataUrl,
      }));
      addPost({
        type: 'image',
        text: caption,
        author: settings.name || 'You',
        avatarColor: hashColor(settings.name || 'You'),
        attachments,
      });
      pendingImageFiles = [];
      imageInput.value = '';
      imageCaptionInput.value = '';
      renderPendingImages();
      setActiveTab('feed');
      return;
    }

    if (composeMode === 'file') {
      if (!pendingFiles.length) { toast('Choose at least one file.'); return; }
      const caption = fileCaptionInput.value.trim();
      const attachments = pendingFiles.map(f => ({
        id: uid(),
        kind: 'file',
        name: f.name,
        size: f.size,
        type: f.type,
        dataUrl: f.dataUrl || '',
      }));
      addPost({
        type: 'file',
        text: caption,
        author: settings.name || 'You',
        avatarColor: hashColor(settings.name || 'You'),
        attachments,
      });
      pendingFiles = [];
      fileInput.value = '';
      fileCaptionInput.value = '';
      renderPendingFiles();
      setActiveTab('feed');
      return;
    }

    if (composeMode === 'folder') {
      if (!pendingFolderFiles.length) { toast('Choose a folder first.'); return; }
      const caption = folderCaptionInput.value.trim();
      const folderName = getFolderNameFromFiles(pendingFolderFiles);
      const attachments = [{
        id: uid(),
        kind: 'folder',
        name: folderName,
        files: pendingFolderFiles.map(f => ({
          id: f.id,
          name: f.name,
          relativePath: f.relativePath,
          size: f.size,
          type: f.type,
          dataUrl: f.dataUrl || '',
        })),
      }];
      addPost({
        type: 'folder',
        text: caption,
        author: settings.name || 'You',
        avatarColor: hashColor(settings.name || 'You'),
        attachments,
      });
      pendingFolderFiles = [];
      folderInput.value = '';
      folderCaptionInput.value = '';
      renderPendingFolder();
      setActiveTab('feed');
    }
  }
  // -------------------- AI --------------------
  function renderAiChat() {
    if (!room) return;
    aiChat.innerHTML = '';
    const msgs = Array.isArray(room.aiMessages) ? room.aiMessages : [];
    for (const m of msgs) aiChat.appendChild(renderAiMessage(m));
    scrollToBottom(aiChat);
  }

  function renderAiMessage(m) {
    const row = document.createElement('div');
    row.className = `ai-msg ${m.role === 'user' ? 'user' : 'assistant'}`;
    const avatar = document.createElement('div');
    avatar.className = 'ai-msg-avatar';
    avatar.textContent = m.role === 'user' ? initials(settings.name || 'You') : 'AI';
    if (m.role === 'user') avatar.style.background = hashColor(settings.name || 'You');
    const bubble = document.createElement('div');
    bubble.className = 'ai-msg-bubble';
    const label = m.role === 'user' ? (settings.name || 'You') : 'Class AI';
    bubble.innerHTML = `<span class="ai-label">${escapeHTML(label)}</span><div class="ai-text"></div>`;
    bubble.querySelector('.ai-text').textContent = m.text || '';
    row.appendChild(avatar);
    row.appendChild(bubble);
    return row;
  }

  function addAiMessage(role, text) {
    if (!room) return;
    const msg = { id: uid(), role, text: String(text || ''), createdAt: nowISO() };
    room.aiMessages.push(msg);
    if (room.aiMessages.length > 60) room.aiMessages = room.aiMessages.slice(-60);
    persistRoom();
    renderAiChat();
    return msg;
  }

  function showAiTyping(show) {
    let el = $('aiTypingRow');
    if (show) {
      if (el) return;
      el = document.createElement('div');
      el.className = 'ai-msg assistant';
      el.id = 'aiTypingRow';
      el.innerHTML = `
        <div class="ai-msg-avatar">AI</div>
        <div class="ai-msg-bubble"><span class="ai-label">Class AI</span><div class="ai-typing"><span></span><span></span><span></span></div></div>
      `;
      aiChat.appendChild(el);
      scrollToBottom(aiChat);
    } else if (el) {
      el.remove();
    }
  }

  function buildRoomContext() {
    if (!room) return '';
    const recent = room.posts.slice(-6).reverse().map(p => `- ${p.author}: ${String(p.text || p.type).slice(0, 160)}`).join('\n');
    return `Room code: ${room.code}\nRecent room messages:\n${recent || '- (none)'}`;
  }

  async function askAI(question, opts = {}) {
    const q = String(question || '').trim();
    if (!q || !room || aiBusy) return;
    aiBusy = true;
    askAiBtn.disabled = true;
    addAiMessage('user', q);
    showAiTyping(true);
    try {
      const answer = await getAIAnswer(q);
      showAiTyping(false);
      addAiMessage('assistant', answer);
      if (opts.postToFeed) {
        addPost({ type: 'ai', author: 'Class AI', avatarColor: '#ec7b5c', text: `Q: ${q}\n\n${answer}` });
      }
    } catch (err) {
      showAiTyping(false);
      const msg = 'Sorry, I could not get an AI answer right now. ' + (err && err.message ? err.message : 'Try again.');
      addAiMessage('assistant', msg);
      if (opts.postToFeed) {
        addPost({ type: 'ai', author: 'Class AI', avatarColor: '#ec7b5c', text: `Q: ${q}\n\n${msg}` });
      }
    } finally {
      aiBusy = false;
      askAiBtn.disabled = false;
    }
  }

  async function getAIAnswer(question) {
    const key = (settings.aiApiKey || '').trim();
    if (key) return await getLiveAIAnswer(question, key);
    await new Promise(r => setTimeout(r, 500 + Math.random() * 500));
    return getDemoAIAnswer(question);
  }

  async function getLiveAIAnswer(question, key) {
    const endpoint = (settings.aiEndpoint || '').trim() || 'https://api.openai.com/v1/chat/completions';
    const model = (settings.aiModel || '').trim() || 'gpt-4o-mini';
    const context = buildRoomContext();
    const body = {
      model,
      messages: [
        { role: 'system', content: 'You are a helpful, friendly classroom assistant inside a class chat room. Give clear, accurate, concise answers. When helpful, use short steps or bullet points. If the user shares code, help debug it. If asked to make a quiz, provide clear Q&A.' },
        { role: 'user', content: `Context:\n${context}\n\nUser question:\n${question}` }
      ],
      temperature: 0.4,
    };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = j.error && j.error.message ? j.error.message : ''; } catch {}
      throw new Error(detail || `AI request failed (${res.status}). Check your API key/endpoint in Settings.`);
    }
    const data = await res.json();
    const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text || !String(text).trim()) throw new Error('Empty response from AI.');
    return String(text).trim();
  }

  function getDemoAIAnswer(question) {
    const q = String(question || '').trim();
    const lower = q.toLowerCase();
    if (/\b(quiz|mcq|multiple choice|test me|practice questions)\b/.test(lower)) return makeDemoQuiz(q);
    if (/\b(debug|error|bug|fix|exception|traceback)\b/.test(lower) || (/[{};=<>]/.test(q) && q.length > 40)) return demoDebugAnswer(q);
    if (/\b(summarize|summary|short notes|key points)\b/.test(lower)) return demoSummaryAnswer(q);
    if (/\b(explain|what is|what are|define|meaning of|how does|how do)\b/.test(lower)) return demoExplainAnswer(q);
    const mathAns = trySimpleMath(q);
    if (mathAns !== null) return `Answer: ${mathAns}\n\nHow: I evaluated the expression you gave me. If you want, paste the full problem and I can explain the steps.`;
    return demoGeneralAnswer(q);
  }
  function extractTopic(question) {
    let t = String(question || '').trim();
    t = t.replace(/^(please\s+)?(can you\s+)?(help me\s+)?/i, '');
    t = t.replace(/^(explain|what is|what are|define|meaning of|summarize|summary of|give me|make|create)\s+/i, '');
    t = t.replace(/^(a|an|the)\s+/i, '');
    t = t.replace(/[?!.]+$/g, '').trim();
    if (t.length > 80) t = t.slice(0, 80).trim() + '...';
    return t || 'this topic';
  }
  function demoExplainAnswer(q) {
    const topic = extractTopic(q);
    return `Here’s a simple explanation of ${topic}:\n\n1. What it is: ${topic} is a concept/idea used to describe or solve a specific kind of problem in its subject.\n2. Why it matters: It helps you understand how things work and makes solving related problems easier.\n3. How to learn it: start with the definition, look at one small example, then practice one question on your own.\n\nExample (general): “If I understand ${topic}, I can identify it in a problem and apply the right steps.”\n\nIf you paste your class note or the exact question, I can explain ${topic} in your lesson’s context. (Demo mode tip: add an API key in Settings for subject-specific answers.)`;
  }
  function demoSummaryAnswer(q) {
    const text = q.replace(/^(please\s+)?(summarize|summary|short notes|key points)[:\s]*/i, '').trim();
    if (text.length < 40) return "Paste the notes you want summarized, and I’ll turn them into short key points.\n\nFormat I’ll use:\n- Main idea\n- Key points (3–5)\n- One quick takeaway";
    const sentences = text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter(s => s.length > 20);
    const picks = sentences.slice(0, 4);
    if (picks.length === 0) return "Here’s a quick summary structure you can use:\n- Main idea: ...\n- Key point 1: ...\n- Key point 2: ...\n- Key point 3: ...";
    return "Key points (demo summary):\n\n" + picks.map((s, i) => `${i + 1}. ${s.trim()}`).join('\n') + "\n\nIf you want, I can also turn this into flashcards or a quiz.";
  }
  function demoDebugAnswer(q) {
    return "I can help debug this. Here’s a quick checklist (demo mode):\n\n1. Read the exact error message (it usually names the line and problem).\n2. Check common issues: typos, missing brackets/quotes, wrong variable name, off-by-one, or wrong type.\n3. Print/log values just before the failing line to see what’s unexpected.\n4. Test the smallest input that reproduces the bug.\n\nIf you share the code, the error/output you got, and what you expected, I can point to the likely cause. Add an API key in Settings for a precise, code-specific fix.";
  }
  function makeDemoQuiz(q) {
    const topic = extractTopic(q.replace(/\b(give me|make|create|a|an|quiz|mcq|multiple choice|test me|practice questions|about|on)\b/gi, ' '));
    return `Quick practice quiz on ${topic} (demo):\n\n1) What is the main purpose of ${topic}?\nA. To make problems harder\nB. To help understand/solve a related problem\nC. To replace all other concepts\nAnswer: B\n\n2) Which is the best first step when learning ${topic}?\nA. Memorize without examples\nB. Understand the definition and see a small example\nC. Skip practice\nAnswer: B\n\n3) True/False: Practicing a small example helps you understand ${topic} better.\nAnswer: True\n\nWant harder questions? Add an API key in Settings for a topic-specific quiz.`;
  }
  function trySimpleMath(q) {
    const m = q.match(/^[\s]*([0-9+\-*/().%^ ]{2,})[\s=?]*$/);
    if (!m) return null;
    const expr = m[1].replace(/\^/g, '**');
    if (!/^[0-9+\-*/().%*\s]+$/.test(expr)) return null;
    try {
      const val = Function(`"use strict"; return (${expr});`)();
      if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val * 1e10) / 1e10;
      return null;
    } catch { return null; }
  }
  function demoGeneralAnswer(q) {
    const topic = extractTopic(q);
    return `I got your question about “${topic}”.\n\nHere’s a helpful way to approach it:\n- Clarify the goal: what do you need to find or do?\n- Note what you already know (facts, formulas, rules, or code behavior).\n- Work step by step and check the result.\n\nIf you share a bit more detail (the exact problem, code, or notes), I can give a more specific answer.\n\nNote: You’re in demo AI mode. Add an API key in Settings for full, live AI responses.`;
  }
  // -------------------- Tabs --------------------
  function setActiveTab(tab) {
    activeTab = tab;
    qsa('.tab[data-tab]').forEach(btn => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    qsa('.panel').forEach(p => p.classList.add('hidden'));
    const panel = $(`panel-${tab}`);
    if (panel) panel.classList.remove('hidden');
  }

  // -------------------- Settings modal --------------------
  function openSettings() {
    displayNameInput.value = settings.name || 'You';
    aiApiKeyInput.value = settings.aiApiKey || '';
    aiEndpointInput.value = settings.aiEndpoint || '';
    aiModelInput.value = settings.aiModel || '';
    settingsModal.classList.remove('hidden');
    displayNameInput.focus();
  }
  function closeSettings() { settingsModal.classList.add('hidden'); }
  function saveSettingsFromModal() {
    const name = displayNameInput.value.trim().slice(0, 24) || 'You';
    settings = { ...settings, name, aiApiKey: aiApiKeyInput.value.trim(), aiEndpoint: aiEndpointInput.value.trim(), aiModel: aiModelInput.value.trim() };
    saveSettings(settings);
    renderUser();
    renderAiMode();
    // if waiting, update request name in room
    if (waitingForCode) {
      const r = loadRoom(waitingForCode);
      if (r) {
        const req = (r.joinRequests || []).find(x => x.clientId === settings.clientId);
        if (req) { req.name = name; req.color = hashColor(name); saveRoom(waitingForCode, r); notifyRoomUpdated(); }
      }
      waitingNameDisplay.textContent = name;
    }
    closeSettings();
    toast('Settings saved');
  }
  function resetSettingsFromModal() {
    aiApiKeyInput.value = '';
    aiEndpointInput.value = '';
    aiModelInput.value = '';
    toast('AI settings cleared (name kept)');
  }

  // -------------------- Games: Tic Tac Toe --------------------
  const ttt = { board: Array(9).fill(null), turn: 'X', over: false, score: { x: 0, o: 0, d: 0 } };
  const TTT_WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

  function syncTttScoreLabels() {
    if (room && room.tttScore) ttt.score = { ...room.tttScore };
    $('tttScoreX').textContent = String(ttt.score.x);
    $('tttScoreO').textContent = String(ttt.score.o);
    $('tttScoreD').textContent = String(ttt.score.d);
  }
  function renderTtt() {
    const cells = qsa('.ttt-cell', $('tttBoard'));
    cells.forEach((cell, i) => {
      const v = ttt.board[i];
      cell.textContent = v || '';
      cell.classList.toggle('filled', !!v);
      cell.classList.toggle('x', v === 'X');
      cell.classList.toggle('o', v === 'O');
      cell.disabled = !!v || ttt.over;
      cell.setAttribute('aria-label', `Cell ${i + 1}${v ? ', ' + v : ', empty'}`);
    });
  }
  function setTttStatus(html) { $('tttStatus').innerHTML = html; }
  function checkTttWinner() {
    for (const line of TTT_WINS) {
      const [a,b,c] = line;
      if (ttt.board[a] && ttt.board[a] === ttt.board[b] && ttt.board[a] === ttt.board[c]) return { winner: ttt.board[a], line };
    }
    if (ttt.board.every(Boolean)) return { winner: 'draw', line: null };
    return null;
  }
  function handleTttCellClick(index) {
    if (ttt.over || ttt.board[index]) return;
    ttt.board[index] = ttt.turn;
    const result = checkTttWinner();
    renderTtt();
    if (result) {
      ttt.over = true;
      if (result.winner === 'draw') {
        ttt.score.d += 1;
        setTttStatus('<span class="draw">It\'s a draw!</span> Good game.');
      } else {
        if (result.winner === 'X') ttt.score.x += 1; else ttt.score.o += 1;
        setTttStatus(`<span class="win">Player ${result.winner} wins!</span> 🎉`);
        if (result.line) { const cells = qsa('.ttt-cell', $('tttBoard')); result.line.forEach(i => cells[i].classList.add('win-cell')); }
        addPost({ type: 'game', author: settings.name || 'You', avatarColor: hashColor(settings.name || 'You'), text: `Tic-Tac-Toe result: Player ${result.winner} won in room ${currentCode}!` });
      }
      if (room) { room.tttScore = { ...ttt.score }; persistRoom(); }
      syncTttScoreLabels();
      qsa('.ttt-cell', $('tttBoard')).forEach(c => c.disabled = true);
      return;
    }
    ttt.turn = ttt.turn === 'X' ? 'O' : 'X';
    setTttStatus(`Player <strong>${ttt.turn}</strong>'s turn`);
  }
  function resetTttRound() {
    ttt.board = Array(9).fill(null); ttt.turn = 'X'; ttt.over = false;
    qsa('.ttt-cell', $('tttBoard')).forEach(c => c.classList.remove('win-cell'));
    setTttStatus('Player <strong>X</strong>\'s turn'); renderTtt();
  }
  function openTtt() { $('tttCard').classList.remove('hidden'); resetTttRound(); $('tttCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function closeTtt() { $('tttCard').classList.add('hidden'); }

  // -------------------- Games: Quiz --------------------
  const QUIZ_QUESTIONS = [
    { q: 'Which HTML tag is used to create a hyperlink?', options: ['<link>', '<a>', '<href>', '<url>'], answer: 1, explanation: '<a> (anchor tag) creates hyperlinks using the href attribute.' },
    { q: 'What does CSS stand for?', options: ['Computer Style Sheets', 'Cascading Style Sheets', 'Creative Style System', 'Colorful Style Sheets'], answer: 1, explanation: 'CSS stands for Cascading Style Sheets.' },
    { q: 'In JavaScript, which keyword declares a block-scoped variable that can be reassigned?', options: ['var', 'let', 'const', 'static'], answer: 1, explanation: 'let declares a block-scoped variable that can be reassigned. const is block-scoped but not reassignable.' },
    { q: 'Which data structure uses FIFO (First In, First Out)?', options: ['Stack', 'Queue', 'Tree', 'Graph'], answer: 1, explanation: 'A queue processes items in First In, First Out order.' },
    { q: 'What is the time complexity of binary search on a sorted array?', options: ['O(n)', 'O(n log n)', 'O(log n)', 'O(1)'], answer: 2, explanation: 'Binary search halves the search space each step, giving O(log n) time.' },
    { q: 'Which HTTP method is typically used to create a new resource?', options: ['GET', 'POST', 'PUT', 'DELETE'], answer: 1, explanation: 'POST is commonly used to create new resources on the server.' },
    { q: 'In Python, which symbol is used for comments?', options: ['//', '/* */', '#', '<!-- -->'], answer: 2, explanation: 'Python uses # for single-line comments.' },
    { q: 'What does RAM stand for?', options: ['Read Access Memory', 'Random Access Memory', 'Run All Memory', 'Rapid Access Module'], answer: 1, explanation: 'RAM stands for Random Access Memory.' }
  ];
  const quiz = { questions: [], index: 0, score: 0, selected: null, answered: false, done: false };
  function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function startQuiz() {
    quiz.questions = shuffle(QUIZ_QUESTIONS).slice(0, 5);
    quiz.index = 0; quiz.score = 0; quiz.selected = null; quiz.answered = false; quiz.done = false;
    $('quizResult').classList.add('hidden'); $('quizBody').classList.remove('hidden'); $('quizFooter').classList.remove('hidden');
    renderQuiz();
  }
  function renderQuiz() {
    const total = quiz.questions.length; const q = quiz.questions[quiz.index]; if (!q) return;
    $('quizProgressText').textContent = `Question ${quiz.index + 1}/${total}`;
    $('quizProgressFill').style.width = `${((quiz.index) / total) * 100}%`;
    $('quizQuestion').textContent = q.q;
    $('quizScore').textContent = String(quiz.score);
    const options = $('quizOptions'); options.innerHTML = '';
    q.options.forEach((opt, i) => { const btn = document.createElement('button'); btn.className = 'quiz-option'; btn.type = 'button'; btn.textContent = opt; btn.addEventListener('click', () => selectQuizOption(i)); options.appendChild(btn); });
    $('quizFeedback').className = 'quiz-feedback hidden'; $('quizFeedback').textContent = '';
    $('quizNextBtn').disabled = true; $('quizNextBtn').textContent = (quiz.index === total - 1) ? 'Finish' : 'Next';
    quiz.selected = null; quiz.answered = false;
  }
  function selectQuizOption(i) {
    if (quiz.answered) return; quiz.answered = true; quiz.selected = i;
    const q = quiz.questions[quiz.index]; const optionEls = qsa('.quiz-option', $('quizOptions'));
    optionEls.forEach((el, idx) => { el.disabled = true; if (idx === q.answer) el.classList.add('correct'); if (idx === i && i !== q.answer) el.classList.add('wrong'); if (idx === i) el.classList.add('selected'); });
    const feedback = $('quizFeedback'); const correct = i === q.answer;
    if (correct) { quiz.score += 1; $('quizScore').textContent = String(quiz.score); feedback.className = 'quiz-feedback correct'; feedback.textContent = 'Correct! ' + q.explanation; }
    else { feedback.className = 'quiz-feedback wrong'; feedback.textContent = `Not quite. ${q.explanation}`; }
    $('quizNextBtn').disabled = false;
  }
  function nextQuiz() {
    if (!quiz.answered) return;
    const total = quiz.questions.length;
    if (quiz.index < total - 1) { quiz.index += 1; renderQuiz(); } else { finishQuiz(); }
  }
  function finishQuiz() {
    quiz.done = true; $('quizBody').classList.add('hidden'); $('quizFooter').classList.add('hidden'); $('quizResult').classList.remove('hidden');
    const total = quiz.questions.length; const score = quiz.score;
    $('quizResultScore').textContent = `${score}/${total}`; $('quizProgressFill').style.width = '100%'; $('quizProgressText').textContent = `Completed`;
    let title = 'Nice work!'; let msg = 'Good effort. Review the topics and try again to improve your score.';
    if (score === total) { title = 'Perfect score!'; msg = 'You got every question right. Great job!'; }
    else if (score >= Math.ceil(total * 0.7)) { title = 'Great job!'; msg = 'You have a solid grasp of these topics. A little review will make it perfect.'; }
    else if (score >= Math.ceil(total * 0.4)) { title = 'Good try!'; msg = 'You’re getting there. Review the explanations and give it another go.'; }
    else { title = 'Keep practicing!'; msg = 'Every attempt helps. Review the basics and try again — you’ll improve quickly.'; }
    $('quizResultTitle').textContent = title; $('quizResultMsg').textContent = msg;
    addPost({ type: 'game', author: settings.name || 'You', avatarColor: hashColor(settings.name || 'You'), text: `Quick Quiz result: ${score}/${total} in room ${currentCode}.` });
  }
  function openQuiz() { $('quizCard').classList.remove('hidden'); startQuiz(); $('quizCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function closeQuiz() { $('quizCard').classList.add('hidden'); }


  // -------------------- Event wiring --------------------
  function bindEvents() {
    createRoomBtn.addEventListener('click', createRoom);
    joinRoomBtn.addEventListener('click', joinRoom);
    joinCodeInput.addEventListener('input', () => {
      joinError.textContent = '';
      const pos = joinCodeInput.selectionStart;
      joinCodeInput.value = normalizeRoomCode(joinCodeInput.value);
      try { joinCodeInput.setSelectionRange(pos, pos); } catch {}
    });
    joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); joinRoom(); }
    });

    backHomeBtn.addEventListener('click', () => { window.location.hash = ''; showLanding(); });
    cancelJoinBtn.addEventListener('click', () => { window.location.hash = ''; showLanding(); });
    waitingChangeNameBtn.addEventListener('click', openSettings);

    copyCodeBtn.addEventListener('click', async () => {
      if (!currentCode) return;
      const url = getRoomURL(currentCode);
      try {
        await navigator.clipboard.writeText(url);
        copyCodeText.textContent = 'Copied!';
        toast('Room link copied (share this after deploy)');
        setTimeout(() => { copyCodeText.textContent = 'Copy'; }, 1500);
      } catch {
        try { await navigator.clipboard.writeText(currentCode); copyCodeText.textContent = 'Copied!'; toast('Room code copied'); setTimeout(() => { copyCodeText.textContent = 'Copy'; }, 1500); }
        catch { toast('Could not copy. Code: ' + currentCode); }
      }
    });

    // Tabs
    qsa('.tab[data-tab]').forEach(btn => btn.addEventListener('click', () => setActiveTab(btn.dataset.tab)));

    // Composer mode
    qsa('.mode-btn[data-compose-mode]').forEach(btn => {
      btn.addEventListener('click', () => setComposeMode(btn.dataset.composeMode));
    });

    // Post
    postBtn.addEventListener('click', handlePostSubmit);
    postInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handlePostSubmit(); }
    });
    codeInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handlePostSubmit(); }
      // Tab inserts spaces in code area
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = codeInput.selectionStart;
        const end = codeInput.selectionEnd;
        const val = codeInput.value;
        codeInput.value = val.substring(0, start) + '  ' + val.substring(end);
        codeInput.selectionStart = codeInput.selectionEnd = start + 2;
      }
    });

    // File inputs
    imageInput.addEventListener('change', async (e) => { await handleImageSelection(e.target.files); });
    fileInput.addEventListener('change', async (e) => { await handleFileSelection(e.target.files); });
    folderInput.addEventListener('change', async (e) => { await handleFolderSelection(e.target.files); });

    // Settings
    settingsBtn.addEventListener('click', openSettings);
    editNameBtn.addEventListener('click', openSettings);
    closeSettingsBtn.addEventListener('click', closeSettings);
    saveSettingsBtn.addEventListener('click', saveSettingsFromModal);
    resetSettingsBtn.addEventListener('click', resetSettingsFromModal);
    settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettings(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !settingsModal.classList.contains('hidden')) closeSettings(); });

    // AI
    askAiBtn.addEventListener('click', () => { const q = aiInput.value.trim(); if (!q) { aiInput.focus(); return; } aiInput.value = ''; askAI(q, { postToFeed: false, source: 'panel' }); });
    aiInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        const q = aiInput.value.trim(); if (!q) return; aiInput.value = ''; askAI(q, { postToFeed: false, source: 'panel' });
      }
    });
    clearAiBtn.addEventListener('click', () => {
      if (!room) return;
      room.aiMessages = [{ id: uid(), role: 'assistant', text: "Chat cleared. How can I help you?", createdAt: nowISO() }];
      persistRoom();
      renderAiChat();
    });
    qsa('.suggestion').forEach(btn => {
      btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-prompt') || '';
        aiInput.value = prompt;
        aiInput.focus();
        try { aiInput.setSelectionRange(aiInput.value.length, aiInput.value.length); } catch {}
      });
    });

    // Games
    $('playTttBtn').addEventListener('click', openTtt);
    $('closeTttBtn').addEventListener('click', closeTtt);
    $('tttResetBtn').addEventListener('click', resetTttRound);
    qsa('.ttt-cell', $('tttBoard')).forEach(cell => {
      cell.addEventListener('click', () => handleTttCellClick(Number(cell.dataset.cell)));
    });
    $('playQuizBtn').addEventListener('click', openQuiz);
    $('closeQuizBtn').addEventListener('click', closeQuiz);
    $('quizNextBtn').addEventListener('click', nextQuiz);
    $('quizRestartBtn').addEventListener('click', startQuiz);

    // Routing
    window.addEventListener('hashchange', handleRoute);

    // Cross-tab sync fallback via storage event
    window.addEventListener('storage', (e) => {
      if (!currentCode) return;
      if (e.key === roomKey(currentCode) || e.key === `classshare_ai_room_ping_${currentCode}`) {
        handleRoomUpdatedFromElsewhere();
      }
    });

    // Periodic relative time refresh
    setInterval(() => {
      if (currentCode && room && !roomView.classList.contains('hidden') && activeTab === 'feed') {
        qsa('.post', feedList).forEach(el => {
          const id = el.dataset.id;
          const post = room.posts.find(p => p.id === id);
          if (post) { const t = el.querySelector('.post-time'); if (t) t.textContent = timeAgo(post.createdAt); }
        });
      }
      // also refresh admission timestamps
      if (currentCode && room && !roomView.classList.contains('hidden') && isHost(room)) {
        renderAdmissionRequests();
      }
    }, 30000);
  }

  // -------------------- Init --------------------
  function init() {
    bindEvents();
    renderUser();
    renderAiMode();
    setComposeMode('text');
    handleRoute();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();

