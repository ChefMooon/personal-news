import React from "react";

export function BaseballIcon(
  props: React.SVGProps<SVGSVGElement>,
): React.ReactElement {
  return (
    <svg
      data-sport-icon="baseball"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M6.2 5.1Q10.5 12 6.2 18.9" />
      <path d="M17.8 5.1Q13.5 12 17.8 18.9" />
    </svg>
  );
}

export function BasketballIcon(
  props: React.SVGProps<SVGSVGElement>,
): React.ReactElement {
  return (
    <svg
      data-sport-icon="basketball"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3V21" />
      <path d="M3 12H21" />
      <path d="M5.6 5.6Q10.5 12 5.6 18.4" />
      <path d="M18.4 5.6Q13.5 12 18.4 18.4" />
    </svg>
  );
}

export function HockeyIcon(
  props: React.SVGProps<SVGSVGElement>,
): React.ReactElement {
  return (
    <svg
      data-sport-icon="hockey"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      {...props}
    >
      <path d="M18.36 4.2A1.2 1.2 0 0 1 20.44 5.4L13.69 17.09Q11.6 21 9.3 21L2.5 21Q1.7 21 2.01 20.37L3.39 17.63Q3.7 17 4.4 17L9.82 17Q10.9 17 11.37 16.3Z" />
    </svg>
  );
}
