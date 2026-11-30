import type * as React from "react";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const statusVariants = cva("inline-flex w-fit shrink-0 items-center gap-1.5 overflow-hidden rounded-4xl border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors", {
  variants: {
    variant: {
      default: "border-transparent bg-muted text-ctp-subtext1 **:data-[slot=status-indicator]:bg-ctp-subtext1",
      success: "border-ctp-green/30 bg-ctp-green/10 text-foreground **:data-[slot=status-indicator]:bg-ctp-green",
      error: "border-ctp-red/30 bg-ctp-red/10 text-foreground **:data-[slot=status-indicator]:bg-ctp-red",
      warning: "border-ctp-peach/30 bg-ctp-peach/10 text-foreground **:data-[slot=status-indicator]:bg-ctp-peach",
      info: "border-ctp-blue/30 bg-ctp-blue/10 text-foreground **:data-[slot=status-indicator]:bg-ctp-blue",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

interface StatusProps
  extends
    VariantProps<typeof statusVariants>,
    React.ComponentProps<"div">,
    useRender.ComponentProps<"div"> {}

function Status(props: StatusProps) {
  const { className, variant = "default", render, ...rootProps } = props;

  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(statusVariants({ variant }), className),
      },
      rootProps,
    ),
    render,
    state: {
      slot: "status",
      variant,
    },
  });
}

function StatusIndicator(props: React.ComponentProps<"div">) {
  const { className, ...indicatorProps } = props;

  return (
    <div
      data-slot="status-indicator"
      {...indicatorProps}
      className={cn("relative flex size-2 shrink-0 rounded-full before:absolute before:inset-0 before:animate-ping before:rounded-full before:bg-inherit after:absolute after:inset-0.5 after:rounded-full after:bg-inherit", className)}
    />
  );
}

function StatusLabel(props: React.ComponentProps<"div">) {
  const { className, ...labelProps } = props;

  return (
    <div
      data-slot="status-label"
      {...labelProps}
      className={cn("leading-none", className)}
    />
  );
}

export { Status, StatusIndicator, StatusLabel, statusVariants };
