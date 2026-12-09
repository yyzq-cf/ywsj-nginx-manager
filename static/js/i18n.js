/**
 * 前端 i18n 翻译模块
 */

const I18N_TRANSLATIONS = {
    zh: {
        'common.success': '操作成功',
        'common.error': '操作失败',
        'common.loading': '加载中...',
        'common.confirm_delete': '确认删除？此操作不可恢复',
        'common.reload': '重载 Nginx',
        'common.reload_success': '✅ Nginx 重载成功',
        'common.reload_failed': '❌ Nginx 重载失败',
        'common.test_config': '测试配置',
        'dashboard.conf_ok': '✅ 配置正常',
        'dashboard.conf_error': '❌ 配置错误',
        'dashboard.monitor_off': '未启用',
        'dashboard.version_update_available': '可升级',
        'dashboard.version_up_to_date': '已是最新',
        'dashboard.version_unknown': '未知',
        'dashboard.version_failed': '官方版本获取失败，请检查容器网络',
        'dashboard.version_offline': '离线缓存',
        'dashboard.version_just_now': '刚刚检查',
        'dashboard.version_minutes_ago': '{n} 分钟前检查',
        'dashboard.version_hours_ago': '{n} 小时前检查',
        'dashboard.version_new_found': '发现新版本 nginx {v}，可更新镜像',
        'settings.password_changed': '密码修改成功',
        'settings.password_mismatch': '两次密码不一致',
        'settings.monitor_preview': '🟣 0-{warn}% 正常 · 🟠 {warn}-{danger}% 警告 · 🔴 {danger}-100% 危险',
        'settings.monitor_invalid': '阈值无效: 需满足 1 ≤ 警告 < 危险 ≤ 100',
        'settings.monitor_saved': '✅ 阈值已保存，仪表盘已生效',
        'logs.cleanup_saved': '✅ 已保存：保留最近 {days} 天，单文件上限 {mb} MB',
        'logs.cleanup_saved_toast': '✅ 保留策略已更新为 {days} 天',
        'logs.cleanup_confirm': '将按当前策略删除超期日志并归档超大文件，确定继续？',
        'logs.cleanup_done': '✅ 清理完成：释放 {freed}，删除 {deleted} 个归档，裁剪 {trimmed} 个日志',
        'logs.retention_invalid': '保留天数需在 1-365 之间',
        'logs.max_size_invalid': '单文件上限需在 4-4096 MB 之间',
        'wall.link_none': '尚未生成，当前仅登录用户可访问',
        'wall.link_active': '链接已生效（只读，可随时吊销）',
        'wall.link_created': '✅ 已生成新链接，旧链接立即失效',
        'wall.link_revoked': '✅ 链接已吊销',
        'wall.link_copied': '✅ 链接已复制到剪贴板',
        'wall.link_revoke_confirm': '吊销后电视端将无法访问大屏，确定继续？',
    },
    en: {
        'common.success': 'Success',
        'common.error': 'Error',
        'common.loading': 'Loading...',
        'common.confirm_delete': 'Are you sure? This cannot be undone',
        'common.reload': 'Reload Nginx',
        'common.reload_success': '✅ Nginx reloaded successfully',
        'common.reload_failed': '❌ Nginx reload failed',
        'common.test_config': 'Test Config',
        'dashboard.conf_ok': '✅ Config OK',
        'dashboard.conf_error': '❌ Config Error',
        'dashboard.monitor_off': 'Not enabled',
        'dashboard.version_update_available': 'Update available',
        'dashboard.version_up_to_date': 'Up to date',
        'dashboard.version_unknown': 'Unknown',
        'dashboard.version_failed': 'Failed to fetch official version, check container network',
        'dashboard.version_offline': 'Offline cache',
        'dashboard.version_just_now': 'checked just now',
        'dashboard.version_minutes_ago': 'checked {n} min ago',
        'dashboard.version_hours_ago': 'checked {n} h ago',
        'dashboard.version_new_found': 'nginx {v} is available, update the image',
        'settings.password_changed': 'Password changed successfully',
        'settings.password_mismatch': 'Passwords do not match',
        'settings.monitor_preview': '🟣 0-{warn}% Normal · 🟠 {warn}-{danger}% Warning · 🔴 {danger}-100% Danger',
        'settings.monitor_invalid': 'Invalid thresholds: must satisfy 1 ≤ warn < danger ≤ 100',
        'settings.monitor_saved': '✅ Thresholds saved, dashboard updated',
        'logs.cleanup_saved': '✅ Saved: keep last {days} days, max {mb} MB per file',
        'logs.cleanup_saved_toast': '✅ Retention updated to {days} days',
        'logs.cleanup_confirm': 'This deletes expired logs and archives oversized files per current policy. Continue?',
        'logs.cleanup_done': '✅ Cleanup done: {freed} freed, {deleted} archives deleted, {trimmed} logs trimmed',
        'logs.retention_invalid': 'Retention must be between 1 and 365 days',
        'logs.max_size_invalid': 'Max file size must be between 4 and 4096 MB',
        'wall.link_none': 'Not generated — login required',
        'wall.link_active': 'Active (read-only, revocable)',
        'wall.link_created': '✅ New link generated, old one revoked',
        'wall.link_revoked': '✅ Link revoked',
        'wall.link_copied': '✅ Link copied to clipboard',
        'wall.link_revoke_confirm': 'The TV will lose access to the wall. Continue?',
    },
};

const i18n = {
    lang: window.I18N_LANG || 'zh',
    fallback: 'en',

    t(key, params = {}) {
        const dict = I18N_TRANSLATIONS[this.lang] || {};
        let text = dict[key];
        if (text === undefined && this.lang !== this.fallback) {
            text = (I18N_TRANSLATIONS[this.fallback] || {})[key];
        }
        if (text === undefined) return key;
        for (const [k, v] of Object.entries(params)) {
            text = text.replaceAll(`{${k}}`, String(v).replace(/\$/g, '$$$$'));
        }
        return text;
    },

    async switch(lang) {
        try {
            const resp = await fetch('/api/language', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ language: lang }),
            });
            if (resp.ok) {
                this.lang = lang;
                window.location.reload();
            }
        } catch (e) {
            console.error('Language switch failed:', e);
        }
    },
};

function switchLanguage(lang) {
    i18n.switch(lang);
}
