import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, Trash2, User, CreditCard, Search, 
  Calendar as CalendarIcon, IdCard, CheckCircle2, 
  XCircle, ChevronRight, Receipt, 
  Edit3, Users, FileSpreadsheet, FileText, FileSignature, FileStack,
  Phone, AlertCircle, AlertTriangle,
  ArrowUpRight, Download, X,
  Rocket, Car, Clock, MessageSquare, QrCode
} from 'lucide-react';
import { Participant, Installment, Dependent, PaymentHistory } from '../types';
import { cn, formatDate, formatCurrency, maskPhone, maskRG } from '../lib/utils';
import { MEMBERS_LIST } from '../data/members';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType, auth } from '../lib/firebase';
import { collection, onSnapshot, query, orderBy, addDoc, deleteDoc, doc, updateDoc, writeBatch, where, getDocs } from 'firebase/firestore';
import { useConsolidatedData } from '../hooks/useConsolidatedData';
import { ConfirmModal } from './ConfirmModal';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';

const CAMP_DATE = new Date('2028-01-29T00:00:00'); // Novo Acampa 28 date
const MAX_DEADLINE_MONTH = '2028-01';

const getDefaultStartMonth = () => {
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return current > MAX_DEADLINE_MONTH ? MAX_DEADLINE_MONTH : current;
};

const getMaxInstallments = (startMonthStr?: string) => {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1; // 1-12
  
  if (startMonthStr && /^\d{4}-\d{2}$/.test(startMonthStr)) {
    const [y, m] = startMonthStr.split('-');
    year = parseInt(y, 10);
    month = parseInt(m, 10);
  }
  
  // Deadline: Jan 2028 (01/2028)
  const targetYear = 2028;
  const targetMonth = 1;
  
  // Total months available from start month
  const totalMonths = ((targetYear - year) * 12) + (targetMonth - month) + 1;
  return Math.max(1, totalMonths);
};

const getRemainingMonthsToDeadline = () => getMaxInstallments(getDefaultStartMonth());

const getLastInstallmentMonthLabel = (startMonthStr: string, installmentsCount: number) => {
  if (!startMonthStr || !/^\d{4}-\d{2}$/.test(startMonthStr)) return '01/2028';
  const [y, m] = startMonthStr.split('-').map(Number);
  const totalOffset = (y * 12 + (m - 1)) + Math.max(1, installmentsCount) - 1;
  const endYear = Math.floor(totalOffset / 12);
  const endMonth = (totalOffset % 12) + 1;
  return `${String(endMonth).padStart(2, '0')}/${endYear}`;
};

const incrementMonth = (monthStr: string) => {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return getDefaultStartMonth();
  const [yStr, mStr] = monthStr.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  const next = `${y}-${String(m).padStart(2, '0')}`;
  return next > MAX_DEADLINE_MONTH ? MAX_DEADLINE_MONTH : next;
};

const clampMonthToDeadline = (monthStr: string, minMonth?: string) => {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return minMonth || getDefaultStartMonth();
  let res = monthStr > MAX_DEADLINE_MONTH ? MAX_DEADLINE_MONTH : monthStr;
  if (minMonth && res < minMonth) res = minMonth;
  return res;
};

const SHORT_MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const formatShortMonthYear = (monthStr: string) => {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  const [yStr, mStr] = monthStr.split('-');
  const mIdx = parseInt(mStr, 10) - 1;
  return `${SHORT_MONTH_NAMES[mIdx] || mStr}/${yStr.slice(2)}`;
};

const getAvailableMonthsRange = (minMonth: string): string[] => {
  const start = clampMonthToDeadline(minMonth);
  const [startY, startM] = start.split('-').map(Number);
  const [endY, endM] = MAX_DEADLINE_MONTH.split('-').map(Number);
  const months: string[] = [];
  let y = startY;
  let m = startM;
  while (y < endY || (y === endY && m <= endM)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months.length > 0 ? months : [MAX_DEADLINE_MONTH];
};

const getSemesterPresetMonths = (minMonth: string, midYearMonth: 6 | 7): string[] => {
  const available = getAvailableMonthsRange(minMonth);
  const semesterMonths = available.filter(ym => {
    const m = parseInt(ym.split('-')[1], 10);
    return m === midYearMonth || m === 12;
  });
  return semesterMonths.length > 0 ? semesterMonths : [available[0]];
};

const areMonthsConsecutive = (months: string[]): boolean => {
  if (months.length <= 1) return true;
  const sorted = [...months].sort();
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== incrementMonth(sorted[i - 1])) {
      return false;
    }
  }
  return true;
};

const buildConsecutiveMonths = (startMonth: string, count: number): string[] => {
  const months: string[] = [];
  const [startYearStr, startMonthStr] = startMonth.split('-');
  let y = parseInt(startYearStr, 10);
  let m = parseInt(startMonthStr, 10);
  for (let i = 0; i < count; i++) {
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > MAX_DEADLINE_MONTH) break;
    months.push(ym);
    m += 1;
  }
  return months;
};

const buildDueDate = (monthStr: string, dueDay: number): string => {
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const safeDay = Math.min(Math.max(1, dueDay || 10), daysInMonth);
  return `${y}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
};

const Participantes: React.FC = () => {
  const { participants: allParticipants, installments: allInstallments, paymentHistory, loading, error } = useConsolidatedData();
  const [installmentsMap, setInstallmentsMap] = useState<Record<string, Installment[]>>({});
  const [activeDetailTab, setActiveDetailTab] = useState<Record<string, 'installments' | 'history'>>({});
  const [showForm, setShowForm] = useState(false);
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const [showPixModal, setShowPixModal] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'overdue' | 'currentMonthPending' | 'ontrack' | 'paid' | 'exempt'>('all');
  const [logoBase64, setLogoBase64] = useState<string | null>(null);
  const [logoBgColor, setLogoBgColor] = useState<[number, number, number]>([15, 23, 42]);
  const [pixQrBase64, setPixQrBase64] = useState<string | null>(null);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        setLogoBase64(canvas.toDataURL('image/jpeg'));
        
        try {
          const pixel = ctx.getImageData(5, 5, 1, 1).data;
          setLogoBgColor([pixel[0], pixel[1], pixel[2]]);
        } catch (e) {
          console.warn("Could not extract background color from logo", e);
        }
      }
    };
    img.src = 'https://i.imgur.com/yqEPRBk.jpeg';

    const qrImg = new Image();
    qrImg.crossOrigin = 'anonymous';
    qrImg.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = qrImg.width;
      canvas.height = qrImg.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(qrImg, 0, 0);
        setPixQrBase64(canvas.toDataURL('image/png'));
      }
    };
    qrImg.src = 'https://i.imgur.com/C3ItOnH.png';
  }, []);
  const [paymentModal, setPaymentModal] = useState<{isOpen: boolean, participantId: string, inst: Installment | null, amount: string, error?: string}>({isOpen: false, participantId: '', inst: null, amount: ''});
  const [obsModal, setObsModal] = useState<{isOpen: boolean, instId: string, text: string}>({isOpen: false, instId: '', text: ''});
  const [deleteParticipantModal, setDeleteParticipantModal] = useState<{id: string, name: string} | null>(null);
  const [deleteDependentModal, setDeleteDependentModal] = useState<{id: string, name: string} | null>(null);
  const [confirmStatusModal, setConfirmStatusModal] = useState<{
    participantId: string,
    installmentId: string,
    currentPaid: boolean,
    amount: number,
    month: string,
    participantName: string
  } | null>(null);
  
  const [copiedPix, setCopiedPix] = useState(false);
  
  const handleCopyPix = () => {
    navigator.clipboard.writeText("00020101021126470014BR.GOV.BCB.PIX0125acampacentral@hotmail.com5204000053039865802BR5925IGREJA BATISTA CENTRAL NO6009SAO PAULO62080504daqr6304B4D0");
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 2000);
  };
  
  // Update local installments map when global data changes or for detail view
  useEffect(() => {
    if (selectedParticipantId) {
      const pInstallments = allInstallments.filter(i => i.participantId === selectedParticipantId);
      setInstallmentsMap(prev => ({ ...prev, [selectedParticipantId]: pInstallments.sort((a, b) => a.month.localeCompare(b.month)) }));
    }
  }, [allInstallments, selectedParticipantId]);

  const [formData, setFormData] = useState({
    name: '',
    rg: '',
    phone: '',
    birthDate: '1990-01-01',
    transport: 'Carro' as 'Carro' | 'Ônibus',
    installments: getMaxInstallments(),
    installmentMode: 'monthly' as 'monthly' | 'custom',
    customMonths: getSemesterPresetMonths(getDefaultStartMonth(), 7),
    dueDay: 10,
    observation: '',
    isPaid: false,
    startMonth: getDefaultStartMonth(),
    recalcStartMonth: getDefaultStartMonth(),
    recalcInstallments: 1,
    recalcCustomMonths: getSemesterPresetMonths(getDefaultStartMonth(), 7),
    dependents: [] as Dependent[]
  });
  const [editingId, setEditingId] = useState<string | null>(null);

  const editContext = useMemo(() => {
    if (!editingId) return null;
    const originalParticipant = allParticipants.find(p => p.id === editingId) || null;
    const pInsts = allInstallments
      .filter(i => i.participantId === editingId)
      .sort((a, b) => a.month.localeCompare(b.month));
    const paidOrPartial = pInsts.filter(i => i.isPaid || (i.paidAmount || 0) > 0);
    const unpaid = pInsts.filter(i => !i.isPaid && !((i.paidAmount || 0) > 0));
    const hasPayments = paidOrPartial.length > 0;
    const totalPaid = pInsts.reduce((sum, i) => sum + (i.paidAmount || (i.isPaid ? i.amount : 0)), 0);

    const currentMonth = getDefaultStartMonth();
    const remainingMonthsFromToday = getRemainingMonthsToDeadline();
    let recalcMinMonth = currentMonth;
    let lastPaidMonth = '';
    if (paidOrPartial.length > 0) {
      lastPaidMonth = paidOrPartial[paidOrPartial.length - 1].month;
      const nextAfterPaid = incrementMonth(lastPaidMonth);
      recalcMinMonth = nextAfterPaid > currentMonth ? nextAfterPaid : currentMonth;
    }

    const defaultRecalcStart = unpaid.length > 0
      ? clampMonthToDeadline(unpaid[0].month, recalcMinMonth)
      : clampMonthToDeadline(currentMonth > recalcMinMonth ? currentMonth : recalcMinMonth, recalcMinMonth);

    const initialRecalcInstallments = Math.min(
      Math.max(1, unpaid.length || 1),
      getMaxInstallments(defaultRecalcStart),
      remainingMonthsFromToday
    );

    return {
      originalParticipant,
      pInsts,
      paidOrPartial,
      unpaid,
      hasPayments,
      totalPaid,
      lastPaidMonth,
      recalcMinMonth,
      defaultRecalcStart,
      initialRecalcInstallments
    };
  }, [editingId, allParticipants, allInstallments]);

  const participantBalancesMap = useMemo(() => {
    const paidByParticipant: Record<string, number> = {};
    const countByParticipant: Record<string, number> = {};

    allInstallments.forEach(inst => {
      countByParticipant[inst.participantId] = (countByParticipant[inst.participantId] || 0) + 1;
      const paidVal = inst.paidAmount || (inst.isPaid ? inst.amount : 0);
      paidByParticipant[inst.participantId] = (paidByParticipant[inst.participantId] || 0) + paidVal;
    });

    const result: Record<string, { totalPaid: number; remaining: number }> = {};
    allParticipants.forEach(p => {
      const totalVal = p.totalValue || 0;
      const isExempt = totalVal === 0;
      const hasInsts = (countByParticipant[p.id] || 0) > 0;
      const totalPaid = isExempt
        ? 0
        : hasInsts
          ? (paidByParticipant[p.id] || 0)
          : (p.isPaid ? totalVal : 0);
      const remaining = isExempt || p.isPaid ? 0 : Math.max(0, totalVal - totalPaid);
      result[p.id] = { totalPaid, remaining };
    });

    return result;
  }, [allParticipants, allInstallments]);

  const overdueList = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return allParticipants
      .filter(p => {
        if (p.isPaid || p.totalValue === 0) return false;
        return allInstallments.some(inst => 
          inst.participantId === p.id && 
          !inst.isPaid && 
          new Date(inst.dueDate + 'T12:00:00') < today
        );
      })
      .map(p => {
        const pInstallments = allInstallments.filter(inst => inst.participantId === p.id && !inst.isPaid);
        const overdueInsts = pInstallments.filter(inst => new Date(inst.dueDate + 'T12:00:00') < today);
        const totalOverdue = overdueInsts.reduce((sum, inst) => sum + (inst.amount - (inst.paidAmount || 0)), 0);
        
        const sortedOverdue = [...overdueInsts].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        const oldestOverdue = sortedOverdue[0];

        return {
          id: p.id,
          name: p.name,
          phone: p.phone,
          totalOverdue,
          dueDate: oldestOverdue ? oldestOverdue.dueDate : '',
          month: oldestOverdue ? oldestOverdue.month : ''
        };
      })
      .sort((a, b) => b.totalOverdue - a.totalOverdue);
  }, [allParticipants, allInstallments]);

  const getParticipantOverdue = (participantId: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allInstallments.some(inst => 
      inst.participantId === participantId && 
      !inst.isPaid && 
      new Date(inst.dueDate + 'T12:00:00') < today
    );
  };

  const getParticipantOverdueDetails = (participantId: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const overdueInsts = allInstallments.filter(inst => 
      inst.participantId === participantId && 
      !inst.isPaid && 
      new Date((inst.dueDate || `${inst.month}-10`) + 'T12:00:00') < today
    ).sort((a, b) => new Date((a.dueDate || `${a.month}-10`) + 'T12:00:00').getTime() - new Date((b.dueDate || `${b.month}-10`) + 'T12:00:00').getTime());
    
    if (overdueInsts.length === 0) return null;
    const oldest = overdueInsts[0];
    const dueDateObj = new Date((oldest.dueDate || `${oldest.month}-10`) + 'T12:00:00');
    const diffTime = Math.abs(today.getTime() - dueDateObj.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    const totalOverdueAmount = overdueInsts.reduce(
      (sum, inst) => sum + Math.max(0, inst.amount - (inst.paidAmount || 0)),
      0
    );
    return {
      dueDate: oldest.dueDate,
      daysOverdue: diffDays,
      amount: totalOverdueAmount,
      count: overdueInsts.length
    };
  };

  const currentCalendarMonth = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const currentMonthLabel = useMemo(
    () => formatShortMonthYear(currentCalendarMonth),
    [currentCalendarMonth]
  );

  const currentMonthStats = useMemo(() => {
    const pendingMap: Record<string, { amount: number; dueDate: string; count: number; isPastDue: boolean }> = {};
    let totalDueTitulares = 0;
    let paidThisMonthTitulares = 0;
    let pendingAmount = 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    allParticipants.forEach(p => {
      if (!p.totalValue || p.totalValue === 0) return;

      const monthInsts = allInstallments.filter(
        inst => inst.participantId === p.id && inst.month === currentCalendarMonth
      );
      if (monthInsts.length === 0) return;

      totalDueTitulares++;

      if (p.isPaid) {
        paidThisMonthTitulares++;
        return;
      }

      const unpaidMonthInsts = monthInsts.filter(
        inst => !inst.isPaid && Math.max(0, inst.amount - (inst.paidAmount || 0)) > 0.01
      );

      if (unpaidMonthInsts.length === 0) {
        paidThisMonthTitulares++;
        return;
      }

      const remaining = unpaidMonthInsts.reduce(
        (sum, inst) => sum + Math.max(0, inst.amount - (inst.paidAmount || 0)),
        0
      );
      const sortedUnpaid = [...unpaidMonthInsts].sort((a, b) =>
        (a.dueDate || `${a.month}-10`).localeCompare(b.dueDate || `${b.month}-10`)
      );
      const firstDue = sortedUnpaid[0].dueDate || `${currentCalendarMonth}-10`;
      const isPastDue = new Date(firstDue + 'T12:00:00') < today;

      pendingMap[p.id] = {
        amount: remaining,
        dueDate: firstDue,
        count: unpaidMonthInsts.length,
        isPastDue,
      };
      pendingAmount += remaining;
    });

    return {
      pendingMap,
      pendingCount: Object.keys(pendingMap).length,
      pendingAmount,
      totalDueTitulares,
      paidThisMonthTitulares,
    };
  }, [allParticipants, allInstallments, currentCalendarMonth]);

  const summaryStats = useMemo(() => {
    let totalDependents = 0;
    let paidCount = 0;
    let exemptCount = 0;
    let overdueCount = 0;
    let onTrackCount = 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    allParticipants.forEach(p => {
      totalDependents += p.dependents?.length || 0;
      if (!p.totalValue || p.totalValue === 0) {
        exemptCount++;
        return;
      }
      if (p.isPaid) {
        paidCount++;
        return;
      }
      const hasOverdue = allInstallments.some(inst =>
        inst.participantId === p.id &&
        !inst.isPaid &&
        new Date((inst.dueDate || `${inst.month}-10`) + 'T12:00:00') < today
      );
      if (hasOverdue) {
        overdueCount++;
      } else {
        onTrackCount++;
      }
    });

    const totalOverdueAmount = overdueList.reduce((sum, item) => sum + item.totalOverdue, 0);

    return {
      totalTitulares: allParticipants.length,
      totalDependents,
      totalInscritos: allParticipants.length + totalDependents,
      paidCount,
      exemptCount,
      overdueCount,
      onTrackCount,
      totalOverdueAmount,
    };
  }, [allParticipants, allInstallments, overdueList]);

  const calculateAgeAtCamp = (birthDateStr: string) => {
    if (!birthDateStr) return 0;
    const birthDate = new Date(birthDateStr);
    let age = CAMP_DATE.getFullYear() - birthDate.getFullYear();
    const monthDiff = CAMP_DATE.getMonth() - birthDate.getMonth();
    
    if (monthDiff < 0 || (monthDiff === 0 && CAMP_DATE.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const getPaymentType = (age: number): 'Inteira' | 'Meia' | 'Isento' => {
    if (age <= 5) return 'Isento';
    if (age <= 10) return 'Meia';
    return 'Inteira';
  };

  const getPaymentValue = (type: 'Inteira' | 'Meia' | 'Isento', transport: 'Carro' | 'Ônibus') => {
    if (type === 'Isento') return 0;
    if (transport === 'Ônibus') {
      return type === 'Inteira' ? 792 : 396;
    } else {
      return type === 'Inteira' ? 648 : 324;
    }
  };

  const handleAddDependent = () => {
    setFormData(prev => ({
      ...prev,
      dependents: [
        ...prev.dependents,
        { id: Math.random().toString(36).substring(7), name: '', rg: '', birthDate: '', relationship: 'Cônjuge', ageAtCamp: 0, paymentType: 'Inteira' }
      ]
    }));
  };

  const updateDependent = (id: string, field: keyof Dependent, value: string) => {
    setFormData(prev => ({
      ...prev,
      dependents: prev.dependents.map(dep => 
        dep.id === id ? { ...dep, [field]: value } : dep
      )
    }));
  };

  const removeDependent = (id: string) => {
    setFormData(prev => ({
      ...prev,
      dependents: prev.dependents.filter(dep => dep.id !== id)
    }));
  };

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      alert("Por favor, informe o nome do participante principal.");
      return;
    }

    const ageAtCamp = formData.birthDate ? calculateAgeAtCamp(formData.birthDate) : 0;
    const paymentType = formData.birthDate ? getPaymentType(ageAtCamp) : 'Inteira';
    
    let totalValue = getPaymentValue(paymentType, formData.transport);

    const processedDependents = formData.dependents.map(dep => {
      const depAge = calculateAgeAtCamp(dep.birthDate);
      const depType = getPaymentType(depAge);
      totalValue += getPaymentValue(depType, formData.transport);
      return {
        ...dep,
        ageAtCamp: depAge,
        paymentType: depType
      };
    });
    
    const currentMonthStr = getDefaultStartMonth();
    const remainingMonthsFromToday = getRemainingMonthsToDeadline();
    const rawStartMonth = formData.startMonth && /^\d{4}-\d{2}$/.test(formData.startMonth)
      ? formData.startMonth
      : currentMonthStr;
    const effectiveStartMonth = clampMonthToDeadline(rawStartMonth, !editingId ? currentMonthStr : undefined);
    const maxAllowedInstallments = Math.min(getMaxInstallments(effectiveStartMonth), remainingMonthsFromToday);
    const effectiveInstallments = Math.min(Math.max(1, formData.installments), maxAllowedInstallments);

    const normalMinAllowed = !editingId ? currentMonthStr : '2000-01';
    const sanitizedNormalCustomMonths = Array.from(
      new Set<string>(
        (formData.customMonths || [])
          .filter(m => /^\d{4}-\d{2}$/.test(m) && m >= normalMinAllowed && m <= MAX_DEADLINE_MONTH)
      )
    ).sort();
    const normalMonths = formData.installmentMode === 'custom'
      ? (sanitizedNormalCustomMonths.length > 0 ? sanitizedNormalCustomMonths : [effectiveStartMonth])
      : buildConsecutiveMonths(effectiveStartMonth, effectiveInstallments);

    const participantData = {
      name: formData.name,
      rg: formData.rg,
      phone: formData.phone,
      birthDate: formData.birthDate,
      transport: formData.transport,
      installments: normalMonths.length,
      installmentMode: formData.installmentMode,
      dueDay: formData.dueDay,
      observation: formData.observation,
      isPaid: formData.isPaid,
      dependents: processedDependents,
      ageAtCamp,
      paymentType,
      totalValue,
      timestamp: Date.now(),
    };
    
    try {
      if (editingId) {
        // Update existing installments or regenerate/recalculate
        const q = query(collection(db, 'installments'), where('participantId', '==', editingId));
        const snapshot = await getDocs(q);
        
        const existingDocs = snapshot.docs
          .map(d => ({ ref: d.ref, id: d.id, data: d.data() as Installment }))
          .sort((a, b) => a.data.month.localeCompare(b.data.month));
        const paidOrPartialDocs = existingDocs.filter(d => d.data.isPaid || (d.data.paidAmount || 0) > 0);
        const unpaidDocs = existingDocs.filter(d => !d.data.isPaid && !((d.data.paidAmount || 0) > 0));
        const hasPayments = paidOrPartialDocs.length > 0;

        if (!hasPayments || snapshot.empty) {
          const originalParticipant = allParticipants.find(p => p.id === editingId);
          const effectiveIsPaid = (originalParticipant && (originalParticipant.totalValue || 0) === 0 && totalValue > 0)
            ? false
            : (totalValue === 0 ? true : formData.isPaid);

          await updateDoc(doc(db, 'participants', editingId), {
            ...participantData,
            isPaid: effectiveIsPaid
          });

          // Regenerate installments to match new total/installment count/date
          const batch = writeBatch(db);
          // Delete old ones first
          snapshot.docs.forEach(d => batch.delete(d.ref));
          
          if (totalValue > 0 && normalMonths.length > 0) {
            const installmentAmount = totalValue / normalMonths.length;
            const userEmail = auth.currentUser?.email || 'N/A';
            const now = new Date().toISOString();
            for (const monthStr of normalMonths) {
              const dueDate = buildDueDate(monthStr, formData.dueDay);
              const instRef = doc(collection(db, 'installments'));
              batch.set(instRef, {
                participantId: editingId,
                participantName: formData.name,
                amount: installmentAmount,
                paidAmount: effectiveIsPaid ? installmentAmount : 0,
                month: monthStr,
                dueDate: dueDate,
                isPaid: effectiveIsPaid,
                paidByEmail: effectiveIsPaid ? userEmail : null,
                paidAt: effectiveIsPaid ? now : null,
                timestamp: Date.now()
              });
            }
          }
          await batch.commit();
        } else {
          // Participant already has payments: check if financial plan or dates changed and recalculate remaining balance
          const originalParticipant = allParticipants.find(p => p.id === editingId);
          const totalPaid = existingDocs.reduce(
            (sum, d) => sum + (d.data.paidAmount || (d.data.isPaid ? d.data.amount : 0)),
            0
          );
          const remainingBalance = Math.max(0, totalValue - totalPaid);

          const lastPaidMonth = paidOrPartialDocs[paidOrPartialDocs.length - 1].data.month;
          const nextAfterPaid = incrementMonth(lastPaidMonth);
          const recalcMinMonth = nextAfterPaid > currentMonthStr ? nextAfterPaid : currentMonthStr;

          const effectiveRecalcStart = clampMonthToDeadline(formData.recalcStartMonth, recalcMinMonth);
          const maxRecalcAllowed = Math.min(getMaxInstallments(effectiveRecalcStart), remainingMonthsFromToday);
          const effectiveRecalcCount = Math.min(
            Math.max(1, formData.recalcInstallments),
            maxRecalcAllowed
          );

          const sanitizedRecalcCustomMonths = Array.from(
            new Set<string>(
              (formData.recalcCustomMonths || [])
                .filter(m => /^\d{4}-\d{2}$/.test(m) && m >= recalcMinMonth && m <= MAX_DEADLINE_MONTH)
            )
          ).sort();
          const recalcMonths = formData.installmentMode === 'custom'
            ? (sanitizedRecalcCustomMonths.length > 0 ? sanitizedRecalcCustomMonths : [effectiveRecalcStart])
            : buildConsecutiveMonths(effectiveRecalcStart, effectiveRecalcCount);

          const currentUnpaidMonths = unpaidDocs.map(d => d.data.month);
          const targetUnpaidMonths = remainingBalance > 0.01 ? recalcMonths : [];
          const currentUnpaidSum = unpaidDocs.reduce((sum, d) => sum + d.data.amount, 0);

          const totalValueChanged = Math.abs(totalValue - (originalParticipant?.totalValue || 0)) > 0.01;
          const balanceMismatch = Math.abs(currentUnpaidSum - remainingBalance) > 0.05;
          const dueDayChanged = formData.dueDay !== (originalParticipant?.dueDay || 10) ||
            unpaidDocs.some(d => d.data.dueDate !== buildDueDate(d.data.month, formData.dueDay));
          const scheduleChanged = JSON.stringify(currentUnpaidMonths) !== JSON.stringify(targetUnpaidMonths);
          const needsRecalculation = totalValueChanged || balanceMismatch || dueDayChanged || scheduleChanged;

          if (needsRecalculation) {
            const batch = writeBatch(db);
            const paidLastAtDeadline = lastPaidMonth >= MAX_DEADLINE_MONTH;

            // Preserve paid installments; finalize partial ones so unpaid balance moves cleanly
            paidOrPartialDocs.forEach((d, idx) => {
              const isLastPaidDoc = idx === paidOrPartialDocs.length - 1;
              if (paidLastAtDeadline && isLastPaidDoc && remainingBalance > 0.01) {
                batch.update(d.ref, {
                  participantName: formData.name,
                  amount: (d.data.paidAmount || 0) + remainingBalance,
                  isPaid: false
                });
              } else if (!d.data.isPaid && (d.data.paidAmount || 0) > 0) {
                batch.update(d.ref, {
                  participantName: formData.name,
                  amount: d.data.paidAmount,
                  isPaid: true
                });
              } else {
                batch.update(d.ref, { participantName: formData.name });
              }
            });

            // Remove old unpaid installments
            unpaidDocs.forEach(d => batch.delete(d.ref));

            // Create new installments for remaining balance up to 01/2028
            let generatedCount = 0;
            if (remainingBalance > 0.01 && !paidLastAtDeadline && recalcMonths.length > 0) {
              const instAmount = remainingBalance / recalcMonths.length;
              for (const monthStr of recalcMonths) {
                const dueDate = buildDueDate(monthStr, formData.dueDay);
                const instRef = doc(collection(db, 'installments'));
                batch.set(instRef, {
                  participantId: editingId,
                  participantName: formData.name,
                  amount: instAmount,
                  paidAmount: 0,
                  month: monthStr,
                  dueDate,
                  isPaid: false,
                  paidByEmail: null,
                  paidAt: null,
                  timestamp: Date.now()
                });
                generatedCount++;
              }
            }

            const updatedParticipantData = {
              ...participantData,
              installments: paidOrPartialDocs.length + generatedCount,
              isPaid: remainingBalance <= 0.01
            };
            batch.update(doc(db, 'participants', editingId), updatedParticipantData);
            await batch.commit();
          } else {
            // Only profile/observation fields changed: preserve existing installments
            await updateDoc(doc(db, 'participants', editingId), {
              ...participantData,
              installments: originalParticipant?.installments || existingDocs.length,
              isPaid: originalParticipant?.isPaid ?? formData.isPaid
            });
            const batch = writeBatch(db);
            snapshot.docs.forEach(d => {
              batch.update(d.ref, { participantName: formData.name });
            });
            await batch.commit();
          }
        }
      } else {
        // Add new participant
        const docRef = await addDoc(collection(db, 'participants'), participantData);
        
        // Generate installments
        if (totalValue > 0 && normalMonths.length > 0) {
          const batch = writeBatch(db);
          const installmentAmount = totalValue / normalMonths.length;
          const userEmail = auth.currentUser?.email || 'N/A';
          const now = new Date().toISOString();
          for (const monthStr of normalMonths) {
            const dueDate = buildDueDate(monthStr, formData.dueDay);
            const instRef = doc(collection(db, 'installments'));
            batch.set(instRef, {
              participantId: docRef.id,
              participantName: formData.name,
              amount: installmentAmount,
              paidAmount: formData.isPaid ? installmentAmount : 0,
              month: monthStr,
              dueDate: dueDate,
              isPaid: formData.isPaid,
              paidByEmail: formData.isPaid ? userEmail : null,
              paidAt: formData.isPaid ? now : null,
              timestamp: Date.now()
            });
          }
          await batch.commit();
        }
      }
      
      setShowForm(false);
      setEditingId(null);
      setFormData({
        name: '',
        rg: '',
        phone: '',
        birthDate: '1990-01-01',
        transport: 'Carro',
        installments: getMaxInstallments(),
        installmentMode: 'monthly',
        customMonths: getSemesterPresetMonths(getDefaultStartMonth(), 7),
        dueDay: 10,
        observation: '',
        isPaid: false,
        startMonth: getDefaultStartMonth(),
        recalcStartMonth: getDefaultStartMonth(),
        recalcInstallments: 1,
        recalcCustomMonths: getSemesterPresetMonths(getDefaultStartMonth(), 7),
        dependents: []
      });
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'participants');
    }
  };

  const toggleInstallment = async (participantId: string, installmentId: string, currentPaid: boolean, amount: number) => {
    try {
      const nextPaid = !currentPaid;
      const userEmail = auth.currentUser?.email || 'N/A';
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      // We need participant name for the log, we can get it from allParticipants
      const participant = allParticipants.find(p => p.id === participantId);
      const participantName = participant ? participant.name : 'Acamper';

      // Get installment info to find which month it is
      const targetInst = allInstallments.find(i => i.id === installmentId);
      const month = targetInst ? targetInst.month : '';

      batch.update(doc(db, 'installments', installmentId), { 
        isPaid: nextPaid,
        paidAmount: nextPaid ? amount : 0,
        paidByEmail: nextPaid ? userEmail : null,
        paidAt: nextPaid ? now : null
      });

      // Add payment history log
      const historyRef = doc(collection(db, 'payment_history'));
      const amountPaid = nextPaid ? amount : -amount;
      const description = nextPaid 
        ? `Parcela de ${month} marcada como PAGA: ${formatCurrency(amount)}`
        : `Parcela de ${month} de ${month} desmarcada (remoção de ${formatCurrency(amount)})`;

      const historyData: PaymentHistory = {
        id: historyRef.id,
        participantId,
        participantName,
        amountPaid,
        date: now,
        paidByEmail: userEmail,
        description,
        timestamp: Date.now()
      };
      batch.set(historyRef, historyData);

      // Check if all are paid to update participant status
      const q = query(collection(db, 'installments'), where('participantId', '==', participantId));
      const snapshot = await getDocs(q);
      const allPaid = snapshot.docs.every(d => d.id === installmentId ? nextPaid : d.data().isPaid);
      
      batch.update(doc(db, 'participants', participantId), { isPaid: allPaid });

      await batch.commit();
      setConfirmStatusModal(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `installments/${installmentId}`);
    }
  };

  const openUpdateObservation = (installmentId: string, currentObservation: string) => {
    setObsModal({ isOpen: true, instId: installmentId, text: currentObservation || '' });
  };

  const submitUpdateObservation = async () => {
    try {
      await updateDoc(doc(db, 'installments', obsModal.instId), { observation: obsModal.text });
      setObsModal({ isOpen: false, instId: '', text: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `installments/${obsModal.instId}`);
    }
  };

  const openPartialPayment = (participantId: string, installment: Installment) => {
    setPaymentModal({
      isOpen: true,
      participantId,
      inst: installment,
      amount: (installment.paidAmount || 0).toString(),
      error: undefined
    });
  };

  const submitPartialPayment = async () => {
    if (!paymentModal.inst) return;
    
    const newPaidAmount = parseFloat(paymentModal.amount.replace(',', '.'));
    if (isNaN(newPaidAmount) || newPaidAmount < 0) {
      setPaymentModal(prev => ({ ...prev, error: "Por favor, insira um valor válido." }));
      return;
    }

    try {
      const userEmail = auth.currentUser?.email || 'N/A';
      const now = new Date().toISOString();
      const batch = writeBatch(db);

      // Fetch all installments of the participant to calculate overpayment distribution
      const q = query(collection(db, 'installments'), where('participantId', '==', paymentModal.participantId));
      const snapshot = await getDocs(q);
      const allInsts = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Installment));

      const targetInstId = paymentModal.inst.id;
      const targetInst = allInsts.find(i => i.id === targetInstId);
      if (!targetInst) {
        throw new Error("Parcela não encontrada.");
      }

      const updatesMap: Record<string, Partial<Installment>> = {};
      const addedByMonth: Record<string, number> = {};
      let excess = 0;

      if (newPaidAmount <= targetInst.amount) {
        // Normal case: paid amount is less than or equal to this installment's total amount
        updatesMap[targetInstId] = {
          paidAmount: newPaidAmount,
          isPaid: newPaidAmount >= targetInst.amount,
          paidByEmail: newPaidAmount > 0 ? userEmail : null,
          paidAt: newPaidAmount > 0 ? now : null
        };
        const added = newPaidAmount - (targetInst.paidAmount || 0);
        if (added !== 0) {
          addedByMonth[targetInst.month] = added;
        }
        excess = 0;
      } else {
        // Overpayment case: we fully pay the current installment and have an excess amount to distribute
        updatesMap[targetInstId] = {
          paidAmount: targetInst.amount,
          isPaid: true,
          paidByEmail: userEmail,
          paidAt: now
        };
        const added = targetInst.amount - (targetInst.paidAmount || 0);
        if (added !== 0) {
          addedByMonth[targetInst.month] = added;
        }
        excess = newPaidAmount - targetInst.amount;
      }

      // If we have excess money, distribute it to other unpaid installments chronologically
      if (excess > 0) {
        const otherInsts = allInsts
          .filter(i => i.id !== targetInstId)
          .sort((a, b) => a.month.localeCompare(b.month));

        for (const inst of otherInsts) {
          if (excess <= 0) break;
          if (inst.isPaid) continue;

          const currentPaid = inst.paidAmount || 0;
          const remainingDue = inst.amount - currentPaid;

          if (remainingDue > 0) {
            if (excess >= remainingDue) {
              // This other installment is now fully paid
              updatesMap[inst.id] = {
                paidAmount: inst.amount,
                isPaid: true,
                paidByEmail: userEmail,
                paidAt: now
              };
              addedByMonth[inst.month] = (addedByMonth[inst.month] || 0) + remainingDue;
              excess -= remainingDue;
            } else {
              // This other installment receives a partial payment
              const updatedPaidAmount = currentPaid + excess;
              updatesMap[inst.id] = {
                paidAmount: updatedPaidAmount,
                isPaid: false,
                paidByEmail: userEmail,
                paidAt: now
              };
              addedByMonth[inst.month] = (addedByMonth[inst.month] || 0) + excess;
              excess = 0;
            }
          }
        }

        // If there's still left-over excess after paying off everything, we can add it to the last installment's paid amount
        if (excess > 0) {
          // Find the last installment chronologically to hold the leftover excess
          const sortedAll = [...allInsts].sort((a, b) => a.month.localeCompare(b.month));
          const lastInst = sortedAll[sortedAll.length - 1];
          const lastInstId = lastInst.id;

          if (!updatesMap[lastInstId]) {
            updatesMap[lastInstId] = {};
          }
          const currentBase = updatesMap[lastInstId].paidAmount !== undefined 
            ? updatesMap[lastInstId].paidAmount 
            : (lastInst.paidAmount || 0);
          
          updatesMap[lastInstId].paidAmount = (currentBase || 0) + excess;
          updatesMap[lastInstId].isPaid = true;
          updatesMap[lastInstId].paidByEmail = userEmail;
          updatesMap[lastInstId].paidAt = now;
          addedByMonth[lastInst.month] = (addedByMonth[lastInst.month] || 0) + excess;
        }
      }

      // Write updates to batch
      Object.entries(updatesMap).forEach(([id, fields]) => {
        batch.update(doc(db, 'installments', id), fields);
      });

      // Add payment history log
      const breakdown = Object.entries(addedByMonth)
        .filter(([_, val]) => val !== 0)
        .map(([month, val]) => `${formatCurrency(val)} na parcela de ${month}`)
        .join(', ');
      
      const totalAllocated = Object.values(addedByMonth).reduce((a, b) => a + b, 0);
      const description = breakdown 
        ? `Pagamento registrado e distribuído: ${breakdown}`
        : `Ajuste de parcela para ${formatCurrency(newPaidAmount)}`;

      if (totalAllocated !== 0) {
        const historyRef = doc(collection(db, 'payment_history'));
        const historyData: PaymentHistory = {
          id: historyRef.id,
          participantId: paymentModal.participantId,
          participantName: targetInst.participantName,
          amountPaid: totalAllocated,
          date: now,
          paidByEmail: userEmail,
          description,
          timestamp: Date.now()
        };
        batch.set(historyRef, historyData);
      }

      // Calculate if the entire list of installments for this participant is fully paid
      const allPaid = allInsts.every(inst => {
        const update = updatesMap[inst.id];
        if (update) {
          return !!update.isPaid;
        }
        return inst.isPaid;
      });

      batch.update(doc(db, 'participants', paymentModal.participantId), { isPaid: allPaid });

      await batch.commit();
      setPaymentModal({ isOpen: false, participantId: '', inst: null, amount: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `installments/${paymentModal.inst.id}`);
    }
  };

  const sendWhatsAppReceipt = (p: Participant, installments: Installment[]) => {
    const paidInstallments = installments.filter(i => (i.paidAmount || 0) > 0);
    const totalPaid = installments.reduce((acc, i) => acc + (i.paidAmount || 0), 0);
    
    let message = `*ACAMPA 2028 - COMPROVANTE DE PAGAMENTO*\n\n`;
    message += `*Acamper:* ${p.name}\n`;
    message += `*Valor Total:* ${formatCurrency(p.totalValue || 0)}\n`;
    message += `*Total Pago:* ${formatCurrency(totalPaid)}\n`;
    message += `*Saldo Devedor:* ${formatCurrency((p.totalValue || 0) - totalPaid)}\n\n`;
    
    if (paidInstallments.length > 0) {
      message += `*Parcelas Pagas:*\n`;
      paidInstallments.forEach(i => {
        message += `- ${i.month}: ${formatCurrency(i.paidAmount || 0)}${i.isPaid ? ' (Pago)' : ' (Parcial)'}\n`;
      });
    }
    
    message += `\n_Gerado em ${new Date().toLocaleDateString('pt-BR')}_`;
    
    const encodedMessage = encodeURIComponent(message);
    window.open(`https://wa.me/55${p.phone?.replace(/\D/g, '')}?text=${encodedMessage}`, '_blank');
  };

  const generatePDFReceipt = (p: Participant, installments: Installment[]) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const paidInstallments = installments.filter(i => (i.paidAmount || 0) > 0);
    const totalPaid = installments.reduce((acc, i) => acc + (i.paidAmount || 0), 0);
    const userEmail = auth.currentUser?.email || 'N/A';
    
    // Header
    doc.setFillColor(79, 70, 229); // Indigo 600
    doc.rect(0, 0, 210, 45, 'F');
    
    if (logoBase64) {
      doc.addImage(logoBase64, 'JPEG', 14, 5, 35, 35);
    }
    
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(24);
    doc.setFont('helvetica', 'bold');
    doc.text('ACAMPA 2028', 115, 20, { align: 'center' });
    doc.setFontSize(14);
    doc.text('COMPROVANTE DE PAGAMENTO', 115, 32, { align: 'center' });
    
    // Participant Info
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('Dados do Acamper:', 14, 65);
    doc.setFont('helvetica', 'normal');
    doc.text(`Nome: ${p.name}`, 14, 72);
    doc.text(`RG / RN: ${p.rg || 'Não informado'}`, 14, 79);
    doc.text(`Telefone: ${p.phone || 'Não informado'}`, 14, 86);
    doc.text(`Valor Pago até o Momento: ${formatCurrency(totalPaid)}`, 14, 93);
    
    // Summary
    doc.setFont('helvetica', 'bold');
    doc.text('Resumo Financeiro:', 14, 105);
    doc.setFont('helvetica', 'normal');
    
    autoTable(doc, {
      startY: 110,
      head: [['Descrição', 'Valor']],
      body: [
        ['Valor Total', formatCurrency(p.totalValue || 0)],
        ['Total Pago (até o momento)', formatCurrency(totalPaid)],
        ['Saldo Devedor', formatCurrency((p.totalValue || 0) - totalPaid)]
      ],
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] },
      margin: { left: 14, right: 14 }
    });
    
    // History
    if (paidInstallments.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 41, 59);
      doc.text('Histórico de Pagamentos:', 14, (doc as any).lastAutoTable.finalY + 15);
      
      autoTable(doc, {
        startY: (doc as any).lastAutoTable.finalY + 20,
        head: [['Mês', 'Vencimento', 'Valor Pago', 'Status']],
        body: paidInstallments.map(i => [
          i.month,
          formatDate(i.dueDate),
          formatCurrency(i.paidAmount || 0),
          i.isPaid ? 'PAGO' : 'PARCIAL'
        ]),
        theme: 'striped',
        headStyles: { fillColor: [16, 185, 129] }, // Emerald 500
        margin: { left: 14, right: 14 }
      });
    } else {
      doc.setFont('helvetica', 'italic');
      doc.text('Nenhum pagamento registrado até o momento.', 14, (doc as any).lastAutoTable.finalY + 15);
    }
    
    // Footer
    const finalY = pageHeight - 20;
    doc.setFontSize(10);
    doc.setTextColor(150, 150, 150);
    doc.setFont('helvetica', 'normal');
    doc.text(`Recibo gerado por: ${userEmail}`, 14, finalY);
    doc.text(`Data de emissão: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR')}`, 14, finalY + 6);
    
    doc.save(`Recibo_${p.name.replace(/\s+/g, '_')}_${new Date().getTime()}.pdf`);
  };

  const generatePaymentBooklet = async (p: Participant, installments: Installment[]) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    
    // Filter only unpaid installments and sort by date
    const openInstallments = installments.filter(i => !i.isPaid);
    
    if (openInstallments.length === 0) return;

    const sortedInstallments = [...openInstallments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    
    // Original total count for correct labeling (e.g. 3/10)
    const totalInstallmentsCount = installments.length;
    
    let qrCodeDataUrl = pixQrBase64 || '';
    if (!qrCodeDataUrl) {
      try {
        qrCodeDataUrl = await QRCode.toDataURL('00020101021126470014BR.GOV.BCB.PIX0125acampacentral@hotmail.com5204000053039865802BR5925IGREJA BATISTA CENTRAL NO6009SAO PAULO62080504daqr6304B4D0', { margin: 1, errorCorrectionLevel: 'M' });
      } catch (err) {
        console.error('Error generating QR Code', err);
      }
    }

    let currentY = 10;
    const stubHeight = 65; // Height for each stub
    const padding = 10;

    sortedInstallments.forEach((inst) => {
      // Find original index for display purposes (1-indexed)
      const originalIndex = installments.findIndex(i => i.id === inst.id) + 1;

      // Check if we need a new page
      if (currentY + stubHeight > pageHeight - 10) {
        doc.addPage();
        currentY = 10;
      }

      // Draw Stub Box
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.1);
      doc.rect(padding, currentY, pageWidth - (padding * 2), stubHeight);
      
      // Dashed line for cutting
      (doc as any).setLineDash([2, 2], 0);
      doc.line(0, currentY + stubHeight + 2, pageWidth, currentY + stubHeight + 2);
      (doc as any).setLineDash([], 0);

      if (logoBase64) {
        doc.addImage(logoBase64, 'JPEG', padding + 10, currentY + 5, 18, 18);
      }

      // Title & Installment Info
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.text('ACAMPA CENTRAL 2028 - CARNÊ', padding + 30, currentY + 12);
      
      doc.setFontSize(11);
      doc.setTextColor(37, 99, 235);
      doc.text(`Parcela ${originalIndex}/${totalInstallmentsCount}`, pageWidth - padding - 10, currentY + 10, { align: 'right' });

      // Participant Details
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text('ACAMPER:', padding + 10, currentY + 28);
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.text(p.name.toUpperCase(), padding + 10, currentY + 33);

      // Financial Details
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.text('VENCIMENTO:', padding + 10, currentY + 43);
      doc.text('VALOR DA PARCELA:', padding + 60, currentY + 43);
      
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(formatDate(inst.dueDate), padding + 10, currentY + 48);
      const baseVal = inst.amount || ((p.totalValue || 0) / (p.installments || 1));
      const remainingVal = inst.amount - (inst.paidAmount || 0);
      const valText = inst.paidAmount && inst.paidAmount > 0 
        ? `${formatCurrency(baseVal)} (A Pagar: ${formatCurrency(remainingVal)})`
        : formatCurrency(baseVal);
      doc.text(valText, padding + 60, currentY + 48);

      // PIX Info
      doc.setFillColor(241, 245, 249);
      doc.rect(padding + 105, currentY + 15, 80, 30, 'F');
      
      doc.setTextColor(71, 85, 105);
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'bold');
      doc.text('PAGAMENTO VIA PIX:', padding + 108, currentY + 20.5);
      
      doc.setTextColor(37, 99, 235);
      doc.setFontSize(7);
      doc.text('acampacentral@hotmail.com', padding + 108, currentY + 25);
      
      doc.setTextColor(148, 163, 184);
      doc.setFontSize(5.5);
      doc.text('Igreja Batista Central Itaim', padding + 108, currentY + 29.5);

      doc.setTextColor(100, 116, 139);
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'normal');
      doc.text('Escaneie o QR Code ao lado ou', padding + 108, currentY + 35);
      doc.text('use a chave email acima.', padding + 108, currentY + 39);

      if (qrCodeDataUrl) {
        // Draw white background card for QR Code
        doc.setFillColor(255, 255, 255);
        doc.rect(padding + 157, currentY + 17, 26, 26, 'F');
        doc.addImage(qrCodeDataUrl, 'PNG', padding + 158, currentY + 18, 24, 24);
      }

      // Footer of Stub
      doc.setDrawColor(226, 232, 240);
      doc.line(padding + 10, currentY + 54, pageWidth - padding - 10, currentY + 54);
      
      doc.setTextColor(148, 163, 184);
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'italic');
      doc.text('Controle de pagamento. Confira os dados antes de confirmar o pagamento.', padding + 10, currentY + 59);
      
      doc.text('Autenticação Mecânica / Assinatura do Responsável', pageWidth - padding - 10, currentY + 59, { align: 'right' });

      currentY += stubHeight + 8;
    });

    doc.save(`Carne_Acampa_${p.name.replace(/\s+/g, '_')}.pdf`);
  };

  const handleEditParticipant = (p: Participant) => {
    setEditingId(p.id);
    
    // Find earliest installment month to preserve original timeline
    const pInsts = allInstallments
      .filter(i => i.participantId === p.id)
      .sort((a, b) => a.month.localeCompare(b.month));
    const currentMonthStr = getDefaultStartMonth();
    const remainingMonthsFromToday = getRemainingMonthsToDeadline();
    let originalStartMonth = '';
    if (pInsts.length > 0) {
      originalStartMonth = pInsts[0].month;
    } else {
      originalStartMonth = currentMonthStr;
    }

    const maxInstForStart = Math.min(getMaxInstallments(originalStartMonth), remainingMonthsFromToday);

    const paidOrPartial = pInsts.filter(i => i.isPaid || (i.paidAmount || 0) > 0);
    const unpaid = pInsts.filter(i => !i.isPaid && !((i.paidAmount || 0) > 0));
    let recalcMinMonth = currentMonthStr;
    if (paidOrPartial.length > 0) {
      const lastPaidMonth = paidOrPartial[paidOrPartial.length - 1].month;
      const nextAfterPaid = incrementMonth(lastPaidMonth);
      recalcMinMonth = nextAfterPaid > currentMonthStr ? nextAfterPaid : currentMonthStr;
    }
    const defaultRecalcStart = unpaid.length > 0
      ? clampMonthToDeadline(unpaid[0].month, recalcMinMonth)
      : clampMonthToDeadline(currentMonthStr > recalcMinMonth ? currentMonthStr : recalcMinMonth, recalcMinMonth);
    const maxRecalcInst = Math.min(getMaxInstallments(defaultRecalcStart), remainingMonthsFromToday);

    const allMonths = pInsts.map(i => i.month);
    const unpaidMonths = unpaid.map(i => i.month);
    const hasCustomPattern =
      p.installmentMode === 'custom' ||
      !areMonthsConsecutive(allMonths) ||
      (paidOrPartial.length > 0 && unpaidMonths.length > 0 && (!areMonthsConsecutive(unpaidMonths) || unpaidMonths[0] > recalcMinMonth));

    const validNormalCustom = allMonths.filter(m => m <= MAX_DEADLINE_MONTH);
    const validRecalcCustom = unpaidMonths.filter(m => m >= recalcMinMonth && m <= MAX_DEADLINE_MONTH);

    setFormData({
      name: p.name,
      rg: p.rg,
      phone: p.phone || '',
      birthDate: p.birthDate,
      transport: p.transport,
      installments: Math.min(p.installments || 1, maxInstForStart),
      installmentMode: hasCustomPattern ? 'custom' : 'monthly',
      customMonths: validNormalCustom.length > 0 ? validNormalCustom : getSemesterPresetMonths(currentMonthStr, 7),
      dueDay: p.dueDay || 10,
      observation: p.observation || '',
      isPaid: p.isPaid,
      startMonth: originalStartMonth,
      recalcStartMonth: defaultRecalcStart,
      recalcInstallments: Math.min(Math.max(1, unpaid.length || 1), maxRecalcInst),
      recalcCustomMonths: validRecalcCustom.length > 0 ? validRecalcCustom : getSemesterPresetMonths(recalcMinMonth, 7),
      dependents: p.dependents || []
    });
    setShowForm(true);
  };

  const deleteParticipant = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'participants', id));
      // Delete installments too
      const q = query(collection(db, 'installments'), where('participantId', '==', id));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `participants/${id}`);
    }
  };

  const getInstallmentStatus = (inst: Installment) => {
    if (inst.isPaid) return { label: 'Pago', class: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70' };
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDate = new Date((inst.dueDate || `${inst.month}-10`) + 'T12:00:00');
    
    if (dueDate < today) {
      return { label: 'Em Atraso', class: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70' };
    }
    return { label: 'Em Dia', class: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70' };
  };

  const normalizeText = (text: string): string => {
    if (!text) return '';
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  };

  const filteredParticipants = allParticipants.filter(p => {
    const isExempt = !p.totalValue || p.totalValue === 0;
    const isOverdue = !isExempt && !p.isPaid && getParticipantOverdue(p.id);

    if (statusFilter === 'exempt' && !isExempt) return false;
    if (statusFilter === 'paid' && (isExempt || !p.isPaid)) return false;
    if (statusFilter === 'overdue' && !isOverdue) return false;
    if (statusFilter === 'currentMonthPending' && !currentMonthStats.pendingMap[p.id]) return false;
    if (statusFilter === 'ontrack' && (isExempt || p.isPaid || isOverdue)) return false;

    const searchNormalized = normalizeText(searchTerm);
    if (!searchNormalized) return true;

    const searchWords = searchNormalized.split(/\s+/).filter(Boolean);
    if (searchWords.length === 0) return true;

    const statusLabel = isExempt ? 'isento' : p.isPaid ? 'liquidado pago' : isOverdue ? 'em atraso atrasado pendente' : 'em dia';

    let searchableText = `${p.name} ${p.rg || ''} ${p.phone || ''} ${p.phone ? p.phone.replace(/\D/g, '') : ''} ${p.transport || ''} ${p.paymentType || ''} ${p.observation || ''} ${statusLabel}`;

    if (p.dependents && p.dependents.length > 0) {
      p.dependents.forEach(dep => {
        searchableText += ` ${dep.name} ${dep.rg || ''} ${dep.relationship || ''} ${dep.paymentType || ''}`;
      });
    }

    const normalizedSearchableText = normalizeText(searchableText);

    return searchWords.every(word => normalizedSearchableText.includes(word));
  });

  const handleExportExcel = () => {
    const data = [];
    allParticipants.forEach(p => {
      const status = (!p.totalValue || p.totalValue === 0) ? 'Isento' : p.isPaid ? 'Liquidado' : getParticipantOverdue(p.id) ? 'Em Atraso' : 'Em Dia';
      
      // Add Titular
      data.push({
        'Tipo': 'Titular',
        'Nome': p.name,
        'RG / RN': p.rg,
        'Parentesco': '-',
        'Nascimento': formatDate(p.birthDate),
        'Idade (2028)': p.ageAtCamp,
        'Transporte': p.transport,
        'Categoria': p.paymentType,
        'Telefone': p.phone || '',
        'Status Financeiro': status,
        'Valor Total': p.totalValue || 0,
        'Observação': p.observation || ''
      });

      // Add Dependents
      if (p.dependents && p.dependents.length > 0) {
        p.dependents.forEach(dep => {
          data.push({
            'Tipo': 'Dependente',
            'Nome': dep.name,
            'RG / RN': dep.rg || '',
            'Parentesco': dep.relationship,
            'Nascimento': formatDate(dep.birthDate),
            'Idade (2028)': dep.ageAtCamp,
            'Transporte': p.transport, // Dependent follows titular
            'Categoria': dep.paymentType,
            'Telefone': p.phone || '', 
            'Status Financeiro': status,
            'Valor Total': 0, 
            'Observação': `Dependente de ${p.name}`
          });
        });
      }
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Acampers");
    XLSX.writeFile(workbook, `Lista_Acampers_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.xlsx`);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF('l', 'mm', 'a4');
    const title = "Lista Completa de Acampers 2028";
    
    if (logoBase64) {
      doc.addImage(logoBase64, 'JPEG', 14, 5, 25, 25);
    }

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(18);
    doc.text(title, 42, 15);
    doc.setFontSize(10);
    doc.text(`Gerado em: ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR')}`, 42, 22);

    const tableData: any[][] = [];
    allParticipants.forEach(p => {
      const status = (!p.totalValue || p.totalValue === 0) ? 'Isento' : p.isPaid ? 'Liquidado' : getParticipantOverdue(p.id) ? 'Em Atraso' : 'Em Dia';
      
      const pInstallments = installmentsMap[p.id] || [];
      const totalPaid = pInstallments.reduce((acc, i) => acc + (i.paidAmount || 0), 0);
      
      tableData.push([
        'Titular',
        p.name,
        p.rg,
        formatDate(p.birthDate),
        p.ageAtCamp,
        p.paymentType,
        p.transport,
        formatCurrency(totalPaid),
        status
      ]);

      if (p.dependents && p.dependents.length > 0) {
        p.dependents.forEach(dep => {
          tableData.push([
            'Dependente',
            dep.name,
            dep.rg || '-',
            formatDate(dep.birthDate),
            dep.ageAtCamp,
            dep.paymentType,
            p.transport,
            '-',
            status
          ]);
        });
      }
    });

    autoTable(doc, {
      head: [['Tipo', 'Nome', 'RG / RN', 'Nascimento', 'Idade', 'Categoria', 'Transporte', 'Valor Pago', 'Status']],
      body: tableData,
      startY: 35,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [79, 70, 229] }, // Indigo 600
    });

    doc.save(`Lista_Acampers_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.pdf`);
  };

  const handlePrintContract = () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    
    if (logoBase64) {
      doc.addImage(logoBase64, 'JPEG', 14, 10, 25, 25);
    }

    // Header
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(30, 41, 59);
    
    // Position title to the right of the logo to avoid overlap
    doc.text("CONTRATO DE CONDIÇÕES GERAIS", 45, 20);
    doc.text("ACAMPA CENTRAL 2028", 45, 27);
    
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(71, 85, 105);
    
    doc.text("Organização: Igreja Batista Central – Itaim Paulista", 45, 35);
    doc.text("Evento: Acampa Central 2028", 45, 41);

    const extraInfo = [
      "Datas: 29 e 30 de janeiro de 2028",
      "Saída: 28 de janeiro de 2028, às 19h, da Igreja Batista Central – Itaim Paulista"
    ];
    
    let currentY = 50;
    extraInfo.forEach((text, i) => {
      doc.text(text, 20, currentY);
      currentY += 6;
    });

    // Cláusulas
    let y = currentY + 10;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text("Cláusulas", 20, y);
    y += 10;

    const clauses = [
      { t: "1. Adesão e Concordância", c: "A inscrição no Acampa Central 2028 implica plena concordância com todas as condições estabelecidas neste contrato. O(a) participante declara estar ciente e de acordo com as regras aqui descritas." },
      { t: "2. Pagamento e Cancelamento", c: "- O valor da inscrição será informado no momento da inscrição e deverá ser pago em dia até a data limite acordada entre o(a) participante e a organização.\n- Devido a compromissos assumidos com o estabelecimento, em caso de desistência não haverá devolução de valores pagos, independentemente do motivo.\n- A inscrição é pessoal e intransferível.\n- Em caso específico de mudança ou substituição do(a) acampante, é obrigação do responsável comunicar previamente a organização do Acampa Central 2028." },
      { t: "3. Regras de Conduta Cristã", c: "O(a) participante compromete-se a:\n- Respeitar os princípios cristãos de convivência, amor ao próximo e respeito mútuo.\n- Participar das atividades espirituais e recreativas com espírito de cooperação.\n- Abster-se de portar bebidas alcoólicas, cigarros ou qualquer substância ilícita.\n- Manter comportamento condizente com os valores da fé cristã, respeitando o próximo em amor." },
      { t: "4. Responsabilidade da Organização", c: "- A organização não se responsabiliza por objetos pessoais perdidos ou danificados.\n- Em caso de comportamento inadequado ou contrário às regras, o(a) participante poderá ser desligado do acampamento sem direito a reembolso." },
      { t: "5. Responsabilidade dos Pais ou Responsáveis Legais", c: "- Os pais ou responsáveis legais são integralmente responsáveis pelos menores de idade inscritos no Acampa Central 2028.\n- É dever dos responsáveis garantir que os menores cumpram todas as regras estabelecidas neste contrato.\n- Qualquer ocorrência envolvendo menores será tratada diretamente com os pais ou responsáveis legais." },
      { t: "6. Segurança e Saúde", c: "- O(a) participante deve informar previamente qualquer condição médica relevante.\n- É obrigatório seguir as orientações da equipe responsável quanto à segurança e uso das instalações." },
      { t: "7. Autorização de Imagem", c: "O(a) participante autoriza o uso de sua imagem em fotos e vídeos para fins de divulgação institucional da Igreja Batista Central, sem ônus para a organização." },
      { t: "8. Disposições Finais", c: "Este contrato entra em vigor na data da inscrição e é regido pelas leis brasileiras.\nCasos omissos serão resolvidos pela liderança da Igreja Batista Central.\nA inscrição significa concordância integral com todas as cláusulas aqui descritas." }
    ];

    clauses.forEach(clause => {
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      if (y > 270) { doc.addPage(); y = 20; }
      doc.text(clause.t, 20, y);
      y += 6;
      
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(clause.c, pageWidth - 40);
      lines.forEach(line => {
        if (y > 280) { doc.addPage(); y = 20; }
        doc.text(line, 20, y);
        y += 5;
      });
      y += 5;
    });

    doc.save(`Contrato_Geral_Acampa_2028.pdf`);
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
        <div className="h-20 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-96 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
          <div className="lg:col-span-4 h-96 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800" />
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

  const openNewParticipantForm = () => {
    const startDefault = getDefaultStartMonth();
    setEditingId(null);
    setFormData({
      name: '',
      rg: '',
      phone: '',
      birthDate: '1990-01-01',
      transport: 'Carro',
      installments: getMaxInstallments(),
      installmentMode: 'monthly',
      customMonths: getSemesterPresetMonths(startDefault, 7),
      dueDay: 10,
      observation: '',
      isPaid: false,
      startMonth: startDefault,
      recalcStartMonth: startDefault,
      recalcInstallments: 1,
      recalcCustomMonths: getSemesterPresetMonths(startDefault, 7),
      dependents: []
    });
    setShowForm(true);
  };

  return (
    <div className="space-y-6">
      {/* Executive Page Header */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Users size={22} className="text-blue-400" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                Acampers & Base de Dados
              </h1>
              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                · Acampa 2028
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Gestão de titulares, dependentes, plano de parcelas, cobrança e emissão de carnês e recibos.
            </p>
          </div>
        </div>

        <div className="w-full lg:w-auto flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/90 dark:border-slate-700/80 rounded-xl p-1 flex-1 sm:flex-none justify-center">
            <button
              type="button"
              onClick={handleExportExcel}
              className="min-h-[38px] px-3 py-1.5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              title="Exportar Excel"
            >
              <FileSpreadsheet size={16} />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportPDF}
              className="min-h-[38px] px-3 py-1.5 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              title="Exportar PDF"
            >
              <FileText size={16} />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrintContract}
              className="min-h-[38px] px-3 py-1.5 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              title="Contrato de Condições"
            >
              <FileSignature size={16} />
              <span>Contrato</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openNewParticipantForm}
            className="w-full sm:w-auto min-h-[42px] bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus size={16} />
            Novo Acamper
          </button>
        </div>
      </section>

      {/* Search & Filter Toolbar */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none space-y-3.5">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-2xl">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Search className="text-slate-400 dark:text-slate-500" size={17} />
            </div>
            <input
              type="text"
              placeholder="Pesquisar por nome, RG, telefone, transporte, status ou dependente..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 pl-10 pr-10 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-medium"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                title="Limpar pesquisa"
              >
                <XCircle size={17} />
              </button>
            )}
          </div>

          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            Exibindo <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{filteredParticipants.length}</span> de{' '}
            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{allParticipants.length}</span> titulares
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as const, label: 'Todos', count: summaryStats.totalTitulares },
            { id: 'currentMonthPending' as const, label: `Faltam em ${currentMonthLabel}`, count: currentMonthStats.pendingCount },
            { id: 'overdue' as const, label: 'Em Atraso', count: summaryStats.overdueCount },
            { id: 'ontrack' as const, label: 'Em Dia', count: summaryStats.onTrackCount },
            { id: 'paid' as const, label: 'Quitados', count: summaryStats.paidCount },
            { id: 'exempt' as const, label: 'Isentos', count: summaryStats.exemptCount },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border whitespace-nowrap shrink-0 tabular-nums",
                statusFilter === tab.id
                  ? tab.id === 'currentMonthPending'
                    ? "bg-amber-600 text-white border-amber-600 dark:bg-amber-500 dark:border-amber-500 dark:text-slate-950"
                    : "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600"
                  : tab.id === 'currentMonthPending' && tab.count > 0
                    ? "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/80"
                    : "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              )}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {statusFilter === 'currentMonthPending' && (
          <div className="mt-1 p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <CalendarIcon size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Mês vigente ({currentMonthLabel}): {currentMonthStats.pendingCount} {currentMonthStats.pendingCount === 1 ? 'titular ainda falta pagar' : 'titulares ainda faltam pagar'}
                </p>
                <p className="text-[11px] text-amber-800/80 dark:text-amber-300/85 tabular-nums">
                  {currentMonthStats.paidThisMonthTitulares} de {currentMonthStats.totalDueTitulares} com parcela em {currentMonthLabel} já pagaram
                  {currentMonthStats.totalDueTitulares > 0
                    ? ` (${Math.round((currentMonthStats.paidThisMonthTitulares / currentMonthStats.totalDueTitulares) * 100)}%)`
                    : ''}
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <p className="text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/80">Total pendente em {currentMonthLabel}</p>
              <p className="text-base font-extrabold font-mono text-amber-800 dark:text-amber-300 tabular-nums">
                {formatCurrency(currentMonthStats.pendingAmount)}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Modal Form: Novo / Editar Acamper */}
      <AnimatePresence>
        {showForm && (
          <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center p-0 md:p-6 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 40 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-4xl bg-white dark:bg-slate-900 md:rounded-2xl rounded-t-2xl border border-slate-200 dark:border-slate-800 shadow-2xl dark:shadow-black/60 overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Form Header */}
              <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50/80 dark:bg-slate-900/95">
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 text-white flex items-center justify-center shrink-0">
                    {editingId ? <Edit3 className="text-blue-400" size={18} /> : <Plus className="text-blue-400" size={18} />}
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
                      {editingId ? 'Editar Acamper' : 'Novo Acamper'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Preencha os dados cadastrais, dependentes e planejamento financeiro</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowForm(false); setEditingId(null); }}
                  className="p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:border-rose-200 dark:hover:border-rose-800/70 text-slate-500 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 rounded-xl transition-colors cursor-pointer"
                  aria-label="Fechar formulário"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
                <form onSubmit={handleAddParticipant} id="participant-form">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
                    {/* Primary Info */}
                    <div className="space-y-6">
                      <div className="space-y-4">
                        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                          <User size={15} className="text-blue-600 dark:text-blue-400" />
                          <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">Informações do Titular</h3>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Nome Completo *</label>
                          <input
                            type="text"
                            required
                            value={formData.name}
                            onChange={e => setFormData({ ...formData, name: e.target.value })}
                            list="members-list"
                            className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm"
                            placeholder="Nome Completo"
                          />
                          <datalist id="members-list">
                            {MEMBERS_LIST
                              .filter(name => !allParticipants.some(p => p.name.toLowerCase() === name.toLowerCase() && p.id !== editingId))
                              .sort()
                              .map(name => (
                                <option key={name} value={name} />
                              ))
                            }
                          </datalist>
                        </div>

                        <div className="grid grid-cols-2 gap-3.5">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">RG ou RN</label>
                            <input
                              type="text"
                              value={formData.rg}
                              onChange={e => setFormData({ ...formData, rg: maskRG(e.target.value) })}
                              className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm"
                              placeholder="RG ou Registro Nacional"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">WhatsApp</label>
                            <input
                              type="text"
                              value={formData.phone}
                              onChange={e => setFormData({ ...formData, phone: maskPhone(e.target.value) })}
                              className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm"
                              placeholder="(00) 00000-0000"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3.5">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Nascimento *</label>
                            <input
                              type="date"
                              required
                              value={formData.birthDate}
                              onChange={e => setFormData({ ...formData, birthDate: e.target.value })}
                              className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm"
                            />
                            {formData.birthDate && (
                              <p className={cn(
                                "text-[11px] font-semibold mt-1",
                                getPaymentType(calculateAgeAtCamp(formData.birthDate)) === 'Inteira'
                                  ? "text-blue-700 dark:text-blue-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                              )}>
                                Categoria {getPaymentType(calculateAgeAtCamp(formData.birthDate))} ({calculateAgeAtCamp(formData.birthDate)} anos em 2028)
                              </p>
                            )}
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Transporte</label>
                            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 min-h-[42px]">
                              {['Carro', 'Ônibus'].map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => setFormData({ ...formData, transport: t as 'Carro' | 'Ônibus' })}
                                  className={cn(
                                    "flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                                    formData.transport === t
                                      ? "bg-slate-900 dark:bg-blue-600 text-white shadow-xs"
                                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                                  )}
                                >
                                  {t}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Dependentes */}
                      <div className="space-y-3.5 pt-2">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <Users size={15} className="text-blue-600 dark:text-blue-400" />
                            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">Dependentes</h3>
                          </div>
                          <button
                            type="button"
                            onClick={handleAddDependent}
                            className="text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-3 py-1.5 rounded-lg border border-blue-200/80 dark:border-blue-800/70 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer"
                          >
                            + Adicionar
                          </button>
                        </div>

                        <div className="space-y-3">
                          {formData.dependents.map((dep) => (
                            <div key={dep.id} className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 relative space-y-3">
                              <button
                                type="button"
                                onClick={() => setDeleteDependentModal({ id: dep.id, name: dep.name })}
                                className="absolute top-3 right-3 p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors cursor-pointer"
                                title="Remover dependente"
                              >
                                <Trash2 size={14} />
                              </button>
                              <div className="pr-8">
                                <input
                                  type="text"
                                  placeholder="Nome do Dependente"
                                  value={dep.name}
                                  onChange={e => updateDependent(dep.id, 'name', e.target.value)}
                                  className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-1.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500"
                                />
                              </div>
                              <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                  <input
                                    type="date"
                                    value={dep.birthDate}
                                    onChange={e => updateDependent(dep.id, 'birthDate', e.target.value)}
                                    className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-xs"
                                  />
                                  {dep.birthDate && (
                                    <span className={cn(
                                      "block text-[10px] font-semibold mt-1",
                                      getPaymentType(calculateAgeAtCamp(dep.birthDate)) === 'Inteira' ? "text-blue-700 dark:text-blue-400" :
                                      getPaymentType(calculateAgeAtCamp(dep.birthDate)) === 'Meia' ? "text-emerald-700 dark:text-emerald-400" :
                                      "text-slate-500 dark:text-slate-400"
                                    )}>
                                      {getPaymentType(calculateAgeAtCamp(dep.birthDate))}
                                    </span>
                                  )}
                                </div>
                                <select
                                  value={dep.relationship}
                                  onChange={e => updateDependent(dep.id, 'relationship', e.target.value)}
                                  className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-xs cursor-pointer"
                                >
                                  <option value="Cônjuge">Cônjuge</option>
                                  <option value="Filho(a)">Filho(a)</option>
                                  <option value="Pais">Pai / Mãe</option>
                                  <option value="Outro">Outro</option>
                                </select>
                              </div>
                              <div>
                                <div className="flex justify-between items-center mb-1">
                                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    RG ou RN
                                  </span>
                                  {formData.transport === 'Ônibus' && (
                                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                      Obrigatório para Ônibus
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  placeholder={formData.transport === 'Ônibus' ? "RG ou RN (Obrigatório)" : "RG ou Registro Nacional"}
                                  value={dep.rg || ''}
                                  onChange={e => updateDependent(dep.id, 'rg', maskRG(e.target.value))}
                                  required={formData.transport === 'Ônibus'}
                                  className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-1.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500"
                                />
                              </div>
                            </div>
                          ))}
                          {formData.dependents.length === 0 && (
                            <div className="p-6 border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl text-center">
                              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Nenhum dependente vinculado</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Financial Plan */}
                    <div className="space-y-5">
                      {(() => {
                        const liveTotalValue =
                          getPaymentValue(
                            formData.birthDate ? getPaymentType(calculateAgeAtCamp(formData.birthDate)) : 'Inteira',
                            formData.transport
                          ) +
                          formData.dependents.reduce(
                            (acc, dep) =>
                              acc +
                              getPaymentValue(
                                dep.birthDate ? getPaymentType(calculateAgeAtCamp(dep.birthDate)) : 'Isento',
                                formData.transport
                              ),
                            0
                          );

                        const currentMonthStr = getDefaultStartMonth();
                        const remainingMonthsFromToday = getRemainingMonthsToDeadline();
                        const hasExistingPayments = !!(editingId && editContext?.hasPayments);
                        const totalPaidSoFar = editContext?.totalPaid || 0;
                        const remainingBalance = Math.max(0, liveTotalValue - totalPaidSoFar);
                        const recalcMinMonth = editContext?.recalcMinMonth || currentMonthStr;
                        const isRecalcStartComplete = /^\d{4}-\d{2}$/.test(formData.recalcStartMonth) && Number(formData.recalcStartMonth.slice(0, 4)) >= 2000;
                        const effectiveRecalcStart = isRecalcStartComplete
                          ? clampMonthToDeadline(formData.recalcStartMonth, recalcMinMonth)
                          : (editContext?.defaultRecalcStart || recalcMinMonth);
                        const maxRecalcOptions = Math.min(getMaxInstallments(effectiveRecalcStart), remainingMonthsFromToday);
                        const effectiveRecalcInstallments = Math.min(
                          Math.max(1, formData.recalcInstallments),
                          maxRecalcOptions
                        );
                        const isNormalStartComplete = /^\d{4}-\d{2}$/.test(formData.startMonth) && Number(formData.startMonth.slice(0, 4)) >= 2000;
                        const normalMinMonth = !editingId ? currentMonthStr : undefined;
                        const effectiveNormalStart = isNormalStartComplete
                          ? clampMonthToDeadline(formData.startMonth, normalMinMonth)
                          : currentMonthStr;
                        const maxNormalOptions = Math.min(getMaxInstallments(effectiveNormalStart), remainingMonthsFromToday);
                        const effectiveNormalInstallments = Math.min(
                          Math.max(1, formData.installments),
                          maxNormalOptions
                        );

                        const activeMinCustomMonth = hasExistingPayments ? recalcMinMonth : currentMonthStr;
                        const availableCustomMonths = getAvailableMonthsRange(activeMinCustomMonth);
                        const rawCustomMonths = hasExistingPayments ? formData.recalcCustomMonths : formData.customMonths;
                        const selectedCustomMonths = Array.from(
                          new Set<string>(rawCustomMonths.filter(m => availableCustomMonths.includes(m)))
                        ).sort();
                        const effectiveCustomCount = Math.max(1, selectedCustomMonths.length);
                        const semesterJulPreset = getSemesterPresetMonths(activeMinCustomMonth, 7);
                        const semesterJunPreset = getSemesterPresetMonths(activeMinCustomMonth, 6);

                        const activeInstallmentsCount = formData.installmentMode === 'custom'
                          ? effectiveCustomCount
                          : (hasExistingPayments ? effectiveRecalcInstallments : effectiveNormalInstallments);

                        const updateActiveCustomMonths = (nextMonths: string[]) => {
                          const sortedUnique = Array.from(new Set<string>(nextMonths)).sort();
                          if (hasExistingPayments) {
                            setFormData(prev => ({ ...prev, recalcCustomMonths: sortedUnique }));
                          } else {
                            setFormData(prev => ({ ...prev, customMonths: sortedUnique }));
                          }
                        };

                        const toggleCustomMonth = (ym: string) => {
                          if (selectedCustomMonths.includes(ym)) {
                            if (selectedCustomMonths.length <= 1) return; // keep at least 1 installment
                            updateActiveCustomMonths(selectedCustomMonths.filter(m => m !== ym));
                          } else {
                            updateActiveCustomMonths([...selectedCustomMonths, ym]);
                          }
                        };

                        return (
                          <div className="bg-slate-50 dark:bg-slate-800/55 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-5">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/80">
                              <div className="flex items-center gap-2">
                                <CreditCard size={15} className="text-emerald-600 dark:text-emerald-400" />
                                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">Planejamento Financeiro</h3>
                              </div>
                              {hasExistingPayments && (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-0.5 rounded-lg tabular-nums">
                                  {editContext!.paidOrPartial.length} parcela(s) paga(s)
                                </span>
                              )}
                            </div>

                            {hasExistingPayments && (
                              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80">
                                <div>
                                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Total Já Pago</p>
                                  <p className="text-base font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(totalPaidSoFar)}</p>
                                </div>
                                <div className="text-right">
                                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Saldo Restante</p>
                                  <p className="text-base font-extrabold font-mono text-amber-700 dark:text-amber-400 tabular-nums">{formatCurrency(remainingBalance)}</p>
                                </div>
                              </div>
                            )}

                            {(!hasExistingPayments || remainingBalance > 0.01) ? (
                              <>
                                <div>
                                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Modelo de Parcelamento</label>
                                  <div className="grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-slate-900/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                    <button
                                      type="button"
                                      onClick={() => setFormData(prev => ({ ...prev, installmentMode: 'monthly' }))}
                                      className={cn(
                                        "py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                                        formData.installmentMode === 'monthly'
                                          ? "bg-slate-900 dark:bg-blue-600 text-white shadow-xs"
                                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                                      )}
                                    >
                                      Mensal (Consecutivo)
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const seed = selectedCustomMonths.length > 0 ? selectedCustomMonths : semesterJulPreset;
                                        setFormData(prev => ({
                                          ...prev,
                                          installmentMode: 'custom',
                                          ...(hasExistingPayments ? { recalcCustomMonths: seed } : { customMonths: seed })
                                        }));
                                      }}
                                      className={cn(
                                        "py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                                        formData.installmentMode === 'custom'
                                          ? "bg-slate-900 dark:bg-blue-600 text-white shadow-xs"
                                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                                      )}
                                    >
                                      Semestral / Personalizado
                                    </button>
                                  </div>
                                </div>

                                {formData.installmentMode === 'custom' ? (
                                  <div className="space-y-3.5">
                                    <div className="flex flex-wrap items-end justify-between gap-3">
                                      <div className="space-y-1.5 flex-1 min-w-[200px]">
                                        <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Atalhos Semestrais</span>
                                        <div className="flex flex-wrap gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => updateActiveCustomMonths(semesterJulPreset)}
                                            className={cn(
                                              "px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer",
                                              JSON.stringify(selectedCustomMonths) === JSON.stringify(semesterJulPreset)
                                                ? "bg-blue-600 text-white border-blue-600"
                                                : "bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                                            )}
                                          >
                                            Semestral ({semesterJulPreset.map(formatShortMonthYear).join(' · ')})
                                          </button>
                                          {JSON.stringify(semesterJunPreset) !== JSON.stringify(semesterJulPreset) && (
                                            <button
                                              type="button"
                                              onClick={() => updateActiveCustomMonths(semesterJunPreset)}
                                              className={cn(
                                                "px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer",
                                                JSON.stringify(selectedCustomMonths) === JSON.stringify(semesterJunPreset)
                                                  ? "bg-blue-600 text-white border-blue-600"
                                                  : "bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                                              )}
                                            >
                                              Semestral ({semesterJunPreset.map(formatShortMonthYear).join(' · ')})
                                            </button>
                                          )}
                                        </div>
                                      </div>

                                      <div className="w-28 shrink-0">
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Vencimento</label>
                                        <select
                                          value={formData.dueDay}
                                          onChange={e => setFormData({ ...formData, dueDay: Number(e.target.value) })}
                                          className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-2.5 py-1.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-xs cursor-pointer"
                                        >
                                          {[1, 5, 10, 15, 20, 25, 30].map(day => (
                                            <option key={day} value={day}>Dia {day}</option>
                                          ))}
                                        </select>
                                      </div>
                                    </div>

                                    <div>
                                      <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Meses com cobrança</span>
                                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                                          {effectiveCustomCount}x selecionada(s)
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                                        {availableCustomMonths.map(ym => {
                                          const isSelectedMonth = selectedCustomMonths.includes(ym);
                                          return (
                                            <button
                                              key={ym}
                                              type="button"
                                              onClick={() => toggleCustomMonth(ym)}
                                              className={cn(
                                                "py-2 px-2 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer tabular-nums text-center",
                                                isSelectedMonth
                                                  ? "bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600 shadow-xs"
                                                  : "bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                                              )}
                                            >
                                              {formatShortMonthYear(ym)}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                      Cobrança apenas em{' '}
                                      <strong className="text-slate-800 dark:text-slate-100 font-mono">
                                        {selectedCustomMonths.length > 0
                                          ? selectedCustomMonths.map(formatShortMonthYear).join(', ')
                                          : formatShortMonthYear(activeMinCustomMonth)}
                                      </strong>{' '}
                                      (sem gerar atraso nos meses intermediários).
                                    </p>
                                  </div>
                                ) : hasExistingPayments ? (
                                  <>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Parcelas Restantes</label>
                                        <select
                                          value={effectiveRecalcInstallments}
                                          onChange={e => setFormData({ ...formData, recalcInstallments: Number(e.target.value) })}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm cursor-pointer"
                                        >
                                          {[...Array(maxRecalcOptions)].map((_, i) => (
                                            <option key={i + 1} value={i + 1}>{i + 1}x</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Vencimento</label>
                                        <select
                                          value={formData.dueDay}
                                          onChange={e => setFormData({ ...formData, dueDay: Number(e.target.value) })}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm cursor-pointer"
                                        >
                                          {[1, 5, 10, 15, 20, 25, 30].map(day => (
                                            <option key={day} value={day}>Dia {day}</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Início (Restantes)</label>
                                        <input
                                          type="month"
                                          min={recalcMinMonth}
                                          max={MAX_DEADLINE_MONTH}
                                          value={formData.recalcStartMonth}
                                          onChange={e => {
                                            const rawVal = e.target.value;
                                            if (/^\d{4}-\d{2}$/.test(rawVal) && Number(rawVal.slice(0, 4)) >= 2000) {
                                              const clampedStart = clampMonthToDeadline(rawVal, recalcMinMonth);
                                              const maxInst = Math.min(getMaxInstallments(clampedStart), remainingMonthsFromToday);
                                              setFormData(prev => ({
                                                ...prev,
                                                recalcStartMonth: clampedStart,
                                                recalcInstallments: Math.min(prev.recalcInstallments, maxInst)
                                              }));
                                            } else {
                                              setFormData(prev => ({
                                                ...prev,
                                                recalcStartMonth: rawVal
                                              }));
                                            }
                                          }}
                                          onBlur={() => {
                                            const clamped = clampMonthToDeadline(formData.recalcStartMonth, recalcMinMonth);
                                            const maxInst = Math.min(getMaxInstallments(clamped), remainingMonthsFromToday);
                                            setFormData(prev => ({
                                              ...prev,
                                              recalcStartMonth: clamped,
                                              recalcInstallments: Math.min(prev.recalcInstallments, maxInst)
                                            }));
                                          }}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm"
                                        />
                                      </div>
                                    </div>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      Última parcela restante em <strong className="text-blue-700 dark:text-blue-400 font-mono">{getLastInstallmentMonthLabel(effectiveRecalcStart, effectiveRecalcInstallments)}</strong> (máximo de {maxRecalcOptions}x · {remainingMonthsFromToday} meses restantes até <strong className="text-emerald-700 dark:text-emerald-400 font-mono">01/2028</strong>)
                                    </p>
                                  </>
                                ) : (
                                  <>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Parcelas</label>
                                        <select
                                          value={effectiveNormalInstallments}
                                          onChange={e => setFormData({ ...formData, installments: Number(e.target.value) })}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm cursor-pointer"
                                        >
                                          {[...Array(maxNormalOptions)].map((_, i) => (
                                            <option key={i + 1} value={i + 1}>{i + 1}x</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Vencimento</label>
                                        <select
                                          value={formData.dueDay}
                                          onChange={e => setFormData({ ...formData, dueDay: Number(e.target.value) })}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm cursor-pointer"
                                        >
                                          {[1, 5, 10, 15, 20, 25, 30].map(day => (
                                            <option key={day} value={day}>Dia {day}</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Mês de Início</label>
                                        <input
                                          type="month"
                                          min={!editingId ? currentMonthStr : undefined}
                                          max={MAX_DEADLINE_MONTH}
                                          value={formData.startMonth}
                                          onChange={e => {
                                            const rawVal = e.target.value;
                                            if (/^\d{4}-\d{2}$/.test(rawVal) && Number(rawVal.slice(0, 4)) >= 2000) {
                                              const clampedStart = clampMonthToDeadline(rawVal, !editingId ? currentMonthStr : undefined);
                                              const maxInst = Math.min(getMaxInstallments(clampedStart), remainingMonthsFromToday);
                                              setFormData(prev => ({
                                                ...prev,
                                                startMonth: clampedStart,
                                                installments: Math.min(prev.installments, maxInst)
                                              }));
                                            } else {
                                              setFormData(prev => ({
                                                ...prev,
                                                startMonth: rawVal
                                              }));
                                            }
                                          }}
                                          onBlur={() => {
                                            const clamped = clampMonthToDeadline(formData.startMonth, !editingId ? currentMonthStr : undefined);
                                            const maxInst = Math.min(getMaxInstallments(clamped), remainingMonthsFromToday);
                                            setFormData(prev => ({
                                              ...prev,
                                              startMonth: clamped,
                                              installments: Math.min(prev.installments, maxInst)
                                            }));
                                          }}
                                          className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-semibold text-sm"
                                        />
                                      </div>
                                    </div>

                                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      Última parcela em <strong className="text-blue-700 dark:text-blue-400 font-mono">{getLastInstallmentMonthLabel(effectiveNormalStart, effectiveNormalInstallments)}</strong> (máximo de {maxNormalOptions}x · {remainingMonthsFromToday} meses restantes até <strong className="text-emerald-700 dark:text-emerald-400 font-mono">01/2028</strong>)
                                    </p>
                                  </>
                                )}
                              </>
                            ) : (
                              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 p-3.5 rounded-xl">
                                O valor já pago cobre integralmente o novo investimento total. Nenhuma parcela restante será gerada.
                              </p>
                            )}

                            <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 flex justify-between items-end gap-4">
                              <div>
                                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">Investimento Total</p>
                                <p className="text-2xl sm:text-3xl font-extrabold font-mono text-slate-900 dark:text-slate-50 tracking-tight tabular-nums">
                                  {formatCurrency(liveTotalValue)}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 mb-0.5">
                                  {hasExistingPayments ? 'Nova Parcela (Restante)' : 'Valor da Parcela'}
                                </p>
                                <p className="text-lg sm:text-xl font-extrabold font-mono text-blue-700 dark:text-blue-400 tabular-nums">
                                  {formatCurrency(
                                    hasExistingPayments
                                      ? (remainingBalance > 0.01 ? remainingBalance / activeInstallmentsCount : 0)
                                      : liveTotalValue / activeInstallmentsCount
                                  )}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observações</label>
                        <textarea
                          placeholder="Notas sobre pagamento, restrições ou detalhes do grupo familiar..."
                          value={formData.observation}
                          onChange={e => setFormData({ ...formData, observation: e.target.value })}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 p-3.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 font-medium text-sm resize-none h-24 sm:h-28 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>
                </form>
              </div>

              {/* Action Bar */}
              <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-900/95 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => { setShowForm(false); setEditingId(null); }}
                  className="min-h-[42px] px-5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="participant-form"
                  className="min-h-[42px] px-6 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 text-xs cursor-pointer"
                >
                  <CheckCircle2 size={15} />
                  <span>{editingId ? 'Salvar Alterações' : 'Concluir Cadastro'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Workspace: Lista de Titulares + Cobrança Rápida */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Participant List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-800/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Users size={18} />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Lista de Titulares</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Clique em um titular para expandir parcelas, histórico e recibos</p>
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            {filteredParticipants.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 p-12 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                <User className="mx-auto text-slate-300 dark:text-slate-600 mb-3" size={40} />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Nenhum acamper encontrado</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Ajuste os filtros de busca ou clique em &ldquo;Novo Acamper&rdquo; para cadastrar um titular.
                </p>
              </div>
            ) : (
              filteredParticipants.map(p => {
                const isExempt = !p.totalValue || p.totalValue === 0;
                const isOverdue = !isExempt && !p.isPaid && getParticipantOverdue(p.id);
                const overdueInfo = isOverdue ? getParticipantOverdueDetails(p.id) : null;
                const isSelected = selectedParticipantId === p.id;
                const titularCategory = p.birthDate ? getPaymentType(calculateAgeAtCamp(p.birthDate)) : (p.paymentType || 'Inteira');

                return (
                  <motion.div
                    layout
                    key={p.id}
                    className={cn(
                      "group bg-white dark:bg-slate-900 border transition-all duration-200 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none",
                      isSelected ? "border-blue-500 ring-1 ring-blue-500/20 dark:border-blue-500/80 dark:ring-blue-500/30" : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                    )}
                  >
                    <div
                      className="p-4 sm:p-5 cursor-pointer hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors"
                      onClick={() => setSelectedParticipantId(isSelected ? null : p.id)}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                          <div className={cn(
                            "w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border",
                            isExempt
                              ? "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                              : p.isPaid
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
                                : isOverdue
                                  ? "bg-rose-50 text-rose-600 border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70"
                                  : "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70"
                          )}>
                            <User size={20} />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50 leading-snug break-words">
                                {p.name}
                              </h3>
                              <span className={cn(
                                "text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0",
                                isExempt
                                  ? "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                                  : p.isPaid
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
                                    : isOverdue
                                      ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70"
                                      : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70"
                              )}>
                                {isExempt ? 'Isento' : p.isPaid ? 'Pago' : isOverdue ? 'Em Atraso' : 'Em Dia'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                              {p.rg && (
                                <>
                                  <span className="font-mono tabular-nums">RG {p.rg}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              {p.birthDate && (
                                <>
                                  <span className="tabular-nums">{calculateAgeAtCamp(p.birthDate)} anos em 2028</span>
                                  <span aria-hidden="true">·</span>
                                  <span className={cn(
                                    "font-semibold",
                                    titularCategory === 'Inteira' ? "text-blue-700 dark:text-blue-400" :
                                    titularCategory === 'Meia' ? "text-emerald-700 dark:text-emerald-400" : "text-slate-600 dark:text-slate-300"
                                  )}>
                                    {titularCategory}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span>{p.transport}</span>
                              {p.dependents && p.dependents.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                                    {p.dependents.length} {p.dependents.length === 1 ? 'dependente' : 'dependentes'}
                                  </span>
                                </>
                              )}
                              {p.installmentMode === 'custom' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-blue-700 dark:text-blue-400">Semestral / Personalizado</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {(() => {
                          const balanceInfo = participantBalancesMap[p.id] || { totalPaid: 0, remaining: isExempt || p.isPaid ? 0 : (p.totalValue || 0) };
                          return (
                            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-5 border-t sm:border-t-0 border-slate-100 dark:border-slate-800 pt-3 sm:pt-0 shrink-0">
                              <div className="flex items-center gap-4 sm:gap-5">
                                {!isExempt && (
                                  <div className="text-left sm:text-right">
                                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-none mb-1">Valor para Quitação</p>
                                    <p className={cn(
                                      "text-sm sm:text-base font-extrabold font-mono tabular-nums leading-none",
                                      balanceInfo.remaining <= 0.01 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
                                    )}>
                                      {formatCurrency(balanceInfo.remaining)}
                                    </p>
                                  </div>
                                )}
                                <div className="text-left sm:text-right">
                                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-none mb-1">Total</p>
                                  <p className="text-base sm:text-lg font-extrabold font-mono text-slate-900 dark:text-slate-50 tabular-nums leading-none">
                                    {formatCurrency(p.totalValue || 0)}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!p.phone) return;
                                    const cleanPhone = p.phone.replace(/\D/g, '');
                                    if (cleanPhone) {
                                      const finalPhone = cleanPhone.length <= 11 ? `55${cleanPhone}` : cleanPhone;
                                      const text = encodeURIComponent(`Olá ${p.name}! Tudo bem? Estamos entrando em contato sobre a sua inscrição no Acampa Central 2028.`);
                                      window.open(`https://wa.me/${finalPhone}?text=${text}`, '_blank');
                                    }
                                  }}
                                  className={cn(
                                    "p-2 rounded-xl border transition-colors flex items-center justify-center",
                                    p.phone
                                      ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-200/80 text-emerald-700 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 dark:border-emerald-800/70 dark:text-emerald-300 cursor-pointer"
                                      : "bg-slate-50 border-slate-200 text-slate-300 dark:bg-slate-800/60 dark:border-slate-800 dark:text-slate-600 cursor-not-allowed"
                                  )}
                                  disabled={!p.phone}
                                  title={p.phone ? "Conversar no WhatsApp" : "Telefone não cadastrado"}
                                >
                                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.062 5.248 5.308 0 11.722 0c3.107.002 6.028 1.211 8.225 3.41s3.402 5.12 3.4 8.228c-.005 6.473-5.251 11.721-11.665 11.721-2.002-.001-3.97-.514-5.711-1.493L0 24zm6.59-14.859c-.12-.268-.247-.274-.361-.278-.093-.004-.201-.004-.308-.004s-.282.04-.429.198c-.148.158-.564.55-.564 1.34s.577 1.554.657 1.662c.081.108 1.135 1.733 2.75 2.43 1.343.58 1.616.465 1.905.438.289-.026.932-.38 1.066-.748.134-.368.134-.683.094-.748-.04-.065-.148-.105-.308-.185-.16-.081-.932-.46-1.077-.512-.145-.052-.25-.081-.355.081-.105.162-.408.512-.5.617-.093.105-.185.118-.345.038-.16-.081-.676-.249-1.288-.795-.476-.424-.797-.948-.891-1.11-.093-.162-.01-.25.071-.33.073-.072.162-.19.242-.285.08-.096.108-.16.162-.268.054-.105.027-.2-.013-.281-.04-.082-.361-.871-.495-1.197z" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleEditParticipant(p); }}
                                  className="p-2 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-slate-600 hover:text-blue-700 dark:bg-slate-800/80 dark:hover:bg-blue-950/60 dark:border-slate-700 dark:hover:border-blue-800 dark:text-slate-300 dark:hover:text-blue-300 rounded-xl transition-colors cursor-pointer"
                                  title="Editar"
                                >
                                  <Edit3 size={16} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setDeleteParticipantModal({ id: p.id, name: p.name }); }}
                                  className="p-2 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-500 hover:text-rose-600 dark:bg-slate-800/80 dark:hover:bg-rose-950/60 dark:border-slate-700 dark:hover:border-rose-800 dark:text-slate-400 dark:hover:text-rose-300 rounded-xl transition-colors cursor-pointer"
                                  title="Excluir"
                                >
                                  <Trash2 size={16} />
                                </button>
                                <div className={cn(
                                  "p-1 rounded-lg transition-transform duration-200",
                                  isSelected ? "rotate-90 text-blue-600 dark:text-blue-400" : "text-slate-400 dark:text-slate-500"
                                )}>
                                  <ChevronRight size={18} />
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      {isOverdue && overdueInfo && (
                        <div className="mt-4 bg-rose-50/70 dark:bg-rose-950/35 border border-rose-200/90 dark:border-rose-900/70 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-900/60 flex items-center justify-center text-rose-700 dark:text-rose-300 shrink-0">
                              <AlertCircle size={17} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-rose-800 dark:text-rose-200">Pendência em Atraso</p>
                              <p className="text-xs text-rose-700/80 dark:text-rose-300/85 tabular-nums">
                                {overdueInfo.count} parcela(s) vencida(s) há {overdueInfo.daysOverdue} dias
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-[11px] font-semibold text-rose-700/80 dark:text-rose-300/80">Total em Atraso</p>
                            <p className="text-base font-extrabold font-mono text-rose-700 dark:text-rose-300 tabular-nums">
                              {formatCurrency(overdueInfo.amount)}
                            </p>
                          </div>
                        </div>
                      )}

                      {statusFilter === 'currentMonthPending' && !isOverdue && currentMonthStats.pendingMap[p.id] && (
                        <div className="mt-4 bg-amber-50/70 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/70 p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                              <CalendarIcon size={16} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">Parcela de {currentMonthLabel} pendente</p>
                              <p className="text-xs text-amber-800/80 dark:text-amber-300/85 tabular-nums">
                                Vence em {formatDate(currentMonthStats.pendingMap[p.id].dueDate)}
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/80">Falta neste mês</p>
                            <p className="text-base font-extrabold font-mono text-amber-800 dark:text-amber-300 tabular-nums">
                              {formatCurrency(currentMonthStats.pendingMap[p.id].amount)}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <AnimatePresence>
                      {isSelected && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: 'easeOut' }}
                          className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                        >
                          <div className="p-4 sm:p-6 space-y-6">
                            {/* Dependents Detail */}
                            {p.dependents && p.dependents.length > 0 && (
                              <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                  <Users className="text-blue-600 dark:text-blue-400" size={16} />
                                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">Dependentes Familiares</h4>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                  {p.dependents.map(dep => (
                                    <div key={dep.id} className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                                      <div className="flex justify-between items-start gap-2 mb-2">
                                        <p className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">{dep.name}</p>
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shrink-0">
                                          {dep.relationship}
                                        </span>
                                      </div>
                                      <div className="flex justify-between items-end text-xs">
                                        <div>
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Idade 2028</p>
                                          <p className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{dep.ageAtCamp} anos</p>
                                        </div>
                                        <div className="text-right">
                                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Categoria</p>
                                          <p className={cn(
                                            "font-bold",
                                            dep.paymentType === 'Inteira' ? "text-blue-700 dark:text-blue-400" :
                                            dep.paymentType === 'Meia' ? "text-emerald-700 dark:text-emerald-400" :
                                            "text-slate-600 dark:text-slate-300"
                                          )}>
                                            {dep.paymentType}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Logistics & Payment Detail */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                              <div className="lg:col-span-4 space-y-4">
                                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-3 flex items-center gap-2">
                                    <Rocket size={14} className="text-blue-600 dark:text-blue-400" /> Logística de Viagem
                                  </h4>
                                  <div className="flex items-center gap-3.5">
                                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/70 shrink-0">
                                      {p.transport === 'Ônibus' ? <Users size={18} /> : <Car size={18} />}
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Modalidade</p>
                                      <p className="text-base font-bold text-slate-900 dark:text-slate-50">{p.transport}</p>
                                    </div>
                                  </div>
                                </div>

                                <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-3 flex items-center gap-2">
                                    <Receipt size={14} className="text-emerald-600 dark:text-emerald-400" /> Ações de Recibo
                                  </h4>
                                  <div className="grid grid-cols-2 gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => generatePDFReceipt(p, installmentsMap[p.id] || [])}
                                      className="flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                                      title="Recibo em PDF"
                                    >
                                      <Download size={15} />
                                      <span>Recibo</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => generatePaymentBooklet(p, installmentsMap[p.id] || [])}
                                      className="flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 dark:bg-slate-800/80 dark:hover:bg-blue-950/60 dark:border-slate-700 dark:hover:border-blue-800 rounded-xl border border-slate-200 transition-colors text-slate-700 hover:text-blue-700 dark:text-slate-200 dark:hover:text-blue-300 text-xs font-semibold cursor-pointer"
                                      title="Gerar Carnê"
                                    >
                                      <FileStack size={15} />
                                      <span>Carnê</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => sendWhatsAppReceipt(p, installmentsMap[p.id] || [])}
                                      className="flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 dark:bg-slate-800/80 dark:hover:bg-emerald-950/60 dark:border-slate-700 dark:hover:border-emerald-800 rounded-xl border border-slate-200 transition-colors text-slate-700 hover:text-emerald-700 dark:text-slate-200 dark:hover:text-emerald-300 text-xs font-semibold cursor-pointer"
                                      title="Enviar no WhatsApp"
                                    >
                                      <Phone size={15} />
                                      <span>WhatsApp</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setShowPixModal(true)}
                                      className="flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 dark:bg-slate-800/80 dark:hover:bg-amber-950/60 dark:border-slate-700 dark:hover:border-amber-800 rounded-xl border border-slate-200 transition-colors text-slate-700 hover:text-amber-700 dark:text-slate-200 dark:hover:text-amber-300 text-xs font-semibold cursor-pointer"
                                      title="QR Code Pix"
                                    >
                                      <QrCode size={15} />
                                      <span>Pix QR</span>
                                    </button>
                                  </div>
                                </div>
                              </div>

                              <div className="lg:col-span-8">
                                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 overflow-hidden">
                                  {(() => {
                                    const activeTab = activeDetailTab[p.id] || 'installments';
                                    const participantLogs = (paymentHistory || [])
                                      .filter(log => log.participantId === p.id)
                                      .sort((a, b) => b.timestamp - a.timestamp);

                                    return (
                                      <>
                                        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3.5 mb-4 gap-3">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setActiveDetailTab(prev => ({ ...prev, [p.id]: 'installments' }))}
                                              className={cn(
                                                "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 border cursor-pointer",
                                                activeTab === 'installments'
                                                  ? "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600"
                                                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700"
                                              )}
                                            >
                                              <CreditCard size={14} />
                                              Extrato de Parcelas
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setActiveDetailTab(prev => ({ ...prev, [p.id]: 'history' }))}
                                              className={cn(
                                                "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 border cursor-pointer",
                                                activeTab === 'history'
                                                  ? "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600"
                                                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700"
                                              )}
                                            >
                                              <Clock size={14} />
                                              Histórico ({participantLogs.length})
                                            </button>
                                          </div>
                                          <div className="text-left sm:text-right">
                                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                              Plano de Inscrição{p.installmentMode === 'custom' ? ' (Semestral / Personalizado)' : ''}
                                            </p>
                                            <p className="text-xs font-bold font-mono text-blue-700 dark:text-blue-400 tabular-nums">
                                              {p.installments}x de {formatCurrency((p.totalValue || 0) / (p.installments || 1))}
                                            </p>
                                          </div>
                                        </div>

                                        {!isExempt && (() => {
                                          const balanceInfo = participantBalancesMap[p.id] || { totalPaid: 0, remaining: p.isPaid ? 0 : (p.totalValue || 0) };
                                          return (
                                            <div className="grid grid-cols-3 gap-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-3 mb-4">
                                              <div>
                                                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total do Plano</p>
                                                <p className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-slate-50 tabular-nums">
                                                  {formatCurrency(p.totalValue || 0)}
                                                </p>
                                              </div>
                                              <div>
                                                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Pago</p>
                                                <p className="text-xs sm:text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                                                  {formatCurrency(balanceInfo.totalPaid)}
                                                </p>
                                              </div>
                                              <div className="text-right">
                                                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Valor para Quitação</p>
                                                <p className={cn(
                                                  "text-xs sm:text-sm font-extrabold font-mono tabular-nums",
                                                  balanceInfo.remaining <= 0.01 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
                                                )}>
                                                  {formatCurrency(balanceInfo.remaining)}
                                                </p>
                                              </div>
                                            </div>
                                          );
                                        })()}

                                        {activeTab === 'installments' ? (
                                          <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1 no-scrollbar">
                                            {(installmentsMap[p.id] || []).map(inst => {
                                              const instStatus = getInstallmentStatus(inst);
                                              return (
                                                <div
                                                  key={inst.id}
                                                  className="bg-slate-50/70 dark:bg-slate-800/50 p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                                >
                                                  <div className="flex items-center gap-3 min-w-0">
                                                    <div className={cn(
                                                      "w-9 h-9 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 border",
                                                      inst.isPaid
                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
                                                        : "bg-white text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                                                    )}>
                                                      {inst.isPaid ? <CheckCircle2 size={17} /> : inst.month.split('-')[1]}
                                                    </div>
                                                    <div className="min-w-0 space-y-0.5">
                                                      <div className="flex items-center gap-2">
                                                        <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">{inst.month}</p>
                                                        <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded border", instStatus.class)}>
                                                          {instStatus.label}
                                                        </span>
                                                      </div>
                                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                                        Vence {formatDate(inst.dueDate)}
                                                      </p>
                                                      {inst.paidByEmail && (
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                                                          Por <span className="font-semibold text-slate-700 dark:text-slate-200">{inst.paidByEmail}</span>
                                                          {inst.paidAt && ` em ${new Date(inst.paidAt).toLocaleDateString('pt-BR')}`}
                                                        </p>
                                                      )}
                                                    </div>
                                                  </div>

                                                  <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto pt-2.5 sm:pt-0 border-t border-slate-200/80 dark:border-slate-700/80 sm:border-0">
                                                    <div className="text-left sm:text-right">
                                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-none mb-1">Valor</p>
                                                      <p className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                                                        {formatCurrency(inst.amount)}
                                                      </p>
                                                    </div>
                                                    <div className="text-left sm:text-right">
                                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-none mb-1">Pago</p>
                                                      <p className={cn(
                                                        "text-xs font-bold font-mono tabular-nums",
                                                        (inst.paidAmount || 0) > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"
                                                      )}>
                                                        {formatCurrency(inst.paidAmount || 0)}
                                                      </p>
                                                    </div>

                                                    <div className="flex items-center gap-1.5">
                                                      <button
                                                        type="button"
                                                        onClick={() => setConfirmStatusModal({
                                                          participantId: p.id,
                                                          installmentId: inst.id,
                                                          currentPaid: inst.isPaid,
                                                          amount: inst.amount,
                                                          month: inst.month,
                                                          participantName: p.name
                                                        })}
                                                        className={cn(
                                                          "p-2 rounded-lg border transition-colors cursor-pointer",
                                                          inst.isPaid
                                                            ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700"
                                                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:border-emerald-800 dark:hover:text-emerald-300"
                                                        )}
                                                        title={inst.isPaid ? "Marcar como pendente" : "Marcar como pago"}
                                                      >
                                                        <CheckCircle2 size={16} />
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => openPartialPayment(p.id, inst)}
                                                        className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 dark:hover:bg-blue-950/60 dark:hover:border-blue-800 dark:hover:text-blue-300 rounded-lg transition-colors cursor-pointer"
                                                        title="Pagamento Parcial"
                                                      >
                                                        <CreditCard size={16} />
                                                      </button>
                                                    </div>
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        ) : (
                                          <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1 no-scrollbar">
                                            {participantLogs.length === 0 ? (
                                              <div className="flex flex-col items-center justify-center py-10 text-center bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                                                <Clock size={24} className="text-slate-400 dark:text-slate-500 mb-2" />
                                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Nenhum pagamento registrado no histórico</p>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-[280px]">
                                                  Os pagamentos ou parcelas baixadas aparecerão listados aqui.
                                                </p>
                                              </div>
                                            ) : (
                                              participantLogs.map(log => (
                                                <div key={log.id} className="bg-slate-50/70 dark:bg-slate-800/50 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2.5">
                                                  <div className="flex items-start justify-between gap-3">
                                                    <div className="flex items-center gap-2.5">
                                                      <div className={cn(
                                                        "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border",
                                                        log.amountPaid > 0
                                                          ? "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800/70 dark:text-emerald-300"
                                                          : "bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-950/60 dark:border-rose-800/70 dark:text-rose-300"
                                                      )}>
                                                        <ArrowUpRight size={15} className={log.amountPaid < 0 ? "rotate-180" : ""} />
                                                      </div>
                                                      <div>
                                                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                                          {log.amountPaid > 0 ? "Pagamento Recebido" : "Ajuste / Cancelamento"}
                                                        </p>
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                                          {new Date(log.date).toLocaleDateString('pt-BR')} às {new Date(log.date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                        </p>
                                                      </div>
                                                    </div>
                                                    <span className={cn(
                                                      "text-sm font-extrabold font-mono tabular-nums",
                                                      log.amountPaid > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                                                    )}>
                                                      {log.amountPaid > 0 ? "+" : ""}{formatCurrency(log.amountPaid)}
                                                    </span>
                                                  </div>

                                                  <div className="bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-200/80 dark:border-slate-700/80">
                                                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{log.description}</p>
                                                  </div>

                                                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                                    <span>Registrado por: <strong className="text-slate-700 dark:text-slate-200">{log.paidByEmail}</strong></span>
                                                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">#{log.id.slice(0, 8)}</span>
                                                  </div>
                                                </div>
                                              ))
                                            )}
                                          </div>
                                        )}
                                      </>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Cobrança Rápida (WhatsApp) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <MessageSquare size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">Cobrança Rápida</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Envio direto de lembrete via WhatsApp</p>
            </div>
          </div>

          <div id="quick-billing-card" className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] dark:shadow-none flex flex-col lg:sticky lg:top-20 min-h-[340px]">
            <div className="flex flex-wrap justify-between items-center gap-2 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                  Atrasos Pendentes
                </h3>
                {summaryStats.totalOverdueAmount > 0 && (
                  <p className="text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                    {formatCurrency(summaryStats.totalOverdueAmount)}
                  </p>
                )}
              </div>
              <span className={cn(
                "text-xs font-bold px-2.5 py-1 rounded-full border font-mono tabular-nums",
                overdueList.length > 0
                  ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
              )}>
                {overdueList.length} {overdueList.length === 1 ? 'em atraso' : 'em atraso'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[520px] pr-1 space-y-2.5 no-scrollbar">
              {overdueList.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center py-12 px-4 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center">
                  <CheckCircle2 className="text-emerald-600 dark:text-emerald-400 mb-2.5" size={32} />
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">Tudo em Dia</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[220px] mt-1">
                    Nenhum acamper possui pendência ou parcela vencida.
                  </p>
                </div>
              ) : (
                overdueList.map((item) => (
                  <div
                    key={item.id}
                    className="bg-slate-50/80 hover:bg-slate-50 dark:bg-slate-800/50 dark:hover:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">{item.name}</h4>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <Clock size={12} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Venceu {item.dueDate ? formatDate(item.dueDate) : 'Parcela'}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <p className="text-xs sm:text-sm font-extrabold font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                          {formatCurrency(item.totalOverdue)}
                        </p>
                        <p className="text-[10px] font-semibold text-rose-700/80 dark:text-rose-400/80">Atrasado</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (!item.phone) return;
                          const cleanPhone = item.phone.replace(/\D/g, '');
                          if (cleanPhone) {
                            const finalPhone = cleanPhone.length <= 11 ? `55${cleanPhone}` : cleanPhone;
                            const formattedDate = item.dueDate ? formatDate(item.dueDate) : '';
                            const text = encodeURIComponent(
                              `Olá ${item.name}! Tudo bem? Passando para lembrar da sua parcela do Acampa Central 2028, que venceu em ${formattedDate} no valor de ${formatCurrency(item.totalOverdue)}. Se você já efetuou o pagamento, favor desconsiderar esta mensagem. Obrigado! 🙏`
                            );
                            window.open(`https://wa.me/${finalPhone}?text=${text}`, '_blank');
                          }
                        }}
                        disabled={!item.phone}
                        className={cn(
                          "p-2.5 rounded-xl border transition-colors flex items-center justify-center",
                          item.phone
                            ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 dark:border-emerald-800/70 dark:text-emerald-300 cursor-pointer"
                            : "bg-slate-100 border-slate-200 text-slate-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-600 cursor-not-allowed"
                        )}
                        title={item.phone ? "Enviar cobrança amigável via WhatsApp" : "Sem telefone cadastrado"}
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.062 5.248 5.308 0 11.722 0c3.107.002 6.028 1.211 8.225 3.41s3.402 5.12 3.4 8.228c-.005 6.473-5.251 11.721-11.665 11.721-2.002-.001-3.97-.514-5.711-1.493L0 24zm6.59-14.859c-.12-.268-.247-.274-.361-.278-.093-.004-.201-.004-.308-.004s-.282.04-.429.198c-.148.158-.564.55-.564 1.34s.577 1.554.657 1.662c.081.108 1.135 1.733 2.75 2.43 1.343.58 1.616.465 1.905.438.289-.026.932-.38 1.066-.748.134-.368.134-.683.094-.748-.04-.065-.148-.105-.308-.185-.16-.081-.676-.249-1.288-.795-.476-.424-.797-.948-.891-1.11-.093-.162-.01-.25.071-.33.073-.072.162-.19.242-.285.08-.096.108-.16.162-.268.054-.105.027-.2-.013-.281-.04-.082-.361-.871-.495-1.197z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <AnimatePresence>
        {obsModal.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2 mb-4">
                <Edit3 size={16} className="text-amber-600 dark:text-amber-400" /> Editar Observação
              </h3>
              <textarea
                rows={3}
                placeholder="Ex: Renegociação, justificativa de atraso..."
                value={obsModal.text}
                onChange={e => setObsModal(prev => ({ ...prev, text: e.target.value }))}
                className="w-full p-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 text-slate-900 dark:text-slate-100 font-medium text-sm resize-none mb-4 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <div className="flex gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => setObsModal({ isOpen: false, instId: '', text: '' })}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={submitUpdateObservation}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {paymentModal.isOpen && paymentModal.inst && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2 mb-4">
                <Receipt size={17} className="text-blue-600 dark:text-blue-400" /> Registrar Pagamento
              </h3>
              <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 rounded-xl mb-4 space-y-1.5">
                <p className="text-xs text-slate-600 dark:text-slate-300 flex justify-between">
                  <span>Valor da Parcela:</span>
                  <strong className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">{formatCurrency(paymentModal.inst.amount)}</strong>
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 flex justify-between">
                  <span>Valor já pago:</span>
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(paymentModal.inst.paidAmount || 0)}</strong>
                </p>
              </div>
              <div className="space-y-1 mb-5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Novo valor TOTAL pago</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 font-semibold text-sm">R$</span>
                  <input
                    type="text"
                    value={paymentModal.amount}
                    onChange={e => setPaymentModal(prev => ({ ...prev, amount: e.target.value.replace(/[^0-9.,]/g, '') }))}
                    className="w-full min-h-[42px] pl-10 pr-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 text-slate-900 dark:text-slate-100 font-mono font-bold text-sm"
                  />
                </div>
                {paymentModal.error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{paymentModal.error}</p>
                )}
              </div>
              <div className="flex gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => setPaymentModal({ isOpen: false, participantId: '', inst: null, amount: '' })}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={submitPartialPayment}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors cursor-pointer"
                >
                  Salvar Pagamento
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={!!deleteDependentModal}
        message={`Você deseja remover o dependente ${deleteDependentModal?.name || 'sem nome'}?`}
        onConfirm={() => {
          if (deleteDependentModal) removeDependent(deleteDependentModal.id);
        }}
        onCancel={() => setDeleteDependentModal(null)}
      />

      <ConfirmModal
        isOpen={!!deleteParticipantModal}
        message={`Você realmente quer excluir o registro de ${deleteParticipantModal?.name}? Esta ação não pode ser desfeita e excluirá também todas as parcelas associadas.`}
        onConfirm={() => {
          if (deleteParticipantModal) deleteParticipant(deleteParticipantModal.id);
        }}
        onCancel={() => setDeleteParticipantModal(null)}
      />

      <ConfirmModal
        isOpen={!!confirmStatusModal}
        title="Confirmar Alteração de Status"
        message={confirmStatusModal?.currentPaid
          ? `Deseja realmente marcar a parcela de ${confirmStatusModal?.month} de ${confirmStatusModal?.participantName} como NÃO PAGA?`
          : `Deseja confirmar o recebimento da parcela de ${confirmStatusModal?.month} de ${confirmStatusModal?.participantName}?`}
        confirmText="Confirmar"
        onConfirm={() => {
          if (confirmStatusModal) {
            toggleInstallment(
              confirmStatusModal.participantId,
              confirmStatusModal.installmentId,
              confirmStatusModal.currentPaid,
              confirmStatusModal.amount
            );
          }
        }}
        onCancel={() => setConfirmStatusModal(null)}
      />

      {/* Pix QR Code Modal */}
      <AnimatePresence>
        {showPixModal && (
          <div className="fixed inset-0 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-xs flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-2xl w-full max-w-sm relative shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setShowPixModal(false)}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Fechar modal Pix"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 mb-5 text-center">
                QR Code Pix para Pagamento
              </h3>

              <div className="flex flex-col items-center gap-3.5 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 mb-5">
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
                  <img
                    src="https://i.imgur.com/C3ItOnH.png"
                    alt="QR Code Pix"
                    referrerPolicy="no-referrer"
                    className="w-44 h-44 object-contain"
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 text-center leading-relaxed">
                  Abra o aplicativo do seu banco, escolha &ldquo;Pagar com Pix&rdquo; ou &ldquo;Escanear QR Code&rdquo; e aponte a câmera.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Pix Copia e Cola
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value="00020101021126470014BR.GOV.BCB.PIX0125acampacentral@hotmail.com5204000053039865802BR5925IGREJA BATISTA CENTRAL NO6009SAO PAULO62080504daqr6304B4D0"
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-700 dark:text-slate-200 font-mono focus:outline-none flex-1 truncate select-all"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="min-h-[38px] px-3.5 bg-blue-600 hover:bg-blue-700 dark:hover:bg-blue-500 text-white rounded-xl font-semibold text-xs transition-colors whitespace-nowrap cursor-pointer"
                    title="Copiar Código"
                  >
                    {copiedPix ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 text-center">
                <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  Chave Email: acampacentral@hotmail.com
                </span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Participantes;
