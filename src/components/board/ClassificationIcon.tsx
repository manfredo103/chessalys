import React from 'react';
import { CLASSIFICATION_META, type MoveClassification } from '../../types/analysis';

interface ClassificationIconProps {
  classification: MoveClassification;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'board';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ClassificationIconProps['size']>, string> = {
  xs: 'w-4 h-4',
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-9 h-9',
  board: 'w-full h-full',
};

/**
 * Crisp Chess.com-style circular move classification emblem.
 */
export const ClassificationIcon: React.FC<ClassificationIconProps> = ({
  classification,
  size = 'sm',
  className = '',
}) => {
  const meta = CLASSIFICATION_META[classification];

  const renderGlyph = () => {
    switch (classification) {
      case 'brilliant':
        return (
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fill="#fff"
            fontSize="16"
            fontWeight="900"
            fontFamily="Inter, system-ui, sans-serif"
            letterSpacing="-1"
          >
            !!
          </text>
        );
      case 'great':
        return (
          <text
            x="16"
            y="22"
            textAnchor="middle"
            fill="#fff"
            fontSize="18"
            fontWeight="900"
            fontFamily="Inter, system-ui, sans-serif"
          >
            !
          </text>
        );
      case 'best':
        return (
          <path
            d="M16 7.5l2.45 5.1 5.55.72-4.05 3.87 1 5.51L16 20.02 11.05 22.7l1-5.51L8 13.32l5.55-.72L16 7.5z"
            fill="#fff"
          />
        );
      case 'excellent':
        return (
          <path
            d="M9.5 16.5l4.2 4.2 8.8-9.2"
            fill="none"
            stroke="#fff"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'good':
        return (
          <path
            d="M10.5 16.5l3.8 3.8 7.5-8.1"
            fill="none"
            stroke="#fff"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'book':
        return (
          <g fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 11.2c2.2-.8 4.8-.6 7 1 2.2-1.6 4.8-1.8 7-1v10.6c-2.2-.8-4.8-.6-7 1-2.2-1.6-4.8-1.8-7-1V11.2z" />
            <path d="M16 12.2v10.6" />
          </g>
        );
      case 'inaccuracy':
        return (
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fill="#1f1a0a"
            fontSize="15.5"
            fontWeight="900"
            fontFamily="Inter, system-ui, sans-serif"
            letterSpacing="-1"
          >
            ?!
          </text>
        );
      case 'mistake':
        return (
          <text
            x="16"
            y="22"
            textAnchor="middle"
            fill="#fff"
            fontSize="18"
            fontWeight="900"
            fontFamily="Inter, system-ui, sans-serif"
          >
            ?
          </text>
        );
      case 'miss':
        return (
          <path
            d="M11 11l10 10M21 11L11 21"
            fill="none"
            stroke="#fff"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        );
      case 'blunder':
        return (
          <text
            x="16"
            y="21.5"
            textAnchor="middle"
            fill="#fff"
            fontSize="15.5"
            fontWeight="900"
            fontFamily="Inter, system-ui, sans-serif"
            letterSpacing="-1.2"
          >
            ??
          </text>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 32 32"
      className={`inline-block shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      role="img"
      aria-label={meta.label}
    >
      <circle
        cx="16"
        cy="16"
        r="14.5"
        fill={meta.color}
        stroke="rgba(0,0,0,0.28)"
        strokeWidth="1.5"
      />
      {renderGlyph()}
    </svg>
  );
};
