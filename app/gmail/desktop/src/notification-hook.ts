// Script que se inyecta en la invitada para avisar cuando se pulsa una notificación de Gmail.
// La marca viaja por `console-message`, que el módulo ya escucha. Sin Electron ni estado.

/** Texto exacto del mensaje que la invitada escribe al pulsar una notificación. */
export const NOTIFICATION_CLICK_MARKER = '__sisifo_gmail_notification_click__';

/** Hook autoejecutable; una sola vez por página y sin hacer nada si no hay Notification. */
export const NOTIFICATION_HOOK = `(() => {
  if (window.__sisifoGmailHook) return;
  window.__sisifoGmailHook = true;
  const Original = window.Notification;
  if (typeof Original !== 'function') return;
  class SisifoNotification extends Original {
    constructor(...args) {
      super(...args);
      this.addEventListener('click', () => console.info('${NOTIFICATION_CLICK_MARKER}'));
    }
  }
  Object.defineProperty(SisifoNotification, 'permission', { get: () => Original.permission });
  SisifoNotification.requestPermission = Original.requestPermission.bind(Original);
  if ('maxActions' in Original) {
    Object.defineProperty(SisifoNotification, 'maxActions', { get: () => Original.maxActions });
  }
  window.Notification = SisifoNotification;
})();`;
