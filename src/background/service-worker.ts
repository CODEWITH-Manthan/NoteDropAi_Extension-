chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error: unknown) => {
  console.error('Could not enable the NoteDrop toolbar action.', error)
})
