// Runs first in the iPhone and iPad app, which has no Electron. The desktop app's preload script gives
// the game window.desktopAPI; here the only part the game needs is where the Unity match lives.
(function () {
  'use strict';
  if (window.desktopAPI) return;
  window.desktopAPI = {
    isDesktop: false,
    platform: 'ios',
    unityMatchUrl: new URL('match-web/index.html', location.href).href
  };
  document.documentElement.classList.add('is-phone-app');
})();
