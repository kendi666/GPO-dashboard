import React from 'react';

const ScoreCard = ({ title, icon, score, target, color, onClick, isSelected }) => {
  const ratio = score / target;
  const status = ratio >= 0.95 ? "on-track" : ratio >= 0.80 ? "at-risk" : "critical";
  const statusColors = {
    "on-track": "border-emerald-500/50 bg-emerald-500/10",
    "at-risk": "border-amber-500/50 bg-amber-500/10",
    "critical": "border-red-500/50 bg-red-500/10"
  };

  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden rounded-xl border p-6 cursor-pointer transition-all duration-300 hover:scale-[1.02] hover:shadow-xl ${isSelected ? 'ring-2 ring-white/30' : ''} ${statusColors[status]}`}
    >
      <div className="flex items-start justify-between mb-4">
        <div>
          <span className="text-3xl mb-2 block">{icon}</span>
          <h3 className="text-lg font-semibold text-white">{title}</h3>
        </div>
        <div className={`px-2 py-1 rounded text-xs font-medium ${status === 'on-track' ? 'bg-emerald-500/20 text-emerald-400' : status === 'at-risk' ? 'bg-amber-500/20 text-amber-400' : 'bg-red-500/20 text-red-400'}`}>
          {status.replace('-', ' ').toUpperCase()}
        </div>
      </div>
      <div className="flex items-end gap-4">
        <div>
          <div className="text-4xl font-bold text-white">{score?.toFixed(1)}%</div>
          <div className="text-sm text-gray-400">Target: {target}%</div>
        </div>
        <div className="flex-1">
          <div className="h-2 bg-gray-700 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.min((score / target) * 100, 100)}%`, backgroundColor: color }} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ScoreCard;
