// Reglas puras de correo: proveedores, agente de usuario, navegación, no leídos,
// cuenta desde el título, permisos y zoom. Sin Electron ni red.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  chromeUserAgent,
  classifyNavigation,
  isAllowedPermission,
  isAllowedWebviewSrc,
  isLoginUrl,
  unreadFromTitle,
  unreadStatus,
  accountFromTitle,
  clampZoom,
} from '../src/policy.ts';
import { PROVIDERS, isProviderId, providerById } from '../src/providers.ts';

const UA_CON_SISIFO =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Sisifo/0.1.0 Chrome/146.0.7680.31 Electron/44.5.1 Safari/537.36';
const UA_LIMPIO =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/146.0.7680.31 Safari/537.36';

describe('proveedores', () => {
  it('publica los cinco proveedores con sus URL y hosts', () => {
    assert.deepEqual(PROVIDERS.map((provider) => provider.id), [
      'gmail',
      'outlook',
      'office',
      'proton',
      'fastmail',
    ]);
    assert.equal(providerById('outlook').home, 'https://outlook.live.com/mail/0/');
    assert.equal(
      providerById('outlook').compose,
      'https://outlook.live.com/mail/0/deeplink/compose',
    );
    assert.equal(providerById('office').compose, 'https://outlook.office.com/mail/deeplink/compose');
    assert.equal(providerById('proton').compose, null);
    assert.equal(providerById('fastmail').compose, 'https://app.fastmail.com/mail/compose');
    assert.equal(providerById('gmail').compose, 'https://mail.google.com/mail/u/0/#inbox?compose=new');
    assert.equal(isProviderId('gmail'), true);
    assert.equal(isProviderId('otro'), false);
  });
});

describe('chromeUserAgent', () => {
  it('quita Sisifo y Electron del ejemplo del contrato', () => {
    assert.equal(chromeUserAgent(UA_CON_SISIFO), UA_LIMPIO);
  });

  it('sin Sisifo también quita Electron', () => {
    const ua = 'Mozilla/5.0 Sisifo/0.1.0 Chrome/146.0 Electron/44.5.1 Safari/537.36';
    assert.equal(chromeUserAgent(ua), 'Mozilla/5.0 Chrome/146.0 Safari/537.36');
  });

  it('un ua ya limpio se devuelve recortado e igual', () => {
    assert.equal(chromeUserAgent(`  ${UA_LIMPIO}  `), UA_LIMPIO);
  });
});

describe('classifyNavigation', () => {
  it('navega dentro los hosts internos de Gmail y Google', () => {
    assert.deepEqual(classifyNavigation('https://mail.google.com/mail/u/0/#inbox'), { kind: 'in-app' });
    assert.deepEqual(classifyNavigation('https://accounts.google.com/v3/signin/identifier?x=1'), {
      kind: 'in-app',
    });
    assert.deepEqual(classifyNavigation('https://www.google.com/accounts/SetSID'), { kind: 'in-app' });
    assert.deepEqual(classifyNavigation('HTTPS://MAIL.GOOGLE.COM/'), { kind: 'in-app' });
  });

  it('desenvuelve los enlaces /url de Google solo en Gmail', () => {
    const wrapped = 'https://www.google.com/url?q=https%3A%2F%2Fejemplo.org%2Fa%3Fb%3D1&sa=D';
    assert.deepEqual(classifyNavigation(wrapped), {
      kind: 'external',
      url: 'https://ejemplo.org/a?b=1',
    });
    assert.deepEqual(classifyNavigation(wrapped, 'outlook'), {
      kind: 'external',
      url: wrapped,
    });
  });

  it('abre fuera el resto de http(s) y mailto y compara hosts exactos', () => {
    assert.deepEqual(classifyNavigation('https://ejemplo.org/'), {
      kind: 'external',
      url: 'https://ejemplo.org/',
    });
    assert.deepEqual(classifyNavigation('mailto:a@b.c'), { kind: 'external', url: 'mailto:a@b.c' });
    assert.deepEqual(classifyNavigation('https://mail.google.com.evil.com/'), {
      kind: 'external',
      url: 'https://mail.google.com.evil.com/',
    });
    assert.deepEqual(classifyNavigation('https://evil-outlook.live.com/', 'outlook'), {
      kind: 'external',
      url: 'https://evil-outlook.live.com/',
    });
  });

  it('bloquea protocolos desconocidos y URLs no parseables', () => {
    assert.deepEqual(classifyNavigation('javascript:alert(1)'), { kind: 'block' });
    assert.deepEqual(classifyNavigation('about:blank'), { kind: 'block' });
    assert.deepEqual(classifyNavigation('file:///C:/x'), { kind: 'block' });
    assert.deepEqual(classifyNavigation('no es url'), { kind: 'block' });
  });

  it('desde un inicio de sesión deja pasar https de empresa; desde correo no', () => {
    assert.deepEqual(
      classifyNavigation('https://adfs.empresa.com/login', 'office', 'https://login.microsoftonline.com/common'),
      { kind: 'in-app' },
    );
    assert.deepEqual(
      classifyNavigation('https://adfs.empresa.com/login', 'office', 'https://outlook.office.com/mail/'),
      { kind: 'external', url: 'https://adfs.empresa.com/login' },
    );
    assert.deepEqual(
      classifyNavigation('https://outlook.live.com/mail/0/', 'outlook', 'https://login.live.com/'),
      { kind: 'in-app' },
    );
  });

  it('los hosts internos de Microsoft solo valen fuera de una página de correo', () => {
    assert.deepEqual(
      classifyNavigation('https://account.microsoft.com/', 'outlook', 'https://login.microsoftonline.com/'),
      { kind: 'in-app' },
    );
    assert.deepEqual(
      classifyNavigation('https://www.microsoft.com/es', 'outlook', 'https://outlook.live.com/mail/0/'),
      { kind: 'external', url: 'https://www.microsoft.com/es' },
    );
  });
});

describe('isLoginUrl e isAllowedWebviewSrc', () => {
  it('reconoce las pantallas de inicio de sesión por proveedor', () => {
    assert.equal(isLoginUrl('https://accounts.google.com/v3/signin/identifier'), true);
    assert.equal(isLoginUrl('https://mail.google.com/mail/u/0/'), false);
    assert.equal(isLoginUrl('no es url'), false);
    assert.equal(isLoginUrl('https://login.microsoftonline.com/common', 'office'), true);
    assert.equal(isLoginUrl('https://accounts.google.com/', 'outlook'), false);
    assert.equal(isLoginUrl('https://account.proton.me/login', 'proton'), true);
  });

  it('solo admite https de hosts del proveedor', () => {
    assert.equal(isAllowedWebviewSrc('https://mail.google.com/mail/u/0/'), true);
    assert.equal(isAllowedWebviewSrc('http://mail.google.com/mail/u/0/'), false);
    assert.equal(isAllowedWebviewSrc('https://ejemplo.org/'), false);
    assert.equal(isAllowedWebviewSrc('https://outlook.live.com/mail/0/', 'outlook'), true);
    assert.equal(isAllowedWebviewSrc('https://mail.google.com.evil.com/', 'gmail'), false);
    assert.equal(isAllowedWebviewSrc('https://evil-outlook.live.com/', 'outlook'), false);
  });
});

describe('unreadFromTitle y unreadStatus', () => {
  it('lee el recuento de Gmail con sus etiquetas', () => {
    assert.equal(unreadFromTitle('Recibidos (12) - usuario@x.com - Gmail', null), 12);
    assert.equal(unreadFromTitle('Inbox (1.234) - a@b.c - Gmail', null), 1234);
    assert.equal(unreadFromTitle('Bandeja de entrada (3) - a@b.c - Gmail', null), 3);
    assert.equal(unreadFromTitle('INBOX (7) - a@b.c - Gmail', null), 7);
  });

  it('sin paréntesis en Gmail pone 0 y en otras etiquetas conserva el anterior', () => {
    assert.equal(unreadFromTitle('Recibidos - a@b.c - Gmail', 5), 0);
    assert.equal(unreadFromTitle('Enviados - a@b.c - Gmail', 5), 5);
    assert.equal(unreadFromTitle('Gmail', null), null);
  });

  it('los demás proveedores leen (n) al principio o tras la etiqueta', () => {
    assert.equal(unreadFromTitle('(5) Bandeja de entrada - a@b.c', null, 'outlook'), 5);
    assert.equal(unreadFromTitle('Recibidos (7) - a@b.c', null, 'office'), 7);
    assert.equal(unreadFromTitle('Inbox (1.234) - a@b.c', null, 'fastmail'), 1234);
    assert.equal(unreadFromTitle('Recibidos - a@b.c', 5, 'proton'), 0);
    assert.equal(unreadFromTitle('Asunto del correo - a@b.c', 5, 'outlook'), 5);
    assert.equal(unreadFromTitle('Inbox cleanup tips', 5, 'outlook'), 5);
    assert.equal(unreadFromTitle('Inbox-zero: consejos', 5, 'outlook'), 5);
    assert.equal(unreadFromTitle('Recibidos (1\u00a0234) - a@b.c', 5, 'outlook'), 1234);
    assert.equal(unreadFromTitle('Inbox', 5, 'outlook'), 0);
    assert.equal(unreadFromTitle('Recibidos: aviso', 5, 'outlook'), 0);
  });

  it('traduce el recuento al estado del rail', () => {
    assert.deepEqual(unreadStatus(null), { badge: 'none', detail: '' });
    assert.deepEqual(unreadStatus(0), { badge: 'none', detail: '' });
    assert.deepEqual(unreadStatus(1), { badge: 'pending', detail: '1 sin leer' });
    assert.deepEqual(unreadStatus(42), { badge: 'pending', detail: '42 sin leer' });
  });
});

describe('accountFromTitle', () => {
  it('encuentra el primer segmento con forma de correo', () => {
    assert.equal(accountFromTitle('Recibidos (3) - usuario@x.com - Gmail'), 'usuario@x.com');
    assert.equal(accountFromTitle('Gmail'), null);
  });
});

describe('isAllowedPermission y clampZoom', () => {
  it('solo permite los permisos del contrato en un host de correo del proveedor', () => {
    assert.equal(isAllowedPermission('notifications', 'https://mail.google.com'), true);
    assert.equal(isAllowedPermission('media', 'https://mail.google.com'), false);
    assert.equal(isAllowedPermission('notifications', 'https://ejemplo.org'), false);
    assert.equal(isAllowedPermission('notifications', ''), false);
    assert.equal(isAllowedPermission('notifications', 'https://outlook.live.com', 'outlook'), true);
    assert.equal(isAllowedPermission('notifications', 'https://login.live.com', 'outlook'), false);
  });

  it('redondea al paso y acota el zoom', () => {
    assert.equal(clampZoom(Number.NaN), 0);
    assert.equal(clampZoom(0.7), 0.5);
    assert.equal(clampZoom(-10), -3);
    assert.equal(clampZoom(9), 4);
  });
});
