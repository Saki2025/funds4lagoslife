import React from 'react';

interface BrandMarkProps {
  href?: string;
  onNavigate?: (path: string) => void;
}

export function BrandMark({ href = '#top', onNavigate }: BrandMarkProps) {
  function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (onNavigate && href.startsWith('/')) {
      e.preventDefault();
      onNavigate(href);
    }
  }

  return (
    <a href={href} onClick={handleClick} className="brand" aria-label="Funds4LagosLife home">
      <span className="brand-mark">
        f<span>4</span>
      </span>
      <span>
        Funds<span className="brand-four">4</span>LagosLife
        <small>THE GAME MONEY PLUG</small>
      </span>
    </a>
  );
}
