// Avatar: foto llegada por contexto o iniciales sobre un tono estable del tema.
import { t } from '../i18n/index.ts';
import { initials, toneOf } from './avatar.ts';
import { usePhoto } from './photos.ts';

export function Avatar(p: {
  photo: string | null;
  name: string;
  size?: 'md' | 'lg';
}) {
  const photo = usePhoto(p.photo);
  const large = p.size === 'lg';
  const className = `avatar${large ? ' avatar-lg' : ''}`;
  if (photo !== null) {
    return (
      <img
        className={`${className} avatar-photo`}
        src={photo}
        alt={t('Foto de {name}', { name: p.name })}
        decoding="sync"
      />
    );
  }
  return (
    <span className={`${className} avatar-tone-${toneOf(p.name)}`} aria-hidden="true">
      {initials(p.name)}
    </span>
  );
}
