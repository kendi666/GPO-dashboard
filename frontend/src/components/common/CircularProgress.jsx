import React from 'react';

const CircularProgress = ({ value, max = 100, size = 140, strokeWidth = 12, color, showTarget, target }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const progress = Math.min(value / max, 1);
  const offset = circumference - (progress * circumference);

  const getStatusColor = (val, tgt) => {
    const ratio = val / tgt;
    if (ratio >= 0.95) return "#10B981";
    if (ratio >= 0.80) return "#F59E0B";
    return "#EF4444";
  };

  const displayColor = showTarget ? getStatusColor(value, target) : color;

  return (
    <div className="relative flex flex-col items-center">
      <svg width={size} height={size} className="transform -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={strokeWidth} />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={displayColor} strokeWidth={strokeWidth} strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round" style={{ transition: 'stroke-dashoffset 1s ease-out' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-white">{value?.toFixed(1)}%</span>
        {showTarget && <span className="text-xs text-gray-400">/ {target}%</span>}
      </div>
    </div>
  );
};

export default CircularProgress;
