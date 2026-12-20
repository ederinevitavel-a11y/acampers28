/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AppTab } from './types.ts';
import Navigation from './components/Navigation.tsx';
import Dashboard from './components/Dashboard.tsx';
import Participantes from './components/Participantes.tsx';
import { motion, AnimatePresence } from 'motion/react';
import { FirebaseProvider, useFirebase } from './contexts/FirebaseContext.tsx';
import { ThemeProvider, useTheme } from './contexts/ThemeContext.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { LogIn, LogOut, ShieldAlert, Compass, Sun, Moon } from 'lucide-react';

const ALLOWED_EMAILS = ['ederlcs@hotmail.com', 'elaine.rsn@hotmail.com', 'rafa-cnunes@hotmail.com', 'ribeiro.fabio.1988@gmail.com', 'Ribeiro.fabio.1988@gmail.com'];

function ThemeToggleButton({ className = '' }: { className?: string }) {
  const { isDark, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo noturno'}
      title={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
      className={`min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-amber-300 hover:text-slate-900 dark:hover:text-amber-200 transition-colors flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${className}`}
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
      <span className="hidden lg:inline text-slate-700 dark:text-slate-200">
        {isDark ? 'Claro' : 'Noturno'}
      </span>
    </button>
  );
}

function AppContent() {
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const { user, loading, error, signIn, signOut } = useFirebase();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 gap-3 transition-colors">
        <div className="w-10 h-10 border-[3px] border-blue-600 dark:border-blue-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 tracking-wide">Carregando painel executivo...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-950 relative transition-colors">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <PWAInstallButton />
          <ThemeToggleButton />
        </div>
        <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl shadow-lg shadow-slate-200/60 dark:shadow-black/40 border border-slate-200 dark:border-slate-800 max-w-sm w-full text-center space-y-6">
          <div className="w-14 h-14 bg-slate-900 dark:bg-slate-800 text-white rounded-2xl flex items-center justify-center mx-auto shadow-md border border-slate-800 dark:border-slate-700">
            <Compass size={28} className="text-blue-400" />
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">Gestão Executiva</p>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">Acampa Central 2028</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Acesse com sua conta autorizada para gerenciar inscritos, finanças e logística.</p>
          </div>

          {error && (
            <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs p-3 rounded-xl text-left overflow-auto max-h-32">
              <strong>Erro:</strong> {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => signIn()}
            className="w-full min-h-[48px] bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-3.5 px-4 rounded-xl shadow-sm flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all cursor-pointer"
          >
            <LogIn size={18} />
            <span>Entrar com Google</span>
          </button>
        </div>
      </div>
    );
  }

  const userEmail = (user.email || '').toLowerCase();
  const isAllowed = ALLOWED_EMAILS.some(email => email.toLowerCase() === userEmail);
  if (!isAllowed) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-slate-950 relative transition-colors">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <PWAInstallButton />
          <ThemeToggleButton />
        </div>
        <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl shadow-lg shadow-slate-200/60 dark:shadow-black/40 border border-rose-200 dark:border-rose-800/70 max-w-sm w-full text-center space-y-6">
          <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mx-auto">
            <ShieldAlert size={28} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-slate-50">Acesso Negado</h1>
            <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
              O e-mail <strong className="text-slate-900 dark:text-slate-100">{user.email}</strong> não possui permissão de administrador.
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="w-full min-h-[48px] bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-3.5 rounded-xl shadow-sm flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all cursor-pointer"
          >
            <LogOut size={18} />
            <span>Sair e usar outra conta</span>
          </button>
        </div>
      </div>
    );
  }

  const renderTabContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard />;
      case 'participantes':
        return <Participantes />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 overflow-x-hidden transition-colors duration-200">
      {/* Executive Top Header Bar */}
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 md:sticky md:top-0 z-40 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-4">
          {/* Brand Left */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shadow-sm shrink-0">
              <Compass size={18} className="text-blue-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 dark:text-slate-50 tracking-tight text-base sm:text-lg leading-none">
                  Central 28
                </span>
                <span className="hidden sm:inline-block text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  / Acampa 2028
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hidden sm:block leading-tight mt-0.5">
                {activeTab === 'dashboard' ? 'Intelligence & Controle Financeiro' : 'Gestão do Acampamento'}
              </p>
            </div>
          </div>

          {/* Desktop Navigation Center */}
          <Navigation activeTab={activeTab} onTabChange={setActiveTab} variant="desktop" />

          {/* User Action Right */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <ThemeToggleButton />
            <div className="hidden sm:flex flex-col items-end ml-1">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-tight max-w-[160px] truncate">
                {user.displayName || 'Administrador'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight max-w-[160px] truncate">
                {user.email}
              </span>
            </div>
            <div className="w-8 h-8 rounded-full bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {user.displayName?.charAt(0)?.toUpperCase() || 'A'}
            </div>
            <button
              type="button"
              onClick={() => signOut()}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:border-rose-200 dark:hover:border-rose-800/70 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              title="Sair do App"
            >
              <LogOut size={15} />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 pb-24 md:pb-12">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {renderTabContent()}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <Navigation activeTab={activeTab} onTabChange={setActiveTab} variant="mobile" />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <FirebaseProvider>
        <AppContent />
      </FirebaseProvider>
    </ThemeProvider>
  );
}
