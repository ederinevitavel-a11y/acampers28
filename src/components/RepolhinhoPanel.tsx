import React, { useState, useRef, useEffect } from 'react';
import {
  Sprout, Sparkles, Send, Loader2, RefreshCw, Copy, Check, Trash2, AlertCircle, MessageCircle
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { cn } from '../lib/utils';

export interface RepolhinhoSnapshot {
  dataReferencia: string;
  diasRestantes: number;
  totalInscritos: number;
  totalTitulares: number;
  totalDependentes: number;
  quitadosCount: number;
  emDiaCount: number;
  emAtrasoCount: number;
  isentosCount: number;
  parcelasVencidasQtd: number;
  totalEmAtraso: number;
  arrecadadoParcelas: number;
  previstoParcelas: number;
  eventosLiquido: number;
  rendimentosLiquido: number;
  saidasLiquido: number;
  totalArrecadado: number;
  metaTotalProjetada: number;
  saldoAReceberParcelas: number;
  progressoMetaPercent: number;
  sitioTotal: number;
  sitioPago: number;
  sitioPendente: number;
  sitioPagoPercent: number;
  saldoProjetadoFinal: number;
  caixaLivreAtual: number;
  passageirosOnibus: number;
  passageirosCarro: number;
  capacidadePorOnibus: number;
  onibusNecessarios: number;
  ocupacaoOnibusPercent: number;
  vagasLivresOnibus: number;
  pendenciasProximos7DiasQtd: number;
  pendenciasProximos7DiasValor: number;
  proximoVencimentoSitio: {
    parcela: number;
    dueDate: string;
    amount: number;
  } | null;
  ageCategories: Array<{ name: string; count: number; revenue: number }>;
  eventCategories: Array<{ category: string; netCash: number }>;
  flowMonthly: Array<{ month: string; expected: number; collected: number; gap: number }>;
  cumulative: Array<{
    month: string;
    receitaPrevistaAcumulada: number;
    caixaRecebidoAcumulado: number;
    custoSitioAcumulado: number;
  }>;
  siteInstallments: Array<{
    parcela: number;
    dueDate: string;
    amount: number;
    isPaid: boolean;
  }>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: Date;
}

interface RepolhinhoPanelProps {
  snapshot: RepolhinhoSnapshot;
}

const SUGGESTED_QUESTIONS = [
  'Como está a reta final do sítio?',
  'E se 15% das parcelas atrasarem?',
  'Resumo sem valores para os irmãos',
  'Quantas vagas faltam no ônibus?',
];

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-bold text-slate-900 dark:text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function SafeMarkdown({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let orderedItems: string[] = [];

  const flushLists = (keyPrefix: string) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`${keyPrefix}-ul`} className="space-y-1.5 pl-4 list-disc marker:text-emerald-600 dark:marker:text-emerald-400">
          {listItems.map((item, idx) => (
            <li key={idx} className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      blocks.push(
        <ol key={`${keyPrefix}-ol`} className="space-y-1.5 pl-4 list-decimal marker:text-emerald-700 dark:marker:text-emerald-400 marker:font-semibold">
          {orderedItems.map((item, idx) => (
            <li key={idx} className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ol>
      );
      orderedItems = [];
    }
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushLists(`b-${index}`);
      return;
    }

    if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
      flushLists(`h-${index}`);
      const headingText = line.replace(/^#{1,3}\s+/, '');
      blocks.push(
        <h4
          key={`h-${index}`}
          className="text-xs sm:text-[13px] font-extrabold text-emerald-800 dark:text-emerald-300 uppercase tracking-wide pt-2 first:pt-0"
        >
          {renderInlineFormatting(headingText)}
        </h4>
      );
      return;
    }

    if (/^[-*•]\s+/.test(line)) {
      if (orderedItems.length > 0) flushLists(`switch-${index}`);
      listItems.push(line.replace(/^[-*•]\s+/, ''));
      return;
    }

    if (/^\d+\.\s+/.test(line)) {
      if (listItems.length > 0) flushLists(`switch-${index}`);
      orderedItems.push(line.replace(/^\d+\.\s+/, ''));
      return;
    }

    flushLists(`p-${index}`);
    blocks.push(
      <p key={`p-${index}`} className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
        {renderInlineFormatting(line)}
      </p>
    );
  });

  flushLists('end');
  return <div className="space-y-2">{blocks}</div>;
}

export const RepolhinhoPanel: React.FC<RepolhinhoPanelProps> = ({ snapshot }) => {
  const [diagnostic, setDiagnostic] = useState<string | null>(null);
  const [diagnosticTime, setDiagnosticTime] = useState<string | null>(null);
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [copiedDiagnostic, setCopiedDiagnostic] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, chatLoading]);

  const callRepolhinho = async (payload: {
    mode: 'diagnostic' | 'chat';
    question?: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
  }) => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Sua sessão expirou. Faça login novamente para falar com o Repolhinho.');
    }
    const token = await user.getIdToken();

    const response = await fetch('/api/repolhinho', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...payload,
        snapshot,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (typeof data?.error === 'string' && data.error.trim()) {
        throw new Error(data.error);
      }
      if (response.status === 404 || response.status === 405) {
        throw new Error('O serviço de análise do Repolhinho não está ativo nesta versão online. Republique o aplicativo com o servidor ativo.');
      }
      throw new Error(`Não foi possível consultar o Repolhinho (erro HTTP ${response.status}).`);
    }
    if (typeof data?.answer !== 'string' || !data.answer.trim()) {
      throw new Error('Resposta vazia do Repolhinho. Tente novamente.');
    }
    return data.answer.trim();
  };

  const handleGenerateDiagnostic = async () => {
    setDiagnosticLoading(true);
    setDiagnosticError(null);
    try {
      const answer = await callRepolhinho({ mode: 'diagnostic' });
      setDiagnostic(answer);
      setDiagnosticTime(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      );
    } catch (err) {
      setDiagnosticError(err instanceof Error ? err.message : 'Erro ao gerar diagnóstico.');
    } finally {
      setDiagnosticLoading(false);
    }
  };

  const handleCopyDiagnostic = async () => {
    if (!diagnostic) return;
    try {
      await navigator.clipboard.writeText(diagnostic);
      setCopiedDiagnostic(true);
      setTimeout(() => setCopiedDiagnostic(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleAsk = async (rawText?: string) => {
    const text = (rawText ?? question).trim();
    if (!text || chatLoading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date(),
    };

    const historyPayload = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setChatError(null);
    setChatLoading(true);

    try {
      const answer = await callRepolhinho({
        mode: 'chat',
        question: text,
        history: historyPayload,
      });

      const modelMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: answer,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Erro ao enviar pergunta ao Repolhinho.');
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <section
      aria-label="Repolhinho - Diagnóstico inteligente e perguntas"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 dark:bg-emerald-500/20 border border-emerald-500/30 dark:border-emerald-500/40 text-white dark:text-emerald-300 flex items-center justify-center shrink-0 shadow-xs">
            <Sprout size={22} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                Repolhinho
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70">
                <Sparkles size={11} />
                Assistente Financeiro
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Diagnóstico automático e dúvidas sobre a saúde do acampamento usando apenas números consolidados (sem nomes ou documentos).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleGenerateDiagnostic}
          disabled={diagnosticLoading}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
        >
          {diagnosticLoading ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Analisando...</span>
            </>
          ) : diagnostic ? (
            <>
              <RefreshCw size={15} />
              <span>Atualizar Diagnóstico</span>
            </>
          ) : (
            <>
              <Sparkles size={15} />
              <span>Gerar Diagnóstico</span>
            </>
          )}
        </button>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-5">
        {/* Left: Automatic Diagnostic */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Diagnóstico Automático
            </h3>
            {diagnostic && (
              <div className="flex items-center gap-2">
                {diagnosticTime && (
                  <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
                    às {diagnosticTime}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleCopyDiagnostic}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                  title="Copiar diagnóstico"
                >
                  {copiedDiagnostic ? <Check size={12} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={12} />}
                  <span>{copiedDiagnostic ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-[260px] max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4">
            {diagnosticError && (
              <div className="mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{diagnosticError}</span>
              </div>
            )}

            {diagnosticLoading && !diagnostic ? (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center gap-2.5 text-slate-500 dark:text-slate-400">
                <Loader2 size={24} className="animate-spin text-emerald-600 dark:text-emerald-400" />
                <p className="text-xs font-semibold">O Repolhinho está lendo os números do acampamento...</p>
              </div>
            ) : diagnostic ? (
              <SafeMarkdown content={diagnostic} />
            ) : (
              <div className="h-full min-h-[210px] flex flex-col items-center justify-center text-center px-4 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Sprout size={24} />
                </div>
                <div className="space-y-1 max-w-xs">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Pronto para analisar seu caixa
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Clique em <strong className="text-slate-700 dark:text-slate-200">Gerar Diagnóstico</strong> para ver o status geral, pontos positivos, alertas da reta final e próximas ações.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Interactive Q&A */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <MessageCircle size={13} className="text-emerald-600 dark:text-emerald-400" />
              Pergunte ao Repolhinho
            </h3>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setChatError(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:border-rose-200 dark:hover:border-rose-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
                title="Limpar conversa"
              >
                <Trash2 size={12} />
                <span>Limpar</span>
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col min-h-[260px] max-h-[420px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden">
            {/* Messages list */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {messages.length === 0 ? (
                <div className="space-y-3 py-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                    Faça simulações, peça resumos ou tire dúvidas rápidas. Experimente:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SUGGESTED_QUESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => handleAsk(suggestion)}
                        disabled={chatLoading}
                        className="text-left p-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      'flex flex-col gap-1',
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    )}
                  >
                    <div
                      className={cn(
                        'max-w-[92%] rounded-2xl px-3.5 py-2.5 border',
                        msg.role === 'user'
                          ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600 text-xs sm:text-[13px] leading-relaxed'
                          : 'bg-white dark:bg-slate-900 border-emerald-200/80 dark:border-emerald-800/60'
                      )}
                    >
                      {msg.role === 'model' ? (
                        <SafeMarkdown content={msg.text} />
                      ) : (
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      )}
                    </div>
                  </div>
                ))
              )}

              {chatLoading && (
                <div className="flex items-start">
                  <div className="rounded-2xl px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 size={14} className="animate-spin text-emerald-600 dark:text-emerald-400" />
                    <span>Repolhinho está pensando...</span>
                  </div>
                </div>
              )}

              {chatError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span>{chatError}</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAsk();
              }}
              className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ex.: Se entrarem mais 10 pessoas, qual a folga?"
                maxLength={1500}
                disabled={chatLoading}
                className="flex-1 min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={chatLoading || !question.trim()}
                className="min-h-[40px] min-w-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                aria-label="Enviar pergunta ao Repolhinho"
              >
                <Send size={15} />
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
};
