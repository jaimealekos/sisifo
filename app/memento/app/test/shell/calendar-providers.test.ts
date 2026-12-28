// Pruebas puras del catálogo de proveedores.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALENDAR_PROVIDERS,
  completeNextcloudServer,
  emptySearchMessage,
  providerById,
  providerUsesEmail,
  resolveProviderServer,
  validateIcsUrl,
  validateProviderFields,
} from '../../src/shell/calendar-providers.ts';

describe('catálogo de proveedores', () => {
  it('define los siete proveedores con sus servidores, campos y ayudas', () => {
    const byId = new Map(CALENDAR_PROVIDERS.map((provider) => [provider.id, provider]));
    assert.deepEqual([...byId.keys()], ['google', 'icloud', 'nextcloud', 'zoho', 'fastmail', 'caldav', 'ics']);

    assert.equal(providerById('google').name, 'Google Calendar');
    assert.equal(providerById('google').kind, 'google');
    assert.equal(providerById('google').askServer, false);

    assert.equal(providerById('icloud').name, 'iCloud');
    assert.equal(providerById('icloud').server, 'https://caldav.icloud.com/');
    assert.match(providerById('icloud').help, /account\.apple\.com/);
    assert.match(providerById('icloud').help, /Contraseñas de apps/);

    assert.equal(providerById('nextcloud').name, 'Nextcloud');
    assert.equal(providerById('nextcloud').askServer, true);
    assert.equal(providerById('nextcloud').userLabel, 'Usuario');
    assert.match(providerById('nextcloud').help, /contraseña de aplicación/i);
    assert.match(providerById('nextcloud').help, /Ajustes → Seguridad/);

    assert.equal(providerById('zoho').name, 'Zoho Calendar');
    assert.equal(providerById('zoho').server, 'https://calendar.zoho.eu/caldav/');
    assert.equal(providerById('zoho').askServer, true);
    assert.match(providerById('zoho').help, /contraseña de aplicación de Zoho/);

    assert.equal(providerById('fastmail').name, 'Fastmail');
    assert.equal(providerById('fastmail').server, 'https://caldav.fastmail.com/dav/');
    assert.match(providerById('fastmail').help, /Settings → Privacy & Security/);

    assert.equal(providerById('caldav').name, 'Otro servidor CalDAV');
    assert.equal(providerById('caldav').askServer, true);

    assert.equal(providerById('ics').name, 'Solo ver un calendario (.ics)');
    assert.equal(providerById('ics').kind, 'ics');
  });
});

describe('completar servidor de Nextcloud', () => {
  it('añade https y /remote.php/dav/ respetando subcarpetas', () => {
    assert.equal(completeNextcloudServer('nube.ejemplo.com'), 'https://nube.ejemplo.com/remote.php/dav/');
    assert.equal(completeNextcloudServer('nube.ejemplo.com/nextcloud'), 'https://nube.ejemplo.com/nextcloud/remote.php/dav/');
    assert.equal(completeNextcloudServer('https://nube.ejemplo.com/nextcloud/'), 'https://nube.ejemplo.com/nextcloud/remote.php/dav/');
    assert.equal(completeNextcloudServer('https://nube.ejemplo.com/remote.php/dav'), 'https://nube.ejemplo.com/remote.php/dav/');
    assert.equal(completeNextcloudServer('https://nube.ejemplo.com/remote.php/dav/'), 'https://nube.ejemplo.com/remote.php/dav/');
  });
});

describe('validación de datos', () => {
  it('solo exige correo en iCloud, Zoho y Fastmail; en Nextcloud y CalDAV basta un usuario', () => {
    const icloud = providerById('icloud');
    assert.match(validateProviderFields(icloud, { username: 'ana', password: 'p', server: '' }) ?? '', /correo no es válido/);
    assert.equal(validateProviderFields(icloud, { username: 'ana@x.es', password: 'p', server: '' }), null);

    const nextcloud = providerById('nextcloud');
    assert.equal(
      validateProviderFields(nextcloud, { username: 'ana', password: 'p', server: 'nube.ejemplo.com' }),
      null,
    );
    assert.match(validateProviderFields(nextcloud, { username: '', password: 'p', server: 'nube.ejemplo.com' }) ?? '', /usuario/);

    const caldav = providerById('caldav');
    assert.equal(validateProviderFields(caldav, { username: 'ana', password: 'p', server: 'https://x.example/' }), null);
    assert.match(validateProviderFields(caldav, { username: '', password: 'p', server: 'https://x.example/' }) ?? '', /usuario/);

    const zoho = providerById('zoho');
    assert.match(validateProviderFields(zoho, { username: 'ana', password: 'p', server: '' }) ?? '', /correo no es válido/);
    assert.equal(validateProviderFields(zoho, { username: 'ana@x.es', password: 'p', server: '' }), null);
  });

  it('rechaza http:// salvo localhost y 127.0.0.1 con un mensaje claro', () => {
    for (const id of ['nextcloud', 'zoho', 'caldav'] as const) {
      const provider = providerById(id);
      const insecure = validateProviderFields(provider, {
        username: id === 'nextcloud' || id === 'caldav' ? 'ana' : 'ana@x.es',
        password: 'p',
        server: 'http://nube.ejemplo.com',
      });
      assert.match(insecure ?? '', /https:\/\//, `${id} debería rechazar http`);
    }

    const caldav = providerById('caldav');
    assert.equal(validateProviderFields(caldav, { username: 'ana', password: 'p', server: 'http://localhost:5232/' }), null);
    assert.equal(validateProviderFields(caldav, { username: 'ana', password: 'p', server: 'http://127.0.0.1:5232/' }), null);
    assert.match(
      validateProviderFields(caldav, { username: 'ana', password: 'p', server: 'http://192.168.1.5/' }) ?? '',
      /https:\/\//,
    );
  });

  it('completa la dirección de Nextcloud al resolver el servidor', () => {
    const nextcloud = providerById('nextcloud');
    assert.equal(resolveProviderServer(nextcloud, 'nube.ejemplo.com'), 'https://nube.ejemplo.com/remote.php/dav/');
    assert.equal(resolveProviderServer(nextcloud, 'nube.ejemplo.com/nextcloud'), 'https://nube.ejemplo.com/nextcloud/remote.php/dav/');
  });

  it('el mensaje de búsqueda vacía nombra al proveedor y solo menciona Zoho en Zoho', () => {
    for (const provider of CALENDAR_PROVIDERS) {
      const message = emptySearchMessage(provider);
      if (provider.id === 'zoho') {
        assert.match(message, /Zoho/);
      } else {
        assert.doesNotMatch(message, /Zoho/, `${provider.id} no debería hablar de Zoho`);
      }
    }
    assert.doesNotMatch(emptySearchMessage(providerById('icloud')), /Servidor/);
    assert.doesNotMatch(emptySearchMessage(providerById('fastmail')), /Servidor/);
  });

  it('la lista de proveedores con correo y la validación .ics son únicas', () => {
    assert.deepEqual(
      CALENDAR_PROVIDERS.filter((provider) => providerUsesEmail(provider)).map((provider) => provider.id),
      ['icloud', 'zoho', 'fastmail'],
    );
    assert.equal(validateIcsUrl('https://example.com/a.ics'), null);
    assert.equal(validateIcsUrl('webcal://example.com/a.ics'), null);
    assert.match(validateIcsUrl('ftp://example.com/a.ics') ?? '', /https:\/\/ o webcal:\/\//);
  });
});
