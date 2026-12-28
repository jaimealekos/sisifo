// Fila de repetición de la ficha de evento.
import { useState } from 'react';
import { zonedParts } from '@memento/core';
import type { RecurrenceRule } from '@memento/core';
import { Icon } from '../components/index.ts';
import { t } from '../i18n/index.ts';
import { recurrenceText, weekdayCode } from './recurrenceText.ts';
import { RepeatCustomPanel } from './RepeatCustomPanel.tsx';
import { buildRule, fieldsOf, kindOf, makeRule, ordinal, type RepeatFields, type RepeatKind } from './repeatRule.ts';

export function RepeatSection(p: {
  rule: RecurrenceRule | null;
  start: number;
  tz: string;
  onChange(rule: RecurrenceRule | null): void;
  error: string | null;
}) {
  const startParts = zonedParts(p.start, p.tz);
  const weekday = weekdayCode(startParts.weekday);
  const ruleKey = JSON.stringify(p.rule);
  const [customOpen, setCustomOpen] = useState(false);
  const [fields, setFields] = useState<RepeatFields>(() => fieldsOf(p.rule, p.tz, weekday));
  const [syncedKey, setSyncedKey] = useState(ruleKey);

  // La regla manda: si llega de fuera (lenguaje natural), el panel se rehace desde ella.
  if (syncedKey !== ruleKey) {
    setSyncedKey(ruleKey);
    setFields(fieldsOf(p.rule, p.tz, weekday));
  }
  const kind: RepeatKind = customOpen ? 'custom' : kindOf(p.rule);

  const emit = (rule: RecurrenceRule | null, nextFields: RepeatFields) => {
    setFields(nextFields);
    setSyncedKey(JSON.stringify(rule));
    p.onChange(rule);
  };

  const rules: Record<Exclude<RepeatKind, 'none' | 'custom'>, RecurrenceRule> = {
    daily: makeRule('DAILY', 1, [], null, null),
    weekly: makeRule('WEEKLY', 1, [weekday], null, null),
    monthlyDay: makeRule('MONTHLY', 1, [], startParts.day, null),
    monthlyPos: makeRule('MONTHLY', 1, [], null, { pos: ordinal(startParts.day), day: weekday }),
    yearly: makeRule('YEARLY', 1, [], null, null),
    weekdays: makeRule('WEEKLY', 1, ['MO', 'TU', 'WE', 'TH', 'FR'], null, null),
  };

  const choose = (next: RepeatKind) => {
    setCustomOpen(next === 'custom');
    if (next === 'custom') {
      emit(buildRule(fields, startParts.day, p.tz), fields);
      return;
    }
    const rule = next === 'none' ? null : rules[next];
    emit(rule, fieldsOf(rule, p.tz, weekday));
  };

  const text = (rule: RecurrenceRule) => recurrenceText(rule, p.start, p.tz);

  return (
    <span className="event-sheet-value event-sheet-select">
      <select
        className="event-sheet-field"
        aria-label={t('Repetición')}
        value={kind}
        onChange={(event) => choose(event.target.value as RepeatKind)}
      >
        <option value="none">{t('No se repite')}</option>
        <option value="daily">{text(rules.daily)}</option>
        <option value="weekly">{text(rules.weekly)}</option>
        <option value="monthlyDay">{text(rules.monthlyDay)}</option>
        <option value="monthlyPos">{text(rules.monthlyPos)}</option>
        <option value="yearly">{text(rules.yearly)}</option>
        <option value="weekdays">{t('Cada día laborable (lun–vie)')}</option>
        <option value="custom">{t('Personalizada…')}</option>
      </select>
      <Icon name="chevron-down" size={14} className="event-sheet-select-chevron" aria-hidden="true" />
      {kind === 'custom' ? (
        <RepeatCustomPanel
          fields={fields}
          onChange={(next) => emit(buildRule(next, startParts.day, p.tz), next)}
        />
      ) : null}
      {p.error !== null ? (
        <span className="event-sheet-error" role="alert">
          <Icon name="circle-alert" size={14} />
          {p.error}
        </span>
      ) : null}
    </span>
  );
}
