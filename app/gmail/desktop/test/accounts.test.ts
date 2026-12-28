// Cuentas: normalización tolerante, tope, ids nuevos y cuenta heredada.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACCOUNTS,
  createAccount,
  legacyAccount,
  normalizeAccounts,
  normalizeActiveAccount,
  normalizeLabel,
} from '../src/accounts.ts';

describe('cuentas', () => {
  it('la heredada conserva id, proveedor y partición de Gmail', () => {
    assert.deepEqual(legacyAccount(), {
      id: 'gmail',
      provider: 'gmail',
      label: '',
      partition: 'persist:gmail',
    });
  });

  it('las nuevas usan m- + 8 hex y su propia partición', () => {
    const account = createAccount('outlook', []);
    assert.match(account.id, /^m-[0-9a-f]{8}$/);
    assert.equal(account.provider, 'outlook');
    assert.equal(account.label, '');
    assert.equal(account.partition, `persist:mail-${account.id}`);
    const other = createAccount('proton', [account]);
    assert.notEqual(other.id, account.id);
  });

  it('descarta cuentas inválidas, desconocidas y repetidas sin perder las válidas', () => {
    const original = console.warn;
    const avisos: string[] = [];
    console.warn = (...args: unknown[]) => avisos.push(args.map(String).join(' '));
    try {
      const result = normalizeAccounts([
        null,
        { id: 'a', provider: 'proton', label: 'Personal', partition: 'persist:mail-a' },
        { id: 'b', provider: 'desconocido', label: '', partition: 'persist:mail-b' },
        { id: 'a', provider: 'fastmail', label: '', partition: 'persist:mail-a2' },
        { id: '', provider: 'gmail', label: '', partition: 'persist:mail-c' },
        { id: 'd', provider: 'outlook', label: 42, partition: 'persist:mail-d' },
      ]);
      assert.deepEqual(result, [
        { id: 'a', provider: 'proton', label: 'Personal', partition: 'persist:mail-a' },
        { id: 'd', provider: 'outlook', label: '', partition: 'persist:mail-d' },
      ]);
      assert.ok(avisos.length >= 4);
    } finally {
      console.warn = original;
    }
  });

  it('aplica el tope MAX_ACCOUNTS = 6', () => {
    const original = console.warn;
    console.warn = () => {};
    try {
      const many = Array.from({ length: 8 }, (_, index) => ({
        id: `a${index}`,
        provider: 'gmail',
        label: '',
        partition: `persist:mail-a${index}`,
      }));
      assert.equal(MAX_ACCOUNTS, 6);
      assert.equal(normalizeAccounts(many).length, 6);
    } finally {
      console.warn = original;
    }
  });

  it('normaliza la cuenta activa y recorta nombres a 40', () => {
    const accounts = [
      { id: 'a', provider: 'proton' as const, label: '', partition: 'persist:mail-a' },
      { id: 'b', provider: 'fastmail' as const, label: '', partition: 'persist:mail-b' },
    ];
    assert.equal(normalizeActiveAccount('b', accounts), 'b');
    assert.equal(normalizeActiveAccount('x', accounts), 'a');
    assert.equal(normalizeActiveAccount(null, []), null);
    assert.equal(normalizeLabel('  hola  '), 'hola');
    assert.equal(normalizeLabel('x'.repeat(60)).length, 40);
  });

  it('valida particiones: gmail heredada persist:gmail, el resto persist:mail-<id> y sin repetir', () => {
    const original = console.warn;
    console.warn = () => {};
    try {
      const result = normalizeAccounts([
        { id: 'gmail', provider: 'gmail', label: '', partition: 'persist:gmail' },
        { id: 'm-1', provider: 'outlook', label: '', partition: 'persist:mail-m-1' },
        { id: 'm-2', provider: 'gmail', label: '', partition: 'persist:mail-m-2' },
        { id: 'm-3', provider: 'proton', label: '', partition: 'persist:otro' },
        { id: 'gmail2', provider: 'gmail', label: '', partition: 'persist:gmail' },
        { id: 'm-4', provider: 'fastmail', label: '', partition: 'persist:mail-m-4' },
        { id: 'm-5', provider: 'office', label: '', partition: 'persist:mail-m-5' },
      ]);
      assert.deepEqual(
        result.map((account) => account.id),
        ['gmail', 'm-1', 'm-2', 'm-4', 'm-5'],
      );
      const duplicates = normalizeAccounts([
        { id: 'gmail', provider: 'gmail', label: '', partition: 'persist:gmail' },
        { id: 'gmail', provider: 'gmail', label: '', partition: 'persist:gmail' },
      ]);
      assert.equal(duplicates.length, 1);
      // La heredada se repara en vez de descartarse, y conserva su nombre.
      for (const broken of [
        { provider: 'outlook', partition: 'persist:gmail' },
        { provider: 'gmail', partition: 'persist:otra' },
        { provider: 'desconocido' },
      ]) {
        assert.deepEqual(normalizeAccounts([{ id: 'gmail', label: 'Personal', ...broken }]), [
          { id: 'gmail', provider: 'gmail', label: 'Personal', partition: 'persist:gmail' },
        ]);
      }
    } finally {
      console.warn = original;
    }
  });
});
