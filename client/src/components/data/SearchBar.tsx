import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export function SearchBar({ value, onChange, placeholder, className }: SearchBarProps) {
  const { t } = useTranslation('common');

  return (
    <div
      className={cn(
        'flex h-10 items-center rounded-[var(--radius-md)] border border-outline-variant bg-surface px-3 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25',
        className,
      )}
    >
      <Icon name="search" size="sm" className="mr-2 text-on-surface-variant" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? t('searchPlaceholder')}
        className="h-full w-full bg-transparent text-sm text-on-surface placeholder:text-outline focus:outline-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('clear')}
          className="ml-1 cursor-pointer rounded p-0.5 text-on-surface-variant hover:text-on-surface"
        >
          <Icon name="close" size="sm" />
        </button>
      )}
    </div>
  );
}
