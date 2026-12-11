'use strict';
import { configs } from './configs.js';

const kTST_ID = 'treestyletab@piro.sakura.ne.jp';
const kSTATES = ['recent-tab', 'older-tab', 'oldest-tab'];

// tabId -> state we last told TST about. Lets us send only what changed.
let knownStates = new Map();
// Every update runs one after another, so TST never gets add/remove requests
// that can finish out of order.
let queue = Promise.resolve();
const pendingWindows = new Set();
let flushTimer = null;

function buildCss() {
    return `
    tab-item.recent-tab { opacity: ${configs.recentTabsOpacity} !important; }
    tab-item.older-tab  { opacity: ${configs.olderTabOpacity} !important; }
    tab-item.oldest-tab { opacity: ${configs.oldestTabOpacity} !important; }
    /* Never fade the active tab, so its highlight always shows. */
    tab-item.active { opacity: 1 !important; }
    `;
}

async function registerToTST() {
    try {
        return await browser.runtime.sendMessage(kTST_ID, {
            type: 'register-self',
            name: browser.runtime.getManifest().name,
            style: buildCss(),
            listeningTypes: ['ready', 'sidebar-show'],
        });
    } catch (e) {
        return false; // TST not available yet
    }
}

function applyConfigs(stored) {
    if (stored) Object.keys(stored).forEach(key => configs[key] = stored[key]);
}

function sendToTST(message) {
    return browser.runtime.sendMessage(kTST_ID, message).catch(() => {});
}

async function updateWindow(windowId) {
    const tabs = await browser.tabs.query({ windowId });
    // Active tab always counts as most recent, even if Firefox hasn't
    // bumped its lastAccessed yet when onActivated fires.
    tabs.sort((a, b) =>
        (b.active - a.active) || (b.lastAccessed - a.lastAccessed));

    const recentEnd = parseInt(configs.recentTabsAmount);
    const olderEnd = recentEnd + parseInt(configs.olderTabsAmount);

    const now = Date.now();
    const recentMs = parseFloat(configs.recentTabsHours) * 60 * 60 * 1000;
    const olderMs = parseFloat(configs.olderTabsDays) * 24 * 60 * 60 * 1000;

    const stateFor = configs.fadeMode === 'time'
        // A tab with a "future" timestamp (clock changed) counts as recent.
        ? tab => {
            const age = now - (tab.lastAccessed || 0);
            return (tab.active || age < recentMs) ? 'recent-tab'
                 : age < olderMs ? 'older-tab'
                 : 'oldest-tab';
        }
        : (tab, i) => i < recentEnd ? 'recent-tab'
                    : i < olderEnd ? 'older-tab'
                    : 'oldest-tab';

    const toRemove = new Map(kSTATES.map(s => [s, []]));
    const toAdd = new Map(kSTATES.map(s => [s, []]));

    tabs.forEach((tab, i) => {
        const wanted = stateFor(tab, i);
        const current = knownStates.get(tab.id);
        if (current === wanted) return;
        // Unknown tab: clear every state in case TST has a stale one.
        if (current === undefined) kSTATES.forEach(s => toRemove.get(s).push(tab.id));
        else toRemove.get(current).push(tab.id);
        toAdd.get(wanted).push(tab.id);
        knownStates.set(tab.id, wanted);
    });

    // Removals first, each awaited, then additions.
    for (const [state, ids] of toRemove)
        if (ids.length) await sendToTST({ type: 'remove-tab-state', tabs: ids, state });
    for (const [state, ids] of toAdd)
        if (ids.length) await sendToTST({ type: 'add-tab-state', tabs: ids, state });
}

function scheduleUpdate(windowId) {
    if (windowId === undefined || windowId === browser.windows.WINDOW_ID_NONE) return;
    pendingWindows.add(windowId);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
        const ids = [...pendingWindows];
        pendingWindows.clear();
        queue = queue.then(async () => {
            for (const id of ids) {
                try { await updateWindow(id); } catch (e) { console.error(e); }
            }
        });
    }, 50);
}

async function refreshAllWindows({ forget = false } = {}) {
    if (forget) knownStates = new Map();
    const windows = await browser.windows.getAll({ windowTypes: ['normal'] });
    windows.forEach(w => scheduleUpdate(w.id));
}

async function init() {
    applyConfigs(await browser.storage.local.get());
    await registerToTST();
    await refreshAllWindows({ forget: true });
}

// TST (re)started or its sidebar was reopened: its tab states may be gone,
// so forget what we think it has and resend everything.
browser.runtime.onMessageExternal.addListener((message, sender) => {
    if (sender.id !== kTST_ID) return;
    if (message.type === 'ready') init();
    else if (message.type === 'sidebar-show') refreshAllWindows({ forget: true });
});

browser.runtime.onMessage.addListener(request => {
    if ('updateFadedTabsConfigs' in request) {
        applyConfigs(request.updateFadedTabsConfigs);
        registerToTST(); // opacity values live in the CSS, so re-send it
        refreshAllWindows();
    }
});

browser.tabs.onActivated.addListener(info => scheduleUpdate(info.windowId));
browser.tabs.onCreated.addListener(tab => scheduleUpdate(tab.windowId));
browser.tabs.onRemoved.addListener((tabId, info) => {
    knownStates.delete(tabId);
    scheduleUpdate(info.windowId);
});
browser.tabs.onAttached.addListener((tabId, info) => {
    knownStates.delete(tabId);
    scheduleUpdate(info.newWindowId);
});
browser.tabs.onDetached.addListener((tabId, info) => scheduleUpdate(info.oldWindowId));

// In time mode, tabs age without any tab event, so re-check periodically.
// Only tabs that crossed a threshold get updated.
setInterval(() => {
    if (configs.fadeMode === 'time') refreshAllWindows();
}, 5 * 60 * 1000);

init();
