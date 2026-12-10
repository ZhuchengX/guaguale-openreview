// Toolbar button opens the settings page. No network, no other background work.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
