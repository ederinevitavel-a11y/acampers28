import React, { useMemo, useState, useEffect, useRef } from 'react';
import { formatCurrency, cn, formatDate } from '../lib/utils';
import {
  DollarSign, Bell, Bus, Users, Car, TrendingUp, AlertTriangle,
  CheckCircle2, BarChart3, Target, AlertCircle, Plus, Trash2,
  Calendar, Edit3, Wallet, CreditCard, Activity, ShieldCheck,
  PieChart as PieChartIcon, Layers, Clock, ArrowUpRight, ArrowDownRight,
  Compass, Check, X, Landmark, Sparkles, Tag, FileText
} from 'lucide-react';
import { useConsolidatedData } from '../hooks/useConsolidatedData';
import { CampEvent } from '../types';
import { motion } from 'motion/react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area, LineChart, Line, ComposedChart, Legend
} from 'recharts';
import { collection, addDoc, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { exportIntelligencePdf } from '../lib/intelligencePdf';
import { useTheme } from '../contexts/ThemeContext';
import { RepolhinhoPanel, type RepolhinhoSnapshot } from './RepolhinhoPanel';

const YIELD_CATEGORY = 'Rendimento da Conta';
const OUTFLOW_CATEGORY = 'Saída / Empréstimo';

const EVENT_CATEGORIES = [
  'Conecta',
  'Sabor Central',
  'Brasa e Graça',
  YIELD_CATEGORY,
  OUTFLOW_CATEGORY,
];

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const formatMonthShort = (ym: string) => {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-');
  const idx = parseInt(m, 10) - 1;
  return `${MONTH_NAMES[idx] || m}/${y.slice(2)}`;
};

const formatCompactCurrency = (val: number) => {
  if (Math.abs(val) >= 1000) {
    return `R$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  }
  return `R$${val}`;
};

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}

const ExecutiveTooltip = ({
  active,
  payload,
  label,
  isCurrency = true,
  labelFormatter,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  isCurrency?: boolean;
  labelFormatter?: (l: string) => string;
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const displayLabel = label ? (labelFormatter ? labelFormatter(label) : label) : '';

  return (
    <div className="bg-slate-900 dark:bg-slate-950/95 text-white rounded-xl px-3.5 py-2.5 shadow-xl dark:shadow-black/60 border border-slate-700/80 dark:border-slate-700 text-xs">
      {displayLabel && (
        <p className="font-bold text-slate-300 uppercase tracking-wider text-[10px] mb-1.5 border-b border-slate-800 pb-1">
          {displayLabel}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-300 font-medium">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#3B82F6' }}
              />
              {entry.name}:
            </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {isCurrency ? formatCurrency(Number(entry.value || 0)) : entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const Dashboard: React.FC = () => {
  const { installments, participants, campExpenses = [], campEvents = [], loading, error } = useConsolidatedData();
  const { isDark } = useTheme();
  const chartGridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const chartTickColor = isDark ? '#94A3B8' : '#64748B';
  const chartCategoryColor = isDark ? '#CBD5E1' : '#334155';
  const chartEmptyTrackColor = isDark ? '#1E293B' : '#E2E8F0';
  const seededExpensesRef = useRef(false);

  // Camp Date: Jan 29, 2028
  const CAMP_DATE = useMemo(() => new Date('2028-01-29T00:00:00'), []);
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const diffTime = CAMP_DATE.getTime() - today.getTime();
  const daysRemaining = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

  // States for Radar de Contas a Pagar
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ dueDate: '', amount: 0, observation: '' });
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [newExpense, setNewExpense] = useState({
    installmentNumber: 0,
    dueDate: '',
    amount: 0,
    observation: ''
  });
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // States for Eventos Realizados (Geração de Caixa)
  const [showEventForm, setShowEventForm] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState({
    name: '',
    category: 'Conecta',
    date: new Date().toISOString().split('T')[0],
    grossRevenue: '',
    totalExpense: '',
    observation: '',
  });
  const [eventFormError, setEventFormError] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);
  const [deleteEventConfirmId, setDeleteEventConfirmId] = useState<string | null>(null);
  const [eventCategoryFilter, setEventCategoryFilter] = useState<string>('todos');

  // Seeding logic for camp expenses matching existing schema (guarded against concurrent mounts)
  useEffect(() => {
    if (!loading && campExpenses.length === 0 && !seededExpensesRef.current) {
      seededExpensesRef.current = true;
      const DEFAULT_EXPENSES = [
        { installmentNumber: 1, dueDate: '2026-07-10', amount: 3500, isPaid: false },
        { installmentNumber: 2, dueDate: '2027-01-10', amount: 5000, isPaid: false },
        { installmentNumber: 3, dueDate: '2027-02-10', amount: 5000, isPaid: false },
        { installmentNumber: 4, dueDate: '2027-03-10', amount: 5000, isPaid: false },
        { installmentNumber: 5, dueDate: '2027-04-10', amount: 5000, isPaid: false },
        { installmentNumber: 6, dueDate: '2027-05-10', amount: 5000, isPaid: false },
        { installmentNumber: 7, dueDate: '2027-06-10', amount: 5000, isPaid: false },
        { installmentNumber: 8, dueDate: '2027-07-10', amount: 5000, isPaid: false },
        { installmentNumber: 9, dueDate: '2027-08-10', amount: 5000, isPaid: false },
        { installmentNumber: 10, dueDate: '2027-09-10', amount: 5000, isPaid: false },
        { installmentNumber: 11, dueDate: '2027-10-10', amount: 5000, isPaid: false },
        { installmentNumber: 12, dueDate: '2027-11-10', amount: 10000, isPaid: false },
        { installmentNumber: 13, dueDate: '2027-12-10', amount: 10000, isPaid: false },
        { installmentNumber: 14, dueDate: '2028-01-10', amount: 15000, isPaid: false },
      ];

      const colRef = collection(db, 'camp_expenses');
      DEFAULT_EXPENSES.forEach(async (exp) => {
        try {
          await addDoc(colRef, {
            ...exp,
            timestamp: Date.now() - (15 - exp.installmentNumber) * 1000
          });
        } catch (e) {
          console.error("Erro ao inicializar despesa:", e);
        }
      });
    }
  }, [campExpenses, loading]);

  const handleToggleExpense = async (id: string, currentStatus: boolean) => {
    try {
      const docRef = doc(db, 'camp_expenses', id);
      await updateDoc(docRef, {
        isPaid: !currentStatus,
        paymentDate: !currentStatus ? new Date().toISOString().split('T')[0] : null
      });
    } catch (e) {
      console.error("Erro ao atualizar status do vencimento:", e);
    }
  };

  const startEditExpense = (exp: { id: string; dueDate: string; amount: number; observation?: string }) => {
    setEditingExpenseId(exp.id);
    setEditForm({
      dueDate: exp.dueDate,
      amount: exp.amount,
      observation: exp.observation || ''
    });
  };

  const handleSaveEdit = async (id: string) => {
    try {
      const docRef = doc(db, 'camp_expenses', id);
      await updateDoc(docRef, {
        dueDate: editForm.dueDate,
        amount: Number(editForm.amount),
        observation: editForm.observation
      });
      setEditingExpenseId(null);
    } catch (e) {
      console.error("Erro ao salvar alterações no vencimento:", e);
    }
  };

  const handleAddCustomExpense = async () => {
    if (!newExpense.dueDate || !newExpense.amount) return;
    try {
      const colRef = collection(db, 'camp_expenses');
      await addDoc(colRef, {
        installmentNumber: Number(newExpense.installmentNumber) || (campExpenses.length + 1),
        dueDate: newExpense.dueDate,
        amount: Number(newExpense.amount),
        isPaid: false,
        observation: newExpense.observation,
        timestamp: Date.now()
      });
      setShowAddExpense(false);
      setNewExpense({ installmentNumber: 0, dueDate: '', amount: 0, observation: '' });
    } catch (e) {
      console.error("Erro ao adicionar vencimento:", e);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'camp_expenses', id));
      setDeleteConfirmId(null);
    } catch (e) {
      console.error("Erro ao excluir vencimento:", e);
    }
  };

  // Handlers for Eventos, Rendimentos & Movimentações de Caixa
  const openNewEventForm = (presetCategory = 'Conecta') => {
    setEditingEventId(null);
    setEventForm({
      name: '',
      category: presetCategory,
      date: new Date().toISOString().split('T')[0],
      grossRevenue: presetCategory === OUTFLOW_CATEGORY ? '0' : '',
      totalExpense: presetCategory === YIELD_CATEGORY ? '0' : '',
      observation: '',
    });
    setEventFormError('');
    setShowEventForm(true);
  };

  const startEditEvent = (ev: CampEvent) => {
    setEditingEventId(ev.id);
    setEventForm({
      name: ev.name || '',
      category: ev.category || 'Conecta',
      date: ev.date || new Date().toISOString().split('T')[0],
      grossRevenue: String(ev.grossRevenue ?? 0),
      totalExpense: String(ev.totalExpense ?? 0),
      observation: ev.observation || '',
    });
    setEventFormError('');
    setShowEventForm(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = eventForm.name.trim().slice(0, 120);
    if (!trimmedName) {
      setEventFormError('Informe a descrição do lançamento.');
      return;
    }
    if (!eventForm.date || eventForm.date.length !== 10) {
      setEventFormError('Informe uma data válida.');
      return;
    }
    const isOutflow = eventForm.category === OUTFLOW_CATEGORY;
    const gross = eventForm.grossRevenue === '' ? (isOutflow ? 0 : NaN) : parseFloat(eventForm.grossRevenue);
    const expense = eventForm.totalExpense === '' ? 0 : parseFloat(eventForm.totalExpense);

    if (isNaN(gross) || gross < 0) {
      setEventFormError('Informe um valor de entrada válido (maior ou igual a zero).');
      return;
    }
    if (isNaN(expense) || expense < 0) {
      setEventFormError('Informe um valor de custo/saída válido (maior ou igual a zero).');
      return;
    }
    if (isOutflow && expense <= 0 && gross === 0) {
      setEventFormError('Informe o valor da saída paga (ex.: 5000).');
      return;
    }

    const netCash = Number((gross - expense).toFixed(2));
    const trimmedObs = eventForm.observation.trim().slice(0, 300);
    const trimmedCategory = (eventForm.category || 'Conecta').trim().slice(0, 50);

    setSavingEvent(true);
    setEventFormError('');

    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        category: trimmedCategory,
        date: eventForm.date,
        grossRevenue: Number(gross.toFixed(2)),
        totalExpense: Number(expense.toFixed(2)),
        netCash,
      };
      if (trimmedObs) {
        payload.observation = trimmedObs;
      } else if (editingEventId) {
        payload.observation = '';
      }

      if (editingEventId) {
        const existingEvent = campEvents.find(ev => ev.id === editingEventId);
        await updateDoc(doc(db, 'camp_events', editingEventId), {
          ...payload,
          timestamp: existingEvent?.timestamp ?? Date.now(),
        });
      } else {
        await addDoc(collection(db, 'camp_events'), {
          ...payload,
          timestamp: Date.now(),
        });
      }

      setShowEventForm(false);
      setEditingEventId(null);
    } catch (err: unknown) {
      try {
        handleFirestoreError(
          err,
          editingEventId ? OperationType.UPDATE : OperationType.CREATE,
          editingEventId ? `camp_events/${editingEventId}` : 'camp_events'
        );
      } catch (wrappedErr) {
        setEventFormError(wrappedErr instanceof Error ? wrappedErr.message : 'Erro ao salvar evento no Firestore.');
      }
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'camp_events', id));
      setDeleteEventConfirmId(null);
    } catch (err: unknown) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `camp_events/${id}`);
      } catch (wrappedErr) {
        console.error('Erro ao excluir evento:', wrappedErr);
      }
    }
  };

  const calculateAge = (birthDateStr: string) => {
    if (!birthDateStr) return 0;
    const birthDate = new Date(birthDateStr);
    let age = CAMP_DATE.getFullYear() - birthDate.getFullYear();
    const monthDiff = CAMP_DATE.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && CAMP_DATE.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const getType = (age: number) => {
    if (age <= 5) return 'Isento';
    if (age <= 10) return 'Meia';
    return 'Inteira';
  };

  const getPersonTicketValue = (type: string, transport: string) => {
    if (type === 'Isento') return 0;
    if (transport === 'Ônibus') {
      return type === 'Inteira' ? 792 : 396;
    }
    return type === 'Inteira' ? 648 : 324;
  };

  // Comprehensive Data Processing
  const analytics = useMemo(() => {
    const breakdown = {
      inteira: 0,
      meia: 0,
      isento: 0,
      onibus: 0,
      carro: 0,
      numCarros: 0,
      inteiraRevenue: 0,
      meiaRevenue: 0,
      dependentsCount: 0
    };

    participants.forEach(p => {
      const type = p.paymentType || getType(calculateAge(p.birthDate));
      const pVal = getPersonTicketValue(type, p.transport);
      if (type === 'Inteira') {
        breakdown.inteira++;
        breakdown.inteiraRevenue += pVal;
      } else if (type === 'Meia') {
        breakdown.meia++;
        breakdown.meiaRevenue += pVal;
      } else {
        breakdown.isento++;
      }

      if (p.transport === 'Ônibus') breakdown.onibus++;
      else if (p.transport === 'Carro') {
        breakdown.carro++;
        breakdown.numCarros++;
      }

      p.dependents?.forEach(d => {
        breakdown.dependentsCount++;
        const dType = d.paymentType || getType(calculateAge(d.birthDate));
        const dVal = getPersonTicketValue(dType, p.transport);
        if (dType === 'Inteira') {
          breakdown.inteira++;
          breakdown.inteiraRevenue += dVal;
        } else if (dType === 'Meia') {
          breakdown.meia++;
          breakdown.meiaRevenue += dVal;
        } else {
          breakdown.isento++;
        }

        if (p.transport === 'Ônibus') breakdown.onibus++;
        else if (p.transport === 'Carro') breakdown.carro++;
      });
    });

    const installmentsCollected = installments.reduce((acc, curr) => acc + (curr.paidAmount || (curr.isPaid ? curr.amount : 0)), 0);
    const installmentsExpected = installments.reduce((acc, curr) => acc + curr.amount, 0);
    const eventsNetCash = campEvents.reduce((acc, curr) => acc + (curr.netCash || 0), 0);
    const eventsOnlyNetCash = campEvents
      .filter(ev => ev.category !== YIELD_CATEGORY && ev.category !== OUTFLOW_CATEGORY)
      .reduce((acc, curr) => acc + (curr.netCash || 0), 0);
    const yieldsNetCash = campEvents
      .filter(ev => ev.category === YIELD_CATEGORY)
      .reduce((acc, curr) => acc + (curr.netCash || 0), 0);
    const outflowsNetCash = campEvents
      .filter(ev => ev.category === OUTFLOW_CATEGORY)
      .reduce((acc, curr) => acc + (curr.netCash || 0), 0);

    const totalCollected = installmentsCollected + eventsNetCash;
    const totalExpected = installmentsExpected + eventsNetCash;
    const totalPending = Math.max(0, installmentsExpected - installmentsCollected);
    const collectionProgress = totalExpected > 0 ? (totalCollected / totalExpected) * 100 : 0;

    const monthlyData: Record<string, { month: string; collected: number; expected: number; gap: number }> = {};
    installments.forEach(inst => {
      if (!inst.month) return;
      if (!monthlyData[inst.month]) {
        monthlyData[inst.month] = { month: inst.month, collected: 0, expected: 0, gap: 0 };
      }
      monthlyData[inst.month].expected += inst.amount;
      if (inst.isPaid) {
        monthlyData[inst.month].collected += inst.amount;
      } else {
        monthlyData[inst.month].collected += (inst.paidAmount || 0);
      }
    });

    campEvents.forEach(ev => {
      if (ev.category === OUTFLOW_CATEGORY || (ev.netCash || 0) < 0) return;
      const m = ev.date ? ev.date.slice(0, 7) : '';
      if (!m) return;
      if (!monthlyData[m]) {
        monthlyData[m] = { month: m, collected: 0, expected: 0, gap: 0 };
      }
      monthlyData[m].expected += ev.netCash || 0;
      monthlyData[m].collected += ev.netCash || 0;
    });

    const flowChartData = Object.values(monthlyData)
      .sort((a, b) => a.month.localeCompare(b.month))
      .map(item => ({
        ...item,
        gap: Math.max(0, item.expected - item.collected)
      }));

    const ageData = [
      { name: 'Inteira', value: breakdown.inteira, revenue: breakdown.inteiraRevenue, color: '#2563EB' },
      { name: 'Meia', value: breakdown.meia, revenue: breakdown.meiaRevenue, color: '#0EA5E9' },
      { name: 'Isento', value: breakdown.isento, revenue: 0, color: '#10B981' }
    ];

    const todayStart = new Date(today);
    todayStart.setHours(0, 0, 0, 0);

    let paidCount = 0;
    let overdueCount = 0;
    let onTrackCount = 0;
    let exemptCount = 0;
    let totalOverdueAmount = 0;
    let overdueInstallmentsCount = 0;

    participants.forEach(p => {
      if (!p.totalValue || p.totalValue === 0) {
        exemptCount++;
        paidCount++;
        return;
      }
      if (p.isPaid) {
        paidCount++;
        return;
      }
      const overdueInsts = installments.filter(inst =>
        inst.participantId === p.id &&
        !inst.isPaid &&
        new Date((inst.dueDate || `${inst.month}-10`) + 'T12:00:00') < todayStart
      );
      if (overdueInsts.length > 0) {
        overdueCount++;
        overdueInstallmentsCount += overdueInsts.length;
        totalOverdueAmount += overdueInsts.reduce(
          (sum, inst) => sum + Math.max(0, inst.amount - (inst.paidAmount || 0)),
          0
        );
      } else {
        onTrackCount++;
      }
    });

    const complianceData = [
      { name: 'Quitados', count: paidCount - exemptCount, color: '#059669' },
      { name: 'Em Dia', count: onTrackCount, color: '#2563EB' },
      { name: 'Em Atraso', count: overdueCount, color: '#DC2626' },
      { name: 'Isentos', count: exemptCount, color: '#64748B' }
    ].filter(d => d.count > 0 || participants.length === 0);

    const transportChartData = [
      { name: 'Ônibus', passageiros: breakdown.onibus, color: '#2563EB' },
      { name: 'Carro Próprio', passageiros: breakdown.carro, color: '#059669' }
    ];

    return {
      breakdown,
      installmentsCollected,
      installmentsExpected,
      eventsNetCash,
      eventsOnlyNetCash,
      yieldsNetCash,
      outflowsNetCash,
      totalCollected,
      totalExpected,
      totalPending,
      totalOverdueAmount,
      overdueInstallmentsCount,
      collectionProgress,
      flowChartData,
      ageData,
      complianceData,
      transportChartData,
      overdueCount,
      paidCount,
      onTrackCount,
      exemptCount,
      totalTitulares: participants.length,
      totalInscritos: participants.length + breakdown.dependentsCount
    };
  }, [participants, installments, campEvents, today]);

  const eventsAnalytics = useMemo(() => {
    const sortedEvents = [...campEvents].sort((a, b) => {
      const dateCmp = (b.date || '').localeCompare(a.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.timestamp || 0) - (a.timestamp || 0);
    });

    const totalGross = sortedEvents.reduce((acc, ev) => acc + (ev.grossRevenue || 0), 0);
    const totalCost = sortedEvents.reduce((acc, ev) => acc + (ev.totalExpense || 0), 0);
    const totalNetCash = sortedEvents.reduce((acc, ev) => acc + (ev.netCash || 0), 0);

    const byCategoryMap: Record<string, { category: string; netCash: number; count: number }> = {};
    sortedEvents.forEach(ev => {
      const cat = ev.category || 'Outro';
      if (!byCategoryMap[cat]) {
        byCategoryMap[cat] = { category: cat, netCash: 0, count: 0 };
      }
      byCategoryMap[cat].netCash += ev.netCash || 0;
      byCategoryMap[cat].count += 1;
    });

    const categoryBreakdown = Object.values(byCategoryMap).sort((a, b) => b.netCash - a.netCash);

    return {
      sortedEvents,
      totalGross,
      totalCost,
      totalNetCash,
      categoryBreakdown,
    };
  }, [campEvents]);

  const expensesAnalytics = useMemo(() => {
    const sortedExpenses = [...campExpenses].sort((a, b) => {
      if (a.installmentNumber !== b.installmentNumber) {
        return a.installmentNumber - b.installmentNumber;
      }
      return a.dueDate.localeCompare(b.dueDate);
    });

    const totalToPay = sortedExpenses.reduce((acc, curr) => acc + curr.amount, 0);
    const totalPaid = sortedExpenses.filter(e => e.isPaid).reduce((acc, curr) => acc + curr.amount, 0);
    const totalPending = totalToPay - totalPaid;
    const paidPercentage = totalToPay > 0 ? (totalPaid / totalToPay) * 100 : 0;

    const upcomingUnpaid = sortedExpenses
      .filter(e => !e.isPaid)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] || null;

    const expenseScheduleChart = sortedExpenses.map(exp => ({
      label: `P${exp.installmentNumber}`,
      month: exp.dueDate ? exp.dueDate.slice(0, 7) : '',
      pago: exp.isPaid ? exp.amount : 0,
      aPagar: exp.isPaid ? 0 : exp.amount,
      total: exp.amount
    }));

    return {
      sortedExpenses,
      totalToPay,
      totalPaid,
      totalPending,
      paidPercentage,
      upcomingUnpaid,
      expenseScheduleChart
    };
  }, [campExpenses]);

  // Cumulative Cash Flow vs Cumulative Camp Expenses & Cash Outflows over timeline
  const cumulativeProjectionData = useMemo(() => {
    const allMonthsSet = new Set<string>();
    analytics.flowChartData.forEach(d => allMonthsSet.add(d.month));
    expensesAnalytics.sortedExpenses.forEach(e => {
      if (e.dueDate && e.dueDate.length >= 7) {
        allMonthsSet.add(e.dueDate.slice(0, 7));
      }
    });
    campEvents.forEach(ev => {
      if ((ev.category === OUTFLOW_CATEGORY || (ev.netCash || 0) < 0) && ev.date && ev.date.length >= 7) {
        allMonthsSet.add(ev.date.slice(0, 7));
      }
    });

    const sortedMonths = Array.from(allMonthsSet).sort();
    const inflowMap = new Map<string, (typeof analytics.flowChartData)[number]>(
      analytics.flowChartData.map(d => [d.month, d])
    );
    const expenseByMonth: Record<string, number> = {};
    expensesAnalytics.sortedExpenses.forEach(e => {
      const m = e.dueDate ? e.dueDate.slice(0, 7) : '';
      if (m) expenseByMonth[m] = (expenseByMonth[m] || 0) + e.amount;
    });
    campEvents.forEach(ev => {
      if (ev.category === OUTFLOW_CATEGORY || (ev.netCash || 0) < 0) {
        const m = ev.date ? ev.date.slice(0, 7) : '';
        if (m) expenseByMonth[m] = (expenseByMonth[m] || 0) + Math.abs(ev.netCash || 0);
      }
    });

    let cumExpected = 0;
    let cumCollected = 0;
    let cumExpenses = 0;

    return sortedMonths.map(m => {
      const inflow = inflowMap.get(m);
      cumExpected += inflow?.expected || 0;
      cumCollected += inflow?.collected || 0;
      cumExpenses += expenseByMonth[m] || 0;
      return {
        month: m,
        receitaAcumuladaPrevista: cumExpected,
        caixaAcumuladoRecebido: cumCollected,
        custoSitioAcumulado: cumExpenses
      };
    });
  }, [analytics.flowChartData, expensesAnalytics.sortedExpenses, campEvents]);

  const BUS_CAPACITY = 46;
  const busesNeeded = Math.ceil(analytics.breakdown.onibus / BUS_CAPACITY);
  const busOccupancyRate = busesNeeded > 0
    ? (analytics.breakdown.onibus / (busesNeeded * BUS_CAPACITY)) * 100
    : 0;
  const freeBusSeats = Math.max(0, (busesNeeded * BUS_CAPACITY) - analytics.breakdown.onibus);

  const projectedBalance = analytics.totalExpected - expensesAnalytics.totalToPay;
  const currentCashVsPaid = analytics.totalCollected - expensesAnalytics.totalPaid;

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-28 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
          <div className="h-80 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800/70">
        <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mb-4 border border-rose-200 dark:border-rose-800/70">
          <AlertTriangle size={28} />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50 mb-2">Erro de Conexão</h2>
        <p className="text-slate-600 dark:text-slate-300 max-w-md mb-6 text-sm">{error}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold px-6 py-2.5 rounded-xl transition-colors cursor-pointer"
        >
          Tentar Novamente
        </button>
      </div>
    );
  }

  const nextWeek = new Date(today);
  nextWeek.setDate(today.getDate() + 7);

  const pendingCollections = installments.filter(inst => {
    if (inst.isPaid) return false;
    const dueDate = new Date(inst.dueDate + 'T12:00:00');
    return dueDate <= nextWeek;
  }).map(inst => ({
    id: inst.id,
    name: inst.participantName,
    amount: Math.max(0, inst.amount - (inst.paidAmount || 0)),
    dueDate: inst.dueDate,
    label: `Parcela ${inst.month}`,
    isOverdue: new Date(inst.dueDate + 'T12:00:00') < today
  })).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const handleExportIntelligencePDF = () => {
    exportIntelligencePdf({
      daysRemaining,
      analytics,
      cumulativeProjectionData,
      expensesAnalytics,
      eventsAnalytics,
      pendingCollections,
      projectedBalance,
      currentCashVsPaid,
      busesNeeded,
      busOccupancyRate,
      freeBusSeats,
    });
  };

  const repolhinhoSnapshot: RepolhinhoSnapshot = {
    dataReferencia: today.toISOString().split('T')[0],
    diasRestantes: daysRemaining,
    totalInscritos: analytics.totalInscritos,
    totalTitulares: analytics.totalTitulares,
    totalDependentes: analytics.breakdown.dependentsCount,
    quitadosCount: Math.max(0, analytics.paidCount - analytics.exemptCount),
    emDiaCount: analytics.onTrackCount,
    emAtrasoCount: analytics.overdueCount,
    isentosCount: analytics.exemptCount,
    parcelasVencidasQtd: analytics.overdueInstallmentsCount,
    totalEmAtraso: Number(analytics.totalOverdueAmount.toFixed(2)),
    arrecadadoParcelas: Number(analytics.installmentsCollected.toFixed(2)),
    previstoParcelas: Number(analytics.installmentsExpected.toFixed(2)),
    eventosLiquido: Number(analytics.eventsOnlyNetCash.toFixed(2)),
    rendimentosLiquido: Number(analytics.yieldsNetCash.toFixed(2)),
    saidasLiquido: Number(analytics.outflowsNetCash.toFixed(2)),
    totalArrecadado: Number(analytics.totalCollected.toFixed(2)),
    metaTotalProjetada: Number(analytics.totalExpected.toFixed(2)),
    saldoAReceberParcelas: Number(analytics.totalPending.toFixed(2)),
    progressoMetaPercent: Number(analytics.collectionProgress.toFixed(1)),
    sitioTotal: Number(expensesAnalytics.totalToPay.toFixed(2)),
    sitioPago: Number(expensesAnalytics.totalPaid.toFixed(2)),
    sitioPendente: Number(expensesAnalytics.totalPending.toFixed(2)),
    sitioPagoPercent: Number(expensesAnalytics.paidPercentage.toFixed(1)),
    saldoProjetadoFinal: Number(projectedBalance.toFixed(2)),
    caixaLivreAtual: Number(currentCashVsPaid.toFixed(2)),
    passageirosOnibus: analytics.breakdown.onibus,
    passageirosCarro: analytics.breakdown.carro,
    capacidadePorOnibus: BUS_CAPACITY,
    onibusNecessarios: busesNeeded,
    ocupacaoOnibusPercent: Number(busOccupancyRate.toFixed(1)),
    vagasLivresOnibus: freeBusSeats,
    pendenciasProximos7DiasQtd: pendingCollections.length,
    pendenciasProximos7DiasValor: Number(
      pendingCollections.reduce((sum, item) => sum + item.amount, 0).toFixed(2)
    ),
    proximoVencimentoSitio: expensesAnalytics.upcomingUnpaid
      ? {
          parcela: expensesAnalytics.upcomingUnpaid.installmentNumber,
          dueDate: expensesAnalytics.upcomingUnpaid.dueDate,
          amount: Number(expensesAnalytics.upcomingUnpaid.amount.toFixed(2)),
        }
      : null,
    ageCategories: analytics.ageData.map((item) => ({
      name: item.name,
      count: item.value,
      revenue: Number(item.revenue.toFixed(2)),
    })),
    eventCategories: eventsAnalytics.categoryBreakdown.map((item) => ({
      category: item.category,
      netCash: Number(item.netCash.toFixed(2)),
    })),
    flowMonthly: analytics.flowChartData.map((item) => ({
      month: item.month,
      expected: Number(item.expected.toFixed(2)),
      collected: Number(item.collected.toFixed(2)),
      gap: Number(item.gap.toFixed(2)),
    })),
    cumulative: cumulativeProjectionData.map((item) => ({
      month: item.month,
      receitaPrevistaAcumulada: Number(item.receitaAcumuladaPrevista.toFixed(2)),
      caixaRecebidoAcumulado: Number(item.caixaAcumuladoRecebido.toFixed(2)),
      custoSitioAcumulado: Number(item.custoSitioAcumulado.toFixed(2)),
    })),
    siteInstallments: expensesAnalytics.sortedExpenses.map((exp) => ({
      parcela: exp.installmentNumber,
      dueDate: exp.dueDate,
      amount: Number(exp.amount.toFixed(2)),
      isPaid: Boolean(exp.isPaid),
    })),
  };

  return (
    <div className="space-y-6">
      {/* Executive Page Header */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shrink-0 shadow-sm">
            <TrendingUp size={22} className="text-blue-400" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                Intelligence & Visão Executiva
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/70">
                <Compass size={12} />
                Acampa 2028
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Consolidado financeiro, projeção de caixa, adimplência e operação logística até 01/2028.
            </p>
          </div>
        </div>

        <div className="w-full lg:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={handleExportIntelligencePDF}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800/90 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer shrink-0 whitespace-nowrap"
            title="Exportar relatório completo da aba Intelligence em PDF"
          >
            <FileText size={16} />
            <span>Exportar PDF</span>
          </button>

          <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-4 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700/80 rounded-xl px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Clock size={18} />
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider leading-none">
                  Contagem Regressiva
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Saída: 28/01/2028 às 19h</p>
              </div>
            </div>
            <div className="text-right pl-3 border-l border-slate-200 dark:border-slate-700">
              <span className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums leading-none">
                {daysRemaining}
              </span>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mt-0.5">
                dias restantes
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {/* KPI 1: Acampers */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total de Acampers</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Users size={16} />
            </div>
          </div>
          <div className="my-auto py-3">
            <p className="text-5xl sm:text-6xl font-black font-mono text-slate-900 dark:text-slate-50 tabular-nums tracking-tight leading-none">
              {analytics.totalInscritos}
            </p>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums leading-snug">
            {analytics.totalTitulares} titulares · {analytics.breakdown.dependentsCount} dependentes
          </p>
        </div>

        {/* KPI 2: Arrecadado */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Receita Arrecadada</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet size={16} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-xl sm:text-2xl xl:text-[22px] font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums break-words">
              {formatCurrency(analytics.totalCollected)}
            </p>
            <div className="mt-2 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-semibold">
                <span className="text-slate-500 dark:text-slate-400">Meta: {formatCurrency(analytics.totalExpected)}</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">{analytics.collectionProgress.toFixed(1)}%</span>
              </div>
              <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, analytics.collectionProgress)}%` }}
                />
              </div>
              {(analytics.eventsNetCash !== 0 || analytics.yieldsNetCash !== 0 || analytics.outflowsNetCash !== 0) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-1 tabular-nums leading-snug">
                  <span>
                    Parcelas: <span className="font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(analytics.installmentsCollected)}</span>
                  </span>
                  {analytics.eventsOnlyNetCash !== 0 && (
                    <span>
                      Eventos: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatCurrency(analytics.eventsOnlyNetCash)}</span>
                    </span>
                  )}
                  {analytics.yieldsNetCash !== 0 && (
                    <span>
                      Rendimentos: <span className="font-semibold text-emerald-700 dark:text-emerald-400">+{formatCurrency(analytics.yieldsNetCash)}</span>
                    </span>
                  )}
                  {analytics.outflowsNetCash !== 0 && (
                    <span>
                      Saídas: <span className="font-semibold text-rose-600 dark:text-rose-400">{formatCurrency(analytics.outflowsNetCash)}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* KPI 3: Saldo a Receber & Atrasos */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">A Receber (Carteira)</span>
            <div className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
              analytics.totalOverdueAmount > 0
                ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            )}>
              <CreditCard size={16} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-xl sm:text-2xl xl:text-[22px] font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums break-words">
              {formatCurrency(analytics.totalPending)}
            </p>
            {analytics.totalOverdueAmount > 0 ? (
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-semibold text-rose-600 dark:text-rose-400">Em atraso</span>
                  <span className="font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatCurrency(analytics.totalOverdueAmount)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    {analytics.overdueCount} {analytics.overdueCount === 1 ? 'acamp.' : 'acampers'} ({analytics.overdueInstallmentsCount}x)
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">•</span>
                  <span>{analytics.paidCount} quitados</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 text-xs">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCurrency(0)} em atraso
                </span>
                <span className="text-slate-300 dark:text-slate-600">•</span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">{analytics.paidCount} quitados</span>
              </div>
            )}
          </div>
        </div>

        {/* KPI 4: Custos do Sítio */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Obrigações do Sítio</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Landmark size={16} />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-xl sm:text-2xl xl:text-[22px] font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums break-words">
              {formatCurrency(expensesAnalytics.totalPending)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums leading-snug">
              Restante de {formatCurrency(expensesAnalytics.totalToPay)} ({expensesAnalytics.paidPercentage.toFixed(0)}% pago)
            </p>
          </div>
        </div>

        {/* KPI 5: Resultado Projetado & Caixa Atual */}
        <div className="bg-slate-900 dark:bg-gradient-to-br dark:from-slate-900 dark:to-slate-900/95 text-white rounded-2xl border border-slate-800 dark:border-blue-500/35 dark:ring-1 dark:ring-blue-500/15 p-4 sm:p-5 shadow-sm flex flex-col justify-between sm:col-span-2 lg:col-span-2 xl:col-span-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300">Saldo Projetado Final</span>
            <div className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
              projectedBalance >= 0 ? "bg-emerald-500/20 text-emerald-400" : "bg-amber-500/20 text-amber-400"
            )}>
              {projectedBalance >= 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
            </div>
          </div>
          <div className="mt-3">
            <p className={cn(
              "text-xl sm:text-2xl xl:text-[22px] font-extrabold font-mono tabular-nums break-words",
              projectedBalance >= 0 ? "text-emerald-400" : "text-amber-400"
            )}>
              {projectedBalance >= 0 ? '+' : ''}{formatCurrency(projectedBalance)}
            </p>
            <p className="text-xs text-slate-400 mt-1 tabular-nums leading-snug">
              Caixa livre atual: <span className="text-slate-200 font-semibold">{formatCurrency(currentCashVsPaid)}</span>
            </p>
          </div>
        </div>
      </section>

      {/* Assistente Inteligente Repolhinho */}
      <RepolhinhoPanel snapshot={repolhinhoSnapshot} />

      {/* Primary Charts Row: Arrecadação Donut + Fluxo Mensal */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chart 1: Progresso da Meta Financeira */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Target size={18} />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Progresso da Arrecadação</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Recebido vs. saldo contratado em parcelas</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 font-mono font-bold text-xs tabular-nums">
              {analytics.collectionProgress.toFixed(1)}%
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
            <div className="relative w-44 h-44 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={[
                      { name: 'Arrecadado', value: Math.max(0, analytics.totalCollected) },
                      { name: 'A Receber', value: analytics.totalPending }
                    ]}
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={76}
                    startAngle={90}
                    endAngle={450}
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                  >
                    <Cell fill="#059669" />
                    <Cell fill={chartEmptyTrackColor} />
                  </Pie>
                  <Tooltip content={<ExecutiveTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Meta Total</span>
                <span className="text-sm font-extrabold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {formatCurrency(analytics.totalExpected)}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-3">
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/70 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Já Recebido</p>
                  <p className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatCurrency(analytics.totalCollected)}
                  </p>
                  {analytics.eventsNetCash !== 0 && (
                    <p className="text-[10px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-0.5 tabular-nums">
                      Inclui {analytics.eventsNetCash >= 0 ? '+' : ''}{formatCurrency(analytics.eventsNetCash)} de eventos/movimentações
                    </p>
                  )}
                </div>
                <CheckCircle2 size={20} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Saldo a Receber</p>
                  <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatCurrency(analytics.totalPending)}
                  </p>
                  {analytics.totalOverdueAmount > 0 && (
                    <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                      Em atraso: {formatCurrency(analytics.totalOverdueAmount)}
                    </p>
                  )}
                </div>
                <Clock size={20} className={cn("shrink-0", analytics.totalOverdueAmount > 0 ? "text-rose-500 dark:text-rose-400" : "text-slate-400 dark:text-slate-500")} />
              </div>
            </div>
          </div>
        </div>

        {/* Chart 2: Fluxo de Caixa Mensal */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-800/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <BarChart3 size={18} />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Fluxo de Caixa Mensal</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Comparativo entre valor previsto e recebido por mês</p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 dark:bg-blue-500 inline-block" /> Projetado
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-500 inline-block" /> Recebido
              </span>
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full">
            {analytics.flowChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                Sem parcelas cadastradas para exibir o fluxo mensal.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analytics.flowChartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="execCollected" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={isDark ? 0.34 : 0.22} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridStroke} />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    minTickGap={16}
                    tick={{ fill: chartTickColor, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatMonthShort}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tick={{ fill: chartTickColor, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatCompactCurrency}
                  />
                  <Tooltip content={<ExecutiveTooltip labelFormatter={formatMonthShort} />} />
                  <Bar dataKey="expected" name="Projetado" fill="#3B82F6" radius={[4, 4, 0, 0]} maxBarSize={24} fillOpacity={0.85} />
                  <Area type="monotone" dataKey="collected" name="Recebido" stroke="#10B981" strokeWidth={2.5} fill="url(#execCollected)" />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* Strategic Cumulative Cash Curve + Compliance & Category Analytics */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chart 3: Curva Acumulada Caixa vs Despesas do Sítio */}
        <div className="lg:col-span-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shrink-0">
                <Activity size={18} className="text-blue-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  Curva Acumulada do Projeto: Receita vs. Custos do Sítio
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Evolução acumulada das entradas previstas e recebidas diante das obrigações e saídas até 01/2028
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-600 dark:bg-blue-400 inline-block" /> Receita Prevista Acum.
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-600 dark:bg-emerald-400 inline-block" /> Caixa Realizado Acum.
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-amber-600 dark:bg-amber-400 inline-block" /> Custos & Saídas Acum.
              </span>
            </div>
          </div>

          <div className="h-64 sm:h-80 w-full">
            {cumulativeProjectionData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                Dados insuficientes para projeção acumulada.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cumulativeProjectionData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridStroke} />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    minTickGap={18}
                    tick={{ fill: chartTickColor, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatMonthShort}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={54}
                    tick={{ fill: chartTickColor, fontSize: 11, fontWeight: 600 }}
                    tickFormatter={formatCompactCurrency}
                  />
                  <Tooltip content={<ExecutiveTooltip labelFormatter={formatMonthShort} />} />
                  <Line
                    type="monotone"
                    dataKey="receitaAcumuladaPrevista"
                    name="Receita Prevista Acum."
                    stroke={isDark ? '#3B82F6' : '#2563EB'}
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="caixaAcumuladoRecebido"
                    name="Caixa Recebido Acum."
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="custoSitioAcumulado"
                    name="Custos & Saídas Acum."
                    stroke={isDark ? '#F59E0B' : '#D97706'}
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    dot={false}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Chart 4: Situação Financeira / Adimplência dos Titulares */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Adimplência dos Titulares</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Distribuição por status de pagamento</p>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.complianceData} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={chartGridStroke} />
                <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: chartTickColor, fontSize: 11 }} />
                <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={78} tick={{ fill: chartCategoryColor, fontSize: 12, fontWeight: 600 }} />
                <Tooltip content={<ExecutiveTooltip isCurrency={false} />} />
                <Bar dataKey="count" name="Titulares" radius={[0, 6, 6, 0]} barSize={22}>
                  {analytics.complianceData.map((entry, index) => (
                    <Cell key={index} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-3 text-center">
            <div className="bg-emerald-50/70 dark:bg-emerald-950/40 rounded-xl p-2.5 border border-emerald-200/60 dark:border-emerald-800/70">
              <p className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">{analytics.paidCount}</p>
              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Pagos/Isentos</p>
            </div>
            <div className="bg-blue-50/70 dark:bg-blue-950/40 rounded-xl p-2.5 border border-blue-200/60 dark:border-blue-800/70">
              <p className="text-lg font-extrabold font-mono text-blue-700 dark:text-blue-400 tabular-nums">{analytics.onTrackCount}</p>
              <p className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">Em Dia</p>
            </div>
            <div className="bg-rose-50/70 dark:bg-rose-950/40 rounded-xl p-2.5 border border-rose-200/60 dark:border-rose-800/70">
              <p className="text-lg font-extrabold font-mono text-rose-700 dark:text-rose-400 tabular-nums">{analytics.overdueCount}</p>
              <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-300">Em Atraso</p>
              {analytics.totalOverdueAmount > 0 && (
                <p className="text-[11px] font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5 break-words">
                  {formatCurrency(analytics.totalOverdueAmount)}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Chart 5: Composição por Faixa Etária / Categoria */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200/70 dark:border-sky-800/70 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
              <PieChartIcon size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Perfil dos Acampers</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Distribuição por categoria tarifária</p>
            </div>
          </div>

          <div className="h-48 w-full flex items-center justify-center relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.ageData}
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={72}
                  paddingAngle={3}
                  dataKey="value"
                  stroke="none"
                >
                  {analytics.ageData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<ExecutiveTooltip isCurrency={false} />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.totalInscritos}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Pessoas</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-4 border-t border-slate-100 dark:border-slate-800 mt-3">
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-0.5">
                <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400" />
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Inteira</span>
              </div>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.breakdown.inteira}</p>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-0.5">
                <span className="w-2 h-2 rounded-full bg-sky-500 dark:bg-sky-400" />
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Meia</span>
              </div>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.breakdown.meia}</p>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 text-center">
              <div className="flex items-center justify-center gap-1.5 mb-0.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Isento</span>
              </div>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.breakdown.isento}</p>
            </div>
          </div>
        </div>

        {/* Chart 6: Cronograma de Despesas do Sítio */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/70 dark:border-amber-800/70 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Layers size={18} />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Cronograma do Sítio</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Parcelas pagas vs. a pagar</p>
              </div>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={expensesAnalytics.expenseScheduleChart} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridStroke} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: chartTickColor, fontSize: 10, fontWeight: 600 }} />
                <YAxis axisLine={false} tickLine={false} width={46} tick={{ fill: chartTickColor, fontSize: 10, fontWeight: 600 }} tickFormatter={formatCompactCurrency} />
                <Tooltip content={<ExecutiveTooltip />} />
                <Bar dataKey="pago" name="Pago" stackId="a" fill="#059669" radius={[0, 0, 0, 0]} />
                <Bar dataKey="aPagar" name="A Pagar" stackId="a" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 mt-3 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-500" /> Pago: <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(expensesAnalytics.totalPaid)}</span>
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Rest.: <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(expensesAnalytics.totalPending)}</span>
            </span>
          </div>
        </div>
      </section>

      {/* Logistics Section + Transport Chart */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Bus size={20} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">Gestão Logística & Transporte</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Monitoramento de assentos de ônibus e veículos próprios</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 w-full md:w-auto">
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Passageiros</p>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">
                {analytics.breakdown.onibus + analytics.breakdown.carro}
              </p>
            </div>
            <div className="bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800/70 rounded-xl px-3.5 py-2.5 text-center">
              <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">Ônibus</p>
              <p className="text-lg font-extrabold font-mono text-blue-800 dark:text-blue-300 tabular-nums">{busesNeeded}</p>
            </div>
            <div className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/70 rounded-xl px-3.5 py-2.5 text-center">
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Carros</p>
              <p className="text-lg font-extrabold font-mono text-emerald-800 dark:text-emerald-300 tabular-nums">{analytics.breakdown.numCarros}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Chart 7: Logística Transporte */}
          <div className="lg:col-span-5 h-52 bg-slate-50/70 dark:bg-slate-800/50 rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-4">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">Passageiros por Modalidade</p>
            <ResponsiveContainer width="100%" height="88%">
              <BarChart data={analytics.transportChartData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridStroke} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: chartCategoryColor, fontSize: 12, fontWeight: 600 }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: chartTickColor, fontSize: 11 }} />
                <Tooltip content={<ExecutiveTooltip isCurrency={false} />} />
                <Bar dataKey="passageiros" name="Passageiros" radius={[6, 6, 0, 0]} barSize={44}>
                  {analytics.transportChartData.map((entry, index) => (
                    <Cell key={index} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Bus Fleet Capacity */}
          <div className="lg:col-span-4 bg-slate-50/70 dark:bg-slate-800/50 rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                <Bus size={16} className="text-blue-600 dark:text-blue-400" />
                Ocupação da Frota de Ônibus
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold font-mono bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-transparent dark:border-blue-800/70 tabular-nums">
                {busOccupancyRate.toFixed(1)}%
              </span>
            </div>

            <div className="h-3.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(busOccupancyRate, 100)}%` }}
                transition={{ duration: 0.9, ease: "easeOut" }}
                className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Ocupados</p>
                <p className="text-xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.breakdown.onibus}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Vagas Livres</p>
                <p className="text-xl font-extrabold font-mono text-blue-700 dark:text-blue-400 tabular-nums">{freeBusSeats}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Ônibus (46p)</p>
                <p className="text-xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{busesNeeded}</p>
              </div>
            </div>
          </div>

          {/* Private Vehicles */}
          <div className="lg:col-span-3 bg-emerald-50/50 dark:bg-emerald-950/35 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 p-5 flex flex-col items-center justify-center text-center h-full">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mb-3">
              <Car size={24} />
            </div>
            <p className="text-3xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums">{analytics.breakdown.numCarros}</p>
            <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider mt-1">Carros Próprios</p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 tabular-nums">
              Total de <strong className="text-emerald-700 dark:text-emerald-400">{analytics.breakdown.carro}</strong> passageiros em veículos particulares.
            </p>
          </div>
        </div>
      </section>

      {/* Pendências da Semana */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Bell size={18} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-50">Pendências da Semana</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Parcelas de acampers vencidas ou a vencer nos próximos 7 dias</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {analytics.totalOverdueAmount > 0 && (
              <span className="px-3 py-1 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-xs font-bold text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                Em atraso: {formatCurrency(analytics.totalOverdueAmount)}
              </span>
            )}
            <span className="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 font-mono tabular-nums">
              {pendingCollections.length} previstas
            </span>
          </div>
        </div>

        {pendingCollections.length === 0 ? (
          <div className="bg-slate-50 dark:bg-slate-800/50 p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center">
            <CheckCircle2 className="mx-auto text-emerald-600 dark:text-emerald-400 mb-2" size={28} />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Tudo em ordem para os próximos 7 dias</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Nenhuma parcela pendente vencida ou próxima do vencimento.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {pendingCollections.slice(0, 8).map(pending => (
                <div
                  key={pending.id}
                  className={cn(
                    "p-4 rounded-xl border transition-colors",
                    pending.isOverdue
                      ? "bg-rose-50/50 dark:bg-rose-950/35 border-rose-200/90 dark:border-rose-800/70"
                      : "bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80"
                  )}
                >
                  <div className="flex justify-between items-start gap-2 mb-2.5">
                    <div className={cn(
                      "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                      pending.isOverdue
                        ? "bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300"
                        : "bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300"
                    )}>
                      <DollarSign size={16} />
                    </div>
                    <span className={cn(
                      "text-[11px] font-semibold px-2 py-0.5 rounded-md border font-mono tabular-nums",
                      pending.isOverdue
                        ? "bg-rose-100/80 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70"
                        : "bg-amber-100/80 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70"
                    )}>
                      {pending.isOverdue ? 'Venceu ' : 'Vence '}
                      {formatDate(pending.dueDate)}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">{pending.name}</h3>
                  <p className={cn(
                    "text-base font-extrabold font-mono tabular-nums mt-1",
                    pending.isOverdue ? "text-rose-700 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"
                  )}>
                    {formatCurrency(pending.amount)}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">{pending.label}</p>
                </div>
              ))}
            </div>
            {pendingCollections.length > 8 && (
              <p className="text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                + {pendingCollections.length - 8} outras pendências na aba Acampers
              </p>
            )}
          </div>
        )}
      </section>

      {/* Eventos, Rendimentos & Movimentações de Caixa */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Sparkles size={19} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">Eventos, Rendimentos & Movimentações de Caixa</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cadastre eventos realizados, rendimentos da conta bancária e saídas/devoluções abatidas da receita
              </p>
            </div>
          </div>
          <div className="w-full lg:w-auto flex flex-wrap items-center gap-2">
            {showEventForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowEventForm(false);
                  setEditingEventId(null);
                }}
                className="w-full sm:w-auto min-h-[40px] bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border dark:border-slate-700 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <X size={15} />
                Fechar Formulário
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openNewEventForm(YIELD_CATEGORY)}
                  className="flex-1 sm:flex-none min-h-[40px] bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus size={14} />
                  Rendimento
                </button>
                <button
                  type="button"
                  onClick={() => openNewEventForm(OUTFLOW_CATEGORY)}
                  className="flex-1 sm:flex-none min-h-[40px] bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownRight size={14} />
                  Saída / Empréstimo
                </button>
                <button
                  type="button"
                  onClick={() => openNewEventForm('Conecta')}
                  className="w-full sm:w-auto min-h-[40px] bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Plus size={15} />
                  Incluir Evento
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-6">
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Lançamentos Registrados</span>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums mt-0.5">
                {eventsAnalytics.sortedEvents.length} {eventsAnalytics.sortedEvents.length === 1 ? 'registro' : 'registros'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
              <Tag size={17} />
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Entradas Brutas / Saídas</span>
              <p className="text-sm font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums mt-1">
                {formatCurrency(eventsAnalytics.totalGross)}
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 ml-1.5">
                  (-{formatCurrency(eventsAnalytics.totalCost)})
                </span>
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-800/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <BarChart3 size={17} />
            </div>
          </div>

          <div className={cn(
            "p-4 rounded-xl border flex items-center justify-between",
            eventsAnalytics.totalNetCash >= 0
              ? "bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/70"
              : "bg-rose-50/70 dark:bg-rose-950/40 border-rose-200/80 dark:border-rose-800/70"
          )}>
            <div>
              <span className={cn(
                "text-xs font-semibold",
                eventsAnalytics.totalNetCash >= 0 ? "text-emerald-800 dark:text-emerald-300" : "text-rose-800 dark:text-rose-300"
              )}>
                Saldo Líquido em Caixa
              </span>
              <p className={cn(
                "text-lg font-extrabold font-mono tabular-nums mt-0.5",
                eventsAnalytics.totalNetCash >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
              )}>
                {eventsAnalytics.totalNetCash >= 0 ? '+' : ''}{formatCurrency(eventsAnalytics.totalNetCash)}
              </p>
            </div>
            <div className={cn(
              "w-9 h-9 rounded-lg flex items-center justify-center shrink-0",
              eventsAnalytics.totalNetCash >= 0
                ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300"
                : "bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300"
            )}>
              {eventsAnalytics.totalNetCash >= 0 ? <TrendingUp size={17} /> : <ArrowDownRight size={17} />}
            </div>
          </div>
        </div>

        {/* Inline Form to Add / Edit Event */}
        {showEventForm && (() => {
          const previewNet = (parseFloat(eventForm.grossRevenue) || 0) - (parseFloat(eventForm.totalExpense) || 0);
          const isYield = eventForm.category === YIELD_CATEGORY;
          const isOutflow = eventForm.category === OUTFLOW_CATEGORY;

          return (
            <motion.form
              onSubmit={handleSaveEvent}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-slate-50 dark:bg-slate-800/60 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 mb-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                  {editingEventId
                    ? 'Editar Lançamento'
                    : isYield
                      ? 'Registrar Rendimento da Conta'
                      : isOutflow
                        ? 'Registrar Saída / Pagamento de Empréstimo'
                        : 'Registrar Novo Evento Realizado'}
                </h3>
                <span className={cn(
                  "text-xs font-mono font-bold border px-2.5 py-1 rounded-lg tabular-nums",
                  previewNet >= 0
                    ? "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70"
                    : "text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/70"
                )}>
                  Impacto na Receita: {previewNet >= 0 ? '+' : ''}{formatCurrency(previewNet)}
                </span>
              </div>

              {eventFormError && (
                <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs p-3 rounded-xl flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{eventFormError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isYield ? 'Descrição do Rendimento *' : isOutflow ? 'Descrição da Saída *' : 'Nome do Evento *'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={eventForm.name}
                    onChange={e => setEventForm(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    placeholder={
                      isYield
                        ? 'Ex: Rendimento Conta - Dezembro/2026'
                        : isOutflow
                          ? 'Ex: Quitação Empréstimo Inicial (R$ 5.000)'
                          : 'Ex: Jantar Beneficente, Bazar, Cantina...'
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Categoria</label>
                  <select
                    value={eventForm.category}
                    onChange={e => {
                      const nextCat = e.target.value;
                      setEventForm(prev => ({
                        ...prev,
                        category: nextCat,
                        grossRevenue: nextCat === OUTFLOW_CATEGORY && prev.grossRevenue === '' ? '0' : prev.grossRevenue,
                        totalExpense: nextCat === YIELD_CATEGORY && prev.totalExpense === '' ? '0' : prev.totalExpense,
                      }));
                    }}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 cursor-pointer"
                  >
                    {(EVENT_CATEGORIES.includes(eventForm.category)
                      ? EVENT_CATEGORIES
                      : [...EVENT_CATEGORIES, eventForm.category]
                    ).map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={eventForm.date}
                    onChange={e => setEventForm(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isYield ? 'Valor do Rendimento (R$) *' : isOutflow ? 'Entrada / Retorno (R$)' : 'Arrecadado Bruto (R$) *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required={!isOutflow}
                    value={eventForm.grossRevenue}
                    onChange={e => setEventForm(prev => ({ ...prev, grossRevenue: e.target.value }))}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    placeholder="0,00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isOutflow ? 'Valor da Saída / Pagamento (R$) *' : isYield ? 'Taxas / Impostos (R$)' : 'Custos do Evento (R$)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required={isOutflow}
                    value={eventForm.totalExpense}
                    onChange={e => setEventForm(prev => ({ ...prev, totalExpense: e.target.value }))}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    placeholder={isOutflow ? '5000,00' : '0,00 (opcional)'}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observações / Detalhes</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={eventForm.observation}
                    onChange={e => setEventForm(prev => ({ ...prev, observation: e.target.value }))}
                    className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    placeholder={
                      isYield
                        ? 'Ex: Banco / CDB / CDI acumulado no mês...'
                        : isOutflow
                          ? 'Ex: Empréstimo inicial quitado integralmente via PIX...'
                          : 'Ex: Público estimado, equipe responsável ou forma de repasse...'
                    }
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowEventForm(false);
                    setEditingEventId(null);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="min-h-[40px] bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  {savingEvent ? 'Salvando...' : (editingEventId ? 'Salvar Alterações' : 'Salvar Lançamento')}
                </button>
              </div>
            </motion.form>
          );
        })()}

        {/* Category Filter Pills when events exist */}
        {eventsAnalytics.sortedEvents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mb-4">
            <button
              type="button"
              onClick={() => setEventCategoryFilter('todos')}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border",
                eventCategoryFilter === 'todos'
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600"
                  : "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              )}
            >
              Todos ({eventsAnalytics.sortedEvents.length})
            </button>
            {eventsAnalytics.categoryBreakdown.map(item => (
              <button
                key={item.category}
                type="button"
                onClick={() => setEventCategoryFilter(item.category)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border",
                  eventCategoryFilter === item.category
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                )}
              >
                {item.category} ({item.count})
              </button>
            ))}
          </div>
        )}

        {(() => {
          const visibleEvents = eventCategoryFilter === 'todos'
            ? eventsAnalytics.sortedEvents
            : eventsAnalytics.sortedEvents.filter(ev => (ev.category || 'Outro') === eventCategoryFilter);

          if (visibleEvents.length === 0) {
            return (
              <div className="bg-slate-50 dark:bg-slate-800/50 p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center">
                <Sparkles className="mx-auto text-emerald-600 dark:text-emerald-400 mb-2" size={26} />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum evento de arrecadação registrado</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  Clique em &ldquo;Incluir Evento&rdquo; para lançar eventos realizados que geraram caixa extra para o Acampa Central 2028.
                </p>
              </div>
            );
          }

          return (
            <>
              {/* Desktop Events Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                      <th className="py-3 px-4">Evento</th>
                      <th className="py-3 px-4">Categoria</th>
                      <th className="py-3 px-4">Data</th>
                      <th className="py-3 px-4 text-right">Bruto</th>
                      <th className="py-3 px-4 text-right">Custos</th>
                      <th className="py-3 px-4 text-right">Caixa Gerado</th>
                      <th className="py-3 px-4">Observação</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {visibleEvents.map(ev => (
                      <tr key={ev.id} className="bg-white dark:bg-slate-900 hover:bg-slate-50/90 dark:hover:bg-slate-800/60 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">{ev.name}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap",
                            ev.category === YIELD_CATEGORY
                              ? "bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70"
                              : ev.category === OUTFLOW_CATEGORY
                                ? "bg-rose-50/90 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70"
                                : "bg-blue-50/90 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200/80 dark:border-blue-800/70"
                          )}>
                            {ev.category === YIELD_CATEGORY ? (
                              <TrendingUp size={12} className="shrink-0" />
                            ) : ev.category === OUTFLOW_CATEGORY ? (
                              <ArrowDownRight size={12} className="shrink-0" />
                            ) : (
                              <Tag size={11} className="shrink-0" />
                            )}
                            <span>{ev.category || 'Outro'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-mono text-xs tabular-nums whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <Calendar size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                            {formatDate(ev.date)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {formatCurrency(ev.grossRevenue)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {ev.totalExpense > 0 ? `-${formatCurrency(ev.totalExpense)}` : '—'}
                        </td>
                        <td className={cn(
                          "py-3 px-4 text-right font-mono font-extrabold tabular-nums whitespace-nowrap",
                          ev.netCash >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                        )}>
                          {ev.netCash >= 0 ? '+' : ''}{formatCurrency(ev.netCash)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-[200px] truncate text-xs">
                          {ev.observation || <span className="text-slate-400 dark:text-slate-500 italic">Sem observação</span>}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex justify-end gap-1.5 items-center">
                            <button
                              type="button"
                              onClick={() => startEditEvent(ev)}
                              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
                              title="Editar evento"
                            >
                              <Edit3 size={15} />
                            </button>
                            {deleteEventConfirmId === ev.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEvent(ev.id)}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteEventConfirmId(null)}
                                  className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteEventConfirmId(ev.id)}
                                className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                title="Excluir evento"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Event Cards */}
              <div className="md:hidden space-y-3">
                {visibleEvents.map(ev => (
                  <div
                    key={ev.id}
                    className="rounded-xl p-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 shadow-xs space-y-3"
                  >
                    <div className="flex justify-between items-start gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{ev.name}</h3>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          <span className={cn(
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap",
                            ev.category === YIELD_CATEGORY
                              ? "bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70"
                              : ev.category === OUTFLOW_CATEGORY
                                ? "bg-rose-50/90 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70"
                                : "bg-blue-50/90 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200/80 dark:border-blue-800/70"
                          )}>
                            {ev.category === YIELD_CATEGORY ? (
                              <TrendingUp size={11} className="shrink-0" />
                            ) : ev.category === OUTFLOW_CATEGORY ? (
                              <ArrowDownRight size={11} className="shrink-0" />
                            ) : (
                              <Tag size={10} className="shrink-0" />
                            )}
                            <span>{ev.category || 'Outro'}</span>
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatDate(ev.date)}
                          </span>
                        </div>
                      </div>
                      <span className={cn(
                        "font-mono font-extrabold text-sm tabular-nums shrink-0",
                        ev.netCash >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                      )}>
                        {ev.netCash >= 0 ? '+' : ''}{formatCurrency(ev.netCash)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Receita Bruta</span>
                        <span className="block mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {formatCurrency(ev.grossRevenue)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Custos</span>
                        <span className="block mt-0.5 font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatCurrency(ev.totalExpense)}
                        </span>
                      </div>
                      {ev.observation && (
                        <div className="col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Observação</span>
                          <p className="text-slate-700 dark:text-slate-300 mt-0.5">{ev.observation}</p>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => startEditEvent(ev)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 size={14} /> Editar
                      </button>
                      {deleteEventConfirmId === ev.id ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDeleteEvent(ev.id)}
                            className="min-h-[40px] px-3 py-1.5 bg-rose-600 text-white rounded-xl text-xs font-semibold cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteEventConfirmId(null)}
                            className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteEventConfirmId(ev.id)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 size={14} /> Excluir
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          );
        })()}
      </section>

      {/* Radar de Vencimentos: Contas a Pagar do Sítio */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shrink-0">
              <Landmark size={18} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">Radar de Vencimentos (Contas a Pagar)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Controle financeiro de obrigações e parcelas do sítio</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAddExpense(!showAddExpense)}
            className="w-full sm:w-auto min-h-[42px] bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
          >
            <Plus size={15} />
            Adicionar Vencimento
          </button>
        </div>

        {/* Form to add custom expense */}
        {showAddExpense && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-slate-50 dark:bg-slate-800/60 p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 mb-6 space-y-4"
          >
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">Novo Vencimento</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Nº Parcela</label>
                <input
                  type="number"
                  value={newExpense.installmentNumber || ''}
                  onChange={e => setNewExpense(prev => ({ ...prev, installmentNumber: Number(e.target.value) }))}
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  placeholder="Ex: 15"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Data de Vencimento</label>
                <input
                  type="date"
                  value={newExpense.dueDate}
                  onChange={e => setNewExpense(prev => ({ ...prev, dueDate: e.target.value }))}
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Valor (R$)</label>
                <input
                  type="number"
                  value={newExpense.amount || ''}
                  onChange={e => setNewExpense(prev => ({ ...prev, amount: Number(e.target.value) }))}
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  placeholder="Ex: 5000"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observação</label>
                <input
                  type="text"
                  value={newExpense.observation}
                  onChange={e => setNewExpense(prev => ({ ...prev, observation: e.target.value }))}
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                  placeholder="Ex: Aluguel do Sítio"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowAddExpense(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAddCustomExpense}
                className="min-h-[40px] bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Confirmar Vencimento
              </button>
            </div>
          </motion.div>
        )}

        {/* Financial Health Diagnostic Card */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 mb-6">
          <div className="md:col-span-8 bg-slate-50/80 dark:bg-slate-800/50 p-5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-4">
            <div>
              <span className="text-xs font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                <Activity size={14} />
                Saúde Financeira do Projeto
              </span>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Relação entre o caixa arrecadado e os próximos compromissos</p>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {expensesAnalytics.upcomingUnpaid ? (
                (() => {
                  const nextExpense = expensesAnalytics.upcomingUnpaid;
                  const deficit = (expensesAnalytics.totalPaid + nextExpense.amount) - analytics.totalCollected;

                  if (deficit <= 0) {
                    return (
                      <div className="flex gap-3 items-start">
                        <CheckCircle2 className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" size={18} />
                        <div>
                          <p className="text-emerald-800 dark:text-emerald-300 font-bold text-xs uppercase tracking-wider mb-1">Fluxo de Caixa Seguro</p>
                          <p>
                            O caixa arrecadado até o momento (<strong className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(analytics.totalCollected)}</strong>) cobre com segurança a próxima parcela de <strong className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(nextExpense.amount)}</strong> com vencimento em <strong className="font-mono text-slate-900 dark:text-slate-100">{formatDate(nextExpense.dueDate)}</strong>.
                          </p>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div className="flex gap-3 items-start">
                      <AlertCircle className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={18} />
                      <div>
                        <p className="text-amber-800 dark:text-amber-300 font-bold text-xs uppercase tracking-wider mb-1">Atenção ao Fluxo de Caixa</p>
                        <p>
                          Necessário arrecadar mais <strong className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">{formatCurrency(deficit)}</strong> para cobrir a próxima parcela de <strong className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(nextExpense.amount)}</strong> com vencimento em <strong className="font-mono text-slate-900 dark:text-slate-100">{formatDate(nextExpense.dueDate)}</strong>.
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                          Existem <strong className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">{formatCurrency(analytics.totalPending)}</strong> a receber de parcelas dos Acampers para cobrir as despesas futuras.
                        </p>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="flex gap-2.5 items-center text-emerald-700 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 size={18} />
                  <span>Todas as parcelas de custos do acampamento foram quitadas!</span>
                </div>
              )}
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <span>Progresso de Pagamento das Despesas</span>
                <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{expensesAnalytics.paidPercentage.toFixed(0)}%</span>
              </div>
              <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${expensesAnalytics.paidPercentage}%` }}
                  className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                />
              </div>
            </div>
          </div>

          <div className="md:col-span-4 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-1 gap-3">
            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total de Custos</span>
                <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums mt-0.5">{formatCurrency(expensesAnalytics.totalToPay)}</p>
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">{expensesAnalytics.sortedExpenses.length}x</span>
            </div>
            <div className="bg-emerald-50/70 dark:bg-emerald-950/40 p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Total Pago</span>
                <p className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">{formatCurrency(expensesAnalytics.totalPaid)}</p>
              </div>
              <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
            <div className="bg-amber-50/70 dark:bg-amber-950/40 p-4 rounded-xl border border-amber-200/80 dark:border-amber-800/70 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">Saldo a Pagar</span>
                <p className="text-lg font-extrabold font-mono text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">{formatCurrency(expensesAnalytics.totalPending)}</p>
              </div>
              <Clock size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            </div>
          </div>
        </div>

        {/* Desktop Expense Table */}
        <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                <th className="py-3 px-4">Parcela</th>
                <th className="py-3 px-4">Vencimento</th>
                <th className="py-3 px-4 text-right">Valor (R$)</th>
                <th className="py-3 px-4">Observação</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {expensesAnalytics.sortedExpenses.map(exp => (
                <tr
                  key={exp.id}
                  className={cn(
                    "hover:bg-slate-50/90 dark:hover:bg-slate-800/60 transition-colors",
                    exp.isPaid ? "bg-slate-50/40 dark:bg-slate-900/50" : "bg-white dark:bg-slate-900"
                  )}
                >
                  <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    #{String(exp.installmentNumber).padStart(2, '0')}
                  </td>

                  {editingExpenseId === exp.id ? (
                    <>
                      <td className="py-2.5 px-4">
                        <input
                          type="date"
                          value={editForm.dueDate}
                          onChange={e => setEditForm(prev => ({ ...prev, dueDate: e.target.value }))}
                          className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 w-36"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <input
                          type="number"
                          value={editForm.amount}
                          onChange={e => setEditForm(prev => ({ ...prev, amount: Number(e.target.value) }))}
                          className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 w-28 text-right"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          value={editForm.observation}
                          onChange={e => setEditForm(prev => ({ ...prev, observation: e.target.value }))}
                          className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 w-full"
                          placeholder="Adicione observações..."
                        />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-mono text-xs tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <Calendar size={14} className="text-slate-400 dark:text-slate-500" />
                          {formatDate(exp.dueDate)}
                        </div>
                      </td>
                      <td className={cn(
                        "py-3 px-4 text-right font-mono font-bold tabular-nums",
                        exp.isPaid ? "text-slate-400 dark:text-slate-500 line-through" : "text-slate-900 dark:text-slate-100"
                      )}>
                        {formatCurrency(exp.amount)}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-xs truncate text-xs">
                        {exp.observation || <span className="text-slate-400 dark:text-slate-500 italic">Sem observação</span>}
                      </td>
                    </>
                  )}

                  <td className="py-3 px-4 text-center">
                    <button
                      type="button"
                      onClick={() => handleToggleExpense(exp.id, exp.isPaid)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-semibold transition-colors inline-flex items-center gap-1.5 border cursor-pointer",
                        exp.isPaid
                          ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                          : "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                      )}
                    >
                      <CheckCircle2 size={13} />
                      {exp.isPaid ? 'Pago' : 'A pagar'}
                    </button>
                  </td>

                  <td className="py-3 px-4 text-right">
                    <div className="flex justify-end gap-1.5 items-center">
                      {editingExpenseId === exp.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingExpenseId(null)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            title="Cancelar"
                          >
                            <X size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(exp.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 rounded-lg flex items-center gap-1 cursor-pointer"
                          >
                            <Check size={14} /> Salvar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditExpense(exp)}
                            className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
                            title="Editar vencimento"
                          >
                            <Edit3 size={15} />
                          </button>
                          {deleteConfirmId === exp.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(exp.id)}
                                className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(null)}
                                className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(exp.id)}
                              className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                              title="Excluir vencimento"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Expense Cards */}
        <div className="md:hidden space-y-3">
          {expensesAnalytics.sortedExpenses.map(exp => (
            <div
              key={exp.id}
              className={cn(
                "rounded-xl p-4 border space-y-3 transition-colors",
                exp.isPaid
                  ? "bg-slate-50/70 dark:bg-slate-800/30 border-slate-200/80 dark:border-slate-800"
                  : "bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80 shadow-xs"
              )}
            >
              <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 font-mono">
                  Parcela #{String(exp.installmentNumber).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleExpense(exp.id, exp.isPaid)}
                  className={cn(
                    "min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer",
                    exp.isPaid
                      ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300"
                  )}
                >
                  <CheckCircle2 size={13} />
                  {exp.isPaid ? 'Pago' : 'A pagar'}
                </button>
              </div>

              {editingExpenseId === exp.id ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Vencimento</label>
                    <input
                      type="date"
                      value={editForm.dueDate}
                      onChange={e => setEditForm(prev => ({ ...prev, dueDate: e.target.value }))}
                      className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Valor (R$)</label>
                    <input
                      type="number"
                      value={editForm.amount}
                      onChange={e => setEditForm(prev => ({ ...prev, amount: Number(e.target.value) }))}
                      className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-semibold text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observação</label>
                    <input
                      type="text"
                      value={editForm.observation}
                      onChange={e => setEditForm(prev => ({ ...prev, observation: e.target.value }))}
                      className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      placeholder="Adicione observações..."
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Vencimento</span>
                    <div className="flex items-center gap-1.5 mt-1 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      <Calendar size={13} className="text-slate-400 dark:text-slate-500" />
                      {formatDate(exp.dueDate)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Valor</span>
                    <span className={cn(
                      "block mt-1 font-mono font-bold text-sm tabular-nums",
                      exp.isPaid ? "text-slate-400 dark:text-slate-500 line-through" : "text-slate-900 dark:text-slate-100"
                    )}>
                      {formatCurrency(exp.amount)}
                    </span>
                  </div>
                  <div className="col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Observação</span>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                      {exp.observation || <span className="text-slate-400 dark:text-slate-500 italic">Sem observação</span>}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {editingExpenseId === exp.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditingExpenseId(null)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(exp.id)}
                      className="min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                    >
                      Salvar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => startEditExpense(exp)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 size={14} /> Editar
                    </button>
                    {deleteConfirmId === exp.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp.id)}
                          className="min-h-[40px] px-3 py-1.5 bg-rose-600 text-white rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(exp.id)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

export default Dashboard;
