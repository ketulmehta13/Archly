"use client";

import type { NodeProps } from "@xyflow/react";
import { ListTree } from "lucide-react";
import { memo } from "react";
import { ENUM_ROW_HEIGHT, ENUM_WIDTH, HEADER_HEIGHT } from "@/lib/graph";
import type { EnumNode as EnumNodeType } from "@/lib/graph";
import { cn } from "@/lib/utils";

export const EnumNode = memo(function EnumNode({ data, selected }: NodeProps<EnumNodeType>) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-dashed border-enum/50 bg-card shadow-sm",
        selected && "border-solid border-enum ring-1 ring-enum",
        data.change === "added" && "ring-2 ring-added",
        data.change === "removed" && "opacity-70 ring-2 ring-removed",
        data.change === "modified" && "ring-2 ring-modified",
      )}
      style={{ width: ENUM_WIDTH }}
    >
      <div className="flex items-center gap-2 border-b px-3" style={{ height: HEADER_HEIGHT }}>
        <ListTree className="size-3.5 text-enum" aria-hidden />
        <span className="truncate text-sm font-semibold">{data.name}</span>
        <span className="ml-auto text-[10px] tracking-wide text-enum uppercase">enum</span>
      </div>
      <ul className="py-1">
        {data.values.map((v) => (
          <li
            key={v}
            className="truncate px-3 font-mono text-xs text-muted-foreground"
            style={{ lineHeight: `${ENUM_ROW_HEIGHT}px` }}
          >
            {v}
          </li>
        ))}
      </ul>
    </div>
  );
});
