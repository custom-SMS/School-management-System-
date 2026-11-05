import type { HTMLAttributes } from "react";

interface WebsiteIconProps extends HTMLAttributes<HTMLSpanElement> {
  name: string;
}

export default function WebsiteIcon({
  name,
  className = "",
  ...props
}: WebsiteIconProps) {
  return (
    <span
      aria-hidden="true"
      className={`biyyaf-icon ${className}`.trim()}
      {...props}
    >
      {name}
    </span>
  );
}
