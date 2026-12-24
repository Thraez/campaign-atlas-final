import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";

/** The search box of a reader page's header. */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        placeholder={`${label}…`}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // 16px on a phone: iOS zooms the page into anything smaller.
        className="h-9 pl-8 pr-9 text-sm max-md:h-10 max-md:text-base"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground max-md:h-10 max-md:w-10"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </>
  );
}
