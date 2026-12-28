// Enlaces y textos de acción de la ficha (sin React).
import type { PostalAddress } from '@contactos/core';

export function mailtoUrl(email: string): string {
  return `mailto:${email.trim()}`;
}

export function telUrl(phone: string): string {
  return `tel:${phone.trim().replace(/[^\d+]/g, '')}`;
}

export function webUrl(url: string): string {
  const value = url.trim();
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

export function formatAddress(address: PostalAddress): string {
  const cityLine = [address.postalCode, address.city].filter((part) => part.trim() !== '').join(' ');
  return [address.street, cityLine, address.region, address.country]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(', ');
}

export function mapUrl(query: string): string {
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(query.trim())}`;
}

export function formatBirthday(date: { year: number | null; month: number; day: number }): string {
  const day = String(date.day).padStart(2, '0');
  const month = String(date.month).padStart(2, '0');
  return date.year === null ? `${day}/${month}` : `${day}/${month}/${date.year}`;
}
