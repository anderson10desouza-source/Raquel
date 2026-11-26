import { useState } from 'react';
import type { MenuCategory } from '../data/menuData';

interface FoodImageProps {
  src: string;
  alt: string;
  category?: MenuCategory;
  className?: string;
}

const CATEGORY_ICON: Record<MenuCategory, string> = {
  hamburgueres: 'lunch_dining',
  batatinhas: 'tapas',
  bebidas: 'local_drink',
  sanduiches: 'bakery_dining',
};

export function FoodImage({ src, alt, category = 'hamburgueres', className = '' }: FoodImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-gradient-to-br from-light-surface-container-high to-light-surface-variant dark:from-dark-surface-container-high dark:to-dark-surface-variant text-light-primary dark:text-accent ${className}`}
      >
        <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
          {CATEGORY_ICON[category]}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
