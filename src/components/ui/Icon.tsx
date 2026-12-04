import { ICON_PATHS } from '../../lib/IconPaths';
﻿import React, { memo } from 'react';
import { UI } from '../../styles/Styles';

// SVG icons
interface IconProps {
  name: string;
  size?: number;
  color?: string;
  style?: React.CSSProperties;
}

export const Icon = memo(({ name, size = 18, color = 'currentColor', style: s }: IconProps) => {

  const path = ICON_PATHS[name];
if (name === 'dot') return <span style={UI.icon.dot(size, color, s)} />;
return (
<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={UI.icon.svg(s)}>
      {path?.split('M').filter(Boolean).map((p: string, i: number) => <path key={i} d={'M' + p} />)}
    </svg>
  );
});

