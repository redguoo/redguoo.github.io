'use strict';

/* ---------------------------------- 状态 ---------------------------------- */

const state = {
  token: localStorage.getItem('sp_token') || '',
  me: null,
  levels: [],
  messages: [],
  users: [],
  counts: {},
  panel: 'publish',
  memberQuery: '',
  adminQuery: '',
  userQuery: '',
  userLevel: '',
  readSet: new Set(),
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// 页面托管在 GitHub Pages 时，接口地址固定指向 Supabase 函数；本地运行时为空（走同源相对路径）
const API_BASE = /\.github\.io$/.test(location.hostname)
  ? 'https://bcawvmqfwvtvjcemrxdq.supabase.co/functions/v1/app/'
  : '';

// 页面一打开就唤醒云函数，用户点登录时就不必再等冷启动
if (API_BASE) fetch(API_BASE + 'api/health').catch(() => {});

/* ---------------------------------- 工具 ---------------------------------- */

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function levelName(id) {
  const lv = state.levels.find((l) => l.id === id);
  return lv ? lv.name : id;
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const pad = (n) => String(n).padStart(2, '0');
  if (sameDay) return `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return `昨天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toast(text, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = text;
  $('#toast-root').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s ease, transform .25s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, 2400);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  // 页面托管在 GitHub Pages 时，接口指向 Supabase 函数；本地运行时用相对路径
  const target = path.replace(/^\/+/, '');
  const res = await fetch(API_BASE + target, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 && state.token) {
    exitToLogin('登录已过期，请重新登录');
    throw new Error((data && data.error) || '登录已过期');
  }
  if (!res.ok) throw new Error((data && data.error) || '请求失败（' + res.status + '）');
  return data || {};
}

/* ---------------------------------- 弹层 ---------------------------------- */

function openModal(innerHTML, { wide = false, dismissible = true } = {}) {
  closeModal();
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.dataset.dismissible = dismissible ? '1' : '0';
  mask.innerHTML = `<div class="modal" ${wide ? 'style="max-width:760px"' : ''}>${innerHTML}</div>`;
  mask.addEventListener('mousedown', (e) => {
    if (e.target === mask && dismissible) closeModal();
  });
  $('#modal-root').appendChild(mask);
  return mask;
}

function closeModal() {
  $('#modal-root').innerHTML = '';
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('.modal-mask[data-dismissible="0"]')) return; // 强制改密等弹层不允许关闭
  closeModal();
});

/* ---------------------------------- 登录 ---------------------------------- */

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = $('#login-phone').value.trim();
  const password = $('#login-password').value;
  const errBox = $('#login-error');
  const submit = $('#login-submit');

  if (!/^1\d{10}$/.test(phone)) {
    errBox.textContent = '请输入正确的 11 位手机号';
    errBox.hidden = false;
    return;
  }
  if (password.length < 6) {
    errBox.textContent = '密码至少 6 位';
    errBox.hidden = false;
    return;
  }

  submit.disabled = true;
  submit.textContent = '正在登录…';
  errBox.hidden = true;
  try {
    const data = await api('/api/login', { method: 'POST', body: { phone, password } });
    state.token = data.token;
    localStorage.setItem('sp_token', data.token);
    state.me = data.user;
    state.levels = data.levels || [];
    loadReadSet();
    enterApp();
    if (data.created) {
      toast('已自动创建账号，等级默认为 ' + (data.user.levelName || data.user.level), 'success');
    }
    if (data.user.mustChangePassword) {
      openPasswordModal({ forced: true });
    } else {
      $('#login-password').value = '';
    }
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  } finally {
    submit.disabled = false;
    submit.textContent = '登录';
  }
});

function loadReadSet() {
  try {
    const raw = localStorage.getItem('sp_read_' + (state.me ? state.me.phone : ''));
    state.readSet = new Set(raw ? JSON.parse(raw) : []);
  } catch { state.readSet = new Set(); }
}

function saveReadSet() {
  try {
    localStorage.setItem('sp_read_' + (state.me ? state.me.phone : ''), JSON.stringify(Array.from(state.readSet)));
  } catch { /* 忽略存储异常 */ }
}

function exitToLogin(message) {
  state.token = '';
  state.me = null;
  localStorage.removeItem('sp_token');
  closeModal();
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  $('#login-password').value = '';
  $('#login-error').hidden = true;
  if (message) {
    const box = $('#login-error');
    box.textContent = message;
    box.hidden = false;
  }
}

$('#logout-btn').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST' }); } catch { /* 忽略 */ }
  exitToLogin('');
});

/* --------------------------------- 修改密码 -------------------------------- */

function openPasswordModal({ forced = false } = {}) {
  const mask = openModal(`
    <div class="modal-head">
      <h3>${forced ? '请先修改初始密码' : '修改密码'}</h3>
      ${forced ? '' : '<button class="modal-close" data-close type="button">✕</button>'}
    </div>
    <div class="modal-body">
      ${forced
        ? '<p class="modal-note">为了账号安全，首次登录必须修改初始密码后才能使用平台。初始密码为手机号后 6 位。</p>'
        : ''}
      <form id="pwd-form" autocomplete="off">
        <label class="field"><span>当前密码</span>
          <input id="pwd-old" type="password" placeholder="${forced ? '请输入初始密码（手机号后 6 位）' : '请输入当前密码'}" />
        </label>
        <label class="field"><span>新密码</span>
          <input id="pwd-new" type="password" placeholder="至少 6 位字符" />
        </label>
        <label class="field"><span>确认新密码</span>
          <input id="pwd-new2" type="password" placeholder="再次输入新密码" />
        </label>
      </form>
    </div>
    <div class="modal-foot">
      ${forced ? '' : '<button class="btn btn-ghost" data-close type="button">取消</button>'}
      <button class="btn btn-primary" id="pwd-submit" type="button">确认修改</button>
    </div>
  `, { dismissible: !forced });

  mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));

  const submit = $('#pwd-submit', mask);
  submit.addEventListener('click', async () => {
    const oldPassword = $('#pwd-old', mask).value;
    const newPassword = $('#pwd-new', mask).value;
    const confirm = $('#pwd-new2', mask).value;

    if (!oldPassword) return toast('请输入当前密码', 'error');
    if (newPassword.length < 6) return toast('新密码至少 6 位', 'error');
    if (newPassword !== confirm) return toast('两次输入的新密码不一致', 'error');

    submit.disabled = true;
    try {
      const data = await api('/api/password', { method: 'POST', body: { oldPassword, newPassword } });
      if (data.token) {
        state.token = data.token;
        localStorage.setItem('sp_token', data.token);
      }
      if (state.me) state.me.mustChangePassword = false;
      closeModal();
      toast('密码已更新', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      submit.disabled = false;
    }
  });
}

$('#change-pwd-btn').addEventListener('click', () => openPasswordModal());

/* --------------------------------- 进入应用 -------------------------------- */

function fillLevelFilter() {
  const sel = $('#user-level-filter');
  const keep = sel.value;
  sel.innerHTML = '<option value="">全部等级</option>' +
    state.levels.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
  sel.value = keep;
}

function enterApp() {
  const me = state.me;
  const isAdmin = me.role === 'admin' || !!me.isAdmin;
  fillLevelFilter();
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#user-name').textContent = me.name;
  $('#user-avatar').textContent = me.name.slice(-1);
  $('#user-sub').textContent = me.phone.slice(0, 3) + '****' + me.phone.slice(-4);

  if (isAdmin) {
    $('#role-chip').textContent = '管理员';
    $('#role-chip').hidden = false;
    $('#member-view').hidden = true;
    $('#admin-view').hidden = false;
    loadAdmin();
  } else {
    $('#role-chip').textContent = me.levelName + ' · ' + (me.dept || '未分组');
    $('#role-chip').hidden = false;
    $('#admin-view').hidden = true;
    $('#member-view').hidden = false;
    $('#welcome-name').textContent = me.name + '，您好';
    $('#welcome-desc').textContent = `您当前属于「${me.levelName}」，仅能查看发布给该等级的消息。`;
    loadMember();
  }
}

/* --------------------------------- 成员视图 -------------------------------- */

async function loadMember() {
  try {
    const data = await api('/api/messages');
    state.messages = data.messages || [];
    renderMember();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderMember() {
  const q = state.memberQuery.trim().toLowerCase();
  const list = state.messages.filter((m) => {
    if (!q) return true;
    return (m.title + ' ' + m.content).toLowerCase().includes(q);
  });

  $('#stat-visible').textContent = state.messages.length;
  $('#stat-unread').textContent = state.messages.filter((m) => !state.readSet.has(m.id)).length;
  $('#member-hint').textContent = q ? `匹配到 ${list.length} 条` : '';

  const box = $('#member-list');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state">
      <strong>${q ? '没有找到相关消息' : '暂无消息'}</strong>
      <p>${q ? '换个关键词试试' : '管理员发布给「' + esc(state.me.levelName) + '」的消息会显示在这里'}</p>
    </div>`;
    return;
  }

  box.innerHTML = list.map((m) => {
    const unread = !state.readSet.has(m.id);
    return `<article class="msg-card ${m.pinned ? 'pinned' : ''}" data-id="${m.id}">
      <div class="msg-top">
        <h3 class="msg-title">${esc(m.title)}</h3>
        ${m.pinned ? '<span class="badge-pin">置顶</span>' : ''}
        ${unread ? '<span class="badge-unread" title="未读"></span>' : ''}
      </div>
      <p class="msg-excerpt">${esc(m.content)}</p>
      <div class="msg-meta">
        ${(m.levels || []).map((id) => `<span class="level-tag" data-level="${id}">${esc(levelName(id))}</span>`).join('')}
        <span class="dot-sep">·</span>
        <span>${fmtTime(m.createdAt)}</span>
      </div>
    </article>`;
  }).join('');
}

$('#member-list').addEventListener('click', (e) => {
  const card = e.target.closest('.msg-card');
  if (!card) return;
  const msg = state.messages.find((m) => m.id === card.dataset.id);
  if (msg) openMessage(msg);
});

$('#member-search').addEventListener('input', (e) => {
  state.memberQuery = e.target.value;
  renderMember();
});

function openMessage(m) {
  if (!state.readSet.has(m.id)) {
    state.readSet.add(m.id);
    saveReadSet();
    renderMember();
  }
  const mask = openModal(`
    <div class="modal-head">
      <h3>${esc(m.title)}</h3>
      <button class="modal-close" data-close type="button">✕</button>
    </div>
    <div class="modal-body">
      <div class="msg-sheet">
        <div class="wm-layer" data-wm></div>
        <div class="msg-meta">
          ${(m.levels || []).map((id) => `<span class="level-tag" data-level="${id}">${esc(levelName(id))}</span>`).join('')}
          <span class="dot-sep">·</span>
          <span>发布于 ${new Date(m.createdAt).toLocaleString('zh-CN')}</span>
        </div>
        <div class="modal-text">${esc(m.content)}</div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close type="button">关闭</button>
    </div>
  `);
  paintWatermark(mask.querySelector('[data-wm]'));
  $$('[data-close]').forEach((b) => b.addEventListener('click', closeModal));
}

// 斜向水印：先量出文字真实尺寸，再按纸面可用空间排布，保证每个网址都完整显示
function paintWatermark(layer) {
  if (!layer) return;
  const sheet = layer.parentElement;
  layer.innerHTML = '';

  const probe = document.createElement('span');
  probe.className = 'wm-mark';
  probe.textContent = 'redguoo.github.io';
  probe.style.visibility = 'hidden';
  layer.appendChild(probe);

  const width = sheet.clientWidth;
  const height = Math.max(sheet.clientHeight, sheet.scrollHeight);
  if (!width || !height) { probe.remove(); return; }

  let box = probe.getBoundingClientRect();
  let small = false;
  if (box.width > width - 24) {
    small = true;
    probe.style.fontSize = '11px';
    box = probe.getBoundingClientRect();
  }
  const markW = box.width;
  const markH = box.height;
  probe.remove();
  if (!markW) return;

  const padX = 10;
  const padY = 8;
  const gapY = 26;
  const usable = width - markW - padX * 2;
  const cols = Math.max(1, Math.floor(usable / (markW + 24)) + 1);
  const stepX = cols > 1 ? usable / (cols - 1) : 0;

  const frag = document.createDocumentFragment();
  for (let y = padY + markH / 2; y + markH / 2 <= height + 0.5; y += markH + gapY) {
    for (let i = 0; i < cols; i++) {
      const mark = document.createElement('span');
      mark.className = 'wm-mark';
      mark.textContent = 'redguoo.github.io';
      if (small) mark.style.fontSize = '11px';
      mark.style.left = (padX + markW / 2 + i * stepX) + 'px';
      mark.style.top = y + 'px';
      frag.appendChild(mark);
    }
  }
  // 纸面太矮时至少放一条居中水印
  if (!frag.childNodes.length) {
    const mark = document.createElement('span');
    mark.className = 'wm-mark';
    mark.textContent = 'redguoo.github.io';
    if (small) mark.style.fontSize = '11px';
    mark.style.left = (padX + markW / 2) + 'px';
    mark.style.top = Math.max(markH / 2, height / 2) + 'px';
    frag.appendChild(mark);
  }
  layer.appendChild(frag);
}

/* --------------------------------- 管理员视图 ------------------------------- */

async function loadAdmin() {
  try {
    const [msgData, userData] = await Promise.all([api('/api/messages'), api('/api/users')]);
    state.messages = msgData.messages || [];
    state.users = userData.users || [];
    state.counts = userData.counts || {};
    state.pendingPassword = userData.pendingPassword || 0;
    renderAdminMessages();
    renderUsers();
    renderSidebarStats();
    renderLevelGrid();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderSidebarStats() {
  $('#side-users').textContent = state.users.length;
  $('#side-msgs').textContent = state.messages.length;
}

function renderLevelGrid() {
  const grid = $('#level-grid');
  const prev = new Set($$('#level-grid input:checked').map((i) => i.value));
  grid.innerHTML = state.levels.map((lv) => `
    <label class="level-option ${prev.has(lv.id) ? 'checked' : ''}">
      <input type="checkbox" value="${lv.id}" ${prev.has(lv.id) ? 'checked' : ''} />
      <span class="level-option-body">
        <strong>${esc(lv.name)}</strong>
        <small>${esc(lv.desc || '')} · ${state.counts[lv.id] || 0} 人</small>
      </span>
    </label>`).join('');
  $$('#level-grid input').forEach((input) => {
    input.addEventListener('change', () => {
      input.closest('.level-option').classList.toggle('checked', input.checked);
    });
  });
}

function renderAdminMessages() {
  const q = state.adminQuery.trim().toLowerCase();
  const list = state.messages.filter((m) => !q || (m.title + ' ' + m.content).toLowerCase().includes(q));
  const box = $('#admin-msg-list');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state"><strong>暂无消息</strong><p>到「发布消息」中创建第一条通知</p></div>`;
    return;
  }
  box.innerHTML = list.map((m) => `
    <article class="msg-card is-admin ${m.pinned ? 'pinned' : ''}" data-id="${m.id}">
      <div class="msg-top">
        <h3 class="msg-title">${esc(m.title)}</h3>
        ${m.pinned ? '<span class="badge-pin">置顶</span>' : ''}
      </div>
      <p class="msg-excerpt">${esc(m.content)}</p>
      <div class="msg-meta">
        ${(m.levels || []).map((id) => `<span class="level-tag" data-level="${id}">${esc(levelName(id))}</span>`).join('')}
        <span class="dot-sep">·</span>
        <span>${fmtTime(m.createdAt)}</span>
        <span class="dot-sep">·</span>
        <span>覆盖 ${m.audience} 人</span>
      </div>
      <div class="admin-msg-actions">
        <button class="btn btn-ghost btn-sm" data-act="view" type="button">查看</button>
        <button class="btn btn-ghost btn-sm" data-act="pin" type="button">${m.pinned ? '取消置顶' : '置顶'}</button>
        <button class="btn btn-danger-ghost" data-act="del" type="button">删除</button>
      </div>
    </article>`).join('');
}

$('#admin-search').addEventListener('input', (e) => {
  state.adminQuery = e.target.value;
  renderAdminMessages();
});

$('#admin-msg-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('.msg-card');
  const msg = state.messages.find((m) => m.id === card.dataset.id);
  if (!msg) return;

  if (btn.dataset.act === 'view') { openMessage(msg); return; }

  if (btn.dataset.act === 'pin') {
    try {
      await api('/api/messages/' + msg.id, { method: 'PATCH', body: { pinned: !msg.pinned } });
      msg.pinned = !msg.pinned;
      renderAdminMessages();
      toast(msg.pinned ? '已置顶' : '已取消置顶', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }

  if (btn.dataset.act === 'del') {
    if (!confirm('确定删除《' + msg.title + '》吗？删除后成员将无法看到。')) return;
    try {
      await api('/api/messages/' + msg.id, { method: 'DELETE' });
      state.messages = state.messages.filter((m) => m.id !== msg.id);
      renderAdminMessages();
      renderSidebarStats();
      toast('消息已删除', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }
});

/* 发布消息 */
$('#publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('#msg-title').value.trim();
  const content = $('#msg-content').value.trim();
  const levels = $$('#level-grid input:checked').map((i) => i.value);
  const pinned = $('#msg-pinned').checked;

  if (!title) { toast('请填写消息标题', 'error'); $('#msg-title').focus(); return; }
  if (!content) { toast('请填写消息正文', 'error'); $('#msg-content').focus(); return; }
  if (!levels.length) { toast('请至少选择一个可见等级', 'error'); return; }

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const data = await api('/api/messages', { method: 'POST', body: { title, content, levels, pinned } });
    state.messages.push(data.message);
    state.messages.sort((a, b) => {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    renderAdminMessages();
    renderSidebarStats();
    e.target.reset();
    $$('#level-grid .level-option').forEach((l) => l.classList.remove('checked'));
    toast('消息已发布，覆盖 ' + data.message.audience + ' 人', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

/* 人员管理 */
function renderUsers() {
  const q = state.userQuery.trim().toLowerCase();
  const lv = state.userLevel;
  const list = state.users.filter((u) => {
    if (lv && u.level !== lv) return false;
    if (!q) return true;
    return (u.name + ' ' + u.phone + ' ' + u.dept).toLowerCase().includes(q);
  });

  $('#users-total').textContent = state.users.length;
  const pendingEl = $('#pending-pwd');
  if (pendingEl) pendingEl.textContent = state.users.filter((u) => u.mustChangePassword).length;

  $('#level-summary').innerHTML = state.levels.map((l) => `
    <div class="level-stat">
      <strong>${state.counts[l.id] || 0}</strong>
      <span>${esc(l.name)}</span>
    </div>`).join('');

  const tbody = $('#user-tbody');
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:#6b7280">没有匹配的成员</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map((u) => `
    <tr data-id="${u.id}">
      <td class="td-name">${esc(u.name)}${u.isAdmin ? ' <span class="tag-admin">管理员</span>' : ''}${u.mustChangePassword ? ' <span class="tag-pending">待改密</span>' : ''}</td>
      <td class="mono">${esc(u.phone)}</td>
      <td><span class="level-tag" data-level="${u.level}">${esc(u.levelName)}</span></td>
      <td>${esc(u.dept || '未分组')}</td>
      <td>
        <div class="td-actions">
          <button class="btn btn-ghost btn-sm" data-act="edit" type="button">编辑</button>
          <button class="btn btn-ghost btn-sm" data-act="admin" type="button">${u.isAdmin ? '取消管理员' : '设为管理员'}</button>
          <button class="btn btn-ghost btn-sm" data-act="reset" type="button">重置密码</button>
          <button class="btn btn-danger-ghost" data-act="del" type="button">移除</button>
        </div>
      </td>
    </tr>`).join('');
}

$('#user-search').addEventListener('input', (e) => {
  state.userQuery = e.target.value;
  renderUsers();
});

$('#user-level-filter').addEventListener('change', (e) => {
  state.userLevel = e.target.value;
  renderUsers();
});

$('#user-tbody').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.closest('tr').dataset.id;
  const user = state.users.find((u) => u.id === id);
  if (!user) return;

  if (btn.dataset.act === 'edit') { openUserModal(user); return; }

  if (btn.dataset.act === 'admin') {
    const next = !user.isAdmin;
    const tip = next
      ? `确定把「${user.name}」设为管理员吗？对方将能发布消息、管理成员与等级。`
      : `确定取消「${user.name}」的管理员权限吗？`;
    if (!confirm(tip)) return;
    try {
      const data = await api('/api/users/' + user.id, { method: 'PUT', body: { isAdmin: next } });
      const idx = state.users.findIndex((u) => u.id === user.id);
      if (idx > -1) state.users[idx] = data.user;
      renderUsers();
      toast(next ? '已设为管理员' : '已取消管理员权限', 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }

  if (btn.dataset.act === 'reset') {
    if (!confirm(`确定重置「${user.name}」的密码为手机号后 6 位吗？对方现有登录会失效。`)) return;
    try {
      const data = await api('/api/users/' + user.id + '/reset', { method: 'POST' });
      const idx = state.users.findIndex((u) => u.id === user.id);
      if (idx > -1) state.users[idx] = data.user;
      renderUsers();
      toast('已重置，初始密码为 ' + data.initialPassword, 'success');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }

  if (btn.dataset.act === 'del') {
    if (!confirm(`确定将「${user.name}」移出名册吗？移除后该手机号无法再登录。`)) return;
    try {
      await api('/api/users/' + user.id, { method: 'DELETE' });
      state.users = state.users.filter((u) => u.id !== user.id);
      state.counts[user.level] = Math.max(0, (state.counts[user.level] || 1) - 1);
      renderUsers();
      renderSidebarStats();
      renderLevelGrid();
      toast('成员已移除', 'success');
    } catch (err) { toast(err.message, 'error'); }
  }
});

function openUserModal(user) {
  const isEdit = !!user;
  const current = user || { name: '', phone: '', level: state.levels[2] ? state.levels[2].id : '', dept: '' };
  openModal(`
    <div class="modal-head">
      <h3>${isEdit ? '编辑成员' : '新增成员'}</h3>
      <button class="modal-close" data-close type="button">✕</button>
    </div>
    <div class="modal-body">
      ${isEdit ? '' : '<p class="modal-note">新增成员的初始密码为手机号后 6 位，首次登录会被要求修改。</p>'}
      <form id="user-form" autocomplete="off">
        <label class="field"><span>姓名</span>
          <input id="uf-name" type="text" maxlength="20" value="${esc(current.name)}" placeholder="成员姓名" />
        </label>
        <label class="field"><span>登录手机号</span>
          <input id="uf-phone" type="tel" maxlength="11" value="${esc(current.phone)}" placeholder="11 位手机号" />
        </label>
        <label class="field"><span>等级</span>
          <select id="uf-level" class="select" style="width:100%">
            ${state.levels.map((l) => `<option value="${l.id}" ${l.id === current.level ? 'selected' : ''}>${esc(l.name)}（${state.counts[l.id] || 0} 人）</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>部门 / 分组</span>
          <input id="uf-dept" type="text" maxlength="30" value="${esc(current.dept || '')}" placeholder="例如：华东运营部" />
        </label>
      </form>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close type="button">取消</button>
      <button class="btn btn-primary" id="uf-submit" type="button">${isEdit ? '保存修改' : '确认新增'}</button>
    </div>
  `);

  $$('[data-close]').forEach((b) => b.addEventListener('click', closeModal));

  $('#uf-submit').addEventListener('click', async () => {
    const payload = {
      name: $('#uf-name').value.trim(),
      phone: $('#uf-phone').value.trim(),
      level: $('#uf-level').value,
      dept: $('#uf-dept').value.trim(),
    };
    if (!payload.name) return toast('请填写姓名', 'error');
    if (!/^1\d{10}$/.test(payload.phone)) return toast('请输入正确的 11 位手机号', 'error');

    const btn = $('#uf-submit');
    btn.disabled = true;
    try {
      if (isEdit) {
        const data = await api('/api/users/' + user.id, { method: 'PUT', body: payload });
        const idx = state.users.findIndex((u) => u.id === user.id);
        const oldLevel = state.users[idx].level;
        state.users[idx] = data.user;
        if (oldLevel !== data.user.level) {
          state.counts[oldLevel] = Math.max(0, (state.counts[oldLevel] || 1) - 1);
          state.counts[data.user.level] = (state.counts[data.user.level] || 0) + 1;
        }
        toast('成员信息已更新', 'success');
      } else {
        const data = await api('/api/users', { method: 'POST', body: payload });
        state.users.push(data.user);
        state.counts[data.user.level] = (state.counts[data.user.level] || 0) + 1;
        toast('成员已添加', 'success');
      }
      closeModal();
      renderUsers();
      renderSidebarStats();
      renderLevelGrid();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

$('#add-user-btn').addEventListener('click', () => openUserModal(null));

/* 批量导入成员 */
function openBulkModal() {
  const mask = openModal(`
    <div class="modal-head">
      <h3>批量导入成员</h3>
      <button class="modal-close" data-close type="button">✕</button>
    </div>
    <div class="modal-body">
      <p class="modal-note">每行一个成员，格式：<b>姓名,手机号,等级,部门</b>。逗号可用中文或英文，等级可填 L1~L4 或 决策层/管理层/主管层/执行层。导入后初始密码为手机号后 6 位。</p>
      <textarea id="bulk-text" class="bulk-area" rows="9"
        placeholder="张三,13800001001,L4,门店一组&#10;李四,13800001002,主管层,华东运营部&#10;王五,13800001003,管理层,运营中心"></textarea>
      <div id="bulk-result" class="bulk-result" hidden></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close type="button">取消</button>
      <button class="btn btn-primary" id="bulk-submit" type="button">开始导入</button>
    </div>
  `, { wide: true });

  mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeModal));

  $('#bulk-submit', mask).addEventListener('click', async (e) => {
    const text = $('#bulk-text', mask).value;
    const result = $('#bulk-result', mask);
    if (!text.trim()) return toast('请先粘贴成员数据', 'error');

    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const data = await api('/api/users/bulk', { method: 'POST', body: { text } });
      const failHtml = data.failed.length
        ? `<p class="bulk-fail-title">以下 ${data.failed.length} 行未导入：</p>
           <ul class="bulk-fail">${data.failed.slice(0, 20).map((f) => `<li>第 ${f.line} 行：${esc(f.reason)}</li>`).join('')}</ul>`
        : '';
      result.innerHTML = `<p class="bulk-ok">成功导入 ${data.created} 人</p>${failHtml}`;
      result.hidden = false;

      if (data.created) {
        const fresh = await api('/api/users');
        state.users = fresh.users || [];
        state.counts = fresh.counts || {};
        renderUsers();
        renderSidebarStats();
        renderLevelGrid();
        toast('已导入 ' + data.created + ' 人', 'success');
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

$('#bulk-user-btn').addEventListener('click', openBulkModal);

/* 面板切换 */
$$('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.panel = btn.dataset.panel;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === state.panel));
  });
});

/* ---------------------------------- 启动 ---------------------------------- */

(function boot() {
  if (!state.token) return;

  api('/api/me')
    .then((data) => {
      state.me = data.user;
      state.levels = data.levels || [];
      loadReadSet();
      enterApp();
    })
    .catch(() => {
      state.token = '';
      localStorage.removeItem('sp_token');
      setLoginMode('employee');
    });
})();
