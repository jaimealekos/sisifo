// Tira de actividad de las últimas 24 h en cubos de media hora
//.
import { formatHourMinute, type ActivityBucket } from './sync-model.ts';
import { t } from '../../../i18n/index.ts';

export function ActivityStrip(p: { buckets: ActivityBucket[] }) {
  const max = Math.max(1, ...p.buckets.map((bucket) => Math.max(bucket.up, bucket.down)));
  return (
    <section className="sync-activity" aria-label={t('Actividad de las últimas 24 horas')}>
      <div className="sync-activity-strip">
        {p.buckets.map((bucket) => (
          <div className="sync-activity-col" key={bucket.start} title={bucketTitle(bucket)}>
            <div className="sync-activity-half is-up">
              <span
                className="sync-activity-bar is-up"
                style={{ height: `${(bucket.up / max) * 100}%`, minHeight: bucket.up > 0 ? 2 : undefined }}
              />
            </div>
            <div className="sync-activity-baseline" />
            <div className="sync-activity-half is-down">
              <span
                className="sync-activity-bar is-down"
                style={{ height: `${(bucket.down / max) * 100}%`, minHeight: bucket.down > 0 ? 2 : undefined }}
              />
            </div>
            {bucket.errors > 0 ? <span className="sync-activity-error" aria-hidden="true" /> : null}
          </div>
        ))}
      </div>
      <div className="sync-activity-axis">
        <span>{t('hace 24 h')}</span>
        <span>{t('hace 12 h')}</span>
        <span>{t('ahora')}</span>
      </div>
    </section>
  );
}

function bucketTitle(bucket: ActivityBucket): string {
  const range = `${formatHourMinute(bucket.start)}–${formatHourMinute(bucket.end)}`;
  if (bucket.errors === 0) {
    return t('{range} · ↑{up} ↓{down}', { range, up: bucket.up, down: bucket.down });
  }
  return bucket.errors === 1
    ? t('{range} · ↑{up} ↓{down} · 1 error', { range, up: bucket.up, down: bucket.down })
    : t('{range} · ↑{up} ↓{down} · {count} errores', {
        range,
        up: bucket.up,
        down: bucket.down,
        count: bucket.errors,
      });
}
