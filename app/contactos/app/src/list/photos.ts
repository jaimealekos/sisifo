// Fotos cargadas por identificador (id → URL data:) y contexto para los avatares.

import { createContext, useContext } from 'react';
import type { ContactView } from '../platform.ts';

export type PhotoMap = Readonly<Record<string, string>>;

export const EMPTY_PHOTOS: PhotoMap = {};

export const PhotoContext = createContext<PhotoMap>(EMPTY_PHOTOS);

/** URL data: de una foto por su identificador; null si aún no está o no existe. */
export function usePhoto(id: string | null): string | null {
  const photos = useContext(PhotoContext);
  return id === null ? null : (photos[id] ?? null);
}

/** Identificadores únicos de las fotos presentes en una lista de contactos. */
export function photoIds(contacts: readonly ContactView[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const contact of contacts) {
    if (contact.photo === null || seen.has(contact.photo)) continue;
    seen.add(contact.photo);
    ids.push(contact.photo);
  }
  return ids;
}
