/**
 * AEGIS — Submódulo de Finanzas: Ayuda contextual y desgloses explicativos "?"
 * Delega al componente unificado `components/help.js` para asegurar simetría y cero desbordes.
 */

import { h } from '../../dom.js';
import { buildHelpQBtn as buildUnifiedHelpQBtn, openHelpModal, openHelpPopover } from '../../components/help.js';
import { trText } from './icons.js';

export function openFinanceExplainModal({
  title,
  subtitle = '',
  explanation = '',
  summary = '',
  formula = '',
  note = '',
  example = '',
  icon = 'wallet',
  items = [],
  totalLabel = '',
} = {}) {
  openHelpModal({
    title: title || trText('Explicación rápida', 'Quick explanation'),
    sectionLabel: trText('Finanzas · Cómo funciona', 'Finance · How it works'),
    summary: summary || explanation || trText('Resumen de este indicador.', 'Summary of this metric.'),
    note: note || example || formula || '',
    icon,
    items,
    subtitle,
    totalLabel: totalLabel || trText('Total analizado', 'Analyzed total'),
  });
}

export function buildHelpQBtn({
  title,
  subtitle = '',
  explanation = '',
  summary = '',
  formula = '',
  note = '',
  example = '',
  icon = 'wallet',
  items = [],
  tooltip = '',
} = {}) {
  const tip = tooltip || title || trText('Ver ayuda rápida', 'View quick help');
  return buildUnifiedHelpQBtn({
    title,
    sectionLabel: trText('Finanzas · Guía rápida', 'Finance · Quick guide'),
    summary: summary || explanation,
    note: note || example || formula,
    icon,
    items,
    subtitle,
    tooltip: tip,
  });
}

export function openDueDayExplainModal(contextLabel = trText('este vencimiento', 'this due item'), anchorEl = null) {
  const spec = {
    title: trText('¿Por qué pedir el "Día del mes"?', 'Why ask for "Day of month"?'),
    icon: 'calendar',
    summary: trText(
      `Para ${contextLabel}, guardar un día fijo (1–31) calcula automáticamente todos los próximos vencimientos cada mes.`,
      `Saving a fixed day (1–31) for ${contextLabel} auto-calculates upcoming due dates every month.`
    ),
    note: trText(
      'Ej: si pones día 10, se programa el 10 de cada mes; si pones 31 en febrero, se ajusta solo al último día.',
      'Ex: day 10 schedules the 10th monthly; day 31 adjusts cleanly in shorter months.'
    ),
  };
  if (anchorEl) openHelpPopover(spec, anchorEl);
  else openHelpModal(spec);
}

export function buildDueDayHelpBtn(contextLabel = trText('esta obligación', 'this obligation')) {
  return buildUnifiedHelpQBtn({
    title: trText('¿Por qué pedir el "Día del mes"?', 'Why ask for "Day of month"?'),
    sectionLabel: trText('Finanzas · Guía rápida', 'Finance · Quick guide'),
    icon: 'calendar',
    summary: trText(
      `Para ${contextLabel}, guardar un día fijo (1–31) calcula automáticamente todos los próximos vencimientos cada mes.`,
      `Saving a fixed day (1–31) for ${contextLabel} auto-calculates upcoming due dates every month.`
    ),
    note: trText(
      'Ej: si pones día 10, se programa el 10 de cada mes; si pones 31 en febrero, se ajusta solo al último día.',
      'Ex: day 10 schedules the 10th monthly; day 31 adjusts cleanly in shorter months.'
    ),
    tooltip: trText('¿Por qué se usa "Día del mes"?', 'Why use "Day of month"?'),
  });
}
