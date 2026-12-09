/**
 * ywsj-nginx-manager 前端主逻辑
 */

// ============ 主题 ============
function toggleTheme() {
    document.body.classList.toggle('light');
    const isLight = document.body.classList.contains('light');
    localStorage.setItem('theme', isLight ? 'light' : 'dark');
    document.getElementById('theme-icon').className = isLight ? 'fas fa-sun' : 'fas fa-moon';
}

(function() {
    const theme = localStorage.getItem('theme') || 'dark';
    if (theme === 'light') {
        document.body.classList.add('light');
        setTimeout(() => {
            const icon = document.getElementById('theme-icon');
            if (icon) icon.className = 'fas fa-sun';
        }, 100);
    }
})();

// ============ 侧边栏 ============
function toggleSidebar() {
    var sb = document.getElementById('sidebar');
    // 移动端：抽屉式开合
    if (window.innerWidth <= 768) {
        sb.classList.toggle('open');
        return;
    }
    // 桌面端：收起成只剩 Logo 的窄栏
    var collapsed = document.documentElement.classList.toggle('nav-collapsed');
    try { localStorage.setItem('navCollapsed', collapsed ? '1' : '0'); } catch (e) {}
    var btn = document.querySelector('.mobile-menu-btn');
    if (btn) btn.title = collapsed ? '展开菜单' : '收起菜单';
}

// ============ 模态框 ============
function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

// 点击遮罩关闭
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('active');
    });
});

// ============ Tab ============
function switchTab(tabId, btn) {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(tabId).classList.add('active');
}

// ============ 设置面板 ============
function showSettings() {
    document.getElementById('settingsModal').classList.add('active');
    loadUsername();
    loadLogCleanupSettings();
    loadWallToken();
}

// ============ Toast 通知 ============
function showToast(message, type = 'info', duration = 3000) {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle';
    toast.innerHTML = `<i class="fas fa-${icon}"></i> ${message}`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100px)';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// ============ Nginx 操作 ============
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function testNginxConfig() {
    const el = document.getElementById('confTestResult');
    if (!el) return;
    el.innerHTML = `<div class="alert alert-info" style="background:rgba(59,130,246,0.08);color:var(--info);border:1px solid rgba(59,130,246,0.25);display:flex;align-items:center;gap:8px">
        <i class="fas fa-spinner fa-spin"></i> ${i18n.t('common.loading')}
    </div>`;
    fetch('/api/nginx/test')
        .then(r => r.json())
        .then(r => {
            if (r.ok) {
                el.innerHTML = `<div class="alert alert-success">${i18n.t('dashboard.conf_ok')}</div>`;
            } else {
                el.innerHTML = `<div class="alert alert-error">${i18n.t('dashboard.conf_error')}</div>
                    <pre class="conf-error-output">${escapeHtml(r.output || '')}</pre>`;
            }
        })
        .catch(() => {
            el.innerHTML = `<div class="alert alert-error">❌ ${i18n.t('common.error')}</div>`;
        });
}

function reloadNginx() {
    fetch('/api/nginx/reload', { method: 'POST' })
        .then(r => r.json())
        .then(r => {
            if (r.success) {
                showToast(i18n.t('common.reload_success'), 'success');
                setTimeout(() => location.reload(), 1000);
            } else {
                showToast(i18n.t('common.reload_failed') + ': ' + r.message, 'error', 5000);
            }
        });
}

// ============ 账户设置 ============
function loadUsername() {
    fetch('/api/account', { method: 'GET' })
        .then(r => r.json())
        .then(data => {
            if (data.username) {
                const el = document.getElementById('usernameInput');
                if (el) el.value = data.username;
            }
            const emailEl = document.getElementById('emailInput');
            if (emailEl) emailEl.value = data.email || '';
        }).catch(() => {});
}

function changeAccount() {
    const username = document.getElementById('usernameInput').value.trim();
    const email = document.getElementById('emailInput').value.trim();
    const newPw = document.getElementById('newPassword').value;
    const confirmPw = document.getElementById('confirmPassword').value;
    const msgEl = document.getElementById('passwordMsg');

    if (!username || username.length < 2) {
        msgEl.innerHTML = `<span style="color: var(--error)">${i18n.t('settings.username_short')}</span>`;
        return;
    }

    const body = { username, email };
    if (newPw || confirmPw) {
        if (newPw !== confirmPw) {
            msgEl.innerHTML = `<span style="color: var(--error)">${i18n.t('settings.password_mismatch')}</span>`;
            return;
        }
        if (newPw.length < 6) {
            msgEl.innerHTML = `<span style="color: var(--error)">${i18n.t('settings.password_mismatch')}</span>`;
            return;
        }
        body.new_password = newPw;
        body.confirm_password = confirmPw;
    }

    fetch('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    }).then(r => r.json()).then(data => {
        if (data.success) {
            msgEl.innerHTML = `<span style="color: var(--success)">✅ ${data.message}</span>`;
            document.getElementById('newPassword').value = '';
            document.getElementById('confirmPassword').value = '';
        } else {
            msgEl.innerHTML = `<span style="color: var(--error)">${data.error}</span>`;
        }
    }).catch(err => {
        msgEl.innerHTML = `<span style="color: var(--error)">Error: ${err}</span>`;
    });
}

// ============ ESC 关闭模态框 ============
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
    }
});

// ============ 2FA 管理 ============
function check2FAStatus() {
    fetch('/api/2fa/status')
        .then(r => r.json())
        .then(data => {
            const statusBox = document.getElementById('2fa-status-box');
            const setupBox = document.getElementById('2fa-setup-box');
            const disableBox = document.getElementById('2fa-disable-box');
            if (data.enabled) {
                statusBox.style.display = 'none';
                setupBox.style.display = 'none';
                disableBox.style.display = 'block';
            } else {
                statusBox.style.display = 'none';
                setupBox.style.display = 'block';
                disableBox.style.display = 'none';
                setup2FA();
            }
        });
}

function setup2FA() {
    fetch('/api/2fa/setup', { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                document.getElementById('2fa-qr-container').innerHTML =
                    `<img src="${data.qr_code}" alt="QR" style="width:200px;height:200px;border-radius:8px">`;
                document.getElementById('2fa-secret').textContent = data.secret;
            }
        });
}

function confirm2FA() {
    const code = document.getElementById('2faCode').value.trim();
    const msgEl = document.getElementById('2faMsg');
    if (!code || code.length !== 6) {
        msgEl.innerHTML = '<span style="color:var(--error)">6 digits required</span>';
        return;
    }
    fetch('/api/2fa/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code }),
    })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                msgEl.innerHTML = '<span style="color:var(--success)">✅ 2FA enabled</span>';
                setTimeout(() => { location.reload(); }, 1500);
            } else {
                msgEl.innerHTML = `<span style="color:var(--error)">${data.error}</span>`;
            }
        });
}

function disable2FA() {
    const password = document.getElementById('2faDisablePassword').value;
    const msgEl = document.getElementById('2faDisableMsg');
    if (!password) {
        msgEl.innerHTML = '<span style="color:var(--error)">Password required</span>';
        return;
    }
    fetch('/api/2fa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password }),
    })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                msgEl.innerHTML = '<span style="color:var(--success)">2FA disabled</span>';
                setTimeout(() => { location.reload(); }, 1500);
            } else {
                msgEl.innerHTML = `<span style="color:var(--error)">${data.error}</span>`;
            }
        });
}

// 打开设置面板时加载 2FA 状态
const origShowSettings = showSettings;
showSettings = function() {
    origShowSettings();
    check2FAStatus();
    loadMonitorSettings();
};

// ============ 监控阈值设置 ============
function loadMonitorSettings() {
    fetch('/api/monitor/settings', { method: 'GET' })
        .then(r => r.json())
        .then(data => {
            const warnEl = document.getElementById('monitorWarn');
            const dangerEl = document.getElementById('monitorDanger');
            if (warnEl) warnEl.value = data.warn;
            if (dangerEl) dangerEl.value = data.danger;
            updateMonitorPreview(data.warn, data.danger);
        }).catch(() => {});
}

function updateMonitorPreview(warn, danger) {
    const el = document.getElementById('monitorPreviewText');
    if (!el) return;
    el.textContent = i18n.t('settings.monitor_preview', {warn, danger});
}

function saveMonitorSettings() {
    const warn = parseInt(document.getElementById('monitorWarn').value);
    const danger = parseInt(document.getElementById('monitorDanger').value);
    const msgEl = document.getElementById('monitorSettingsMsg');

    if (isNaN(warn) || isNaN(danger) || !(warn >= 1 && warn < danger && danger <= 100)) {
        msgEl.innerHTML = `<span style="color:var(--error)">${i18n.t('settings.monitor_invalid')}</span>`;
        return;
    }

    fetch('/api/monitor/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warn, danger }),
    }).then(r => r.json()).then(data => {
        if (data.success) {
            msgEl.innerHTML = `<span style="color:var(--success)">${i18n.t('settings.monitor_saved')}</span>`;
            updateMonitorPreview(data.warn, data.danger);
            // 提示刷新仪表盘生效
            setTimeout(() => { msgEl.innerHTML = ''; }, 3000);
        } else {
            msgEl.innerHTML = `<span style="color:var(--error)">${data.error}</span>`;
        }
    }).catch(err => {
        msgEl.innerHTML = `<span style="color:var(--error)">Error: ${err}</span>`;
    });
}

// ============ 日志自动清理 ============
function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
}

function renderLogUsage(u) {
    if (!u) return;
    const m = document.getElementById('usageMain');
    const a = document.getElementById('usageArchive');
    if (m) m.textContent = fmtBytes(u.main_bytes);
    if (a) a.textContent = fmtBytes(u.archive_bytes);
}

function loadLogCleanupSettings() {
    if (!document.getElementById('tab-logs')) return;
    fetch('/api/logs/cleanup/settings')
        .then(r => r.json())
        .then(d => {
            document.getElementById('logCleanupEnabled').checked = !!d.enabled;
            document.getElementById('logRetentionDays').value = d.retention_days;
            document.getElementById('logMaxMb').value = d.max_mb;
            renderLogUsage(d.usage);
            syncQuickPills(d.retention_days);
            applyCleanupEnabled(!!d.enabled);
        }).catch(() => {});
}

function syncQuickPills(days) {
    document.querySelectorAll('#tab-logs .quick-days .btn').forEach(b => {
        b.classList.toggle('active', parseInt(b.dataset.days, 10) === Number(days));
    });
}

function applyCleanupEnabled(on) {
    const fs = document.getElementById('logCfgFields');
    if (fs) fs.disabled = !on;
}

function setRetention(days) {
    document.getElementById('logRetentionDays').value = days;
    syncQuickPills(days);
}

function saveLogCleanupSettings() {
    const days = parseInt(document.getElementById('logRetentionDays').value, 10);
    const maxMb = parseInt(document.getElementById('logMaxMb').value, 10);
    const enabled = document.getElementById('logCleanupEnabled').checked;
    const msgEl = document.getElementById('logCleanupMsg');

    if (isNaN(days) || days < 1 || days > 365) {
        msgEl.innerHTML = `<span style="color:var(--error)">${i18n.t('logs.retention_invalid')}</span>`;
        return;
    }
    if (isNaN(maxMb) || maxMb < 4 || maxMb > 4096) {
        msgEl.innerHTML = `<span style="color:var(--error)">${i18n.t('logs.max_size_invalid')}</span>`;
        return;
    }

    fetch('/api/logs/cleanup/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, retention_days: days, max_mb: maxMb }),
    }).then(r => r.json()).then(data => {
        if (data.success) {
            msgEl.innerHTML = `<span style="color:var(--success)">${i18n.t('logs.cleanup_saved', { days, mb: maxMb })}</span>`;
            renderLogUsage(data.usage);
            showToast(i18n.t('logs.cleanup_saved_toast', { days }), 'success');
            setTimeout(() => { msgEl.innerHTML = ''; }, 4000);
        } else {
            msgEl.innerHTML = `<span style="color:var(--error)">${data.error || i18n.t('common.error')}</span>`;
        }
    }).catch(err => {
        msgEl.innerHTML = `<span style="color:var(--error)">Error: ${err}</span>`;
    });
}

function runLogCleanup() {
    if (!confirm(i18n.t('logs.cleanup_confirm'))) return;
    const btn = event && event.target ? event.target.closest('button') : null;
    if (btn) btn.disabled = true;
    fetch('/api/logs/cleanup/run', { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                renderLogUsage(data.usage);
                showToast(i18n.t('logs.cleanup_done', {
                    freed: fmtBytes(data.freed_bytes),
                    deleted: data.deleted,
                    trimmed: data.trimmed,
                }), 'success', 5000);
            } else {
                showToast((data.error || i18n.t('common.error')), 'error');
            }
        }).catch(err => showToast('Error: ' + err, 'error'))
        .finally(() => { if (btn) btn.disabled = false; });
}

function openLogCleanupTab() {
    showSettings();
    const tabBtn = document.querySelector('.tab[onclick*="tab-logs"]');
    if (tabBtn) switchTab('tab-logs', tabBtn);
}

// ============ 数据大屏免登录 token ============
function wallLinkUrl(token) {
    if (!token) return '';
    const base = `${location.protocol}//${location.host}/wall`;
    return `${base}?token=${encodeURIComponent(token)}`;
}

function renderWallToken(data) {
    const input = document.getElementById('wallTokInput');
    const state = document.getElementById('wallTokState');
    if (!input || !state) return;
    const on = !!(data && data.enabled);
    input.value = on ? wallLinkUrl(data.token) : '';
    input.placeholder = on ? '' : i18n.t('wall.link_none');
    state.textContent = on ? i18n.t('wall.link_active') : i18n.t('wall.link_none');
    state.className = 'wall-tok-state ' + (on ? 'on' : '');
}

function loadWallToken() {
    fetch('/api/wall/token', { credentials: 'same-origin' })
        .then(r => r.ok ? r.json() : { enabled: false })
        .then(renderWallToken)
        .catch(() => { });
}

function genWallToken() {
    const msg = document.getElementById('wallTokMsg');
    fetch('/api/wall/token', { method: 'POST', credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                renderWallToken({ enabled: true, token: data.token });
                if (msg) { msg.textContent = i18n.t('wall.link_created'); msg.className = 'form-msg success'; }
                showToast(i18n.t('wall.link_created'), 'success');
            } else {
                showToast((data.error || i18n.t('common.error')), 'error');
            }
        })
        .catch(err => showToast('Error: ' + err, 'error'));
}

function revokeWallToken() {
    if (!confirm(i18n.t('wall.link_revoke_confirm'))) return;
    const msg = document.getElementById('wallTokMsg');
    fetch('/api/wall/token', { method: 'DELETE', credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                renderWallToken({ enabled: false });
                if (msg) { msg.textContent = i18n.t('wall.link_revoked'); msg.className = 'form-msg success'; }
                showToast(i18n.t('wall.link_revoked'), 'success');
            }
        })
        .catch(err => showToast('Error: ' + err, 'error'));
}

function copyWallToken() {
    const input = document.getElementById('wallTokInput');
    if (!input || !input.value) {
        showToast(i18n.t('wall.link_none'), 'info');
        return;
    }
    const done = () => showToast(i18n.t('wall.link_copied'), 'success');
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(input.value).then(done).catch(() => {
            input.select(); document.execCommand('copy'); done();
        });
    } else {
        input.select();
        document.execCommand('copy');
        done();
    }
}
