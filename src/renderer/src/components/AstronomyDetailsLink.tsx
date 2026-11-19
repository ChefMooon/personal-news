import React from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

export function AstronomyDetailsLink({
  locationId,
  icon: Icon,
  label,
}: {
  locationId: string;
  icon: LucideIcon;
  label: string;
}): React.ReactElement {
  return (
    <Link
      to={`/astronomy/details?locationId=${encodeURIComponent(locationId)}`}
      className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={label}
      title={label}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
    </Link>
  );
}
