import { configs } from '../configs.js';

// Translated labels (missing translations fall back to English).
for (const el of document.querySelectorAll('[data-i18n]'))
    el.textContent = browser.i18n.getMessage(el.dataset.i18n);

function showModeOptions() {
    document.body.dataset.mode = configs.fadeMode;
}

function save() {
    browser.storage.local.set(configs);
    browser.runtime.sendMessage({ updateFadedTabsConfigs: configs });
}

browser.storage.local.get().then(stored => {
    Object.keys(stored).forEach(key => configs[key] = stored[key]);

    for (const key of Object.keys(configs)) {
        const input = document.getElementById(key);
        if (!input) continue;
        input.value = configs[key];
        const event = input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(event, () => {
            configs[key] = input.value;
            showModeOptions();
            save();
        });
    }
    showModeOptions();
});
