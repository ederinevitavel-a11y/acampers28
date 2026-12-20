import React from 'react';
import { BarChart3, Users, Gift } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { AppTab } from '../types';
import { useConsolidatedData } from '../hooks/useConsolidatedData';

interface NavigationProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  variant?: 'desktop' | 'mobile';
}

const Navigation: React.FC<NavigationProps> = ({ activeTab, onTabChange, variant = 'desktop' }) => {
  const { participants, installments } = useConsolidatedData();

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const overdueCount = participants.filter(p => {
    if (p.isPaid || !p.totalValue || p.totalValue === 0) return false;
    return installments.some(inst =>
      inst.participantId === p.id &&
      !inst.isPaid &&
      new Date((inst.dueDate || `${inst.month}-10`) + 'T12:00:00') < today
    );
  }).length;

  const tabs = [
    { id: 'dashboard' as const, label: 'Intelligence', icon: BarChart3 },
    { id: 'participantes' as const, label: 'Acampers', icon: Users, badge: overdueCount },
  ];

  if (variant === 'mobile') {
    return (
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] dark:shadow-[0_-4px_18px_rgba(0,0,0,0.45)] transition-colors"
      >
        <div className="grid grid-cols-2 h-14 max-w-md mx-auto px-3">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors relative cursor-pointer",
                  isActive
                    ? "text-blue-700 dark:text-blue-400"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                )}
              >
                <div className="relative flex items-center justify-center">
                  <Icon size={20} strokeWidth={isActive ? 2.4 : 1.9} />
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-3 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </div>
                <span className={cn(
                  "text-[10px] sm:text-[11px] tracking-tight truncate max-w-full",
                  isActive ? "font-bold text-blue-700 dark:text-blue-400" : "font-medium text-slate-500 dark:text-slate-400"
                )}>
                  {tab.label}
                </span>
                {isActive && (
                  <motion.div
                    layoutId="mobileNavIndicator"
                    className="absolute top-0 w-10 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav aria-label="Navegação desktop" className="hidden md:flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/75 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 transition-colors">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={cn(
              "relative flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer",
              isActive
                ? "text-slate-900 dark:text-slate-50 bg-white dark:bg-slate-900 shadow-sm border border-slate-200/80 dark:border-slate-700"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/50 dark:hover:bg-slate-800 border border-transparent"
            )}
          >
            <Icon size={16} className={isActive ? "text-blue-600 dark:text-blue-400" : "text-slate-500 dark:text-slate-400"} strokeWidth={isActive ? 2.3 : 1.9} />
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="ml-0.5 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold tabular-nums flex items-center justify-center">
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
};

export default Navigation;
