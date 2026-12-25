import { tv } from "tailwind-variants";

export const kbd = tv({
  base: [
    "pointer-events-none inline-flex h-6 w-fit min-w-6 items-center justify-center gap-1 border-input rounded-sm border border-b-2 px-1.5 font-mono text-xs font-medium select-none",
    "bg-muted text-muted-foreground",
    "[&_svg:not([class*='size-'])]:size-3",
    "[[data-slot=tooltip-content]_&]:bg-background/20 [[data-slot=tooltip-content]_&]:text-background dark:[[data-slot=tooltip-content]_&]:bg-background/10",
  ],
});

export const kbdGroup = tv({
  base: "inline-flex items-center gap-1",
});
