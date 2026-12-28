// Editor de listas etiquetadas (correos, teléfonos y webs) según las capacidades de la libreta.
import type { Capabilities, Labeled, LabelKind } from '@contactos/core';
import { Button, IconButton } from '@suite/ui';
import { t } from '../i18n/index.ts';
import { kindLabelKey } from '../shell/labels.ts';
import {
  canAddEmail,
  defaultEmailKind,
  defaultPhoneKind,
  defaultUrlKind,
  emailKindOptions,
  emailLabelAllowed,
  phoneKindOptions,
  showCustomLabel,
  urlKindOptions,
} from './rules.ts';

export function LabeledListEditor(p: {
  caps: Capabilities;
  field: 'emails' | 'phones' | 'urls';
  label: string;
  addLabel: string;
  value: Labeled[];
  onChange(next: Labeled[]): void;
}) {
  const max = p.field === 'emails' ? p.caps.maxEmails : null;
  const canAdd = max === null || canAddEmail(p.caps, p.value.length);
  const kindOptions = (current: LabelKind): LabelKind[] => {
    if (p.field === 'emails') return emailLabelAllowed(p.caps) ? emailKindOptions(p.caps, current) : [];
    if (p.field === 'phones') return phoneKindOptions(p.caps, current);
    return urlKindOptions(p.caps, current);
  };

  const update = (index: number, patch: Partial<Labeled>) => {
    p.onChange(p.value.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const remove = (index: number) => {
    p.onChange(p.value.filter((_, i) => i !== index));
  };

  const add = () => {
    if (!canAdd) return;
    const kind =
      p.field === 'emails'
        ? defaultEmailKind(p.caps)
        : p.field === 'phones'
          ? defaultPhoneKind(p.caps)
          : defaultUrlKind(p.caps);
    p.onChange([...p.value, { value: '', kind, label: null }]);
  };

  const inputType = p.field === 'emails' ? 'email' : p.field === 'phones' ? 'tel' : 'url';

  return (
    <div className="editor-list">
      {p.value.map((item, index) => {
        const options = kindOptions(item.kind);
        const custom = showCustomLabel(p.caps, item.kind) && options.length > 0;
        return (
          <div className="editor-list-row" key={index}>
            <input
              className="editor-input"
              type={inputType}
              aria-label={t('{field} {n}', { field: p.label, n: index + 1 })}
              value={item.value}
              onChange={(event) => update(index, { value: event.target.value })}
            />
            {options.length > 0 ? (
              <select
                className="editor-select"
                aria-label={t('Etiqueta de {field} {n}', { field: p.label, n: index + 1 })}
                value={item.kind}
                onChange={(event) => {
                  const nextKind = event.target.value as LabelKind;
                  update(index, {
                    kind: nextKind,
                    label: nextKind === 'custom' ? (item.label ?? '') : null,
                  });
                }}
              >
                {options.map((option) => (
                  <option key={option} value={option}>
                    {t(kindLabelKey(option))}
                  </option>
                ))}
              </select>
            ) : null}
            {custom ? (
              <input
                className="editor-input editor-custom-label"
                type="text"
                aria-label={t('Etiqueta personalizada de {field} {n}', { field: p.label, n: index + 1 })}
                value={item.label ?? ''}
                onChange={(event) => update(index, { label: event.target.value })}
              />
            ) : null}
            <IconButton
              icon="x"
              size="sm"
              label={t('Quitar {field} {n}', { field: p.label, n: index + 1 })}
              onClick={() => remove(index)}
            />
          </div>
        );
      })}
      <div className="editor-list-footer">
        <Button variant="secondary" icon="plus" disabled={!canAdd} onClick={add}>
          {p.addLabel}
        </Button>
        {max !== null ? (
          <span className="editor-hint">{t('Máximo {count} correos.', { count: max })}</span>
        ) : null}
      </div>
    </div>
  );
}
