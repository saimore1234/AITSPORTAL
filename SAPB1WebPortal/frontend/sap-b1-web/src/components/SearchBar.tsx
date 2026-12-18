import { Search, X } from 'lucide-react';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export default function SearchBar({ value, onChange, placeholder = 'Search…' }: SearchBarProps) {
  return (
    <div className="relative w-full sm:w-72">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-tertiary pointer-events-none" />
      <input
        aria-label={placeholder} type="search" enterKeyHint="search"
        onKeyDown={event=>{if(event.key==='Escape'&&value){event.stopPropagation();onChange('')}}}
        className="input-field pl-9 pr-10"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          onClick={() => onChange('')}
          type="button" className="absolute p-3 right-0 top-1/2 -translate-y-1/2 text-ink-tertiary hover:text-ink-primary"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
