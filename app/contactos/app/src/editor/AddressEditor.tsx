// Editor de direcciones postales.
import type { Capabilities, LabelKind, PostalAddress } from '@contactos/core';
import { Button, IconButton } from '@suite/ui';
import { t } from '../i18n/index.ts';
import { kindLabelKey } from '../shell/labels.ts';
import { addressKindOptions, defaultAddressKind, showCustomLabel } from './rules.ts';

export function AddressEditor(p: {
  caps: Capabilities;
  value: PostalAddress[];
  onChange(next: PostalAddress[]): void;
}) {
  const update = (index: number, patch: Partial<PostalAddress>) => {
    p.onChange(p.value.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const add = () => {
    p.onChange([
      ...p.value,
      { street: '', city: '', region: '', postalCode: '', country: '', kind: defaultAddressKind(p.caps), label: null },
    ]);
  };

  return (
    <div className="editor-list">
      {p.value.map((item, index) => {
        const options = addressKindOptions(p.caps, item.kind);
        const n = index + 1;
        return (
          <div className="editor-address" key={index}>
            <div className="editor-address-head">
              <select
                className="editor-select"
                aria-label={t('Tipo de dirección {n}', { n })}
                value={item.kind}
                onChange={(event) => {
                  const kind = event.target.value as LabelKind;
                  update(index, { kind, label: kind === 'custom' ? (item.label ?? '') : null });
                }}
              >
                {options.map((option) => (
                  <option key={option} value={option}>
                    {t(kindLabelKey(option))}
                  </option>
                ))}
              </select>
              {showCustomLabel(p.caps, item.kind) ? (
                <input
                  className="editor-input"
                  type="text"
                  aria-label={t('Etiqueta personalizada de dirección {n}', { n })}
                  value={item.label ?? ''}
                  onChange={(event) => update(index, { label: event.target.value })}
                />
              ) : null}
              <IconButton
                icon="x"
                size="sm"
                label={t('Quitar dirección {n}', { n })}
                onClick={() => p.onChange(p.value.filter((_, i) => i !== index))}
              />
            </div>
            <input
              className="editor-input"
              type="text"
              aria-label={t('Calle de dirección {n}', { n })}
              placeholder={t('Calle')}
              value={item.street}
              onChange={(event) => update(index, { street: event.target.value })}
            />
            <div className="editor-address-grid">
              <input
                className="editor-input"
                type="text"
                aria-label={t('Ciudad de dirección {n}', { n })}
                placeholder={t('Ciudad')}
                value={item.city}
                onChange={(event) => update(index, { city: event.target.value })}
              />
              <input
                className="editor-input"
                type="text"
                aria-label={t('Provincia de dirección {n}', { n })}
                placeholder={t('Provincia')}
                value={item.region}
                onChange={(event) => update(index, { region: event.target.value })}
              />
              <input
                className="editor-input"
                type="text"
                aria-label={t('Código postal de dirección {n}', { n })}
                placeholder={t('Código postal')}
                value={item.postalCode}
                onChange={(event) => update(index, { postalCode: event.target.value })}
              />
              <input
                className="editor-input"
                type="text"
                aria-label={t('País de dirección {n}', { n })}
                placeholder={t('País')}
                value={item.country}
                onChange={(event) => update(index, { country: event.target.value })}
              />
            </div>
          </div>
        );
      })}
      <Button variant="secondary" icon="plus" onClick={add}>
        {t('Añadir dirección')}
      </Button>
    </div>
  );
}
