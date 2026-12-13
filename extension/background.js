chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
  console.warn('Relay could not associate the toolbar button with its side panel.');
});
